// A browser preference for the first redirect only. The destination always
// validates the session, device and role before returning any workspace data.
export const workspacePreferenceCookie = 'steno_workspace';
export const workspaceHomeEntryHeader = 'x-steno-home-entry';
export const workspaceHomeFallback = '/?restore=checked';

export const workspaceTraceHeader = 'x-steno-workspace-trace';
export const workspaceTraceEnabled = process.env.STENO_INCIDENT_TIMING === '1';
export const workspaceTraceRevision = process.env.VERCEL_GIT_COMMIT_SHA?.match(/^[0-9a-f]{7,40}$/i)?.[0];
