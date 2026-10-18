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

/**
 * Runs a binary with no shell for the arguments, no stdin, and the limits. A process that runs longer than
 * the time-out gets SIGKILL. The promise rejects only when the process cannot start (for example ENOENT).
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
