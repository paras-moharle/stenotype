import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks';
import { Pool, type PoolClient } from 'pg';
import { workspaceTraceEnabled, workspaceTraceHeader, workspaceTraceRevision } from './workspace-entry';

type Timing = { acquisitions: number; connectionMs: number; newConnections: number; queryCount: number; roundTripMs: number; authGateMs: number };
type AcquireCallback = (error: Error | undefined, client: PoolClient | undefined, done: (error?: Error) => void) => void;
// Server route bundles can evaluate this module independently while sharing
// the process-wide Prisma pool. Every bundle must enter the pool's context.
const runtime = globalThis as typeof globalThis & { stenoPoolTiming?: AsyncLocalStorage<Timing> };
const scope = runtime.stenoPoolTiming ??= new AsyncLocalStorage<Timing>();

export function measureDbAcquisition<T>(run: (timing: Timing) => Promise<T>) {
  const timing = { acquisitions: 0, connectionMs: 0, newConnections: 0, queryCount: 0, roundTripMs: 0, authGateMs: 0 };
  return scope.run(timing, () => run(timing));
}

export function measureWorkspaceRead<T>(phase: string, headers: Pick<Headers, 'get'>, read: () => Promise<T>) {
  const trace = workspaceTraceEnabled && headers.get(workspaceTraceHeader)?.match(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)?.[0];
  if (!trace) return read();
  return measureDbAcquisition(async timing => {
    const started = performance.now();
    try {
      return await read();
    } finally {
      console.info('Workspace read finished', { trace, phase, revision: workspaceTraceRevision, duration: performance.now() - started, ...timing });
    }
  });
}

export async function measureAuthGate<T>(read: () => Promise<T>): Promise<T> {
  const timing = scope.getStore();
  if (!timing) return read();
  const start = performance.now();
  try {
    return await read();
  } finally {
    timing.authGateMs += performance.now() - start;
  }
}

export function dbAcquisitionTiming(timing: Timing) {
  return `pg_acquire;dur=${timing.connectionMs.toFixed(1)};desc="checkouts=${timing.acquisitions} new=${timing.newConnections}"`;
}

/** Driver dispatch through response delivery, including network and decoding. */
export function dbRoundTripTiming(timing: Timing) {
  return `pg_roundtrip;dur=${timing.roundTripMs.toFixed(1)};desc="statements=${timing.queryCount}"`;
}

function timeClientQueries(client: PoolClient) {
  const query = client.query;
  client.query = ((...args: unknown[]) => {
    const timing = scope.getStore();
    if (!timing) return Reflect.apply(query, client, args);

    const started = performance.now();
    const record = () => {
      timing.queryCount++;
      timing.roundTripMs += performance.now() - started;
    };
    const last = args.length - 1;
    const callback = args[last];
    if (typeof callback === 'function') {
      args[last] = function (this: unknown, ...result: unknown[]) {
        record();
        return Reflect.apply(callback, this, result);
      };
    }
    const result = Reflect.apply(query, client, args);
    if (result instanceof Promise) return result.finally(record);
    return result;
  }) as PoolClient['query'];
}

export class TimedPgPool extends Pool {
  private seenClients = new WeakSet<PoolClient>();

  override connect(): Promise<PoolClient>;
  override connect(callback: AcquireCallback): void;
  override connect(callback?: AcquireCallback): Promise<PoolClient> | void {
    const timing = scope.getStore();
    const started = timing ? performance.now() : 0;
    const record = (client?: PoolClient) => {
      const newlySeen = client !== undefined && !this.seenClients.has(client);
      if (newlySeen) {
        timeClientQueries(client);
        this.seenClients.add(client);
      }
      if (timing) {
        timing.acquisitions += 1;
        timing.connectionMs += performance.now() - started;
        if (newlySeen) timing.newConnections += 1;
      }
    };
    if (callback) {
      // pg may drain its wait queue inside the request releasing the
      // previous checkout. Run the callback under the acquiring request.
      return super.connect(AsyncResource.bind((error, client, done) => {
        record(client);
        callback(error, client, done);
      }));
    }
    return super.connect().then(client => {
      record(client);
      return client;
    }, error => {
      record();
      throw error;
    });
  }
}
