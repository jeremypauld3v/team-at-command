import type {
  AgentUpdateInput,
  AiProviderId,
  BlueprintId,
  BuildMode,
  CompanyStateSnapshot,
  ExecutionTargetUpdate,
  ImageAttachment,
  IntegrationProvider,
  IntegrationUpdateInput,
  LiveStreamStatus,
} from '../../shared/types';
import { mobileEngine } from './mobileEngine';

const SERVER_URL_KEY = 'tac_remote_server_url_v1';

export type RuntimeConnectionMode = 'server' | 'standalone';

let activeMode: RuntimeConnectionMode = 'standalone';
let initialized = false;

function isNativeOrStaticOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  if (proto === 'capacitor:' || proto === 'file:' || proto === 'ionic:') return true;
  if (host.endsWith('github.io') || host.endsWith('netlify.app') || host.endsWith('vercel.app')) {
    return true;
  }
  // Capacitor Android serves on https://localhost or http://localhost without port
  if (
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  ) {
    return true;
  }
  return false;
}

export function getSavedServerUrl(): string {
  try {
    return (localStorage.getItem(SERVER_URL_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setSavedServerUrl(url: string): string {
  const clean = url.trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(SERVER_URL_KEY, clean);
    else localStorage.removeItem(SERVER_URL_KEY);
  } catch {
    // ignore
  }
  activeMode = clean ? 'server' : isNativeOrStaticOrigin() ? 'standalone' : 'server';
  initialized = true;
  return clean;
}

export function getConnectionMode(): RuntimeConnectionMode {
  return activeMode;
}

export function getWebSocketUrl(): string | null {
  if (activeMode !== 'server') return null;
  const custom = getSavedServerUrl();
  if (custom) {
    return `${custom.replace(/^http/i, 'ws')}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export async function detectRuntimeMode(): Promise<RuntimeConnectionMode> {
  const custom = getSavedServerUrl();
  if (custom) {
    const ok = await pingServerUrl(custom);
    activeMode = ok ? 'server' : 'standalone';
    initialized = true;
    return activeMode;
  }

  if (isNativeOrStaticOrigin()) {
    activeMode = 'standalone';
    initialized = true;
    return activeMode;
  }

  // Same-origin web deployment: check if Express backend is present
  const ok = await pingServerUrl('');
  activeMode = ok ? 'server' : 'standalone';
  initialized = true;
  return activeMode;
}

export async function pingServerUrl(baseUrl: string): Promise<boolean> {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 2400);
  try {
    const res = await fetch(`${clean}/api/health`, { signal: ctrl.signal });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean };
    return Boolean(data?.ok);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export function subscribeStandaloneState(listener: (snap: CompanyStateSnapshot) => void): () => void {
  return mobileEngine.subscribe(listener);
}

export function subscribeLiveStreams(
  listener: (streams: Record<string, LiveStreamStatus>) => void
): () => void {
  return mobileEngine.subscribeLiveStreams(listener);
}

async function serverRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const base = getSavedServerUrl();
  const res = await fetch(`${base}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

async function ensureReady() {
  if (!initialized) {
    await Promise.all([detectRuntimeMode(), mobileEngine.ready()]);
  } else {
    await mobileEngine.ready();
  }
}

export const tacApi = {
  getState: async (): Promise<CompanyStateSnapshot> => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.getSnapshot();
    try {
      return await serverRequest<CompanyStateSnapshot>('/api/state');
    } catch {
      activeMode = 'standalone';
      return mobileEngine.getSnapshot();
    }
  },

  switchBlueprint: async (blueprintId: BlueprintId) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.switchBlueprint(blueprintId);
    return serverRequest<CompanyStateSnapshot>('/api/blueprint', {
      method: 'POST',
      body: JSON.stringify({ blueprintId }),
    });
  },

  startProject: async (
    goal: string,
    title?: string,
    options?: { buildMode?: BuildMode; attachments?: ImageAttachment[] }
  ) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.startProject(goal, title, options);
    return serverRequest<{ state: CompanyStateSnapshot }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify({
        goal,
        title,
        buildMode: options?.buildMode,
        attachments: options?.attachments,
      }),
    });
  },

  followUpProject: async (
    projectId: string,
    instruction: string,
    attachments?: ImageAttachment[]
  ) => {
    await ensureReady();
    if (activeMode === 'standalone') {
      return mobileEngine.followUpProject(projectId, instruction, attachments);
    }
    return serverRequest<{ state: CompanyStateSnapshot }>(`/api/projects/${projectId}/followup`, {
      method: 'POST',
      body: JSON.stringify({ instruction, attachments }),
    });
  },

  autoFixRuntimeErrors: async (projectId: string, errors: string[]) => {
    await ensureReady();
    if (activeMode === 'standalone') {
      return mobileEngine.autoFixRuntimeErrors(projectId, errors);
    }
    return serverRequest<{ state: CompanyStateSnapshot }>(`/api/projects/${projectId}/autofix`, {
      method: 'POST',
      body: JSON.stringify({ errors }),
    });
  },

  selectProject: async (projectId: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.selectProject(projectId);
    return serverRequest<CompanyStateSnapshot>(`/api/projects/${projectId}/select`, {
      method: 'POST',
    });
  },

  deleteProject: async (projectId: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.deleteProject(projectId);
    return serverRequest<CompanyStateSnapshot>(`/api/projects/${projectId}`, {
      method: 'DELETE',
    });
  },

  resumeProject: async (projectId: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.resumeProject(projectId);
    return serverRequest<CompanyStateSnapshot>(`/api/projects/${projectId}/resume`, {
      method: 'POST',
    });
  },

  cancelProject: async (projectId: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.cancelProject(projectId);
    return serverRequest<CompanyStateSnapshot>(`/api/projects/${projectId}/cancel`, {
      method: 'POST',
    });
  },

  getStorageStats: async () => {
    await ensureReady();
    return mobileEngine.getStorageStats();
  },

  exportBackup: async () => {
    await ensureReady();
    return mobileEngine.exportBackup();
  },

  importBackup: async (raw: unknown) => {
    await ensureReady();
    return mobileEngine.importBackup(raw);
  },

  saveWorkspaceFile: async (projectId: string, path: string, content: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.saveWorkspaceFile(projectId, path, content);
    return serverRequest<CompanyStateSnapshot>(`/api/projects/${projectId}/files`, {
      method: 'PUT',
      body: JSON.stringify({ path, content }),
    });
  },

  runWorkspaceTests: async (projectId: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.runWorkspaceTests(projectId);
    return serverRequest<CompanyStateSnapshot>(`/api/projects/${projectId}/test`, {
      method: 'POST',
    });
  },

  pushGitHubPR: async (projectId: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.pushGitHubPR(projectId);
    return serverRequest<{
      result: { status: string; summary: string; externalUrl?: string };
      state: CompanyStateSnapshot;
    }>(`/api/projects/${projectId}/github-pr`, {
      method: 'POST',
    });
  },

  syncPmTools: async (projectId: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.syncPmTools(projectId);
    return serverRequest<{ logs: Array<{ provider: string; status: string }>; state: CompanyStateSnapshot }>(
      `/api/projects/${projectId}/sync-pm`,
      { method: 'POST' }
    );
  },

  resolveApproval: async (id: string, decision: 'approve' | 'revise', bossNote?: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.resolveApproval(id, decision, bossNote);
    return serverRequest<CompanyStateSnapshot>(`/api/approvals/${id}`, {
      method: 'POST',
      body: JSON.stringify({ decision, bossNote }),
    });
  },

  updateAgent: async (agentId: string, patch: AgentUpdateInput) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.updateAgent(agentId, patch);
    return serverRequest<CompanyStateSnapshot>(`/api/agents/${agentId}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  chatWithAgent: async (agentId: string, message: string, attachments?: ImageAttachment[]) => {
    await ensureReady();
    if (activeMode === 'standalone') {
      return mobileEngine.chatWithAgent(agentId, message, attachments);
    }
    return serverRequest<{ reply: string; state: CompanyStateSnapshot }>(`/api/agents/${agentId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ message, attachments }),
    });
  },

  hireAgent: async (input: {
    name: string;
    role: string;
    department: string;
    systemPrompt: string;
    modelTier: 'fast' | 'pro';
  }) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.hireAgent(input);
    return serverRequest<{ state: CompanyStateSnapshot }>('/api/agents/hire', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateExecutionTarget: async (patch: ExecutionTargetUpdate) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.updateExecutionTarget(patch);
    return serverRequest<CompanyStateSnapshot>('/api/execution', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  testExecutionTarget: async () => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.testExecutionTarget();
    return serverRequest<CompanyStateSnapshot>('/api/execution/test', {
      method: 'POST',
    });
  },

  updateIntegration: async (provider: IntegrationProvider, patch: IntegrationUpdateInput) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.updateIntegration(provider, patch);
    return serverRequest<CompanyStateSnapshot>(`/api/integrations/${provider}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  testIntegration: async (provider: IntegrationProvider) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.testIntegration(provider);
    return serverRequest<{
      result: { status: string; summary: string; externalUrl?: string };
      state: CompanyStateSnapshot;
    }>(`/api/integrations/${provider}/test`, {
      method: 'POST',
    });
  },

  updateSettings: async (patch: {
    aiProvider?: AiProviderId;
    customBaseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    fastModel?: string;
    proModel?: string;
    reasoningEffort?: import('../../shared/types').ReasoningEffort;
    budgetCapUsd?: number;
    maxLoopTurns?: number;
    requirePlanApproval?: boolean;
    requireFinalApproval?: boolean;
  }) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.updateSettings(patch);
    return serverRequest<CompanyStateSnapshot>('/api/settings', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
  },

  testAiConnection: async (override?: {
    aiProvider?: AiProviderId;
    apiKey?: string;
    customBaseUrl?: string;
    model?: string;
  }) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.testAiConnection(override);
    return serverRequest<{
      ok: boolean;
      message: string;
      modelUsed: string;
      state: CompanyStateSnapshot;
    }>('/api/settings/test-ai', {
      method: 'POST',
      body: JSON.stringify(override ?? {}),
    });
  },

  addPlaybookRule: async (rule: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.addPlaybookRule(rule);
    return serverRequest<CompanyStateSnapshot>('/api/playbook', {
      method: 'POST',
      body: JSON.stringify({ rule }),
    });
  },

  deletePlaybookRule: async (id: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.deletePlaybookRule(id);
    return serverRequest<CompanyStateSnapshot>(`/api/playbook/${id}`, {
      method: 'DELETE',
    });
  },

  startStandup: async (directive?: string) => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.startStandup(directive);
    return serverRequest<CompanyStateSnapshot>('/api/standup/start', {
      method: 'POST',
      body: JSON.stringify({ directive }),
    });
  },

  endStandup: async () => {
    await ensureReady();
    if (activeMode === 'standalone') return mobileEngine.endStandup();
    return serverRequest<CompanyStateSnapshot>('/api/standup/end', {
      method: 'POST',
    });
  },
};
