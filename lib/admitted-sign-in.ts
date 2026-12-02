import { AsyncLocalStorage } from 'node:async_hooks';

type SignInPhase = 'credential_lookup' | 'password_work' | 'device_session' | 'session_write';

export type SignInAdmission = {
  email: string;
  deviceToken: string;
  timings: Partial<Record<SignInPhase, number>>;
  account?: { id: string; updatedAt: Date; role: string };
  deviceEvent?: { id: string; isNew: boolean; switched: boolean; replaced: boolean };
};

export const signInSnapshot = new AsyncLocalStorage<SignInAdmission>();

export async function measureSignInPhase<T>(phase: SignInPhase, operation: () => Promise<T>) {
  const attempt = signInSnapshot.getStore();
  if (!attempt) return operation();
  const started = performance.now();
  try {
    return await operation();
  } finally {
    attempt.timings[phase] = (attempt.timings[phase] ?? 0) + performance.now() - started;
  }
}
