/**
 * Shared audio-onset measurement helpers for the sound-timing work.
 *
 * Used by:
 *   - scripts/trim-sample-silence.mjs   (one-off asset fix)
 *   - tests/audio-sample-onset.test.mjs (regression gate)
 *
 * `measureOnset` decodes a file to mono float PCM with ffmpeg and returns the
 * first instant the signal rises above `thresholdDb` for a full `windowS`
 * window. A file whose first samples sit below the threshold is reported as
 * "leading silence"; the returned value is the seconds of silence before the
 * audible transient. Everything here is process-only (no Web Audio), so the
 * same helper runs under `node --test` and in the build tooling.
 */
import { execFileSync, spawnSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';

const execFileAsync = promisify(execFile);

export const DEFAULT_THRESHOLD_DB = -45;
export const DEFAULT_WINDOW_S = 0.005;
export const DEFAULT_SAMPLE_RATE = 48000;

/** True when an ffmpeg binary is on PATH (measurement is otherwise skipped). */
export function ffmpegAvailable() {
  try {
    const result = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return result.error === undefined && result.status === 0;
  } catch {
    return false;
  }
}

/**
 * Decodes `path` to mono float32 PCM at `sampleRate`. Returns a Float32Array.
 * Throws when the file cannot be decoded.
 */
export function decodePcm(path, { sampleRate = DEFAULT_SAMPLE_RATE, maxSeconds = null } = {}) {
  const args = ['-v', 'error', '-i', path];
  if (maxSeconds != null && maxSeconds > 0) args.push('-t', String(maxSeconds));
  args.push('-f', 'f32le', '-ac', '1', '-ar', String(sampleRate), '-');
  const stdout = execFileSync('ffmpeg', args, { maxBuffer: 512 * 1024 * 1024 });
  const buffer = new Float32Array(new Uint8Array(stdout).buffer, stdout.byteOffset,
    Math.floor(stdout.byteLength / 4));
  return buffer;
}

/**
 * Returns the leading-silence onset in **seconds** for a decoded PCM buffer.
 * The onset is the first `windowS` window whose RMS exceeds `thresholdDb`.
 * `null` means the whole file is quieter than the threshold.
 */
export function onsetFromPcm(pcm, {
  thresholdDb = DEFAULT_THRESHOLD_DB,
  windowS = DEFAULT_WINDOW_S,
  sampleRate = DEFAULT_SAMPLE_RATE
} = {}) {
  const threshold = 10 ** (thresholdDb / 20);
  const window = Math.max(1, Math.round(windowS * sampleRate));
  if (pcm.length < window) return null;
  let sum = 0;
  for (let index = 0; index < window; index++) sum += pcm[index] * pcm[index];
  const samples = pcm.length - window;
  for (let index = 0; index <= samples; index++) {
    if (index > 0) {
      sum -= pcm[index - 1] * pcm[index - 1];
      sum += pcm[index + window - 1] * pcm[index + window - 1];
    }
    const rms = Math.sqrt(sum / window);
    if (rms > threshold) return index / sampleRate;
  }
  return null;
}

/**
 * Leading-silence onset in seconds for a file on disk, or `null` when the
 * file is silent or could not be decoded. Throws only on a hard failure to
 * run ffmpeg; a decode error yields `null`.
 */
export function measureOnset(path, options = {}) {
  if (!existsSync(path)) return null;
  try {
    return onsetFromPcm(decodePcm(path, options), options);
  } catch {
    return null;
  }
}

/**
 * Async, parallel-friendly version of `measureOnset`. The shared onset math is
 * cheap; the cost is spawning ffmpeg, so the regression test fans the checks
 * out over a small worker pool.
 */
export async function measureOnsetAsync(path, options = {}) {
  if (!existsSync(path)) return null;
  const args = ['-v', 'error', '-i', path];
  if (options.maxSeconds != null && options.maxSeconds > 0) args.push('-t', String(options.maxSeconds));
  args.push('-f', 'f32le', '-ac', '1', '-ar', String(options.sampleRate ?? DEFAULT_SAMPLE_RATE), '-');
  try {
    const { stdout } = await execFileAsync('ffmpeg', args, { maxBuffer: 512 * 1024 * 1024 });
    const pcm = new Float32Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.byteLength / 4));
    return onsetFromPcm(pcm, options);
  } catch {
    return null;
  }
}

/** Runs `measureOnsetAsync` over `paths` with bounded concurrency. */
export async function measureOnsets(paths, options = {}, concurrency = 8) {
  const results = new Array(paths.length);
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const index = next++;
      results[index] = { path: paths[index], onsetS: await measureOnsetAsync(paths[index], options) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, worker));
  return results;
}

/**
 * Loudness/duration metadata for a file, matching the fields in
 * `content/shared/audio-design.json` (`durationS`, `rmsDb`, `peakDb`, `lufs`).
 * Returns `{ durationS, rmsDb, peakDb, lufs }` with `lufs` possibly `null`
 * when the encoder's EBU R128 filter is unavailable.
 */
export function measureLoudness(path) {
  // `astats` and `ebur128` write their reports to stderr at info level, so the
  // process must run with `-v info` (not `-v error`). `astats` matches the
  // precision the production pipeline recorded in the catalogue.
  const volume = spawnSync('ffmpeg', [
    '-hide_banner', '-nostats', '-v', 'info', '-i', path,
    '-af', 'astats=metadata=1:reset=0', '-f', 'null', '-'
  ], { maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' });
  const volumeReport = volume.stderr ?? '';
  const rmsMatches = [...volumeReport.matchAll(/RMS level dB:\s*(-?[\d.]+)/g)];
  const peakMatches = [...volumeReport.matchAll(/Peak level dB:\s*(-?[\d.]+)/g)];
  const mean = rmsMatches.length ? Number(rmsMatches[rmsMatches.length - 1][1]) : NaN;
  const max = peakMatches.length ? Number(peakMatches[peakMatches.length - 1][1]) : NaN;
  const duration = Number(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of',
    'default=noprint_wrappers=1:nokey=1', path
  ], { maxBuffer: 1024 * 1024 }).toString().trim() ?? NaN);
  let lufs = null;
  const ebur = spawnSync('ffmpeg', [
    '-hide_banner', '-nostats', '-v', 'info', '-i', path,
    '-af', 'ebur128', '-f', 'null', '-'
  ], { maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' });
  if (ebur.status === 0) {
    const matches = [...(ebur.stderr ?? '').matchAll(/I:\s*(-?[\d.]+)\s*LUFS/g)];
    if (matches.length) lufs = Number(matches[matches.length - 1][1]);
  }
  return {
    durationS: Number.isFinite(duration) ? Number(duration.toFixed(3)) : NaN,
    rmsDb: Number.isFinite(mean) ? Number(mean.toFixed(6)) : NaN,
    peakDb: Number.isFinite(max) ? Number(max.toFixed(6)) : NaN,
    lufs: lufs == null ? null : Number(lufs.toFixed(1))
  };
}
