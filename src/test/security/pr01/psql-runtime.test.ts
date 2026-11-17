import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { preparePsql, diagnostic, RunnerFailure, localRuntime, type Runtime, type Progress } from './psql-runtime';
import { executeAttempts, main, suites, type IntegrationConfig } from './integration-runner';

// Every process is mocked, including accidental uses of the default adapter.
vi.mock('node:child_process', () => {
  const execute = vi.fn(() => { throw new Error('Real process forbidden in unit tests'); });
  return { execFileSync: execute, default: { execFileSync: execute } };
});
const exe = String.raw`C:\Program Files\PostgreSQL\17\bin\psql.exe`;
const root = String.raw`C:\Windows`;
function runtime(platform: 'win32' | 'linux' = 'win32'): Runtime {
  return {
    platform, environment: { SystemRoot: root, PATH: 'UNTRUSTED_PATH', PGOPTIONS: 'UNTRUSTED_OPTIONS', NODE_OPTIONS: 'UNTRUSTED_NODE' },
    realpath: vi.fn(path => path), isFile: vi.fn(() => true), isDirectory: vi.fn(() => true),
    execute: vi.fn(() => 'psql (PostgreSQL) 17.12\r\n'),
  };
}
const progress = (): Progress => ({phase:'OFFLINE_PREFLIGHT',actor:null,suite:null,attempt:0,validated:0});
const config: IntegrationConfig = {
  psqlPath: exe, host: `db.${'s'.repeat(20)}.supabase.co`, port:'5432', database:'postgres', username:'postgres',
  password:'SYNTHETIC_PASSWORD_SENTINEL', rootCertificate:'/synthetic/ca.pem',
};
const artifacts = {
  acl: readFileSync('supabase/staging/pr01/actor-assertions.sql','utf8'),
  rls: readFileSync('supabase/staging/pr01/rls-assertions.sql','utf8'),
};
function expectedFailure(fn: () => unknown, stage: string, category: string) {
  try { fn(); } catch (error) {
    expect(error).toBeInstanceOf(RunnerFailure);
    expect(error).toMatchObject({stage,category});
    return;
  }
  throw new Error('Expected fail-closed result');
}
afterEach(() => { vi.restoreAllMocks(); process.exitCode = 0; });

describe('trusted local executable preflight (mocked processes only)', () => {
  it('launches the absolute Windows executable without a shell and validates major 17', () => {
    const rt=runtime(); const prepared=preparePsql(exe,rt);
    expect(prepared.executable).toBe(exe);
    expect(rt.execute).toHaveBeenCalledExactlyOnceWith(exe,['--version'],expect.objectContaining({shell:false,timeout:5000,windowsHide:true}));
    expect(prepared.environment).toEqual({SystemRoot:root,WINDIR:root,PATH:exe.slice(0,exe.lastIndexOf('\\'))+';'+root+'\\System32'});
    expect(prepared.environment).not.toHaveProperty('PGOPTIONS');
    expect(prepared.environment).not.toHaveProperty('NODE_OPTIONS');
    expect(prepared.environment).not.toHaveProperty('PGPASSWORD');
  });
  it.each(['/usr/bin/psql','/usr/lib/postgresql/17/bin/psql'])('supports approved Linux path %s without ambient PATH', file => {
    const rt=runtime('linux'); expect(preparePsql(file,rt).environment).toEqual({PATH:'/usr/bin:/bin'});
  });
  it('allows the packaged Linux wrapper but rejects symlinks to untrusted paths', () => {
    const rt=runtime('linux'); rt.realpath=vi.fn(()=>'/usr/share/postgresql-common/pg_wrapper');
    expect(preparePsql('/usr/bin/psql',rt).executable).toBe('/usr/bin/psql');
    rt.realpath=vi.fn(()=>'/tmp/psql');
    expectedFailure(()=>preparePsql('/usr/bin/psql',rt),'CONFIG_VALIDATION','INVALID_EXECUTABLE');
  });
  it('rejects missing executable before spawning any process', () => {
    const rt=runtime(); rt.isFile=vi.fn(()=>{throw Object.assign(new Error('sensitive path'),{code:'ENOENT'});});
    expectedFailure(()=>preparePsql(exe,rt),'EXECUTABLE_NOT_FOUND','NOT_FOUND');
    expect(rt.execute).not.toHaveBeenCalled();
  });
  it('rejects directories, non-files and redirected realpaths', () => {
    const rt=runtime(); rt.isFile=vi.fn(()=>false);
    expectedFailure(()=>preparePsql(exe,rt),'CONFIG_VALIDATION','INVALID_EXECUTABLE');
    rt.isFile=vi.fn(()=>true); rt.realpath=vi.fn(()=>String.raw`C:\Users\Public\psql.exe`);
    expectedFailure(()=>preparePsql(exe,rt),'CONFIG_VALIDATION','INVALID_EXECUTABLE');
    expect(rt.execute).not.toHaveBeenCalled();
  });
  it.each(['psql','psql.exe','C:psql.exe',String.raw`C:\Users\Public\psql.exe`,String.raw`\\server\share\psql.exe`,
    '"'+exe+'"',exe+' --host=evil.invalid',exe+':stream',String.raw`C:\Program Files\PostgreSQL\17\bin\..\bin\psql.exe`])('rejects unapproved executable spelling %#', file => {
    const rt=runtime(); expectedFailure(()=>preparePsql(file,rt),'CONFIG_VALIDATION','INVALID_EXECUTABLE');
    expect(rt.execute).not.toHaveBeenCalled();
  });
  it.each(['psql (PostgreSQL) 16.12','psql (PostgreSQL) 18.1','psql (PostgreSQL) 170.12','garbage','psql (PostgreSQL) 17.12\nextra'])('rejects wrong or malformed version %#', output => {
    const rt=runtime(); rt.execute=vi.fn(()=>output);
    expectedFailure(()=>preparePsql(exe,rt),'CONFIG_VALIDATION','VERSION_MISMATCH');
    expect(rt.execute).toHaveBeenCalledTimes(1);
  });
  it.each([undefined,'',String.raw`C:\Untrusted`,String.raw`\\host\Windows`])('requires a valid Windows SystemRoot %#', value => {
    const rt=runtime(); rt.environment['SystemRoot']=value;
    expectedFailure(()=>preparePsql(exe,rt),'CONFIG_VALIDATION','WINDOWS_ENV_MISSING');
    expect(rt.execute).not.toHaveBeenCalled();
  });
  it('rejects missing or redirected Windows directory', () => {
    for (const redirect of [false,true]) {
      const rt=runtime(); rt.isDirectory=vi.fn(()=>redirect);
      rt.realpath=vi.fn(path=>path===root?String.raw`D:\Windows`:path);
      expectedFailure(()=>preparePsql(exe,rt),'CONFIG_VALIDATION','WINDOWS_ENV_MISSING');
      expect(rt.execute).not.toHaveBeenCalled();
    }
  });
  it.each(['win32','linux'] as const)('offline CLI on mocked %s performs only --version, emits no raw output and never executes SQL', platform => {
    const originalPlatform = localRuntime.platform;
    const originalEnvironment = localRuntime.environment;
    // main() uses the default adapter: mock its platform AND all platform-specific
    // filesystem/environment inputs, independently of the Vitest host OS.
    Object.defineProperty(localRuntime,'platform',{value:platform});
    Object.defineProperty(localRuntime,'environment',{value:{SystemRoot:root}});
    try {
      vi.spyOn(localRuntime,'isFile').mockReturnValue(true);
      vi.spyOn(localRuntime,'isDirectory').mockReturnValue(true);
      vi.spyOn(localRuntime,'realpath').mockImplementation(file=>file);
      const execute=vi.spyOn(localRuntime,'execute').mockReturnValue('psql (PostgreSQL) 17.12\n');
      const log=vi.spyOn(console,'log').mockImplementation(()=>{});
      const error=vi.spyOn(console,'error').mockImplementation(()=>{});
      const file=platform==='win32'?exe:'/usr/lib/postgresql/17/bin/psql';
      main(['--preflight-executable',file]);
      expect(execute).toHaveBeenCalledExactlyOnceWith(file,['--version'],expect.objectContaining({
        shell:false, timeout:5000, env:platform==='win32'
          ? {SystemRoot:root,WINDIR:root,PATH:exe.slice(0,exe.lastIndexOf('\\'))+';'+root+'\\System32'}
          : {PATH:'/usr/bin:/bin'},
      }));
      const options=execute.mock.calls[0]?.[2];
      expect(options).not.toHaveProperty('input');
      expect(options?.env).not.toHaveProperty('PGPASSWORD');
      expect(options?.env).not.toHaveProperty('PGHOST');
      expect(log).toHaveBeenCalledExactlyOnceWith('PASS: trusted PostgreSQL 17 executable validated OFFLINE; no connection made.');
      expect(error).not.toHaveBeenCalled();
      expect(execFileSync).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(localRuntime,'platform',{value:originalPlatform});
      Object.defineProperty(localRuntime,'environment',{value:originalEnvironment});
    }
  });
  it.each(['win32','linux'] as const)('offline CLI on mocked %s rejects the other platform path before filesystem or process access', platform => {
    const originalPlatform=localRuntime.platform;
    Object.defineProperty(localRuntime,'platform',{value:platform});
    try {
      const isFile=vi.spyOn(localRuntime,'isFile');
      const realpath=vi.spyOn(localRuntime,'realpath');
      const execute=vi.spyOn(localRuntime,'execute');
      const log=vi.spyOn(console,'log').mockImplementation(()=>{});
      const error=vi.spyOn(console,'error').mockImplementation(()=>{});
      main(['--preflight-executable',platform==='win32'?'/usr/lib/postgresql/17/bin/psql':exe]);
      expect(execute).not.toHaveBeenCalled();
      expect(isFile).not.toHaveBeenCalled();
      expect(realpath).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('"category":"INVALID_EXECUTABLE"'));
      expect(process.exitCode).toBe(1);
    } finally {
      Object.defineProperty(localRuntime,'platform',{value:originalPlatform});
    }
  });
});

function completion(input: string): string {
  const actor=/SET LOCAL cbt\.pr01\.actor = '([^']+)';/.exec(input)?.[1];
  const run=/SET LOCAL cbt\.pr01\.run_id = '([^']+)';/.exec(input)?.[1];
  const claimsText=/SET LOCAL request\.jwt\.claims = '([^']+)';/.exec(input)?.[1];
  if (!actor || !run || !claimsText) throw new Error('Missing mock batch context');
  const claims=JSON.parse(claimsText);
  const suite=input.includes('DO $rls$')?'rls':'acl';
  return JSON.stringify({suite:suites[suite].id,actor,role:claims.role,sub:claims.sub??null,run_id:run,assertions:suites[suite].count,status:'passed'});
}
describe('fail-closed orchestration and sanitized diagnostics', () => {
  describe.each(['win32','linux'] as const)('fixed process diagnostics on mocked %s', platform => {
    it.each([
      [{code:'ENOENT',status:3},'PROCESS_SPAWN','SPAWN_FAILED'],
      [{code:'EACCES',status:2},'PROCESS_SPAWN','SPAWN_FAILED'],
      [{code:'EPERM',status:1},'PROCESS_SPAWN','SPAWN_FAILED'],
      [{code:'ENOEXEC',status:3},'PROCESS_SPAWN','SPAWN_FAILED'],
      [{code:'ETIMEDOUT',status:3},'PROCESS_TIMEOUT','TIMED_OUT'],
      [{code:'ENOBUFS',status:3},'PROCESS_SPAWN','OUTPUT_LIMIT'],
      [{code:'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',status:2},'PROCESS_SPAWN','OUTPUT_LIMIT'],
      [{status:1},'CONNECTION_OR_SQL_FAILURE','PSQL_CLIENT_FAILURE'],
      [{status:2},'CONNECTION_OR_SQL_FAILURE','PSQL_CONNECTION_FAILURE'],
      [{status:3},'CONNECTION_OR_SQL_FAILURE','PSQL_SCRIPT_FAILURE'],
      [{status:0},'CONNECTION_OR_SQL_FAILURE','PSQL_EXIT_OTHER'],
      [{status:9},'CONNECTION_OR_SQL_FAILURE','PSQL_EXIT_OTHER'],
      [{status:-1073741515},'CONNECTION_OR_SQL_FAILURE','PSQL_EXIT_OTHER'],
      [{status:NaN},'CONNECTION_OR_SQL_FAILURE','PSQL_EXIT_OTHER'],
      [{status:Infinity},'CONNECTION_OR_SQL_FAILURE','PSQL_EXIT_OTHER'],
      [{status:'2',code:'SYNTHETIC_SECRET_CODE'},'PROCESS_SPAWN','SPAWN_FAILED'],
      [{status:null},'PROCESS_SPAWN','SPAWN_FAILED'],
    ])('classifies failure %# with redaction and no retry', (fields,stage,category) => {
      const rt=runtime(platform);
      const prepared=preparePsql(platform==='win32'?exe:'/usr/lib/postgresql/17/bin/psql',rt);
      const state=progress();
      const error=Object.assign(new Error('SYNTHETIC_SECRET_MESSAGE'),fields,{
        stdout:'SYNTHETIC_SECRET_STDOUT',stderr:'SYNTHETIC_SECRET_STDERR',
        env:{PGPASSWORD:config.password},connection:'postgresql://SYNTHETIC_SECRET_URI',
      });
      rt.execute=vi.fn(()=>{throw error;});
      let failure: unknown;
      try { executeAttempts(config,artifacts,prepared,state,rt); } catch (caught) { failure=caught; }
      expect(failure).toBeInstanceOf(RunnerFailure);
      expect(failure).toMatchObject({stage,category});
      expect(rt.execute).toHaveBeenCalledTimes(1);
      expect(state).toEqual({phase:'INTEGRATION',actor:'anon',suite:'acl',attempt:1,validated:0});
      const output=diagnostic(failure,state);
      expect(output).not.toMatch(/SYNTHETIC|postgresql:\/\/|PGPASSWORD|stdout|stderr/);
      // Exact keys guarantee raw numeric status and exception fields are absent.
      expect(JSON.parse(output.slice('PR01 FAILED/BLOCKED '.length))).toEqual({
        stage,category,phase:'INTEGRATION',actor:'anon',suite:'acl',attempt:1,validated:0,
      });
      expect(execFileSync).not.toHaveBeenCalled();
    });
  });
  it('fails the version subprocess before any attempt and never uses real processes', () => {
    const rt=runtime(); rt.execute=vi.fn(()=>{throw {code:'ENOENT'};});
    expectedFailure(()=>preparePsql(exe,rt),'PROCESS_SPAWN','SPAWN_FAILED');
    expect(rt.execute).toHaveBeenCalledTimes(1);
    expect(execFileSync).not.toHaveBeenCalled();
  });
  it('rejects malformed receipt immediately, despite zero process exit', () => {
    const rt=runtime(); const prepared=preparePsql(exe,rt); const state=progress();
    rt.execute=vi.fn(()=>'{"status":"passed"}');
    expectedFailure(()=>executeAttempts(config,artifacts,prepared,state,rt),'RECEIPT_VALIDATION','INVALID_RECEIPT');
    expect(rt.execute).toHaveBeenCalledTimes(1); expect(state.validated).toBe(0);
  });
  it('retains validated count and stops at a later failure, without retrying', () => {
    const rt=runtime(); const prepared=preparePsql(exe,rt); const state=progress();
    rt.execute=vi.fn((_file,_args,options)=>{
      if (state.attempt===3) throw {status:3};
      return completion(String(options.input));
    });
    expectedFailure(()=>executeAttempts(config,artifacts,prepared,state,rt),'CONNECTION_OR_SQL_FAILURE','PSQL_SCRIPT_FAILURE');
    expect(rt.execute).toHaveBeenCalledTimes(3);
    expect(state).toEqual({phase:'INTEGRATION',actor:'customer-a',suite:'acl',attempt:3,validated:2});
  });
  it('all 12 mocked attempts retain TLS, roles and rollback and ignore ambient env', () => {
    const rt=runtime(); const prepared=preparePsql(exe,rt); const state=progress();
    rt.execute=vi.fn((file,args,options)=>{
      expect(file).toBe(exe); expect(args).toContain('--set=ON_ERROR_STOP=1');
      expect(options).toMatchObject({shell:false,timeout:30000,env:{PGSSLMODE:'verify-full',PGSSLROOTCERT:config.rootCertificate,PGPASSWORD:config.password}});
      expect(options.env).not.toHaveProperty('PGOPTIONS'); expect(options.env).not.toHaveProperty('PGHOSTADDR');
      const input=String(options.input);
      expect(input.startsWith('BEGIN;\n')).toBe(true); expect(input.endsWith('ROLLBACK;\n')).toBe(true);
      expect(input).toContain('SET LOCAL ROLE '); expect(input).not.toContain('COMMIT;');
      return completion(input);
    });
    expect(()=>executeAttempts(config,artifacts,prepared,state,rt)).not.toThrow();
    expect(rt.execute).toHaveBeenCalledTimes(12); expect(state.validated).toBe(12);
  });
  it('allowlists every diagnostic field, including hostile exception/context properties', () => {
    const state: Progress={phase:'INTEGRATION',actor:'SYNTHETIC_SECRET',suite:'SYNTHETIC_SECRET',attempt:999,validated:-1};
    const failure=new RunnerFailure('RUN_COMPLETION','INCOMPLETE_RUN');
    Object.assign(failure,{message:'SYNTHETIC_SECRET',stdout:config.password,stderr:'postgresql://secret.invalid'});
    const output=diagnostic(failure,state);
    expect(output).not.toMatch(/SYNTHETIC_SECRET|postgresql|secret.invalid/);
    expect(JSON.parse(output.slice('PR01 FAILED/BLOCKED '.length))).toEqual({stage:'RUN_COMPLETION',category:'INCOMPLETE_RUN',phase:'INTEGRATION',actor:null,suite:null,attempt:0,validated:0});
  });
  it('CLI config failures are generic, return nonzero, and spawn nothing', () => {
    const error=vi.spyOn(console,'error').mockImplementation(()=>{});
    main([]);
    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"stage":"CONFIG_VALIDATION"'));
    expect(execFileSync).not.toHaveBeenCalled();
  });
});
