// Inspect Git paths only. Never echo private filenames or file contents.
import { readFileSync } from 'node:fs';

const files = readFileSync(0, 'utf8').split('\0').filter(Boolean);
if (!files.length) throw new Error('No tracked paths supplied');
const privatePath = /(?:^|\/)(?:\.envrc|\.env[^/]*|id_(?:rsa|dsa|ecdsa|ed25519)|\.netrc|\.pgpass|\.vercel\/.*|.*\.(?:pem|key|p12|pfx|dump|pgdump|sql\.(?:gz|bak)|har))$/i;
if (files.some(path => path !== '.env.example' && privatePath.test(path))) {
  console.error('Private configuration, key, backup or network capture tracked. Review git ls-files locally and rotate exposed credentials.');
  process.exitCode = 1;
}
