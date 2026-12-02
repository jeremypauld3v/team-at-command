import crypto from 'node:crypto';
import JSZip from 'jszip';
import type {
  ActivityEvent,
  AgentProfile,
  AgentUpdateInput,
  AiProviderId,
  ArtifactType,
  BlueprintId,
  BossApproval,
  BuildMode,
  CodeFile,
  CompanyStateSnapshot,
  ExecutionTargetUpdate,
  ImageAttachment,
  IntegrationProvider,
  IntegrationUpdateInput,
  PlaybookRule,
  ProjectArtifact,
  ProjectGitHubBinding,
  ProjectRecord,
  ProjectSettingsUpdate,
  ProjectTask,
  ProjectWorkspaceState,
  ProviderKeyStatus,
  ReasoningEffort,
  TerminalLogEntry,
  ZoneId,
} from '../../../shared/types.js';
import { AI_PROVIDERS, AI_PROVIDER_LIST } from '../../../shared/aiProviders.js';
import { AVATAR_PALETTE, COMPANY_BLUEPRINTS } from '../blueprints/presets.js';
import { TacDatabase } from '../db/database.js';
import { ExecutionTargetManager } from '../execution/ExecutionTarget.js';
import { IntegrationHub } from '../integrations/IntegrationHub.js';
import { WorkspaceManager } from '../workspace/WorkspaceManager.js';
import { AgentRunner } from './AgentRunner.js';
import { checkBudgetCap, checkRevisionLoop, maskApiKey } from './Guardrails.js';

const ALL_DESKS: ZoneId[] = ['desk-0', 'desk-1', 'desk-2', 'desk-3', 'desk-4', 'desk-5'];
const AI_KEYS_DB_KEY = 'tac_ai_keys_v1';

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class CompanyEngine {
  private state: CompanyStateSnapshot;
  private providerKeys: Record<AiProviderId, string>;
  private db: TacDatabase;
  private runner: AgentRunner;
  private workspace: WorkspaceManager;
  private executionTarget: ExecutionTargetManager;
  private integrations: IntegrationHub;
  private listeners = new Set<(snapshot: CompanyStateSnapshot) => void>();
  private runningProjectIds = new Set<string>();

  constructor(initialApiKey: string) {
    this.db = new TacDatabase();
    const savedKeys = this.db.getJson<Partial<Record<AiProviderId, string>>>(AI_KEYS_DB_KEY) ?? {};
    this.providerKeys = {
      gemini: (savedKeys.gemini || initialApiKey || process.env.GEMINI_API_KEY || '').trim(),
      openai: (savedKeys.openai || process.env.OPENAI_API_KEY || '').trim(),
      anthropic: (savedKeys.anthropic || process.env.ANTHROPIC_API_KEY || '').trim(),
      openrouter: (savedKeys.openrouter || process.env.OPENROUTER_API_KEY || '').trim(),
      deepseek: (savedKeys.deepseek || process.env.DEEPSEEK_API_KEY || '').trim(),
      ollama: (savedKeys.ollama || '').trim(),
    };

    this.runner = new AgentRunner();
    this.workspace = new WorkspaceManager();
    this.executionTarget = new ExecutionTargetManager(this.db);
    this.integrations = new IntegrationHub(this.db);

    const saved = this.db.loadState();
    if (saved) {
      this.state = {
        ...saved,
        workspaces: saved.workspaces ?? {},
        terminalLogs: saved.terminalLogs ?? [],
        executionTarget: this.executionTarget.getPublicConfig(),
        integrations: this.integrations.getPublicConfigs(),
        integrationLogs: this.integrations.getLogs(),
      };
      this.syncPublicSettings();
      for (const agent of this.state.agents) {
        if (
          agent.status === 'walking' ||
          agent.status === 'working' ||
          agent.status === 'thinking' ||
          agent.status === 'handoff'
        ) {
          agent.status = 'idle';
          agent.currentZone = agent.deskZone;
          agent.targetZone = agent.deskZone;
          agent.carryingItem = null;
          agent.speech = 'Back online at my desk!';
          agent.progress = 0;
        }
      }
      this.persist();
    } else {
      this.state = this.createFreshCompany('software-dev');
      this.syncPublicSettings();
      this.persist();
    }
  }

  private buildPublicProviderKeys(): Record<AiProviderId, ProviderKeyStatus> {
    const out = {} as Record<AiProviderId, ProviderKeyStatus>;
    for (const spec of AI_PROVIDER_LIST) {
      const raw = this.providerKeys[spec.id] || '';
      out[spec.id] = spec.needsApiKey
        ? { hasKey: Boolean(raw), masked: maskApiKey(raw) }
        : { hasKey: true, masked: raw ? maskApiKey(raw) : 'Local (no key needed)' };
    }
    return out;
  }

  private syncPublicSettings(): void {
    const s = this.state.settings;
    s.mode = 'live';
    if (!s.aiProvider || !AI_PROVIDERS[s.aiProvider]) {
      s.aiProvider = 'gemini';
    }
    if (typeof s.customBaseUrl !== 'string') {
      s.customBaseUrl = '';
    }
    const spec = AI_PROVIDERS[s.aiProvider];
    if (!s.fastModel) s.fastModel = spec.defaultFastModel;
    if (!s.proModel) s.proModel = spec.defaultProModel;
    if (!s.reasoningEffort || !['auto', 'low', 'medium', 'high', 'xhigh'].includes(s.reasoningEffort)) {
      s.reasoningEffort = 'auto';
    }
    s.providerKeys = this.buildPublicProviderKeys();
    s.hasApiKey = s.providerKeys[s.aiProvider].hasKey;
    s.apiKeyMasked = s.providerKeys[s.aiProvider].masked;
    if (!s.lastAiTestStatus) {
      s.lastAiTestStatus = 'untested';
      s.lastAiTestMessage = '';
    }
  }

  private resolveAgentAi(
    agent: AgentProfile,
    forceTier?: 'fast' | 'pro'
  ): { provider: AiProviderId; apiKey: string; baseUrl: string; preferredModel: string } {
    const provider: AiProviderId =
      agent.providerOverride && AI_PROVIDERS[agent.providerOverride]
        ? agent.providerOverride
        : this.state.settings.aiProvider;
    const spec = AI_PROVIDERS[provider];
    const apiKey = this.providerKeys[provider] || '';
    const baseUrl =
      provider === this.state.settings.aiProvider && this.state.settings.customBaseUrl.trim()
        ? this.state.settings.customBaseUrl.trim()
        : spec.defaultBaseUrl;
    const tier = forceTier ?? agent.modelTier;
    const preferredModel =
      agent.modelOverride?.trim() ||
      (provider === this.state.settings.aiProvider
        ? tier === 'pro'
          ? this.state.settings.proModel
          : this.state.settings.fastModel
        : tier === 'pro'
          ? spec.defaultProModel
          : spec.defaultFastModel);

    return { provider, apiKey, baseUrl, preferredModel };
  }

  private createFreshCompany(blueprintId: BlueprintId): CompanyStateSnapshot {
    const bp = COMPANY_BLUEPRINTS[blueprintId];
    const companyId = uid('co');
    const agents: AgentProfile[] = bp.agents.map((seed) => ({
      ...seed,
      companyId,
      status: 'idle',
      currentZone: 'lounge',
      targetZone: seed.deskZone,
      speech: `Ready for commands, Boss!`,
      carryingItem: null,
      progress: 0,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      currentTaskId: null,
    }));

    const playbook: PlaybookRule[] = bp.defaultPlaybook.map((rule) => ({
      id: uid('rule'),
      companyId,
      rule,
      source: 'manual',
      createdAt: new Date().toISOString(),
    }));

    const publicKeys = this.buildPublicProviderKeys();
    const defaultProvider: AiProviderId = 'gemini';

    return {
      company: {
        id: companyId,
        name: bp.name,
        blueprintId,
        tagline: bp.tagline,
      },
      agents,
      projects: [],
      activeProjectId: null,
      tasks: [],
      artifacts: [],
      approvals: [],
      playbook,
      activity: [
        {
          id: uid('evt'),
          timestamp: new Date().toISOString(),
          agentId: agents[0]?.id ?? null,
          agentName: agents[0]?.name ?? 'TAC HQ',
          type: 'info',
          message: `Welcome to TeamAtCommand (${bp.name}). Multi-AI Brain, 2.5D Studio, Local/SSH Runner & Dev Integrations ready!`,
        },
      ],
      workspaces: {},
      terminalLogs: [],
      settings: {
        mode: 'live',
        aiProvider: defaultProvider,
        customBaseUrl: '',
        hasApiKey: publicKeys[defaultProvider].hasKey,
        apiKeyMasked: publicKeys[defaultProvider].masked,
        providerKeys: publicKeys,
        fastModel: AI_PROVIDERS[defaultProvider].defaultFastModel,
        proModel: AI_PROVIDERS[defaultProvider].defaultProModel,
        reasoningEffort: 'auto',
        budgetCapUsd: 2.0,
        maxLoopTurns: 2,
        requirePlanApproval: true,
        requireFinalApproval: true,
        lastAiTestStatus: 'untested',
        lastAiTestMessage: '',
      },
      executionTarget: this.executionTarget.getPublicConfig(),
      integrations: this.integrations.getPublicConfigs(),
      integrationLogs: this.integrations.getLogs(),
      standupActive: false,
      standupMessages: [],
    };
  }

  subscribe(listener: (snapshot: CompanyStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): CompanyStateSnapshot {
    this.syncPublicSettings();
    this.state.executionTarget = this.executionTarget.getPublicConfig();
    this.state.integrations = this.integrations.getPublicConfigs();
    this.state.integrationLogs = this.integrations.getLogs();
    return structuredClone(this.state);
  }

  private persist(): void {
    this.syncPublicSettings();
    this.state.executionTarget = this.executionTarget.getPublicConfig();
    this.state.integrations = this.integrations.getPublicConfigs();
    this.state.integrationLogs = this.integrations.getLogs();
    this.db.saveState(this.state);
  }

  private broadcast(): void {
    this.persist();
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private pushActivity(
    agentId: string | null,
    agentName: string,
    type: ActivityEvent['type'],
    message: string
  ): void {
    this.state.activity.unshift({
      id: uid('evt'),
      timestamp: new Date().toISOString(),
      agentId,
      agentName,
      type,
      message,
    });
    if (this.state.activity.length > 80) {
      this.state.activity = this.state.activity.slice(0, 80);
    }
  }

  private pushTerminalLogs(entries: TerminalLogEntry[]): void {
    for (const entry of entries) {
      this.state.terminalLogs.unshift(entry);
    }
    if (this.state.terminalLogs.length > 80) {
      this.state.terminalLogs = this.state.terminalLogs.slice(0, 80);
    }
  }

  private ensureWorkspaceState(projectId: string): ProjectWorkspaceState {
    if (!this.state.workspaces[projectId]) {
      this.state.workspaces[projectId] = {
        projectId,
        rootPath: this.workspace.getProjectDir(projectId),
        files: [],
        previewHtml: null,
        diffs: [],
        lastTestRun: null,
      };
    }
    return this.state.workspaces[projectId];
  }

  switchBlueprint(blueprintId: BlueprintId): CompanyStateSnapshot {
    if (!COMPANY_BLUEPRINTS[blueprintId]) {
      throw new Error(`Unknown blueprint: ${blueprintId}`);
    }
    if (this.state.company.blueprintId === blueprintId) {
      return this.getSnapshot();
    }
    // Persist current blueprint snapshot before switching so zero progress is ever lost
    this.persist();
    const prevSettings = { ...this.state.settings, mode: 'live' as const };
    const saved = this.db.loadBlueprintState(blueprintId);
    if (saved?.company && Array.isArray(saved.agents)) {
      saved.settings = { ...saved.settings, ...prevSettings, mode: 'live' };
      this.state = saved;
    } else {
      this.state = this.createFreshCompany(blueprintId);
      this.state.settings = prevSettings;
    }
    this.broadcast();
    return this.getSnapshot();
  }

  updateSettings(patch: {
    aiProvider?: AiProviderId;
    customBaseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    providerKeys?: Partial<Record<AiProviderId, string>>;
    fastModel?: string;
    proModel?: string;
    reasoningEffort?: ReasoningEffort;
    budgetCapUsd?: number;
    maxLoopTurns?: number;
    requirePlanApproval?: boolean;
    requireFinalApproval?: boolean;
  }): CompanyStateSnapshot {
    const prevProvider = this.state.settings.aiProvider;
    let providerChanged = false;

    if (patch.aiProvider && AI_PROVIDERS[patch.aiProvider]) {
      providerChanged = patch.aiProvider !== prevProvider;
      this.state.settings.aiProvider = patch.aiProvider;
      if (providerChanged) {
        const spec = AI_PROVIDERS[patch.aiProvider];
        if (!patch.fastModel) this.state.settings.fastModel = spec.defaultFastModel;
        if (!patch.proModel) this.state.settings.proModel = spec.defaultProModel;
        if (typeof patch.customBaseUrl !== 'string') {
          this.state.settings.customBaseUrl = '';
        }
        this.state.settings.lastAiTestStatus = 'untested';
        this.state.settings.lastAiTestMessage = '';
      }
    }

    if (typeof patch.customBaseUrl === 'string') {
      this.state.settings.customBaseUrl = patch.customBaseUrl.trim();
    }

    const activeProvider = this.state.settings.aiProvider;
    let keysDirty = false;
    if (patch.clearApiKey) {
      this.providerKeys[activeProvider] = '';
      keysDirty = true;
    } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      this.providerKeys[activeProvider] = patch.apiKey.trim();
      keysDirty = true;
    }
    if (patch.providerKeys && typeof patch.providerKeys === 'object') {
      for (const [k, v] of Object.entries(patch.providerKeys)) {
        if (k in AI_PROVIDERS && typeof v === 'string' && v.trim()) {
          this.providerKeys[k as AiProviderId] = v.trim();
          keysDirty = true;
        }
      }
    }
    if (keysDirty) {
      this.db.setJson(AI_KEYS_DB_KEY, this.providerKeys);
      this.state.settings.lastAiTestStatus = 'untested';
      this.state.settings.lastAiTestMessage = '';
    }

    this.state.settings.mode = 'live';
    if (patch.fastModel?.trim()) this.state.settings.fastModel = patch.fastModel.trim();
    if (patch.proModel?.trim()) this.state.settings.proModel = patch.proModel.trim();
    if (
      patch.reasoningEffort &&
      ['auto', 'low', 'medium', 'high', 'xhigh'].includes(patch.reasoningEffort)
    ) {
      this.state.settings.reasoningEffort = patch.reasoningEffort;
    }
    if (typeof patch.budgetCapUsd === 'number' && patch.budgetCapUsd >= 0) {
      this.state.settings.budgetCapUsd = Number(patch.budgetCapUsd.toFixed(2));
    }
    if (typeof patch.maxLoopTurns === 'number' && patch.maxLoopTurns >= 1) {
      this.state.settings.maxLoopTurns = Math.min(5, Math.round(patch.maxLoopTurns));
    }
    if (typeof patch.requirePlanApproval === 'boolean') {
      this.state.settings.requirePlanApproval = patch.requirePlanApproval;
    }
    if (typeof patch.requireFinalApproval === 'boolean') {
      this.state.settings.requireFinalApproval = patch.requireFinalApproval;
    }

    this.syncPublicSettings();
    const spec = AI_PROVIDERS[this.state.settings.aiProvider];
    const capLabel =
      this.state.settings.budgetCapUsd <= 0
        ? 'Unlimited'
        : `$${this.state.settings.budgetCapUsd.toFixed(2)}`;
    this.pushActivity(
      null,
      'AI Settings',
      'info',
      `Updated AI Brain: ${spec.label} (${this.state.settings.fastModel} / ${this.state.settings.proModel}) · Cap ${capLabel}`
    );
    this.broadcast();
    return this.getSnapshot();
  }

  async testAiConnection(override?: {
    aiProvider?: AiProviderId;
    apiKey?: string;
    customBaseUrl?: string;
    model?: string;
  }): Promise<{ ok: boolean; message: string; modelUsed: string; state: CompanyStateSnapshot }> {
    const provider: AiProviderId =
      override?.aiProvider && AI_PROVIDERS[override.aiProvider]
        ? override.aiProvider
        : this.state.settings.aiProvider;
    const spec = AI_PROVIDERS[provider];
    const apiKey = (override?.apiKey?.trim() || this.providerKeys[provider] || '').trim();
    const baseUrl =
      override?.customBaseUrl?.trim() ||
      (provider === this.state.settings.aiProvider
        ? this.state.settings.customBaseUrl.trim()
        : '') ||
      spec.defaultBaseUrl;
    const model =
      override?.model?.trim() ||
      (provider === this.state.settings.aiProvider
        ? this.state.settings.fastModel
        : spec.defaultFastModel);

    const res = await this.runner.testConnection({
      provider,
      apiKey,
      baseUrl,
      model,
    });

    this.state.settings.lastAiTestStatus = res.ok ? 'ok' : 'error';
    this.state.settings.lastAiTestMessage = res.message;
    this.pushActivity(
      null,
      'AI Connection',
      res.ok ? 'info' : 'guardrail',
      res.message
    );
    this.broadcast();
    return { ...res, state: this.getSnapshot() };
  }

  hireAgent(input: {
    name: string;
    role: string;
    department: string;
    systemPrompt: string;
    modelTier?: 'fast' | 'pro';
  }): AgentProfile {
    const usedDesks = new Set(this.state.agents.map((a) => a.deskZone));
    const freeDesk = ALL_DESKS.find((d) => !usedDesks.has(d));
    if (!freeDesk) {
      throw new Error('All 6 office desks are full! Switch blueprint or edit an existing teammate.');
    }

    const avatar = AVATAR_PALETTE[this.state.agents.length % AVATAR_PALETTE.length];
    const agent: AgentProfile = {
      id: uid('agent'),
      companyId: this.state.company.id,
      name: input.name.trim() || 'Specialist',
      role: input.role.trim() || 'AI Specialist',
      department: input.department.trim() || 'Operations',
      systemPrompt:
        input.systemPrompt.trim() ||
        `You are ${input.name}, a dedicated ${input.role}. Produce clear, thorough, practical work.`,
      modelTier: input.modelTier ?? 'fast',
      deskZone: freeDesk,
      avatar: { ...avatar },
      status: 'walking',
      currentZone: 'lounge',
      targetZone: freeDesk,
      speech: `Excited to join the team as ${input.role}!`,
      carryingItem: null,
      progress: 0,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      currentTaskId: null,
    };

    this.state.agents.push(agent);
    this.pushActivity(
      agent.id,
      agent.name,
      'info',
      `Hired ${agent.name} as ${agent.role} (${agent.department}) at ${freeDesk}.`
    );
    this.broadcast();

    setTimeout(() => {
      const target = this.state.agents.find((a) => a.id === agent.id);
      if (target && target.status === 'walking') {
        target.currentZone = target.deskZone;
        target.status = 'idle';
        target.speech = 'Desk set up! Ready for tasks.';
        this.broadcast();
      }
    }, 1500);

    return agent;
  }

  addPlaybookRule(ruleText: string, source: PlaybookRule['source'] = 'manual'): PlaybookRule {
    const rule: PlaybookRule = {
      id: uid('rule'),
      companyId: this.state.company.id,
      rule: ruleText.trim(),
      source,
      createdAt: new Date().toISOString(),
    };
    this.state.playbook.unshift(rule);
    this.pushActivity(null, 'Company Playbook', 'info', `Added rule: "${rule.rule}"`);
    this.broadcast();
    return rule;
  }

  deletePlaybookRule(ruleId: string): void {
    this.state.playbook = this.state.playbook.filter((r) => r.id !== ruleId);
    this.broadcast();
  }

  selectActiveProject(projectId: string): CompanyStateSnapshot {
    const found = this.state.projects.find((p) => p.id === projectId);
    if (!found) throw new Error('Project not found.');
    this.state.activeProjectId = found.id;
    this.broadcast();
    return this.getSnapshot();
  }

  resumeProject(projectId: string): CompanyStateSnapshot {
    const found = this.state.projects.find((p) => p.id === projectId);
    if (!found) throw new Error('Project not found.');
    for (const t of this.state.tasks) {
      if (t.projectId === projectId && (t.status === 'in_progress' || t.status === 'needs_boss_input')) {
        t.status = 'backlog';
      }
    }
    this.broadcast();
    void this.runProjectPipeline(projectId);
    return this.getSnapshot();
  }

  cancelProject(projectId: string): CompanyStateSnapshot {
    const found = this.state.projects.find((p) => p.id === projectId);
    if (!found) throw new Error('Project not found.');
    this.runningProjectIds.delete(projectId);
    if (found.status === 'active') found.status = 'paused_approval';
    for (const t of this.state.tasks) {
      if (t.projectId === projectId && t.status === 'in_progress') {
        t.status = 'needs_boss_input';
        t.updatedAt = new Date().toISOString();
        const ag = this.state.agents.find((a) => a.id === t.assigneeId);
        if (ag) {
          ag.status = 'idle';
          ag.carryingItem = null;
          ag.speech = 'Paused by Boss — tap Retry anytime.';
        }
      }
    }
    this.pushActivity(null, 'Boss', 'guardrail', `[${found.title}] Stopped running stage.`);
    this.broadcast();
    return this.getSnapshot();
  }

  deleteProject(projectId: string): CompanyStateSnapshot {
    this.runningProjectIds.delete(projectId);
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId);
    this.state.tasks = this.state.tasks.filter((t) => t.projectId !== projectId);
    this.state.artifacts = this.state.artifacts.filter((a) => a.projectId !== projectId);
    this.state.approvals = this.state.approvals.filter((a) => a.projectId !== projectId);
    this.state.terminalLogs = this.state.terminalLogs.filter((l) => l.projectId !== projectId);
    delete this.state.workspaces[projectId];
    if (this.state.activeProjectId === projectId) {
      this.state.activeProjectId = this.state.projects[0]?.id ?? null;
    }
    this.broadcast();
    return this.getSnapshot();
  }

  updateProjectSettings(projectId: string, patch: ProjectSettingsUpdate): CompanyStateSnapshot {
    const proj = this.state.projects.find((p) => p.id === projectId);
    if (!proj) throw new Error('Project not found.');
    if (typeof patch.title === 'string' && patch.title.trim()) proj.title = patch.title.trim();
    if (typeof patch.goal === 'string' && patch.goal.trim()) proj.goal = patch.goal.trim();
    if (patch.projectRules !== undefined) proj.projectRules = patch.projectRules.trim();
    if (patch.github !== undefined) {
      proj.github = patch.github
        ? {
            repo: patch.github.repo.trim(),
            branch: (patch.github.branch || 'main').trim(),
            targetPath: (patch.github.targetPath || '').trim().replace(/^\/+|\/+$/g, ''),
            pushMode: patch.github.pushMode || 'commit',
            livePagesUrl: patch.github.livePagesUrl,
            lastSyncedSha: patch.github.lastSyncedSha,
            lastCommitUrl: patch.github.lastCommitUrl,
            lastPrUrl: patch.github.lastPrUrl,
            lastSyncedAt: patch.github.lastSyncedAt,
          }
        : undefined;
    }
    this.pushActivity(null, 'Boss', 'info', `Updated project settings for "${proj.title}".`);
    this.broadcast();
    return this.getSnapshot();
  }

  async importProjectFiles(input: {
    title: string;
    goal?: string;
    projectRules?: string;
    files: CodeFile[];
    github?: ProjectGitHubBinding;
  }): Promise<{ projectId: string; state: CompanyStateSnapshot }> {
    if (!input.files || input.files.length === 0) {
      throw new Error('No files provided to import.');
    }
    const projectId = uid('proj');
    const cleanTitle = input.title.trim() || 'Imported Project';
    const cleanGoal =
      input.goal?.trim() ||
      `Imported codebase (${input.files.length} files). Ready for Follow-Up iterations and QA.`;

    const proj: ProjectRecord = {
      id: projectId,
      companyId: this.state.company.id,
      title: cleanTitle,
      goal: cleanGoal,
      status: 'completed',
      buildMode: 'fast',
      projectRules: input.projectRules?.trim() || undefined,
      github: input.github ? { ...input.github } : undefined,
      totalTokens: 0,
      totalCostUsd: 0,
      createdAt: new Date().toISOString(),
    };

    const writeRes = this.workspace.writeProjectFiles(projectId, input.files, 'Import');
    const ws = this.ensureWorkspaceState(projectId);
    ws.rootPath = writeRes.rootPath;
    ws.files = writeRes.writtenFiles.map((f) => ({ ...f }));
    ws.previewHtml = writeRes.previewHtml;
    ws.diffs = writeRes.diffs.slice(0, 20);

    const devAgent =
      this.state.agents.find((a) => /dev|engineer|full/i.test(a.role)) ?? this.state.agents[0];
    const taskId = uid('task');
    const artId = uid('art');
    const task: ProjectTask = {
      id: taskId,
      projectId,
      stageIndex: 0,
      title: 'Imported Baseline (v1)',
      description: cleanGoal,
      assigneeId: devAgent?.id ?? 'agent-0',
      status: 'completed',
      revisionCount: 0,
      maxRevisions: 2,
      artifactId: artId,
      stageKind: 'code',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.state.projects.unshift(proj);
    this.state.activeProjectId = projectId;
    this.state.tasks.push(task);
    this.state.artifacts.unshift({
      id: artId,
      projectId,
      taskId,
      authorAgentId: devAgent?.id ?? 'agent-0',
      title: 'Imported Baseline (v1)',
      type: 'code-bundle',
      content: `## Imported Baseline (v1)\n\nImported **${writeRes.writtenFiles.length}** files into Studio.`,
      files: writeRes.writtenFiles.map((f) => ({ ...f })),
      previewHtml: writeRes.previewHtml ?? undefined,
      version: 1,
      createdAt: new Date().toISOString(),
    });

    try {
      await this.runWorkspaceTests(projectId);
    } catch {
      // non-blocking
    }

    this.pushActivity(
      null,
      'Studio Import',
      'info',
      `Imported "${cleanTitle}" (${writeRes.writtenFiles.length} files).`
    );
    this.broadcast();
    return { projectId, state: this.getSnapshot() };
  }

  async restoreArtifactVersion(
    projectId: string,
    artifactId: string
  ): Promise<CompanyStateSnapshot> {
    const proj = this.state.projects.find((p) => p.id === projectId);
    const targetArt = this.state.artifacts.find(
      (a) => a.id === artifactId && a.projectId === projectId && a.type === 'code-bundle'
    );
    if (!proj || !targetArt?.files?.length) {
      throw new Error('Selected version snapshot has no restorable files.');
    }

    const writeRes = this.workspace.writeProjectFiles(
      projectId,
      targetArt.files.map((f) => ({ ...f })),
      `Rollback → v${targetArt.version}`
    );
    const ws = this.ensureWorkspaceState(projectId);
    ws.rootPath = writeRes.rootPath;
    ws.files = writeRes.writtenFiles.map((f) => ({ ...f }));
    ws.previewHtml = writeRes.previewHtml;
    ws.diffs = [...writeRes.diffs, ...ws.diffs].slice(0, 30);

    try {
      await this.runWorkspaceTests(projectId);
    } catch {
      // non-blocking
    }

    this.pushActivity(
      null,
      'Boss',
      'info',
      `[${proj.title}] Restored workspace to v${targetArt.version} (${targetArt.title}).`
    );
    this.broadcast();
    return this.getSnapshot();
  }

  async followUpProject(
    projectId: string,
    instruction: string,
    attachments?: ImageAttachment[]
  ): Promise<CompanyStateSnapshot> {
    const clean = instruction.trim() || (attachments?.length ? 'Apply the attached visual reference / fix.' : '');
    if (!clean) throw new Error('Please enter a follow-up instruction.');
    const project = this.state.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');

    const activeSpec = AI_PROVIDERS[this.state.settings.aiProvider];
    if (activeSpec.needsApiKey && !(this.providerKeys[activeSpec.id] || '').trim()) {
      throw new Error(
        `Configure your ${activeSpec.label} API key in AI & Keys first (or switch to Local Ollama).`
      );
    }

    const existingTasks = this.state.tasks.filter((t) => t.projectId === projectId);
    const followUpNum = existingTasks.filter((t) => t.title.startsWith('Follow-Up')).length + 1;
    const builder =
      this.state.agents.find((a) => a.modelTier === 'pro') ??
      this.state.agents[this.state.agents.length - 1] ??
      this.state.agents[0];

    const task: ProjectTask = {
      id: uid('task'),
      projectId,
      stageIndex: existingTasks.length,
      title: `Follow-Up #${followUpNum}: ${clean.slice(0, 38)}`,
      description: clean,
      assigneeId: builder.id,
      status: 'in_progress',
      revisionCount: 0,
      maxRevisions: this.state.settings.maxLoopTurns,
      artifactId: null,
      stageKind: 'code',
      attachments,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.state.tasks.push(task);
    this.state.activeProjectId = projectId;
    project.status = 'active';
    builder.status = 'working';
    builder.currentZone = builder.deskZone;
    builder.targetZone = builder.deskZone;
    builder.currentTaskId = task.id;
    builder.progress = 30;
    builder.speech = `Iterating: ${clean.slice(0, 28)}...`;
    this.pushActivity(builder.id, builder.name, 'info', `[${project.title}] Follow-Up #${followUpNum}: "${clean}"`);
    this.broadcast();

    void this.runFollowUpTask(project, task, builder, clean, attachments);
    return this.getSnapshot();
  }

  async autoFixRuntimeErrors(projectId: string, errors: string[]): Promise<CompanyStateSnapshot> {
    const cleanErrors = errors.map((e) => e.trim()).filter(Boolean).slice(0, 8);
    if (!cleanErrors.length) throw new Error('No runtime errors reported.');
    const prompt = `Fix these runtime preview errors immediately and preserve all existing features:\n${cleanErrors
      .map((e, idx) => `${idx + 1}. ${e}`)
      .join('\n')}`;
    return this.followUpProject(projectId, prompt);
  }

  private async runFollowUpTask(
    project: ProjectRecord,
    task: ProjectTask,
    agent: AgentProfile,
    instruction: string,
    attachments?: ImageAttachment[]
  ): Promise<void> {
    try {
      const ws = this.ensureWorkspaceState(project.id);
      const priorArtifacts = this.state.artifacts
        .filter((a) => a.projectId === project.id)
        .slice(0, 3)
        .map((a) => `### ${a.title}\n${a.content.slice(0, 1200)}`)
        .join('\n\n');
      const agentAi = this.resolveAgentAi(agent);
      const projRulesTxt = project.projectRules?.trim()
        ? `\n\nPROJECT-SPECIFIC TECH STACK & RULES:\n${project.projectRules.trim()}`
        : '';

      const result = await this.runner.runTask({
        agent,
        projectGoal: `${project.goal}${projRulesTxt}\n\nBOSS FOLLOW-UP ITERATION REQUEST:\n${instruction}`,
        task,
        priorContext: priorArtifacts,
        playbook: this.state.playbook,
        bossRevisionNote: instruction,
        existingFiles: ws.files.length ? ws.files : undefined,
        attachments: attachments ?? task.attachments,
        artifactType: 'code-bundle',
        provider: agentAi.provider,
        apiKey: agentAi.apiKey,
        baseUrl: agentAi.baseUrl,
        preferredModel: agentAi.preferredModel,
        reasoningEffort: this.state.settings.reasoningEffort,
      });

      agent.tokensUsed += result.usage.totalTokens;
      agent.estimatedCostUsd = Number(
        (agent.estimatedCostUsd + result.usage.estimatedCostUsd).toFixed(6)
      );
      project.totalTokens += result.usage.totalTokens;
      project.totalCostUsd = Number(
        (project.totalCostUsd + result.usage.estimatedCostUsd).toFixed(6)
      );

      let finalFiles = result.files;
      let finalPreviewHtml = result.previewHtml;
      if (result.files?.length) {
        const writeRes = this.workspace.writeProjectFiles(project.id, result.files, agent.name);
        ws.rootPath = writeRes.rootPath;
        ws.files = writeRes.writtenFiles.map((f) => ({ ...f }));
        ws.previewHtml = writeRes.previewHtml;
        if (writeRes.diffs.length) {
          ws.diffs = [...writeRes.diffs, ...ws.diffs].slice(0, 30);
        }
        finalFiles = writeRes.writtenFiles.map((f) => ({ ...f }));
        finalPreviewHtml = writeRes.previewHtml ?? undefined;
      }

      const artId = uid('art');
      const codeBundleCount = this.state.artifacts.filter(
        (a) => a.projectId === project.id && a.type === 'code-bundle'
      ).length;
      this.state.artifacts.unshift({
        id: artId,
        projectId: project.id,
        taskId: task.id,
        authorAgentId: agent.id,
        title: task.title,
        type: 'code-bundle',
        content: result.content,
        files: finalFiles ? finalFiles.map((f) => ({ ...f })) : undefined,
        previewHtml: finalPreviewHtml,
        version: codeBundleCount + 1,
        createdAt: new Date().toISOString(),
      });
      task.artifactId = artId;
      task.status = 'completed';
      task.updatedAt = new Date().toISOString();

      // Run QA + Autonomous QA Fix Loop automatically after direct iteration
      if (ws.files.length) {
        try {
          const qaAgent =
            this.state.agents.find((a) => a.id === 'agent-qa' || a.id === 'tess') ??
            this.state.agents[this.state.agents.length - 1];
          if (qaAgent) {
            await this.runAutonomousQaFixLoop(project, task, qaAgent);
          } else {
            await this.runWorkspaceTests(project.id);
          }
        } catch {
          // non-blocking QA log
        }
      }

      const hasPendingTasks = this.state.tasks.some(
        (t) => t.projectId === project.id && t.status !== 'completed'
      );
      project.status = hasPendingTasks ? 'active' : 'completed';
      agent.status = 'idle';
      agent.progress = 100;
      agent.currentTaskId = null;
      agent.speech = 'Follow-up shipped!';
      this.pushActivity(agent.id, agent.name, 'info', `[${project.title}] Completed ${task.title}`);
      this.broadcast();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Follow-up AI error';
      const isKeyErr = /no api key|api_key|invalid.*key|unauthorized|401|403/i.test(errMsg);
      task.status = 'needs_boss_input';
      task.updatedAt = new Date().toISOString();
      agent.status = 'blocked';
      agent.progress = 0;
      agent.speech = isKeyErr ? 'Missing/invalid API key' : `AI error: ${errMsg.slice(0, 34)}`;
      this.pushActivity(agent.id, agent.name, 'guardrail', `[${project.title}] ${task.title} stopped: ${errMsg}`);
      this.broadcast();
    }
  }

  /**
   * Boss direct Code Editor save: writes straight to real workspace on disk,
   * records a line-by-line diff, and hot-reloads the Live Preview HTML.
   */
  updateWorkspaceFile(
    projectId: string,
    filePath: string,
    content: string
  ): CompanyStateSnapshot {
    const project = this.state.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');

    const res = this.workspace.updateSingleFile(projectId, filePath, content, 'Boss');
    const ws = this.ensureWorkspaceState(projectId);
    ws.rootPath = res.rootPath;
    ws.files = res.files;
    ws.previewHtml = res.previewHtml;
    if (res.diff) {
      ws.diffs.unshift(res.diff);
      ws.diffs = ws.diffs.slice(0, 30);
    }

    this.pushTerminalLogs([
      {
        id: uid('term'),
        projectId,
        agentName: 'Boss',
        command: `save ${filePath}`,
        output: res.diff
          ? `Saved ${filePath} (+${res.diff.added} / -${res.diff.removed} lines) & hot-reloaded Live Preview.`
          : `Saved ${filePath} (no line changes).`,
        status: 'info',
        durationMs: 1,
        timestamp: new Date().toISOString(),
      },
    ]);
    this.pushActivity(null, 'Boss', 'info', `Edited ${filePath} directly in workspace.`);
    this.broadcast();
    return this.getSnapshot();
  }

  private async verifyWorkspaceThroughTarget(projectId: string, agentName: string) {
    const execCfg = this.executionTarget.getPublicConfig();
    if (execCfg.mode === 'ssh' && execCfg.sshHost) {
      const files = this.workspace.readWorkspaceFiles(projectId);
      const localDir = this.workspace.getProjectDir(projectId);
      return this.executionTarget.runRemoteVerification(projectId, localDir, files, agentName);
    }
    return this.workspace.runVerification(projectId, agentName);
  }

  /**
   * On-demand QA Test Runner triggered by Boss from Code Editor or Terminal tab.
   */
  async runWorkspaceTests(projectId: string): Promise<CompanyStateSnapshot> {
    const project = this.state.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');

    const qaAgent =
      this.state.agents.find((a) => a.id === 'agent-qa') ??
      this.state.agents[this.state.agents.length - 1];

    if (qaAgent) {
      qaAgent.status = 'working';
      qaAgent.targetZone = qaAgent.deskZone;
      qaAgent.currentZone = qaAgent.deskZone;
      qaAgent.speech =
        this.executionTarget.getPublicConfig().mode === 'ssh'
          ? 'Running remote SSH test suite...'
          : 'Running workspace test suite...';
      qaAgent.progress = 50;
      this.broadcast();
    }

    const { summary, logs } = await this.verifyWorkspaceThroughTarget(
      projectId,
      qaAgent?.name ?? 'Tess'
    );
    const ws = this.ensureWorkspaceState(projectId);
    ws.files = this.workspace.readWorkspaceFiles(projectId);
    ws.previewHtml = this.workspace.buildPreviewHtml(ws.files);
    ws.lastTestRun = summary;

    this.pushTerminalLogs(logs);
    this.pushActivity(
      qaAgent?.id ?? null,
      qaAgent?.name ?? 'Tess',
      summary.passed ? 'info' : 'guardrail',
      summary.passed
        ? `QA Suite PASSED (${summary.passedChecks}/${summary.totalChecks} checks green).`
        : `QA Suite FAILED (${summary.failedChecks}/${summary.totalChecks} checks failed).`
    );

    if (qaAgent) {
      qaAgent.status = summary.passed ? 'idle' : 'blocked';
      qaAgent.progress = 100;
      qaAgent.speech = summary.passed
        ? `All ${summary.passedChecks} checks passed!`
        : `${summary.failedChecks} check(s) failed — inspect Terminal!`;
    }

    void this.integrations.emitLifecycleEvent({
      event: summary.passed ? 'qa.passed' : 'qa.failed',
      companyName: this.state.company.name,
      title: summary.passed ? `QA Passed: ${project.title}` : `QA Failed: ${project.title}`,
      summary: `${summary.passedChecks}/${summary.totalChecks} checks passed.`,
      project,
      qaSummary: summary,
    });

    this.broadcast();
    return this.getSnapshot();
  }

  async startProject(
    goal: string,
    customTitle?: string,
    options?: { buildMode?: BuildMode; attachments?: ImageAttachment[] }
  ): Promise<ProjectRecord> {
    const cleanGoal = goal.trim() || (options?.attachments?.length ? 'Build app from attached reference image(s).' : '');
    if (!cleanGoal) throw new Error('Please enter a project goal.');

    const activeSpec = AI_PROVIDERS[this.state.settings.aiProvider];
    if (activeSpec.needsApiKey && !(this.providerKeys[activeSpec.id] || '').trim()) {
      throw new Error(
        `Configure your ${activeSpec.label} API key in AI & Keys first (or switch to Local Ollama).`
      );
    }

    const bp = COMPANY_BLUEPRINTS[this.state.company.blueprintId];
    const projectId = uid('proj');
    const title = (customTitle?.trim() || cleanGoal).slice(0, 60);
    const buildMode: BuildMode = options?.buildMode === 'fast' ? 'fast' : 'full';

    const project: ProjectRecord = {
      id: projectId,
      companyId: this.state.company.id,
      title,
      goal: cleanGoal,
      status: 'active',
      buildMode,
      attachments: options?.attachments,
      totalTokens: 0,
      totalCostUsd: 0,
      createdAt: new Date().toISOString(),
    };

    this.state.projects.unshift(project);
    this.state.activeProjectId = projectId;
    this.state.standupActive = false;

    if (this.state.company.blueprintId === 'software-dev' || buildMode === 'fast') {
      this.ensureWorkspaceState(projectId);
    }

    const fullStages = bp.stages.length
      ? bp.stages
      : this.state.agents.map((a, idx) => ({
          title: `${a.role} Deliverable`,
          description: `Execute ${a.role} contribution for the goal.`,
          assigneeRoleIndex: idx,
          artifactType: 'markdown' as ArtifactType,
          requiresApprovalAfter:
            idx === 0
              ? ('plan_gate' as const)
              : idx === this.state.agents.length - 1
                ? ('deliverable_gate' as const)
                : undefined,
        }));

    const selectedStages =
      buildMode === 'fast'
        ? (() => {
            const codeStage = fullStages.find((s) => s.artifactType === 'code-bundle');
            const qaStage = fullStages.find((s) => s.artifactType === 'qa-report');
            if (codeStage && qaStage) {
              return [
                { ...codeStage, requiresApprovalAfter: undefined },
                { ...qaStage, requiresApprovalAfter: undefined },
              ];
            }
            const last = fullStages[fullStages.length - 1];
            return last ? [{ ...last, requiresApprovalAfter: undefined }] : fullStages;
          })()
        : fullStages;

    const mapKind = (art: ArtifactType): ProjectTask['stageKind'] =>
      art === 'code-bundle' ? 'code' : art === 'qa-report' ? 'qa' : art === 'plan' ? 'plan' : 'doc';

    const newTasks: ProjectTask[] = selectedStages.map((stage, idx) => {
      const assignee =
        this.state.agents[stage.assigneeRoleIndex] ??
        this.state.agents[idx % this.state.agents.length];
      return {
        id: uid('task'),
        projectId,
        stageIndex: idx,
        title: stage.title,
        description: stage.description,
        assigneeId: assignee.id,
        status: 'backlog',
        revisionCount: 0,
        maxRevisions: this.state.settings.maxLoopTurns,
        artifactId: null,
        stageKind: mapKind(stage.artifactType),
        stageGate: stage.requiresApprovalAfter,
        attachments: idx === 0 ? options?.attachments : undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    });

    this.state.tasks.push(...newTasks);
    this.pushActivity(
      null,
      'Boss',
      'info',
      `Launched ${buildMode === 'fast' ? 'Fast Build' : 'new'} project: "${title}" (${newTasks.length} stages)`
    );
    this.broadcast();

    void this.runProjectPipeline(projectId);
    return project;
  }

  private async runProjectPipeline(
    projectId: string,
    startFromTaskId?: string,
    bossRevisionNote?: string
  ): Promise<void> {
    if (this.runningProjectIds.has(projectId)) return;
    this.runningProjectIds.add(projectId);

    try {
      const project = this.state.projects.find((p) => p.id === projectId);
      if (!project) return;
      project.status = 'active';

      const projectTasks = this.state.tasks
        .filter((t) => t.projectId === projectId)
        .sort((a, b) => a.stageIndex - b.stageIndex);

      const bp = COMPANY_BLUEPRINTS[this.state.company.blueprintId];

      let startIdx = 0;
      if (startFromTaskId) {
        const found = projectTasks.findIndex((t) => t.id === startFromTaskId);
        if (found !== -1) startIdx = found;
      } else {
        const nextPending = projectTasks.findIndex((t) => t.status !== 'completed');
        if (nextPending === -1) {
          project.status = 'completed';
          this.broadcast();
          return;
        }
        startIdx = nextPending;
      }

      for (let i = startIdx; i < projectTasks.length; i++) {
        const task = projectTasks[i];
        const agent = this.state.agents.find((a) => a.id === task.assigneeId);
        if (!agent) continue;

        // Guardrail 1: Check Budget Cap before invoking LLM
        const budget = checkBudgetCap(project.totalCostUsd, this.state.settings.budgetCapUsd);
        if (!budget.allowed) {
          project.status = 'paused_budget';
          task.status = 'needs_boss_input';
          agent.status = 'blocked';
          agent.speech = 'Budget cap reached! Need Boss approval.';
          this.createApproval({
            projectId,
            taskId: task.id,
            agentId: agent.id,
            title: `Budget Cap Reached ($${this.state.settings.budgetCapUsd.toFixed(2)})`,
            summary: `${agent.name} paused before "${task.title}" to protect your API credits. Raise the budget cap or enable Unlimited in AI & Keys to continue.`,
            artifactId: null,
            type: 'budget_gate',
          });
          this.pushActivity(
            agent.id,
            agent.name,
            'guardrail',
            `Paused before "${task.title}" — Budget cap reached.`
          );
          this.broadcast();
          return;
        }

        // Step A: Walk agent to their desk
        task.status = 'in_progress';
        task.updatedAt = new Date().toISOString();
        agent.currentTaskId = task.id;
        agent.status = 'walking';
        agent.targetZone = agent.deskZone;
        agent.carryingItem = i > 0 ? 'Handoff Brief' : 'Project Brief';
        agent.speech = `Heading to my desk for ${task.title}...`;
        agent.progress = 10;
        this.broadcast();
        await sleep(850);

        // Step B: Sit at desk & work
        agent.currentZone = agent.deskZone;
        agent.carryingItem = null;
        agent.status = 'working';
        agent.speech =
          i === startIdx && bossRevisionNote
            ? `Applying Boss feedback on ${task.title}...`
            : `Working on ${task.title}...`;
        agent.progress = 35;
        this.broadcast();

        const stageSeed = bp.stages[task.stageIndex];
        const artifactType: ArtifactType =
          task.stageKind === 'code'
            ? 'code-bundle'
            : task.stageKind === 'qa'
              ? 'qa-report'
              : task.stageKind === 'plan'
                ? 'plan'
                : task.stageKind === 'doc'
                  ? 'markdown'
                  : stageSeed?.artifactType ?? 'markdown';
        const effectiveGate =
          project.buildMode === 'fast'
            ? undefined
            : task.stageGate !== undefined
              ? task.stageGate
              : stageSeed?.requiresApprovalAfter;
        const agentAi = this.resolveAgentAi(agent);

        // SPECIAL REAL QA VERIFICATION + AUTONOMOUS DEV AUTO-FIX LOOP
        let qaVerificationSummaryBlock = '';
        if (artifactType === 'qa-report' && this.state.workspaces[projectId]?.files.length) {
          const qaLoopOk = await this.runAutonomousQaFixLoop(project, task, agent);
          if (!qaLoopOk) {
            // Escalated to Boss via Anti-Loop / Budget Guardrail
            return;
          }
          const ws = this.state.workspaces[projectId];
          const tr = ws.lastTestRun;
          if (tr) {
            qaVerificationSummaryBlock = `\n\nREAL SANDBOXED QA VERIFICATION RESULTS:\n- Status: ${tr.passed ? 'PASSED' : 'FAILED'}\n- Checks Passed: ${tr.passedChecks}/${tr.totalChecks}\n- Workspace Files Verified: ${ws.files.map((f) => f.path).join(', ')}\n- Errors: ${tr.errors.length ? tr.errors.join('; ') : 'None (0 errors)'}\n`;
          }
        }

        const priorArtifacts = this.state.artifacts
          .filter((a) => a.projectId === projectId && a.taskId !== task.id)
          .slice(-3)
          .map((a) => `### ${a.title}\n${a.content.slice(0, 1400)}`)
          .join('\n\n');

        const existingWsFiles =
          artifactType === 'code-bundle' ? this.state.workspaces[projectId]?.files : undefined;

        let result;
        try {
          result = await this.runner.runTask({
            agent,
            projectGoal: project.goal,
            task,
            priorContext: priorArtifacts + qaVerificationSummaryBlock,
            playbook: this.state.playbook,
            bossRevisionNote: i === startIdx ? bossRevisionNote : undefined,
            existingFiles: existingWsFiles,
            attachments: task.attachments ?? project.attachments,
            artifactType,
            provider: agentAi.provider,
            apiKey: agentAi.apiKey,
            baseUrl: agentAi.baseUrl,
            preferredModel: agentAi.preferredModel,
            reasoningEffort: this.state.settings.reasoningEffort,
          });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'AI provider error';
          const isKeyErr = /no api key|api_key|invalid.*key|unauthorized|401|403/i.test(errMsg);
          task.status = 'needs_boss_input';
          agent.status = 'blocked';
          agent.speech = isKeyErr ? 'Missing/invalid API key' : `AI error: ${errMsg.slice(0, 34)}`;
          this.pushActivity(agent.id, agent.name, 'guardrail', `Stage "${task.title}" failed: ${errMsg}`);
          this.broadcast();
          return;
        }

        // Update token & cost metrics
        agent.tokensUsed += result.usage.totalTokens;
        agent.estimatedCostUsd = Number(
          (agent.estimatedCostUsd + result.usage.estimatedCostUsd).toFixed(6)
        );
        project.totalTokens += result.usage.totalTokens;
        project.totalCostUsd = Number(
          (project.totalCostUsd + result.usage.estimatedCostUsd).toFixed(6)
        );

        let finalFiles = result.files;
        let finalPreviewHtml = result.previewHtml;

        // If Dev generated a real code-bundle, write every file to disk & compute real diffs!
        if (artifactType === 'code-bundle' && result.files?.length) {
          const writeRes = this.workspace.writeProjectFiles(projectId, result.files, agent.name);
          const ws = this.ensureWorkspaceState(projectId);
          ws.rootPath = writeRes.rootPath;
          ws.files = writeRes.writtenFiles;
          ws.previewHtml = writeRes.previewHtml;
          if (writeRes.diffs.length) {
            ws.diffs = [...writeRes.diffs, ...ws.diffs].slice(0, 30);
          }

          finalFiles = writeRes.writtenFiles;
          finalPreviewHtml = writeRes.previewHtml ?? undefined;

          this.pushTerminalLogs([
            {
              id: uid('term'),
              projectId,
              agentName: agent.name,
              command: `write-workspace workspaces/${projectId}/ (${result.files.length} files)`,
              output: writeRes.diffs
                .map((d) => `  wrote ${d.path} (+${d.added} / -${d.removed})`)
                .join('\n') || 'Workspace files synced.',
              status: 'info',
              durationMs: 4,
              timestamp: new Date().toISOString(),
            },
          ]);
        }

        // Save versioned artifact
        const existingVersions = this.state.artifacts.filter((a) => a.taskId === task.id);
        const artifact: ProjectArtifact = {
          id: uid('art'),
          projectId,
          taskId: task.id,
          authorAgentId: agent.id,
          title: task.title,
          type: artifactType,
          content: result.content,
          files: finalFiles,
          previewHtml: finalPreviewHtml,
          version: existingVersions.length + 1,
          createdAt: new Date().toISOString(),
        };
        this.state.artifacts.unshift(artifact);
        task.artifactId = artifact.id;
        agent.progress = 92;
        agent.speech = `Finished v${artifact.version} of ${task.title}!`;
        this.broadcast();
        await sleep(550);

        // Check Boss Approval Gates
        const needsPlanGate =
          effectiveGate === 'plan_gate' &&
          this.state.settings.requirePlanApproval;
        const needsFinalGate =
          effectiveGate === 'deliverable_gate' &&
          this.state.settings.requireFinalApproval;

        if (needsPlanGate || needsFinalGate) {
          task.status = 'waiting_approval';
          project.status = 'paused_approval';
          agent.status = 'waiting_approval';
          agent.targetZone = 'ceo-desk';
          agent.carryingItem = artifact.title;
          agent.progress = 100;
          agent.speech = needsPlanGate
            ? 'Boss, please approve our project plan!'
            : 'Boss, all QA tests passed — ready for sign-off!';
          this.createApproval({
            projectId,
            taskId: task.id,
            agentId: agent.id,
            title: needsPlanGate
              ? `Approve Plan: ${project.title}`
              : `Final Sign-Off: ${project.title}`,
            summary: result.summary,
            artifactId: artifact.id,
            type: needsPlanGate ? 'plan_gate' : 'deliverable_gate',
          });
          this.pushActivity(
            agent.id,
            agent.name,
            'approval',
            `${agent.name} walked to CEO Desk requesting approval for "${task.title}" (${result.modelUsed}).`
          );
          this.broadcast();
          await sleep(700);
          agent.currentZone = 'ceo-desk';
          this.broadcast();
          return;
        }

        // Complete task & perform animated desk-to-desk handoff to next teammate
        task.status = 'completed';
        task.updatedAt = new Date().toISOString();
        agent.progress = 100;

        const nextTask = projectTasks[i + 1];
        const nextAgent = nextTask
          ? this.state.agents.find((a) => a.id === nextTask.assigneeId)
          : null;

        if (nextAgent && nextAgent.id !== agent.id) {
          agent.status = 'handoff';
          agent.targetZone = nextAgent.deskZone;
          agent.carryingItem = `${task.title} Folder`;
          agent.speech = `Handing off to ${nextAgent.name}!`;
          this.pushActivity(
            agent.id,
            agent.name,
            'handoff',
            `${agent.name} walked over and handed "${task.title}" to ${nextAgent.name} (${result.modelUsed}).`
          );
          this.broadcast();
          await sleep(1050);
          agent.currentZone = agent.deskZone;
          agent.targetZone = 'lounge';
          agent.carryingItem = null;
          agent.status = 'idle';
          agent.currentTaskId = null;
          agent.speech = 'Handoff complete! Grabbing coffee.';
          this.broadcast();
        } else {
          agent.status = 'idle';
          agent.currentTaskId = null;
          agent.targetZone = 'lounge';
          agent.speech = 'All done!';
          this.broadcast();
        }
      }

      project.status = 'completed';
      this.pushActivity(
        null,
        this.state.company.name,
        'info',
        `Project "${project.title}" completed! Review Live Preview, Code Editor, Diffs, or download ZIP.`
      );
      this.broadcast();
    } finally {
      this.runningProjectIds.delete(projectId);
    }
  }

  /**
   * Executes real sandboxed QA verification (`tac-check`, `node --check`, `node --test`).
   * If failures occur, Tess walks over to Dev's desk with a Bug Report, Dev patches the code
   * with real diffs, and Tess re-runs tests (bounded by Anti-Loop & Budget Guardrails).
   */
  private async runAutonomousQaFixLoop(
    project: ProjectRecord,
    qaTask: ProjectTask,
    qaAgent: AgentProfile
  ): Promise<boolean> {
    const devAgent =
      this.state.agents.find((a) => a.id === 'agent-dev') ??
      this.state.agents.find((a) => a.id !== qaAgent.id);
    const ws = this.ensureWorkspaceState(project.id);

    for (let attempt = 0; attempt <= this.state.settings.maxLoopTurns; attempt++) {
      qaAgent.status = 'working';
      qaAgent.targetZone = qaAgent.deskZone;
      qaAgent.currentZone = qaAgent.deskZone;
      qaAgent.speech =
        attempt === 0
          ? 'Running syntax & unit test suite...'
          : `Re-running QA tests (verify fix #${attempt})...`;
      qaAgent.progress = 45;
      this.broadcast();

      const { summary, logs } = await this.verifyWorkspaceThroughTarget(project.id, qaAgent.name);
      ws.lastTestRun = summary;
      this.pushTerminalLogs(logs);

      if (summary.passed) {
        this.pushActivity(
          qaAgent.id,
          qaAgent.name,
          'info',
          `QA Verification PASSED (${summary.passedChecks}/${summary.totalChecks} checks green)${attempt > 0 ? ` after ${attempt} auto-fix cycle(s)!` : '.'}`
        );
        qaAgent.speech = `All ${summary.passedChecks} QA checks passed!`;
        qaAgent.progress = 80;
        void this.integrations.emitLifecycleEvent({
          event: 'qa.passed',
          companyName: this.state.company.name,
          title: `QA Verified: ${project.title}`,
          summary: `${summary.passedChecks}/${summary.totalChecks} checks green.`,
          project,
          qaSummary: summary,
        });
        this.broadcast();
        return true;
      }

      // QA failed! Check if we hit Anti-Loop limit
      const loopCheck = checkRevisionLoop(attempt, this.state.settings.maxLoopTurns);
      if (loopCheck.shouldEscalate || !devAgent) {
        qaTask.status = 'needs_boss_input';
        project.status = 'paused_approval';
        qaAgent.status = 'blocked';
        qaAgent.targetZone = 'ceo-desk';
        qaAgent.carryingItem = 'QA Failure Report';
        qaAgent.speech = 'Auto-fix loop hit max turns — need Boss!';
        this.pushActivity(
          qaAgent.id,
          qaAgent.name,
          'guardrail',
          `Anti-Loop Breaker stopped QA auto-fix after ${attempt} attempt(s). Escalated to Boss.`
        );
        this.createApproval({
          projectId: project.id,
          taskId: qaTask.id,
          agentId: qaAgent.id,
          title: `QA Escalation: ${project.title}`,
          summary: `${summary.failedChecks} check(s) still failing after ${attempt} auto-fix attempt(s): ${summary.errors[0]?.slice(0, 160) ?? 'See Terminal tab.'}`,
          artifactId: qaTask.artifactId,
          type: 'loop_escalation',
        });
        this.broadcast();
        return false;
      }

      // Check budget cap before calling Dev for an auto-fix
      const budget = checkBudgetCap(project.totalCostUsd, this.state.settings.budgetCapUsd);
      if (!budget.allowed) {
        qaTask.status = 'needs_boss_input';
        project.status = 'paused_budget';
        qaAgent.status = 'blocked';
        qaAgent.speech = 'Budget cap reached during QA fix!';
        this.createApproval({
          projectId: project.id,
          taskId: qaTask.id,
          agentId: qaAgent.id,
          title: `Budget Cap Reached ($${this.state.settings.budgetCapUsd.toFixed(2)})`,
          summary: `QA caught ${summary.failedChecks} failing test(s), but paused before asking Dev to patch to protect your budget cap.`,
          artifactId: null,
          type: 'budget_gate',
        });
        this.broadcast();
        return false;
      }

      // Animated Handoff: Tess walks back to Dev's desk carrying Bug Report!
      qaAgent.status = 'handoff';
      qaAgent.targetZone = devAgent.deskZone;
      qaAgent.carryingItem = 'Bug Report';
      qaAgent.speech = `Found ${summary.failedChecks} bug(s)! Taking to ${devAgent.name}...`;
      this.pushActivity(
        qaAgent.id,
        qaAgent.name,
        'handoff',
        `${qaAgent.name} caught ${summary.failedChecks} failing check(s) and walked to ${devAgent.name} for Auto-Fix #${attempt + 1}.`
      );
      this.broadcast();
      await sleep(950);

      // Dev patches the files on disk
      qaAgent.carryingItem = null;
      qaAgent.targetZone = qaAgent.deskZone;
      qaAgent.status = 'thinking';
      qaAgent.speech = `Waiting for ${devAgent.name}'s patch...`;

      devAgent.status = 'working';
      devAgent.targetZone = devAgent.deskZone;
      devAgent.currentZone = devAgent.deskZone;
      devAgent.speech = `Auto-fixing QA bug #${attempt + 1}...`;
      devAgent.progress = 55;
      this.broadcast();

      const devAi = this.resolveAgentAi(devAgent, 'pro');
      let fix;
      try {
        fix = await this.runner.fixCodebase({
          agent: devAgent,
          projectGoal: project.goal,
          qaErrors: summary.errors,
          existingFiles: ws.files,
          playbook: this.state.playbook,
          provider: devAi.provider,
          apiKey: devAi.apiKey,
          baseUrl: devAi.baseUrl,
          preferredModel: devAi.preferredModel,
          reasoningEffort: this.state.settings.reasoningEffort,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Auto-fix failed';
        qaTask.status = 'needs_boss_input';
        devAgent.status = 'blocked';
        devAgent.speech = 'Auto-fix error!';
        this.pushActivity(devAgent.id, devAgent.name, 'guardrail', `Auto-fix failed: ${errMsg}`);
        this.broadcast();
        return false;
      }

      devAgent.tokensUsed += fix.usage.totalTokens;
      devAgent.estimatedCostUsd = Number(
        (devAgent.estimatedCostUsd + fix.usage.estimatedCostUsd).toFixed(6)
      );
      project.totalTokens += fix.usage.totalTokens;
      project.totalCostUsd = Number(
        (project.totalCostUsd + fix.usage.estimatedCostUsd).toFixed(6)
      );

      const writeRes = this.workspace.writeProjectFiles(project.id, fix.files, devAgent.name);
      ws.files = writeRes.writtenFiles;
      ws.previewHtml = writeRes.previewHtml;
      if (writeRes.diffs.length) {
        ws.diffs = [...writeRes.diffs, ...ws.diffs].slice(0, 30);
      }

      // Sync latest code-bundle artifact with patched files & preview
      const codeArt = this.state.artifacts.find(
        (a) => a.projectId === project.id && a.type === 'code-bundle'
      );
      if (codeArt) {
        codeArt.files = writeRes.writtenFiles;
        codeArt.previewHtml = writeRes.previewHtml ?? undefined;
        codeArt.version += 1;
      }

      this.pushTerminalLogs([
        {
          id: uid('term'),
          projectId: project.id,
          agentName: devAgent.name,
          command: `apply-patch --auto-fix=${attempt + 1} (${fix.modelUsed})`,
          output:
            `${fix.notes}\n` +
            writeRes.diffs.map((d) => `  patched ${d.path} (+${d.added} / -${d.removed})`).join('\n'),
          status: 'info',
          durationMs: 10,
          timestamp: new Date().toISOString(),
        },
      ]);

      // Dev hands patched build back to Tess
      devAgent.status = 'handoff';
      devAgent.targetZone = qaAgent.deskZone;
      devAgent.carryingItem = 'Patched Build';
      devAgent.speech = `Patched! Re-test this, ${qaAgent.name}!`;
      devAgent.progress = 100;
      this.broadcast();
      await sleep(900);

      devAgent.status = 'idle';
      devAgent.carryingItem = null;
      devAgent.targetZone = 'lounge';
      devAgent.speech = 'Fix handed off to QA!';
      this.broadcast();
    }

    return false;
  }

  private createApproval(input: Omit<BossApproval, 'id' | 'status' | 'createdAt'>): BossApproval {
    const approval: BossApproval = {
      ...input,
      id: uid('appr'),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.state.approvals.unshift(approval);
    return approval;
  }

  async resolveApproval(
    approvalId: string,
    decision: 'approve' | 'revise',
    bossNote?: string
  ): Promise<CompanyStateSnapshot> {
    const approval = this.state.approvals.find((a) => a.id === approvalId);
    if (!approval || approval.status !== 'pending') {
      throw new Error('Approval not found or already resolved.');
    }

    const task = this.state.tasks.find((t) => t.id === approval.taskId);
    const agent = this.state.agents.find((a) => a.id === approval.agentId);
    const project = this.state.projects.find((p) => p.id === approval.projectId);

    approval.bossNote = bossNote?.trim() || undefined;

    if (decision === 'approve') {
      approval.status = 'approved';

      if (approval.type === 'budget_gate' && project) {
        this.state.settings.budgetCapUsd = Number(
          (this.state.settings.budgetCapUsd + 2.0).toFixed(2)
        );
        this.pushActivity(
          null,
          'Boss',
          'approval',
          `Approved budget top-up to $${this.state.settings.budgetCapUsd.toFixed(2)}. Resuming work!`
        );
        if (task) task.status = 'backlog';
        if (agent) {
          agent.status = 'idle';
          agent.currentZone = agent.deskZone;
          agent.targetZone = agent.deskZone;
          agent.speech = 'Budget approved! Resuming.';
        }
        this.broadcast();
        void this.runProjectPipeline(approval.projectId, task?.id);
        return this.getSnapshot();
      }

      if (task) {
        task.status = 'completed';
        task.updatedAt = new Date().toISOString();
      }
      if (agent) {
        agent.status = 'idle';
        agent.carryingItem = null;
        agent.currentZone = agent.deskZone;
        agent.targetZone = 'lounge';
        agent.currentTaskId = null;
        agent.speech = 'Boss approved! Moving forward!';
      }

      this.pushActivity(
        null,
        'Boss',
        'approval',
        `Approved "${approval.title}"${bossNote ? ` — "${bossNote}"` : ''}`
      );
      this.broadcast();

      const remaining = this.state.tasks
        .filter((t) => t.projectId === approval.projectId && t.status !== 'completed')
        .sort((a, b) => a.stageIndex - b.stageIndex);

      if (remaining.length > 0) {
        void this.runProjectPipeline(approval.projectId, remaining[0].id);
      } else if (project) {
        project.status = 'completed';
        this.pushActivity(
          null,
          this.state.company.name,
          'info',
          `Project "${project.title}" officially signed off by Boss!`
        );
        this.broadcast();
      }
    } else {
      approval.status = 'revision_requested';
      const cleanNote = bossNote?.trim() || 'Please refine and improve quality.';
      this.addPlaybookRule(cleanNote, 'boss_feedback');

      if (task) {
        task.revisionCount += 1;
        const loopCheck = checkRevisionLoop(task.revisionCount, this.state.settings.maxLoopTurns);
        if (loopCheck.shouldEscalate) {
          task.status = 'needs_boss_input';
          if (agent) {
            agent.status = 'blocked';
            agent.speech = 'Hit revision limit — need direct guidance!';
          }
          this.pushActivity(
            agent?.id ?? null,
            agent?.name ?? 'Guardrail',
            'guardrail',
            `Anti-Loop Breaker triggered on "${task.title}" after ${task.revisionCount} revisions.`
          );
          this.createApproval({
            projectId: approval.projectId,
            taskId: task.id,
            agentId: approval.agentId,
            title: `Anti-Loop Check: ${task.title}`,
            summary: `Reached max revision limit (${this.state.settings.maxLoopTurns}). Approve to continue or edit directly in the Code Editor.`,
            artifactId: task.artifactId,
            type: 'loop_escalation',
          });
          this.broadcast();
          return this.getSnapshot();
        }
        task.status = 'backlog';
      }

      if (agent) {
        agent.status = 'walking';
        agent.targetZone = agent.deskZone;
        agent.speech = 'Got your feedback! Updating now...';
      }
      this.pushActivity(
        null,
        'Boss',
        'approval',
        `Requested revision on "${approval.title}" & saved note to Company Playbook.`
      );
      this.broadcast();
      void this.runProjectPipeline(approval.projectId, task?.id, cleanNote);
    }

    return this.getSnapshot();
  }

  async chatWithAgent(
    agentId: string,
    message: string,
    attachments?: ImageAttachment[]
  ): Promise<{ reply: string }> {
    const agent = this.state.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error('Agent not found.');

    const prevStatus = agent.status;
    agent.status = 'thinking';
    agent.speech = 'Listening to Boss...';
    this.broadcast();

    const activeProj = this.state.projects.find((p) => p.id === this.state.activeProjectId);
    const agentAi = this.resolveAgentAi(agent);

    const result = await this.runner.chatWithAgent({
      agent,
      message,
      attachments,
      playbook: this.state.playbook,
      projectContext: activeProj ? `${activeProj.title}: ${activeProj.goal}` : '',
      provider: agentAi.provider,
      apiKey: agentAi.apiKey,
      baseUrl: agentAi.baseUrl,
      preferredModel: agentAi.preferredModel,
      reasoningEffort: this.state.settings.reasoningEffort,
    });

    agent.tokensUsed += result.usage.totalTokens;
    agent.estimatedCostUsd = Number(
      (agent.estimatedCostUsd + result.usage.estimatedCostUsd).toFixed(6)
    );
    if (activeProj) {
      activeProj.totalTokens += result.usage.totalTokens;
      activeProj.totalCostUsd = Number(
        (activeProj.totalCostUsd + result.usage.estimatedCostUsd).toFixed(6)
      );
    }

    agent.status = prevStatus === 'thinking' ? 'idle' : prevStatus;
    agent.speech = result.reply.slice(0, 72) + (result.reply.length > 72 ? '…' : '');
    this.pushActivity(agent.id, agent.name, 'chat', `Boss → ${agent.name}: "${message}"`);
    this.pushActivity(agent.id, agent.name, 'chat', `${agent.name}: ${result.reply}`);
    this.broadcast();

    return { reply: result.reply };
  }

  async callStandup(bossDirective?: string): Promise<CompanyStateSnapshot> {
    this.state.standupActive = true;
    this.state.standupMessages = [];

    for (const agent of this.state.agents) {
      agent.status = 'meeting';
      agent.targetZone = 'conference';
      agent.currentZone = 'conference';
      agent.speech = 'Heading to Conference Room!';
    }
    this.pushActivity(
      null,
      'Conference Room',
      'standup',
      bossDirective
        ? `Boss called an All-Hands Standup: "${bossDirective}"`
        : 'Boss called a 1-Minute All-Hands Standup!'
    );
    this.broadcast();

    const activeProj = this.state.projects.find((p) => p.id === this.state.activeProjectId);

    for (const agent of this.state.agents) {
      const myTasks = this.state.tasks.filter(
        (t) => t.assigneeId === agent.id && (!activeProj || t.projectId === activeProj.id)
      );
      const completed = myTasks.filter((t) => t.status === 'completed').length;
      const current = myTasks.find((t) => t.status !== 'completed');

      let update = current
        ? `Standing by on "${current.title}" (${current.status.replace('_', ' ')}). ${completed} done so far.`
        : completed > 0
          ? `Wrapped up all ${completed} assigned stage(s) cleanly — zero blockers!`
          : `At my desk ready for the next project brief, Boss!`;

      const agentAi = this.resolveAgentAi(agent, 'fast');
      const hasAiCreds = !AI_PROVIDERS[agentAi.provider].needsApiKey || Boolean(agentAi.apiKey);

      if (bossDirective && hasAiCreds) {
        const res = await this.runner.chatWithAgent({
          agent,
          message: `We are in a 1-minute team standup. Give a crisp 1-sentence update addressing Boss's directive: "${bossDirective}"`,
          playbook: this.state.playbook,
          projectContext: activeProj ? `${activeProj.title}: ${activeProj.goal}` : '',
          provider: agentAi.provider,
          apiKey: agentAi.apiKey,
          baseUrl: agentAi.baseUrl,
          preferredModel: agentAi.preferredModel,
          reasoningEffort: this.state.settings.reasoningEffort,
        });
        update = res.reply;
        agent.tokensUsed += res.usage.totalTokens;
        agent.estimatedCostUsd = Number(
          (agent.estimatedCostUsd + res.usage.estimatedCostUsd).toFixed(6)
        );
      } else if (bossDirective) {
        throw new Error(
          `Configure your ${AI_PROVIDERS[agentAi.provider].label} API key in AI & Keys first to run live Standup directives.`
        );
      }

      agent.speech = update.slice(0, 68) + (update.length > 68 ? '…' : '');
      this.state.standupMessages.push({
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        message: update,
        timestamp: new Date().toISOString(),
      });
      this.broadcast();
      await sleep(300);
    }

    if (bossDirective?.trim()) {
      this.addPlaybookRule(`Standup directive: ${bossDirective.trim()}`, 'standup');
    }

    return this.getSnapshot();
  }

  endStandup(): CompanyStateSnapshot {
    this.state.standupActive = false;
    for (const agent of this.state.agents) {
      if (agent.status === 'meeting') {
        agent.status = 'idle';
        agent.targetZone = agent.deskZone;
        agent.currentZone = agent.deskZone;
        agent.speech = 'Back to my desk!';
      }
    }
    this.broadcast();
    return this.getSnapshot();
  }

  async exportProjectZip(projectId: string): Promise<{ filename: string; buffer: Buffer }> {
    const project = this.state.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');

    const artifacts = this.state.artifacts.filter((a) => a.projectId === projectId);
    const zip = new JSZip();
    const safeSlug =
      project.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'tac-project';

    zip.file(
      'PROJECT_SUMMARY.md',
      `# ${project.title}\n\n**Goal:** ${project.goal}\n**Status:** ${project.status}\n**Total Tokens:** ${project.totalTokens}\n**Estimated Cost:** $${project.totalCostUsd.toFixed(4)}\n`
    );

    const docsFolder = zip.folder('docs');
    const appFolder = zip.folder('app');

    for (const art of artifacts) {
      const slug = art.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      docsFolder?.file(`${slug}-v${art.version}.md`, art.content);
    }

    // Export the real disk workspace files (includes latest patches & Boss edits!)
    const wsFiles = this.workspace.readWorkspaceFiles(projectId);
    if (wsFiles.length > 0) {
      for (const f of wsFiles) {
        appFolder?.file(f.path, f.content);
      }
    } else {
      for (const art of artifacts) {
        if (art.files?.length) {
          for (const f of art.files) {
            appFolder?.file(f.path, f.content);
          }
        }
      }
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer' });
    return { filename: `${safeSlug}.zip`, buffer };
  }

  /* ==================== PHASE 2 & 3: AGENT CUSTOMIZER, SSH & INTEGRATIONS ==================== */

  updateAgent(agentId: string, patch: AgentUpdateInput): CompanyStateSnapshot {
    const agent = this.state.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error('Agent not found.');
    if (patch.name?.trim()) agent.name = patch.name.trim().slice(0, 28);
    if (patch.role?.trim()) agent.role = patch.role.trim().slice(0, 40);
    if (patch.department?.trim()) agent.department = patch.department.trim().slice(0, 32);
    if (patch.systemPrompt?.trim()) agent.systemPrompt = patch.systemPrompt.trim();
    if (patch.modelTier) agent.modelTier = patch.modelTier;
    if (patch.providerOverride !== undefined) {
      agent.providerOverride =
        patch.providerOverride && AI_PROVIDERS[patch.providerOverride]
          ? patch.providerOverride
          : '';
    }
    if (patch.modelOverride !== undefined) {
      agent.modelOverride = patch.modelOverride.trim().slice(0, 80);
    }
    if (patch.avatar) {
      agent.avatar = { ...agent.avatar, ...patch.avatar };
    }
    const aiLabel = agent.providerOverride
      ? `${AI_PROVIDERS[agent.providerOverride].shortLabel}${agent.modelOverride ? ':' + agent.modelOverride : ''}`
      : agent.modelOverride || agent.modelTier.toUpperCase();
    agent.speech = `Profile updated! Ready as ${agent.role}.`;
    this.pushActivity(
      agent.id,
      agent.name,
      'info',
      `Customized ${agent.name} (${agent.role} · ${aiLabel}).`
    );
    this.broadcast();
    return this.getSnapshot();
  }

  updateExecutionTarget(patch: ExecutionTargetUpdate): CompanyStateSnapshot {
    const updated = this.executionTarget.updateConfig(patch);
    this.pushActivity(
      null,
      'Execution Runner',
      'info',
      updated.mode === 'ssh'
        ? `Switched execution target to Remote SSH (${updated.sshUser}@${updated.sshHost}:${updated.sshPort}).`
        : 'Switched execution target to Local Environment.'
    );
    this.broadcast();
    return this.getSnapshot();
  }

  async testExecutionTarget(): Promise<CompanyStateSnapshot> {
    const tested = await this.executionTarget.testConnection();
    this.pushActivity(
      null,
      'Execution Runner',
      tested.lastTestStatus === 'ok' ? 'info' : 'guardrail',
      tested.lastTestMessage
    );
    this.broadcast();
    return this.getSnapshot();
  }

  updateIntegration(
    provider: IntegrationProvider,
    patch: IntegrationUpdateInput
  ): CompanyStateSnapshot {
    const updated = this.integrations.updateConfig(provider, patch);
    this.pushActivity(
      null,
      updated.label,
      'info',
      `${updated.label} integration ${updated.enabled ? 'enabled' : 'disabled'}.`
    );
    this.broadcast();
    return this.getSnapshot();
  }

  async testIntegration(provider: IntegrationProvider) {
    const activeProj =
      this.state.projects.find((p) => p.id === this.state.activeProjectId) ?? this.state.projects[0];
    const tasks = activeProj
      ? this.state.tasks.filter((t) => t.projectId === activeProj.id)
      : [];
    const out = await this.integrations.testProvider(
      provider,
      this.state.company.name,
      activeProj,
      tasks
    );
    this.pushActivity(
      null,
      provider.toUpperCase(),
      out.result.status === 'error' ? 'guardrail' : 'info',
      out.result.summary
    );
    this.broadcast();
    return { ...out, state: this.getSnapshot() };
  }

  async pushProjectToGitHub(projectId: string) {
    const project = this.state.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const files = this.workspace.readWorkspaceFiles(projectId);
    if (files.length === 0) {
      throw new Error('No workspace files built yet for this project.');
    }
    const qaSummary = this.state.workspaces[projectId]?.lastTestRun ?? null;
    const out = await this.integrations.pushGitHubPR({
      project,
      files,
      qaSummary,
      companyName: this.state.company.name,
    });
    this.pushActivity(
      null,
      'GitHub PR',
      out.result.status === 'error' ? 'guardrail' : 'info',
      out.result.summary
    );
    this.broadcast();
    return { ...out, state: this.getSnapshot() };
  }

  async syncProjectToPmTools(projectId: string) {
    const project = this.state.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const tasks = this.state.tasks
      .filter((t) => t.projectId === projectId)
      .sort((a, b) => a.stageIndex - b.stageIndex);
    const logs = await this.integrations.syncProjectToPmTools(project, tasks);
    this.pushActivity(
      null,
      'PM Sync',
      'info',
      logs.length
        ? `Synced sprint to ${logs.map((l) => l.provider).join(', ')}.`
        : 'Enable ClickUp, Trello, or Linear in Connect tab to sync sprint cards.'
    );
    this.broadcast();
    return { logs, state: this.getSnapshot() };
  }
}
