import { createHash, randomBytes } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { StudentProfile } from '@/generated/prisma/client';
import { exactOrigin } from './auth-origins';

const lifetime = 365 * 24 * 60 * 60;
const secure = () => process.env.VERCEL === '1' || Boolean(exactOrigin(process.env.BETTER_AUTH_URL)?.startsWith('https://'));
const name = () => secure() ? '__Host-stenotype.device' : 'stenotype.device';

export type PageProfileRead = { profile?: Pick<StudentProfile, 'id' | 'status'> | null };
export const sessionReadContext = new AsyncLocalStorage<{ deviceToken: string | null; pageProfile?: PageProfileRead }>();

export function readDeviceCookie(headers: Headers) {
  const prefix = name() + '=';
  const cookies = headers.get('cookie')?.split(';').map(cookie => cookie.trim()) ?? [];
  const tokens = cookies.filter(cookie => cookie.startsWith(prefix));
  const token = tokens.length === 1 ? tokens[0].slice(prefix.length) : '';
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export function newDeviceCookie() {
  return randomBytes(32).toString('hex');
}

export function serializeDeviceCookie(token: string) {
  return `${name()}=${token}; Path=/; Max-Age=${lifetime}; HttpOnly; SameSite=Lax${secure() ? '; Secure' : ''}`;
}

export function deviceDigest(userId: string, token: string) {
  return createHash('sha256').update(`stenotype/device/v1:${userId}:${token}`).digest('hex');
}
