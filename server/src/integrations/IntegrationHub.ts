import crypto from 'node:crypto';
import type {
  CodeFile,
  IntegrationConfigPublic,
  IntegrationDeliveryLog,
  IntegrationProvider,
  IntegrationUpdateInput,
  ProjectRecord,
  ProjectTask,
  WorkspaceTestSummary,
} from '../../../shared/types.js';
import type { TacDatabase } from '../db/database.js';
import { maskApiKey } from '../orchestrator/Guardrails.js';
import {
  dispatchCustomWebhook,
  dispatchDiscord,
  dispatchSlack,
  PROVIDER_CATALOG,
  pushWorkspaceToGitHubPR,
  syncClickUpTasks,
  syncLinearIssue,
  syncTrelloCard,
  type EventPayload,
  type FetchLike,
  type ProviderDispatchResult,
} from './providers.js';

const SECRETS_DB_KEY = 'tac_integrations_private_v1';
const LOGS_DB_KEY = 'tac_integration_logs_v1';

interface StoredIntegration {
  provider: IntegrationProvider;
  enabled: boolean;
  autoSync: boolean;
  fields: Record<string, string>;
  secrets: Record<string, string>;
  lastStatus: 'idle' | 'ok' | 'error' | 'dry_run';
  lastMessage: string;
  lastSyncedAt: string | null;
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export class IntegrationHub {
  private configs: Record<IntegrationProvider, StoredIntegration>;
  private logs: IntegrationDeliveryLog[];
  private db?: TacDatabase;
  private fetchImpl: FetchLike;

  constructor(db?: TacDatabase, fetchImpl: FetchLike = fetch) {
    this.db = db;
    this.fetchImpl = fetchImpl;

    const saved = db?.getJson<Partial<Record<IntegrationProvider, StoredIntegration>>>(SECRETS_DB_KEY) ?? {};
    const providers = Object.keys(PROVIDER_CATALOG) as IntegrationProvider[];
    const merged = {} as Record<IntegrationProvider, StoredIntegration>;

    for (const p of providers) {
      const cat = PROVIDER_CATALOG[p];
      const existing = saved[p];
      merged[p] = {
        provider: p,
        enabled: existing?.enabled ?? false,
        autoSync: existing?.autoSync ?? (p === 'discord' || p === 'slack' || p === 'webhook'),
        fields: { ...cat.defaultFields, ...(existing?.fields ?? {}) },
        secrets: { ...(existing?.secrets ?? {}) },
        lastStatus: existing?.lastStatus ?? 'idle',
        lastMessage: existing?.lastMessage ?? 'Not configured yet (dry-run test available).',
        lastSyncedAt: existing?.lastSyncedAt ?? null,
      };
    }

    this.configs = merged;
    this.logs = db?.getJson<IntegrationDeliveryLog[]>(LOGS_DB_KEY) ?? [];
  }

  private persist(): void {
    this.db?.setJson(SECRETS_DB_KEY, this.configs);
    this.db?.setJson(LOGS_DB_KEY, this.logs);
  }

  private isConfigured(cfg: StoredIntegration): boolean {
    switch (cfg.provider) {
      case 'github':
        return Boolean(cfg.fields.repo?.includes('/') && cfg.secrets.token);
      case 'discord':
      case 'slack':
      case 'webhook':
        return Boolean(cfg.secrets.webhookUrl);
      case 'clickup':
        return Boolean(cfg.fields.listId && cfg.secrets.apiToken);
      case 'trello':
        return Boolean(cfg.fields.listId && cfg.secrets.apiKey && cfg.secrets.apiToken);
      case 'linear':
        return Boolean(cfg.fields.teamId && cfg.secrets.apiKey);
    }
  }

  /**
   * Returns public-safe connector list where ALL secret values are masked — never leaks raw tokens!
   */
  getPublicConfigs(): IntegrationConfigPublic[] {
    const providers = Object.keys(PROVIDER_CATALOG) as IntegrationProvider[];
    return providers.map((p) => {
      const cat = PROVIDER_CATALOG[p];
      const cfg = this.configs[p];
      const maskedSecrets: Record<string, string> = {};
      for (const k of cat.secretKeys) {
        maskedSecrets[k] = cfg.secrets[k] ? maskApiKey(cfg.secrets[k]) : '';
      }
      return {
        provider: p,
        label: cat.label,
        category: cat.category,
        description: cat.description,
        enabled: cfg.enabled,
        configured: this.isConfigured(cfg),
        autoSync: cfg.autoSync,
        fields: { ...cfg.fields },
        maskedSecrets,
        lastStatus: cfg.lastStatus,
        lastMessage: cfg.lastMessage,
        lastSyncedAt: cfg.lastSyncedAt,
      };
    });
  }

  getLogs(): IntegrationDeliveryLog[] {
    return structuredClone(this.logs);
  }

  updateConfig(
    provider: IntegrationProvider,
    patch: IntegrationUpdateInput
  ): IntegrationConfigPublic {
    const cfg = this.configs[provider];
    if (!cfg) throw new Error(`Unknown integration provider: ${provider}`);

    if (typeof patch.enabled === 'boolean') cfg.enabled = patch.enabled;
    if (typeof patch.autoSync === 'boolean') cfg.autoSync = patch.autoSync;
    if (patch.fields) {
      for (const [k, v] of Object.entries(patch.fields)) {
        cfg.fields[k] = String(v ?? '').trim();
      }
    }
    if (patch.secrets) {
      for (const [k, v] of Object.entries(patch.secrets)) {
        const clean = String(v ?? '').trim();
        if (clean) cfg.secrets[k] = clean;
      }
    }

    if (this.isConfigured(cfg) && cfg.lastStatus === 'idle') {
      cfg.lastMessage = 'Configured and ready. Click Test to verify.';
    }

    this.persist();
    return this.getPublicConfigs().find((c) => c.provider === provider)!;
  }

  private recordDelivery(
    provider: IntegrationProvider,
    event: string,
    result: ProviderDispatchResult
  ): IntegrationDeliveryLog {
    const cfg = this.configs[provider];
    const now = new Date().toISOString();
    cfg.lastStatus = result.status;
    cfg.lastMessage = result.summary;
    cfg.lastSyncedAt = now;

    const entry: IntegrationDeliveryLog = {
      id: uid('ilog'),
      provider,
      event,
      status: result.status,
      summary: result.summary,
      externalUrl: result.externalUrl,
      timestamp: now,
    };
    this.logs.unshift(entry);
    if (this.logs.length > 50) this.logs = this.logs.slice(0, 50);
    this.persist();
    return entry;
  }

  async testProvider(
    provider: IntegrationProvider,
    companyName: string,
    sampleProject?: ProjectRecord | null,
    sampleTasks: ProjectTask[] = []
  ): Promise<{ result: ProviderDispatchResult; log: IntegrationDeliveryLog }> {
    const cfg = this.configs[provider];
    if (!cfg) throw new Error(`Unknown integration provider: ${provider}`);

    const testEvent: EventPayload = {
      event: 'integration.test',
      companyName,
      title: 'TeamAtCommand Connection Test',
      summary: `Live connectivity check from ${companyName} virtual office.`,
      project: sampleProject ?? null,
    };

    const dummyProject: ProjectRecord = sampleProject ?? {
      id: 'proj-test',
      companyId: 'co-test',
      title: 'TAC Test Connection',
      goal: 'Verify TeamAtCommand integration sync.',
      status: 'active',
      totalTokens: 0,
      totalCostUsd: 0,
      createdAt: new Date().toISOString(),
    };

    let result: ProviderDispatchResult;
    try {
      switch (provider) {
        case 'discord':
          result = await dispatchDiscord(cfg.secrets.webhookUrl || '', testEvent, this.fetchImpl);
          break;
        case 'slack':
          result = await dispatchSlack(cfg.secrets.webhookUrl || '', testEvent, this.fetchImpl);
          break;
        case 'webhook':
          result = await dispatchCustomWebhook(
            cfg.secrets.webhookUrl || '',
            cfg.secrets.signingSecret || '',
            testEvent,
            this.fetchImpl
          );
          break;
        case 'clickup':
          result = await syncClickUpTasks(
            cfg.secrets.apiToken || '',
            cfg.fields.listId || '',
            dummyProject,
            sampleTasks,
            this.fetchImpl
          );
          break;
        case 'trello':
          result = await syncTrelloCard(
            cfg.secrets.apiKey || '',
            cfg.secrets.apiToken || '',
            cfg.fields.listId || '',
            dummyProject,
            sampleTasks,
            this.fetchImpl
          );
          break;
        case 'linear':
          result = await syncLinearIssue(
            cfg.secrets.apiKey || '',
            cfg.fields.teamId || '',
            dummyProject,
            sampleTasks,
            this.fetchImpl
          );
          break;
        case 'github':
          if (!cfg.secrets.token || !cfg.fields.repo?.includes('/')) {
            result = {
              status: 'dry_run',
              summary: 'Dry-run preview ready (enter owner/repo and GitHub PAT to test live).',
              payloadPreview: { repo: cfg.fields.repo || 'owner/repo', baseBranch: cfg.fields.baseBranch || 'main' },
            };
          } else {
            const [owner, repoName] = cfg.fields.repo.split('/');
            const res = await this.fetchImpl(
              `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`,
              {
                headers: {
                  Accept: 'application/vnd.github+json',
                  Authorization: `Bearer ${cfg.secrets.token}`,
                },
              }
            );
            result = res.ok
              ? {
                  status: 'ok',
                  summary: `Verified GitHub repository access to ${cfg.fields.repo}.`,
                  externalUrl: `https://github.com/${cfg.fields.repo}`,
                }
              : {
                  status: 'error',
                  summary: `GitHub returned HTTP ${res.status} for ${cfg.fields.repo}.`,
                };
          }
          break;
      }
    } catch (err) {
      result = {
        status: 'error',
        summary: err instanceof Error ? err.message : 'Integration request failed.',
      };
    }

    const log = this.recordDelivery(provider, 'integration.test', result);
    return { result, log };
  }

  /**
   * Non-blocking event dispatcher for enabled chat/automation connectors (Discord, Slack, Webhook).
   */
  async emitLifecycleEvent(payload: EventPayload): Promise<void> {
    const chatProviders: IntegrationProvider[] = ['discord', 'slack', 'webhook'];
    for (const p of chatProviders) {
      const cfg = this.configs[p];
      if (!cfg.enabled || !cfg.autoSync) continue;
      try {
        let res: ProviderDispatchResult;
        if (p === 'discord') {
          res = await dispatchDiscord(cfg.secrets.webhookUrl || '', payload, this.fetchImpl);
        } else if (p === 'slack') {
          res = await dispatchSlack(cfg.secrets.webhookUrl || '', payload, this.fetchImpl);
        } else {
          res = await dispatchCustomWebhook(
            cfg.secrets.webhookUrl || '',
            cfg.secrets.signingSecret || '',
            payload,
            this.fetchImpl
          );
        }
        this.recordDelivery(p, payload.event, res);
      } catch (err) {
        this.recordDelivery(p, payload.event, {
          status: 'error',
          summary: err instanceof Error ? err.message : 'Dispatch error',
        });
      }
    }
  }

  async pushGitHubPR(params: {
    project: ProjectRecord;
    files: CodeFile[];
    qaSummary: WorkspaceTestSummary | null;
    companyName: string;
  }): Promise<{ result: ProviderDispatchResult; log: IntegrationDeliveryLog }> {
    const cfg = this.configs.github;
    let result: ProviderDispatchResult;
    try {
      result = await pushWorkspaceToGitHubPR({
        token: cfg.secrets.token || '',
        repo: cfg.fields.repo || '',
        baseBranch: cfg.fields.baseBranch || 'main',
        project: params.project,
        files: params.files,
        qaSummary: params.qaSummary,
        fetchImpl: this.fetchImpl,
      });
    } catch (err) {
      result = {
        status: 'error',
        summary: err instanceof Error ? err.message : 'GitHub PR push failed',
      };
    }

    const log = this.recordDelivery('github', 'github.pr_opened', result);
    if (result.status === 'ok') {
      await this.emitLifecycleEvent({
        event: 'github.pr_opened',
        companyName: params.companyName,
        title: `GitHub PR Opened: ${params.project.title}`,
        summary: result.summary,
        project: params.project,
        qaSummary: params.qaSummary,
        externalUrl: result.externalUrl,
      });
    }
    return { result, log };
  }

  async syncProjectToPmTools(
    project: ProjectRecord,
    tasks: ProjectTask[]
  ): Promise<IntegrationDeliveryLog[]> {
    const pmProviders: IntegrationProvider[] = ['clickup', 'trello', 'linear'];
    const delivered: IntegrationDeliveryLog[] = [];

    for (const p of pmProviders) {
      const cfg = this.configs[p];
      if (!cfg.enabled) continue;
      let res: ProviderDispatchResult;
      try {
        if (p === 'clickup') {
          res = await syncClickUpTasks(
            cfg.secrets.apiToken || '',
            cfg.fields.listId || '',
            project,
            tasks,
            this.fetchImpl
          );
        } else if (p === 'trello') {
          res = await syncTrelloCard(
            cfg.secrets.apiKey || '',
            cfg.secrets.apiToken || '',
            cfg.fields.listId || '',
            project,
            tasks,
            this.fetchImpl
          );
        } else {
          res = await syncLinearIssue(
            cfg.secrets.apiKey || '',
            cfg.fields.teamId || '',
            project,
            tasks,
            this.fetchImpl
          );
        }
      } catch (err) {
        res = {
          status: 'error',
          summary: err instanceof Error ? err.message : `${p} sync failed`,
        };
      }
      delivered.push(this.recordDelivery(p, 'pm.sync', res));
    }

    return delivered;
  }
}
