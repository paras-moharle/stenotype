import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, type PoolClient } from 'pg';

type Timing = { acquisitions: number; connectionMs: number; newConnections: number };
type AcquireCallback = (error: Error | undefined, client: PoolClient | undefined, done: (error?: Error) => void) => void;
const scope = new AsyncLocalStorage<Timing>();

export function measureDbAcquisition<T>(run: (timing: Timing) => Promise<T>) {
  const timing = { acquisitions: 0, connectionMs: 0, newConnections: 0 };
  return scope.run(timing, () => run(timing));
}

export function dbAcquisitionTiming(timing: Timing) {
  return `pg_acquire;dur=${timing.connectionMs.toFixed(1)};desc="checkouts=${timing.acquisitions} new=${timing.newConnections}"`;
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
      if (newlySeen) this.seenClients.add(client);
      if (timing) {
        timing.acquisitions += 1;
        timing.connectionMs += performance.now() - started;
        if (newlySeen) timing.newConnections += 1;
      }
    };
    if (callback) {
      return super.connect((error, client, done) => {
        record(client);
        callback(error, client, done);
      });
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
