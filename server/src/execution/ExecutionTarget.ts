import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  CodeFile,
  ExecutionTargetPublic,
  ExecutionTargetUpdate,
  TerminalLogEntry,
  WorkspaceTestSummary,
} from '../../../shared/types.js';
import type { TacDatabase } from '../db/database.js';

const execFileAsync = promisify(execFile);
const DB_KEY = 'tac_execution_target_v1';

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function validateSshConfig(cfg: {
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshKeyPath: string;
  remoteBaseDir: string;
}): void {
  if (!cfg.sshHost || !/^[a-zA-Z0-9._:-]+$/.test(cfg.sshHost)) {
    throw new Error('Invalid SSH host. Use a valid hostname or IP address.');
  }
  if (!Number.isInteger(cfg.sshPort) || cfg.sshPort < 1 || cfg.sshPort > 65535) {
    throw new Error('SSH port must be between 1 and 65535.');
  }
  if (!cfg.sshUser || !/^[a-zA-Z0-9._-]+$/.test(cfg.sshUser)) {
    throw new Error('Invalid SSH username.');
  }
  if (cfg.sshKeyPath && /[;&|`$<>]/.test(cfg.sshKeyPath)) {
    throw new Error('Invalid characters in SSH key path.');
  }
  if (
    !cfg.remoteBaseDir ||
    cfg.remoteBaseDir.includes('..') ||
    !/^[a-zA-Z0-9_./~-]+$/.test(cfg.remoteBaseDir)
  ) {
    throw new Error('Invalid remote workspace directory. Avoid ".." or special shell characters.');
  }
}

export function buildSshArgs(cfg: ExecutionTargetPublic): string[] {
  const args = [
    '-p',
    String(cfg.sshPort),
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=8',
    '-o',
    'StrictHostKeyChecking=accept-new',
  ];
  if (cfg.sshKeyPath.trim()) {
    args.push('-i', cfg.sshKeyPath.trim());
  }
  args.push(`${cfg.sshUser}@${cfg.sshHost}`);
  return args;
}

export class ExecutionTargetManager {
  private config: ExecutionTargetPublic;
  private db?: TacDatabase;

  constructor(db?: TacDatabase) {
    this.db = db;
    const saved = db?.getJson<ExecutionTargetPublic>(DB_KEY);
    this.config = saved ?? {
      mode: 'local',
      sshHost: '',
      sshPort: 22,
      sshUser: 'ubuntu',
      sshKeyPath: '~/.ssh/id_ed25519',
      remoteBaseDir: '~/tac-workspaces',
      lastTestStatus: 'ok',
      lastTestMessage: `Local environment active (${os.type()} ${os.arch()}, Node ${process.version})`,
      lastTestedAt: new Date().toISOString(),
      capabilities: {
        os: `${os.type()} ${os.release()}`,
        nodeVersion: process.version,
      },
    };
  }

  getPublicConfig(): ExecutionTargetPublic {
    return structuredClone(this.config);
  }

  updateConfig(patch: ExecutionTargetUpdate): ExecutionTargetPublic {
    const next: ExecutionTargetPublic = {
      ...this.config,
      mode: patch.mode ?? this.config.mode,
      sshHost: patch.sshHost !== undefined ? patch.sshHost.trim() : this.config.sshHost,
      sshPort:
        patch.sshPort !== undefined ? Math.max(1, Math.min(65535, Math.round(patch.sshPort))) : this.config.sshPort,
      sshUser: patch.sshUser !== undefined ? patch.sshUser.trim() : this.config.sshUser,
      sshKeyPath: patch.sshKeyPath !== undefined ? patch.sshKeyPath.trim() : this.config.sshKeyPath,
      remoteBaseDir:
        patch.remoteBaseDir !== undefined
          ? patch.remoteBaseDir.trim().replace(/\/+$/, '') || '~/tac-workspaces'
          : this.config.remoteBaseDir,
    };

    if (next.mode === 'ssh') {
      validateSshConfig(next);
      next.lastTestStatus = 'untested';
      next.lastTestMessage = `Configured SSH target ${next.sshUser}@${next.sshHost}:${next.sshPort}. Click "Test Connection" to verify.`;
    } else {
      next.lastTestStatus = 'ok';
      next.lastTestMessage = `Using current local environment (${os.type()} ${os.arch()}, Node ${process.version}).`;
      next.capabilities = {
        os: `${os.type()} ${os.release()}`,
        nodeVersion: process.version,
      };
    }

    this.config = next;
    this.db?.setJson(DB_KEY, this.config);
    return this.getPublicConfig();
  }

  async testConnection(): Promise<ExecutionTargetPublic> {
    if (this.config.mode === 'local') {
      this.config.lastTestStatus = 'ok';
      this.config.lastTestedAt = new Date().toISOString();
      this.config.capabilities = {
        os: `${os.type()} ${os.release()}`,
        nodeVersion: process.version,
      };
      this.config.lastTestMessage = `Local environment ready — ${this.config.capabilities.os}, Node ${process.version}.`;
      this.db?.setJson(DB_KEY, this.config);
      return this.getPublicConfig();
    }

    try {
      validateSshConfig(this.config);
      const args = [
        ...buildSshArgs(this.config),
        `mkdir -p ${this.config.remoteBaseDir} && uname -sr && node -v`,
      ];
      const { stdout } = await execFileAsync('ssh', args, { timeout: 10_000 });
      const lines = stdout
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const remoteOs = lines[0] || 'Linux';
      const remoteNode = lines[1] || 'unknown';
      this.config.lastTestStatus = 'ok';
      this.config.lastTestedAt = new Date().toISOString();
      this.config.capabilities = { os: remoteOs, nodeVersion: remoteNode };
      this.config.lastTestMessage = `Connected to ${this.config.sshUser}@${this.config.sshHost} (${remoteOs}, Node ${remoteNode}).`;
    } catch (err) {
      const e = err as { stderr?: string; message?: string };
      this.config.lastTestStatus = 'error';
      this.config.lastTestedAt = new Date().toISOString();
      this.config.lastTestMessage =
        (e.stderr || e.message || 'SSH connection failed').trim().slice(0, 220);
    }

    this.db?.setJson(DB_KEY, this.config);
    return this.getPublicConfig();
  }

  async runRemoteVerification(
    projectId: string,
    localProjectDir: string,
    files: CodeFile[],
    agentName = 'Tess'
  ): Promise<{ summary: WorkspaceTestSummary; logs: TerminalLogEntry[] }> {
    validateSshConfig(this.config);
    const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
    const remoteDir = `${this.config.remoteBaseDir}/${safeId}`;
    const logs: TerminalLogEntry[] = [];
    const errors: string[] = [];
    let totalChecks = 0;
    let passedChecks = 0;

    // 1. Sync workspace files to remote Linux/VPS via SSH + SCP
    const syncStart = Date.now();
    try {
      await execFileAsync('ssh', [...buildSshArgs(this.config), `mkdir -p ${remoteDir}`], {
        timeout: 10_000,
      });
      const scpArgs = [
        '-P',
        String(this.config.sshPort),
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=8',
        '-o',
        'StrictHostKeyChecking=accept-new',
        '-r',
      ];
      if (this.config.sshKeyPath.trim()) {
        scpArgs.push('-i', this.config.sshKeyPath.trim());
      }
      scpArgs.push(
        `${localProjectDir}/.`,
        `${this.config.sshUser}@${this.config.sshHost}:${remoteDir}/`
      );
      await execFileAsync('scp', scpArgs, { timeout: 15_000 });

      logs.push({
        id: uid('term'),
        projectId,
        agentName,
        command: `scp -r workspaces/${safeId} ${this.config.sshUser}@${this.config.sshHost}:${remoteDir}`,
        output: `Synced ${files.length} workspace file(s) to remote Linux host.`,
        status: 'info',
        durationMs: Date.now() - syncStart,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const msg =
        (err as { stderr?: string; message?: string })?.stderr?.trim() ||
        (err instanceof Error ? err.message : String(err));
      errors.push(`SSH sync failed: ${msg}`);
      logs.push({
        id: uid('term'),
        projectId,
        agentName,
        command: `ssh-sync ${this.config.sshUser}@${this.config.sshHost}:${remoteDir}`,
        output: `FAIL: ${msg}`,
        status: 'fail',
        durationMs: Date.now() - syncStart,
        timestamp: new Date().toISOString(),
      });
      return {
        summary: {
          passed: false,
          totalChecks: 1,
          passedChecks: 0,
          failedChecks: 1,
          errors,
          ranAt: new Date().toISOString(),
        },
        logs,
      };
    }

    // 2. Run remote `node --test` on test files over SSH
    const testFiles = files.filter(
      (f) => f.path.endsWith('.test.mjs') || f.path.endsWith('.test.js')
    );
    for (const tf of testFiles) {
      totalChecks += 1;
      const t0 = Date.now();
      const cmd = `cd ${remoteDir} && node --test ${shellQuote(tf.path)}`;
      try {
        const { stdout, stderr } = await execFileAsync('ssh', [...buildSshArgs(this.config), cmd], {
          timeout: 15_000,
        });
        const out = [stdout, stderr].filter(Boolean).join('\n').trim();
        if (/^not ok\s/m.test(out) || /# fail [1-9]/m.test(out)) {
          throw Object.assign(new Error('Remote test assertions failed'), { stdout, stderr });
        }
        passedChecks += 1;
        logs.push({
          id: uid('term'),
          projectId,
          agentName,
          command: `[SSH ${this.config.sshHost}] node --test ${tf.path}`,
          output: out.slice(0, 1400) || `PASS: ${tf.path}`,
          status: 'pass',
          durationMs: Date.now() - t0,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        const e = err as { stdout?: string; stderr?: string; message?: string };
        const combined = [e.stdout, e.stderr, e.message].filter(Boolean).join('\n').trim();
        errors.push(`Remote SSH test failure in ${tf.path}: ${combined.slice(0, 600)}`);
        logs.push({
          id: uid('term'),
          projectId,
          agentName,
          command: `[SSH ${this.config.sshHost}] node --test ${tf.path}`,
          output: combined.slice(0, 1400),
          status: 'fail',
          durationMs: Date.now() - t0,
          timestamp: new Date().toISOString(),
        });
      }
    }

    if (totalChecks === 0) {
      totalChecks = 1;
      passedChecks = 1;
    }

    return {
      summary: {
        passed: errors.length === 0,
        totalChecks,
        passedChecks,
        failedChecks: totalChecks - passedChecks,
        errors,
        ranAt: new Date().toISOString(),
      },
      logs,
    };
  }
}
