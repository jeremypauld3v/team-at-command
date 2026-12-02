export type BlueprintId = 'software-dev' | 'marketing-agency' | 'custom';

export type OfficeTheme = 'daylight' | 'golden' | 'night';

export type WeatherMode = 'auto' | 'clear' | 'rain' | 'storm' | 'snow' | 'sakura';

export type AgentStatus =
  | 'idle'
  | 'walking'
  | 'thinking'
  | 'working'
  | 'handoff'
  | 'meeting'
  | 'blocked'
  | 'waiting_approval';

export type ZoneId =
  | 'desk-0'
  | 'desk-1'
  | 'desk-2'
  | 'desk-3'
  | 'desk-4'
  | 'desk-5'
  | 'conference'
  | 'ceo-desk'
  | 'lounge'
  | 'sleep'
  | 'gym';

export interface AgentAvatar {
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  accent: string;
  hairStyle: 'short' | 'bob' | 'spiky' | 'bun' | 'curly';
  accessory?: 'glasses' | 'headphones' | 'cap' | 'none';
}

export type AiProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'deepseek'
  | 'ollama';

export interface AgentProfile {
  id: string;
  companyId: string;
  name: string;
  role: string;
  department: string;
  systemPrompt: string;
  modelTier: 'fast' | 'pro';
  providerOverride?: AiProviderId | '';
  modelOverride?: string;
  deskZone: ZoneId;
  avatar: AgentAvatar;
  status: AgentStatus;
  currentZone: ZoneId;
  targetZone: ZoneId;
  speech: string;
  carryingItem: string | null;
  progress: number; // 0..100
  tokensUsed: number;
  estimatedCostUsd: number;
  currentTaskId: string | null;
}

export interface AgentUpdateInput {
  name?: string;
  role?: string;
  department?: string;
  systemPrompt?: string;
  modelTier?: 'fast' | 'pro';
  providerOverride?: AiProviderId | '';
  modelOverride?: string;
  avatar?: Partial<AgentAvatar>;
}

export type TaskStatus =
  | 'backlog'
  | 'in_progress'
  | 'waiting_approval'
  | 'needs_boss_input'
  | 'completed';

export type BuildMode = 'full' | 'fast';

export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  dataUrl: string;
  width: number;
  height: number;
}

export interface LiveStreamStatus {
  projectId: string;
  agentId: string;
  agentName: string;
  taskTitle: string;
  phase: 'thinking' | 'writing';
  thoughtText: string;
  outputText: string;
  thoughtChars: number;
  outputChars: number;
  startedAt: number;
  updatedAt: number;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  stageIndex: number;
  title: string;
  description: string;
  assigneeId: string;
  status: TaskStatus;
  revisionCount: number;
  maxRevisions: number;
  artifactId: string | null;
  stageKind?: 'plan' | 'doc' | 'code' | 'qa';
  stageGate?: 'plan_gate' | 'deliverable_gate';
  attachments?: ImageAttachment[];
  createdAt: string;
  updatedAt: string;
}

export type ArtifactType = 'markdown' | 'code-bundle' | 'qa-report' | 'plan';

export interface CodeFile {
  path: string;
  language: string;
  content: string;
}

export interface ProjectArtifact {
  id: string;
  projectId: string;
  taskId: string;
  authorAgentId: string;
  title: string;
  type: ArtifactType;
  content: string;
  files?: CodeFile[];
  previewHtml?: string;
  version: number;
  createdAt: string;
}

export type ApprovalStatus = 'pending' | 'approved' | 'revision_requested';

export interface BossApproval {
  id: string;
  projectId: string;
  taskId: string;
  agentId: string;
  title: string;
  summary: string;
  artifactId: string | null;
  type: 'plan_gate' | 'deliverable_gate' | 'budget_gate' | 'loop_escalation';
  status: ApprovalStatus;
  bossNote?: string;
  createdAt: string;
}

export interface PlaybookRule {
  id: string;
  companyId: string;
  rule: string;
  source: 'boss_feedback' | 'manual' | 'standup';
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  agentId: string | null;
  agentName: string;
  type: 'info' | 'handoff' | 'approval' | 'standup' | 'guardrail' | 'chat';
  message: string;
}

export interface ProjectGitHubBinding {
  repo: string;
  branch: string;
  targetPath: string;
  pushMode: 'commit' | 'pr';
  livePagesUrl?: string;
  lastSyncedSha?: string;
  lastCommitUrl?: string;
  lastPrUrl?: string;
  lastSyncedAt?: string;
}

export interface ProjectSettingsUpdate {
  title?: string;
  goal?: string;
  projectRules?: string;
  github?: ProjectGitHubBinding | null;
}

export interface GitHubAccountStatus {
  connected: boolean;
  login: string;
  name?: string;
  avatarUrl?: string;
  maskedToken: string;
}

export interface GitHubRepoSummary {
  fullName: string;
  name: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  description?: string;
  hasPages?: boolean;
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  companyId: string;
  title: string;
  goal: string;
  status: 'active' | 'paused_budget' | 'paused_approval' | 'completed';
  buildMode?: BuildMode;
  projectRules?: string;
  github?: ProjectGitHubBinding;
  attachments?: ImageAttachment[];
  totalTokens: number;
  totalCostUsd: number;
  createdAt: string;
}

export interface ProviderKeyStatus {
  hasKey: boolean;
  masked: string;
}

export type ReasoningEffort = 'auto' | 'low' | 'medium' | 'high' | 'xhigh';

export interface CompanySettings {
  mode: 'live';
  aiProvider: AiProviderId;
  customBaseUrl: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  providerKeys: Record<AiProviderId, ProviderKeyStatus>;
  fastModel: string;
  proModel: string;
  reasoningEffort: ReasoningEffort;
  budgetCapUsd: number;
  maxLoopTurns: number;
  requirePlanApproval: boolean;
  requireFinalApproval: boolean;
  lastAiTestStatus?: 'untested' | 'ok' | 'error';
  lastAiTestMessage?: string;
}

export interface FileDiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

export interface FileDiffEntry {
  path: string;
  added: number;
  removed: number;
  lines: FileDiffLine[];
  timestamp: string;
  author: string;
}

export interface TerminalLogEntry {
  id: string;
  projectId: string;
  agentName: string;
  command: string;
  output: string;
  status: 'running' | 'pass' | 'fail' | 'info';
  durationMs?: number;
  timestamp: string;
}

export interface WorkspaceTestSummary {
  passed: boolean;
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  errors: string[];
  ranAt: string;
}

export interface ProjectWorkspaceState {
  projectId: string;
  rootPath: string;
  files: CodeFile[];
  previewHtml: string | null;
  diffs: FileDiffEntry[];
  lastTestRun: WorkspaceTestSummary | null;
}

/* ==================== PHASE 3: EXECUTION TARGET (LOCAL vs SSH) ==================== */
export interface ExecutionTargetPublic {
  mode: 'local' | 'ssh';
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshKeyPath: string;
  remoteBaseDir: string;
  lastTestStatus: 'untested' | 'ok' | 'error';
  lastTestMessage: string;
  lastTestedAt: string | null;
  capabilities: {
    os: string;
    nodeVersion: string;
  };
}

export interface ExecutionTargetUpdate {
  mode?: 'local' | 'ssh';
  sshHost?: string;
  sshPort?: number;
  sshUser?: string;
  sshKeyPath?: string;
  remoteBaseDir?: string;
}

/* ==================== PHASE 3: INTEGRATIONS HUB ==================== */
export type IntegrationProvider =
  | 'github'
  | 'discord'
  | 'clickup'
  | 'trello'
  | 'slack'
  | 'linear'
  | 'webhook';

export interface IntegrationConfigPublic {
  provider: IntegrationProvider;
  label: string;
  category: 'code' | 'pm' | 'chat' | 'automation';
  description: string;
  enabled: boolean;
  configured: boolean;
  autoSync: boolean;
  /** Non-secret target fields (e.g. repo, listId, boardId, teamId, branch) */
  fields: Record<string, string>;
  /** Masked secret indicators (e.g. token -> "ghp_••••••1234") */
  maskedSecrets: Record<string, string>;
  lastStatus: 'idle' | 'ok' | 'error' | 'dry_run';
  lastMessage: string;
  lastSyncedAt: string | null;
}

export interface IntegrationUpdateInput {
  enabled?: boolean;
  autoSync?: boolean;
  fields?: Record<string, string>;
  secrets?: Record<string, string>;
}

export interface IntegrationDeliveryLog {
  id: string;
  provider: IntegrationProvider;
  event: string;
  status: 'ok' | 'error' | 'dry_run';
  summary: string;
  externalUrl?: string;
  timestamp: string;
}

export interface CompanyStateSnapshot {
  company: {
    id: string;
    name: string;
    blueprintId: BlueprintId;
    tagline: string;
  };
  agents: AgentProfile[];
  projects: ProjectRecord[];
  activeProjectId: string | null;
  tasks: ProjectTask[];
  artifacts: ProjectArtifact[];
  approvals: BossApproval[];
  playbook: PlaybookRule[];
  activity: ActivityEvent[];
  workspaces: Record<string, ProjectWorkspaceState>;
  terminalLogs: TerminalLogEntry[];
  settings: CompanySettings;
  executionTarget: ExecutionTargetPublic;
  integrations: IntegrationConfigPublic[];
  integrationLogs: IntegrationDeliveryLog[];
  standupActive: boolean;
  standupMessages: Array<{
    agentId: string;
    agentName: string;
    role: string;
    message: string;
    timestamp: string;
  }>;
}
