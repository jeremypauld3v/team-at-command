import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { IntegrationHub } from './IntegrationHub.js';
import { signWebhookPayload, pushWorkspaceToGitHubPR } from './providers.js';
import { validateSshConfig, shellQuote, ExecutionTargetManager } from '../execution/ExecutionTarget.js';
import type { ProjectRecord, ProjectTask } from '../../../shared/types.js';

const sampleProject: ProjectRecord = {
  id: 'proj-9999',
  companyId: 'co-1',
  title: 'PocketBudget MVP',
  goal: 'Mobile expense tracker',
  status: 'completed',
  totalTokens: 2500,
  totalCostUsd: 0.004,
  createdAt: new Date().toISOString(),
};

const sampleTasks: ProjectTask[] = [
  {
    id: 't-1',
    projectId: 'proj-9999',
    stageIndex: 0,
    title: 'Product Brief & PRD',
    description: 'Draft PRD',
    assigneeId: 'agent-pm',
    status: 'completed',
    revisionCount: 0,
    maxRevisions: 2,
    artifactId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

describe('TAC Phase 3 Integrations & SSH Execution', () => {
  it('never leaks raw secret tokens in public config views', () => {
    const hub = new IntegrationHub();
    hub.updateConfig('github', {
      enabled: true,
      fields: { repo: 'acme/tac-demo', baseBranch: 'main' },
      secrets: { token: 'ghp_SuperSecretTokenValue987654321' },
    });

    const pub = hub.getPublicConfigs();
    const serialized = JSON.stringify(pub);
    assert.ok(!serialized.includes('SuperSecretTokenValue'));
    const gh = pub.find((p) => p.provider === 'github');
    assert.equal(gh?.configured, true);
    assert.ok(gh?.maskedSecrets.token.includes('••••'));
  });

  it('signs custom webhook payloads with HMAC-SHA256', () => {
    const sig1 = signWebhookPayload('my-secret', '{"event":"qa.passed"}');
    const sig2 = signWebhookPayload('my-secret', '{"event":"qa.passed"}');
    const sig3 = signWebhookPayload('other-secret', '{"event":"qa.passed"}');
    assert.ok(sig1.startsWith('sha256='));
    assert.equal(sig1, sig2);
    assert.notEqual(sig1, sig3);
  });

  it('dispatches Discord, ClickUp, Trello, and Linear requests cleanly', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({ url, method: init?.method || 'GET' });
      if (url.includes('clickup.com')) {
        return new Response(JSON.stringify({ id: 'cu-1', url: 'https://app.clickup.com/t/cu-1' }), { status: 200 });
      }
      if (url.includes('trello.com')) {
        return new Response(JSON.stringify({ shortUrl: 'https://trello.com/c/abc' }), { status: 200 });
      }
      if (url.includes('linear.app')) {
        return new Response(
          JSON.stringify({ data: { issueCreate: { success: true, issue: { identifier: 'TAC-1', url: 'https://linear.app/tac/issue/TAC-1' } } } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const hub = new IntegrationHub(undefined, mockFetch);
    hub.updateConfig('discord', { enabled: true, autoSync: true, secrets: { webhookUrl: 'https://discord.com/api/webhooks/1/a' } });
    hub.updateConfig('clickup', { enabled: true, fields: { listId: '12345' }, secrets: { apiToken: 'pk_test' } });
    hub.updateConfig('trello', { enabled: true, fields: { listId: 'list-1' }, secrets: { apiKey: 'k1', apiToken: 't1' } });
    hub.updateConfig('linear', { enabled: true, fields: { teamId: 'team-1' }, secrets: { apiKey: 'lin_api' } });

    await hub.emitLifecycleEvent({
      event: 'qa.passed',
      companyName: 'TAC Dev Studio',
      title: 'QA Passed',
      summary: '5/5 green',
      project: sampleProject,
    });
    const pmLogs = await hub.syncProjectToPmTools(sampleProject, sampleTasks);

    assert.equal(pmLogs.length, 3);
    assert.ok(pmLogs.every((l) => l.status === 'ok'));
    assert.equal(calls.length, 4);
    assert.ok(pmLogs.some((l) => l.externalUrl === 'https://trello.com/c/abc'));
    assert.ok(pmLogs.some((l) => l.externalUrl === 'https://linear.app/tac/issue/TAC-1'));
  });

  it('commits multi-file workspace & opens a GitHub PR through Git Data API', async () => {
    const endpoints: string[] = [];
    const mockFetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      endpoints.push(url);
      if (url.includes('/git/ref/heads/')) return new Response(JSON.stringify({ object: { sha: 'sha-base' } }), { status: 200 });
      if (url.includes('/git/commits/sha-base')) return new Response(JSON.stringify({ tree: { sha: 'sha-tree-base' } }), { status: 200 });
      if (url.endsWith('/git/trees')) return new Response(JSON.stringify({ sha: 'sha-tree-new' }), { status: 201 });
      if (url.endsWith('/git/commits')) return new Response(JSON.stringify({ sha: 'sha-commit-new' }), { status: 201 });
      if (url.endsWith('/git/refs')) return new Response(JSON.stringify({ ref: 'refs/heads/tac/test' }), { status: 201 });
      if (url.endsWith('/pulls')) return new Response(JSON.stringify({ number: 7, html_url: 'https://github.com/acme/demo/pull/7' }), { status: 201 });
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const res = await pushWorkspaceToGitHubPR({
      token: 'ghp_1234567890',
      repo: 'acme/demo',
      baseBranch: 'main',
      project: sampleProject,
      files: [{ path: 'index.html', language: 'html', content: '<h1>Hi</h1>' }],
      qaSummary: { passed: true, totalChecks: 5, passedChecks: 5, failedChecks: 0, errors: [], ranAt: new Date().toISOString() },
      fetchImpl: mockFetch,
    });

    assert.equal(res.status, 'ok');
    assert.equal(res.externalUrl, 'https://github.com/acme/demo/pull/7');
    assert.equal(endpoints.length, 6);
  });

  it('validates SSH configs strictly against command injection and path traversal', async () => {
    assert.throws(
      () => validateSshConfig({ sshHost: '1.2.3.4; rm -rf /', sshPort: 22, sshUser: 'ubuntu', sshKeyPath: '', remoteBaseDir: '~/tac' }),
      /Invalid SSH host/
    );
    assert.throws(
      () => validateSshConfig({ sshHost: '10.0.0.5', sshPort: 22, sshUser: 'ubuntu', sshKeyPath: '', remoteBaseDir: '../../etc' }),
      /Invalid remote workspace directory/
    );
    assert.equal(shellQuote("a'b"), "'a'\\''b'");

    const execMgr = new ExecutionTargetManager();
    const localTest = await execMgr.testConnection();
    assert.equal(localTest.mode, 'local');
    assert.equal(localTest.lastTestStatus, 'ok');
    assert.ok(localTest.capabilities.nodeVersion.startsWith('v'));
  });
});
