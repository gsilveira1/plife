import { spawn } from 'node:child_process';

/** Section 15.7: each child process of the worker has a time-out and a memory limit. */
export interface ProcessLimits {
  timeoutMs: number;
  /** Virtual memory limit in MiB (`ulimit -v`). 0 = no limit. */
  memoryLimitMb: number;
}

export interface ProcessResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  /** The last part of stdout (for example the codec list of `ffmpeg -encoders`). */
  stdout: string;
  /** The last part of stderr (ffmpeg writes its report there). */
  stderr: string;
  timedOut: boolean;
}

/** The worker keeps only the end of each stream: a full ffmpeg log can be large. */
export const OUTPUT_LIMIT_BYTES = 256 * 1024;

export interface SpawnCommand {
  file: string;
  args: string[];
}

/**
 * The command that applies the memory limit. On Linux and macOS a POSIX shell sets `ulimit -v` and then
 * replaces itself with the binary (`exec`). The binary and its arguments go as positional parameters, never
 * inside the shell text, so no argument can inject a command.
 */
export function withMemoryLimit(
  binary: string,
  args: readonly string[],
  memoryLimitMb: number,
  platform: NodeJS.Platform = process.platform,
): SpawnCommand {
  if (memoryLimitMb <= 0 || platform === 'win32') return { file: binary, args: [...args] };
  const kib = Math.floor(memoryLimitMb * 1024);
  return { file: '/bin/sh', args: ['-c', `ulimit -v ${kib} && exec "$0" "$@"`, binary, ...args] };
}

/** The names of the variables that a child process gets (R-S2). All the other variables stay in the worker. */
export const CHILD_ENV_NAMES = ['PATH', 'LANG', 'LC_ALL'] as const;

const DEFAULT_PATH = '/usr/local/bin:/usr/bin:/bin';

/**
 * The minimal environment of a child process (R-S2). ffmpeg decodes untrusted files, so it must not get
 * the secrets of the worker (database URLs, storage keys, the master key, the JWT key). The child gets only
 * `PATH` (the shell and the `PATH` source of the binary need it) and the C locale (stable messages for the
 * parsers of the probe output).
 */
export function childEnv(parent: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { PATH: parent['PATH'] || DEFAULT_PATH, LANG: 'C', LC_ALL: 'C' };
}

/**
 * Runs a binary with no shell for the arguments, no stdin, and the limits. A process that runs longer than
 * the time-out gets SIGKILL. The process gets only the minimal environment of `childEnv`. The promise rejects only when the process cannot start (for example ENOENT).
 */
export function runProcess(
  binary: string,
  args: readonly string[],
  limits: ProcessLimits,
): Promise<ProcessResult> {
  const command = withMemoryLimit(binary, args, limits.memoryLimitMb);
  return new Promise<ProcessResult>((resolve, reject) => {
    const child = spawn(command.file, command.args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv(),
      windowsHide: true,
    });
    const output = { stdout: '', stderr: '' };
    let timedOut = false;
    for (const name of ['stdout', 'stderr'] as const) {
      child[name].setEncoding('utf8');
      child[name].on('data', (chunk: string) => {
        output[name] += chunk;
        if (output[name].length > OUTPUT_LIMIT_BYTES * 2)
          output[name] = output[name].slice(-OUTPUT_LIMIT_BYTES);
      });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, limits.timeoutMs);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({
        code,
        signal,
        stdout: output.stdout.slice(-OUTPUT_LIMIT_BYTES),
        stderr: output.stderr.slice(-OUTPUT_LIMIT_BYTES),
        timedOut,
      });
    });
  });
}
