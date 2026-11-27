/** Local executable preflight and fixed, credential-free process diagnostics. */
import { realpathSync, statSync } from 'node:fs';
import { win32, posix } from 'node:path';
import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';

export const stages = ['CONFIG_VALIDATION', 'EXECUTABLE_NOT_FOUND', 'PROCESS_SPAWN', 'PROCESS_TIMEOUT',
  'CONNECTION_OR_SQL_FAILURE', 'RECEIPT_VALIDATION', 'RUN_COMPLETION'] as const;
export type Stage = typeof stages[number];
const categories = ['REJECTED', 'NOT_FOUND', 'INVALID_EXECUTABLE', 'VERSION_MISMATCH',
  'WINDOWS_ENV_MISSING', 'SPAWN_FAILED', 'TIMED_OUT', 'OUTPUT_LIMIT', 'PSQL_CLIENT_FAILURE',
  'PSQL_CONNECTION_FAILURE', 'PSQL_SCRIPT_FAILURE', 'PSQL_EXIT_OTHER', 'INVALID_RECEIPT', 'INCOMPLETE_RUN'] as const;
export type Category = typeof categories[number];
export class RunnerFailure extends Error {
  constructor(readonly stage: Stage, readonly category: Category) { super('PR01 operation blocked.'); }
}
export interface Progress {
  phase: 'OFFLINE_PREFLIGHT' | 'INTEGRATION';
  actor: string | null;
  suite: string | null;
  attempt: number;
  validated: number;
}
const actorNames = ['anon', 'customer-a', 'customer-b', 'store-owner-attempt', 'store-staff-attempt', 'self-promoted-admin-attempt'];
export function diagnostic(error: unknown, progress: Progress): string {
  // Never serialize an exception, its properties, command args, output or env.
  const known = error instanceof RunnerFailure;
  const stage = known && stages.includes(error.stage) ? error.stage : 'CONFIG_VALIDATION';
  const category = known && categories.includes(error.category) ? error.category : 'REJECTED';
  const bounded = (n: number) => Number.isInteger(n) && n >= 0 && n <= 12 ? n : 0;
  return 'PR01 FAILED/BLOCKED ' + JSON.stringify({
    stage, category, phase: progress.phase === 'INTEGRATION' ? 'INTEGRATION' : 'OFFLINE_PREFLIGHT',
    actor: progress.actor && actorNames.includes(progress.actor) ? progress.actor : null,
    suite: progress.suite === 'acl' || progress.suite === 'rls' ? progress.suite : null,
    attempt: bounded(progress.attempt), validated: bounded(progress.validated),
  });
}
export interface Runtime {
  readonly platform: NodeJS.Platform;
  readonly environment: NodeJS.ProcessEnv;
  realpath(file: string): string;
  isFile(file: string): boolean;
  isDirectory(file: string): boolean;
  execute(file: string, args: readonly string[], options: ExecFileSyncOptionsWithStringEncoding): string;
}
export const localRuntime: Runtime = {
  platform: process.platform, environment: process.env,
  realpath: file => realpathSync(file),
  isFile: file => statSync(file).isFile(),
  isDirectory: file => statSync(file).isDirectory(),
  execute: (file, args, options) => execFileSync(file, args, options),
};
export interface PreparedPsql { readonly executable: string; readonly environment: Readonly<Record<string, string>> }
const windowsExecutable = String.raw`C:\Program Files\PostgreSQL\17\bin\psql.exe`;
const linuxExecutables = ['/usr/bin/psql', '/usr/lib/postgresql/17/bin/psql'];
const linuxResolved = [...linuxExecutables, '/usr/share/postgresql-common/pg_wrapper'];
function invalidExecutable(): never { throw new RunnerFailure('CONFIG_VALIDATION', 'INVALID_EXECUTABLE'); }

export function callPsql(prepared: PreparedPsql, args: readonly string[], runtime: Runtime,
    input?: string, connectionEnv: Readonly<Record<string, string>> = {}): string {
  try {
    return runtime.execute(prepared.executable, args, {
      encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true,
      timeout: input === undefined ? 5000 : 30000, maxBuffer: 1024 * 1024,
      cwd: runtime.platform === 'win32' ? win32.dirname(prepared.executable) : posix.dirname(prepared.executable),
      env: { ...prepared.environment, ...connectionEnv }, ...(input === undefined ? {} : { input }),
    });
  } catch (error) {
    // Read only fixed classification fields; discard message/stdout/stderr/args/env.
    const fields = error && typeof error === 'object' ? error as { code?: unknown; status?: unknown } : {};
    if (fields.code === 'ETIMEDOUT') throw new RunnerFailure('PROCESS_TIMEOUT', 'TIMED_OUT');
    if (fields.code === 'ENOBUFS' || fields.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw new RunnerFailure('PROCESS_SPAWN', 'OUTPUT_LIMIT');
    }
    if (fields.code === 'ENOENT' || fields.code === 'EACCES' || fields.code === 'EPERM' || fields.code === 'ENOEXEC') {
      throw new RunnerFailure('PROCESS_SPAWN', 'SPAWN_FAILED');
    }
    if (typeof fields.status === 'number') {
      const category = fields.status === 1 ? 'PSQL_CLIENT_FAILURE'
        : fields.status === 2 ? 'PSQL_CONNECTION_FAILURE'
        : fields.status === 3 ? 'PSQL_SCRIPT_FAILURE' : 'PSQL_EXIT_OTHER';
      throw new RunnerFailure('CONNECTION_OR_SQL_FAILURE', category);
    }
    throw new RunnerFailure('PROCESS_SPAWN', 'SPAWN_FAILED');
  }
}

export function preparePsql(file: string, runtime: Runtime = localRuntime): PreparedPsql {
  const windows = runtime.platform === 'win32';
  if (runtime.platform !== 'linux' && !windows) return invalidExecutable();
  // Reviewed installation locations only, never relative paths, PATH search, UNC,
  // shell wrappers, env-selected allowlists or executables from writable temp dirs.
  if (windows ? !win32.isAbsolute(file) || file.toLowerCase() !== windowsExecutable.toLowerCase()
      : !posix.isAbsolute(file) || !linuxExecutables.includes(file)) return invalidExecutable();
  let resolved: string;
  try {
    if (!runtime.isFile(file)) return invalidExecutable();
    resolved = runtime.realpath(file);
  } catch (error) {
    if (error instanceof RunnerFailure) throw error;
    throw new RunnerFailure('EXECUTABLE_NOT_FOUND', 'NOT_FOUND');
  }
  if (windows ? resolved.toLowerCase() !== windowsExecutable.toLowerCase() : !linuxResolved.includes(resolved)) {
    return invalidExecutable();
  }
  const environment: Record<string, string> = {};
  if (windows) {
    const root = runtime.environment['SystemRoot'];
    try {
      if (!root || !/^[a-z]:\\Windows$/i.test(root) || !runtime.isDirectory(root)
          || runtime.realpath(root).toLowerCase() !== root.toLowerCase()) {
        throw new Error();
      }
    } catch { throw new RunnerFailure('CONFIG_VALIDATION', 'WINDOWS_ENV_MISSING'); }
    environment['SystemRoot'] = root;
    environment['WINDIR'] = root;
    environment['PATH'] = `${win32.dirname(file)};${win32.join(root, 'System32')}`;
  } else environment['PATH'] = '/usr/bin:/bin';
  const prepared = Object.freeze({ executable: file, environment: Object.freeze(environment) });
  const version = callPsql(prepared, ['--version'], runtime).trim();
  if (!/^psql \(PostgreSQL\) 17\.\d+(?:[ \t][^\r\n]*)?$/.test(version)) {
    throw new RunnerFailure('CONFIG_VALIDATION', 'VERSION_MISMATCH');
  }
  return prepared;
}
