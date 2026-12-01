import { AsyncLocalStorage } from 'node:async_hooks';

export type SignInAdmission = {
  id: string;
  updatedAt: number;
  role: string;
  deviceToken: string | null;
  deviceEvent?: { id: string; isNew: boolean; switched: boolean; replaced: boolean };
};

export const signInSnapshot = new AsyncLocalStorage<SignInAdmission | null>();
