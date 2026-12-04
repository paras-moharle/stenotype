import { align, type ScoreVersion } from '../../lib/typing/scoring';

self.onmessage = ({ data }: MessageEvent<{ id: number; reference: string; typed: string; version?: ScoreVersion }>) => {
  const { id, reference, typed, version } = data;
  try {
    self.postMessage({ id, alignment: align(reference, typed, version) });
  } catch (error) {
    self.postMessage({ id, error: error instanceof RangeError ? 'budget' : 'worker' });
  }
};
