import { createRequire } from 'node:module';
import type { ProcessLimits, ProcessResult } from './run-process';
import { runProcess } from './run-process';

/**
 * The ffmpeg binary of the worker (HITL decision 2026-10-18). The production image installs ffmpeg with the
 * package manager of the image. Local runs and the tests use the dev dependency `ffmpeg-static`.
 * Order: `FFMPEG_PATH`, else `ffmpeg-static` outside production, else `ffmpeg` on the PATH.
 * An explicit `FFMPEG_PATH` that does not work is an error: the resolver does not try a different binary.
 */
export type FfmpegSource = 'FFMPEG_PATH' | 'ffmpeg-static' | 'PATH';

export interface FfmpegCandidate {
  path: string;
  source: FfmpegSource;
}

export interface ResolveFfmpegInput {
  ffmpegPath?: string | undefined;
  isProduction: boolean;
  /** The path of `ffmpeg-static`, or null when the package is not installed (production image). */
  loadStatic: () => string | null;
}

export function ffmpegCandidates(input: ResolveFfmpegInput): FfmpegCandidate[] {
  if (input.ffmpegPath) return [{ path: input.ffmpegPath, source: 'FFMPEG_PATH' }];
  const candidates: FfmpegCandidate[] = [];
  if (!input.isProduction) {
    const staticPath = input.loadStatic();
    if (staticPath) candidates.push({ path: staticPath, source: 'ffmpeg-static' });
  }
  candidates.push({ path: 'ffmpeg', source: 'PATH' });
  return candidates;
}

/** The path that the dev dependency `ffmpeg-static` gives, or null when the package is not installed. */
export function loadFfmpegStatic(): string | null {
  const load = createRequire(__filename);
  let resolved: string;
  try {
    resolved = load.resolve('ffmpeg-static');
  } catch (error) {
    // The production image installs only the runtime dependencies: the package is missing by design.
    if ((error as NodeJS.ErrnoException).code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
  const value = load(resolved) as unknown;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export interface FfmpegBinary extends FfmpegCandidate {
  /** The first line of `ffmpeg -version`. */
  version: string;
}

/** The binary cannot convert the media: it is missing, or it has no H.264 encoder or no HEVC decoder. */
export class FfmpegUnavailableError extends Error {
  override readonly name = 'FfmpegUnavailableError';
  constructor(readonly tried: { source: FfmpegSource; problem: string }[]) {
    super(
      `No working ffmpeg binary. Tried: ${tried.map((t) => `${t.source} (${t.problem})`).join('; ')}. ` +
        'Set FFMPEG_PATH, or install ffmpeg with libx264.',
    );
  }
}

export type RunBinary = (
  binary: string,
  args: readonly string[],
  limits: ProcessLimits,
) => Promise<ProcessResult>;

const CHECK_LIMITS: ProcessLimits = { timeoutMs: 15_000, memoryLimitMb: 0 };
/** iPhone video (HEVC), Android video (H.264), and animated GIF. */
const REQUIRED_DECODERS = ['hevc', 'h264', 'gif'] as const;

/** The problem of a candidate, or null when it can convert the media (H.264 encoder, HEVC and GIF decoders). */
export async function checkFfmpeg(
  path: string,
  run: RunBinary = runProcess,
): Promise<{ version: string } | { problem: string }> {
  let version: ProcessResult;
  try {
    version = await run(path, ['-hide_banner', '-version'], CHECK_LIMITS);
  } catch (error) {
    return { problem: (error as NodeJS.ErrnoException).code ?? 'cannot start' };
  }
  const firstLine = version.stdout.split('\n')[0]?.trim() ?? '';
  if (version.code !== 0 || !firstLine.startsWith('ffmpeg version'))
    return { problem: `not ffmpeg (exit code ${String(version.code)})` };
  const encoders = await run(path, ['-hide_banner', '-encoders'], CHECK_LIMITS);
  if (!/\blibx264\b/.test(encoders.stdout)) return { problem: 'no libx264 encoder' };
  const decoders = await run(path, ['-hide_banner', '-decoders'], CHECK_LIMITS);
  const missing = REQUIRED_DECODERS.filter(
    (name) => !new RegExp(`\\s${name}\\s`).test(decoders.stdout),
  );
  if (missing.length > 0) return { problem: `no ${missing.join(', ')} decoder` };
  return { version: firstLine };
}

/** Tries the candidates in order and returns the first binary that works. Throws when none works. */
export async function resolveFfmpeg(
  input: ResolveFfmpegInput,
  check: (path: string) => Promise<{ version: string } | { problem: string }> = (path) =>
    checkFfmpeg(path),
): Promise<FfmpegBinary> {
  const tried: { source: FfmpegSource; problem: string }[] = [];
  for (const candidate of ffmpegCandidates(input)) {
    const result = await check(candidate.path);
    if ('version' in result) return { ...candidate, version: result.version };
    tried.push({ source: candidate.source, problem: result.problem });
  }
  throw new FfmpegUnavailableError(tried);
}
