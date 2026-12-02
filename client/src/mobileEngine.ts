import type {
  ActivityEvent,
  AgentProfile,
  AgentUpdateInput,
  AiProviderId,
  BlueprintId,
  BossApproval,
  BuildMode,
  CodeFile,
  CompanyStateSnapshot,
  ExecutionTargetUpdate,
  FileDiffEntry,
  FileDiffLine,
  ImageAttachment,
  IntegrationConfigPublic,
  IntegrationDeliveryLog,
  IntegrationProvider,
  IntegrationUpdateInput,
  LiveStreamStatus,
  ProjectArtifact,
  ProjectGitHubBinding,
  ProjectRecord,
  ProjectSettingsUpdate,
  ProjectTask,
  ProviderKeyStatus,
  ReasoningEffort,
  ZoneId,
} from '../../shared/types';
import { AI_PROVIDERS } from '../../shared/aiProviders';
import {
  enableGitHubPages,
  getSavedGitHubToken,
  pullGitHubRepoFiles,
  pushFilesToGitHub,
  saveGitHubToken,
  verifyGitHubToken,
} from './githubClient';
import {
  idbFlush,
  idbGet,
  idbSet,
  type ProjectAgentVisualState,
  type TacBackupPayload,
  type TacMultiBlueprintStore,
} from './storage';

const LEGACY_STATE_KEY = 'tac_mobile_state_v1';
const MULTI_STATE_KEY = 'tac_multi_state_v2';
const SECRETS_KEY = 'tac_mobile_secrets_v1';
const SECRETS_IDB_KEY = 'tac_mobile_secrets_v2';

interface LocalSecrets {
  aiKeys: Record<AiProviderId, string>;
  integrationSecrets: Record<IntegrationProvider, Record<string, string>>;
}

interface BlueprintDef {
  id: BlueprintId;
  name: string;
  tagline: string;
  playbook: string[];
  agents: Array<{
    id: string;
    name: string;
    role: string;
    department: string;
    systemPrompt: string;
    modelTier: 'fast' | 'pro';
    deskZone: ZoneId;
    avatar: AgentProfile['avatar'];
  }>;
  stages: Array<{
    title: string;
    description: string;
    roleIdx: number;
    kind: 'plan' | 'doc' | 'code' | 'qa';
    gate?: 'plan_gate' | 'deliverable_gate';
  }>;
}

const BLUEPRINTS: Record<BlueprintId, BlueprintDef> = {
  'software-dev': {
    id: 'software-dev',
    name: 'Dev Studio',
    tagline: '2.5D Autonomous Software Engineering Team',
    playbook: [
      'Separate core business logic into core.mjs for clean unit testing.',
      'Build mobile-first responsive UIs with clean tactile controls.',
    ],
    agents: [
      {
        id: 'alex',
        name: 'Alex',
        role: 'Product Manager',
        department: 'Product',
        systemPrompt: 'You are Alex, a sharp Product Manager. Write crisp PRDs, user stories, and acceptance criteria.',
        modelTier: 'fast',
        deskZone: 'desk-0',
        avatar: { skin: '#f6cca3', hair: '#2e1f16', shirt: '#2b7a9b', pants: '#27303d', accent: '#fbbf24', hairStyle: 'short', accessory: 'glasses' },
      },
      {
        id: 'maya',
        name: 'Maya',
        role: 'Solutions Architect',
        department: 'Engineering',
        systemPrompt: 'You are Maya, Lead Architect. Design clean modular file structures, state flows, and edge-case specs.',
        modelTier: 'pro',
        deskZone: 'desk-1',
        avatar: { skin: '#eab78c', hair: '#1d1524', shirt: '#2f856b', pants: '#252f38', accent: '#f59e0b', hairStyle: 'bun', accessory: 'none' },
      },
      {
        id: 'kai',
        name: 'Kai',
        role: 'UI/UX Designer',
        department: 'Design',
        systemPrompt: 'You are Kai, UI/UX Designer. Craft crisp typography, mobile ergonomics, and clear visual hierarchy.',
        modelTier: 'fast',
        deskZone: 'desk-2',
        avatar: { skin: '#f8d2ae', hair: '#6b3818', shirt: '#d95d39', pants: '#2f353d', accent: '#fde047', hairStyle: 'spiky', accessory: 'cap' },
      },
      {
        id: 'dev',
        name: 'Dev',
        role: 'Full-Stack Engineer',
        department: 'Engineering',
        systemPrompt: 'You are Dev, Full-Stack Engineer. Build complete, bug-free multi-file web apps with clean HTML/CSS/JS.',
        modelTier: 'pro',
        deskZone: 'desk-3',
        avatar: { skin: '#d89d70', hair: '#18181b', shirt: '#3f5a69', pants: '#1f2429', accent: '#34d399', hairStyle: 'curly', accessory: 'headphones' },
      },
      {
        id: 'tess',
        name: 'Tess',
        role: 'QA Engineer',
        department: 'Quality',
        systemPrompt: 'You are Tess, QA Lead. Verify syntax, edge cases, mobile layouts, and functional tests rigorously.',
        modelTier: 'fast',
        deskZone: 'desk-4',
        avatar: { skin: '#f2c49e', hair: '#733f24', shirt: '#c05675', pants: '#2b323d', accent: '#7dd3fc', hairStyle: 'bob', accessory: 'glasses' },
      },
    ],
    stages: [
      { title: 'Product Brief & PRD', description: 'Define MVP scope, user flows, and acceptance criteria.', roleIdx: 0, kind: 'plan', gate: 'plan_gate' },
      { title: 'System Architecture', description: 'Design file structure, data model, and component boundaries.', roleIdx: 1, kind: 'doc' },
      { title: 'UI/UX Polish Spec', description: 'Specify layout, color palette, and responsive ergonomics.', roleIdx: 2, kind: 'doc' },
      { title: 'Multi-File Codebase', description: 'Implement interactive HTML/CSS/JS workspace and unit tests.', roleIdx: 3, kind: 'code' },
      { title: 'QA Verification & Sign-Off', description: 'Run workspace syntax & logic checks and package deliverable.', roleIdx: 4, kind: 'qa', gate: 'deliverable_gate' },
    ],
  },
  'marketing-agency': {
    id: 'marketing-agency',
    name: 'Growth Agency',
    tagline: '2.5D Creative Campaign & Growth Studio',
    playbook: ['Open every hook with a clear, scroll-stopping benefit in the first line.'],
    agents: [
      {
        id: 'mira',
        name: 'Mira',
        role: 'Creative Director',
        department: 'Leadership',
        systemPrompt: 'You are Mira, Creative Director. Set bold positioning, campaign angles, and brand tone.',
        modelTier: 'fast',
        deskZone: 'desk-0',
        avatar: { skin: '#e8b892', hair: '#22181c', shirt: '#c84b4e', pants: '#2b2d42', accent: '#fbbf24', hairStyle: 'bob', accessory: 'glasses' },
      },
      {
        id: 'scout',
        name: 'Scout',
        role: 'Market Researcher',
        department: 'Strategy',
        systemPrompt: 'You are Scout, Market Researcher. Uncover audience pain points, competitor gaps, and pricing hooks.',
        modelTier: 'fast',
        deskZone: 'desk-1',
        avatar: { skin: '#f4cba3', hair: '#4a3222', shirt: '#2a9d8f', pants: '#264653', accent: '#fcd34d', hairStyle: 'short', accessory: 'none' },
      },
      {
        id: 'pen',
        name: 'Pen',
        role: 'Lead Copywriter',
        department: 'Content',
        systemPrompt: 'You are Pen, Lead Copywriter. Write landing pages, ad copy, and launch emails that convert.',
        modelTier: 'pro',
        deskZone: 'desk-2',
        avatar: { skin: '#d9a074', hair: '#1b1b1e', shirt: '#ea6c48', pants: '#343a40', accent: '#fef08a', hairStyle: 'curly', accessory: 'headphones' },
      },
      {
        id: 'vibe',
        name: 'Vibe',
        role: 'Growth Strategist',
        department: 'Growth',
        systemPrompt: 'You are Vibe, Growth Strategist. Build channel rollout schedules, KPI funnels, and A/B test plans.',
        modelTier: 'fast',
        deskZone: 'desk-3',
        avatar: { skin: '#f5cda8', hair: '#6c3c1e', shirt: '#3f769c', pants: '#1d3557', accent: '#fbbf24', hairStyle: 'spiky', accessory: 'cap' },
      },
    ],
    stages: [
      { title: 'Campaign Brief', description: 'Define target persona, core message, and campaign KPIs.', roleIdx: 0, kind: 'plan', gate: 'plan_gate' },
      { title: 'Audience Insights', description: 'Map customer objections, triggers, and differentiation.', roleIdx: 1, kind: 'doc' },
      { title: 'Launch Copy & Landing Kit', description: 'Deliver high-converting landing preview and channel rollout.', roleIdx: 2, kind: 'code', gate: 'deliverable_gate' },
    ],
  },
  custom: {
    id: 'custom',
    name: 'Custom HQ',
    tagline: 'Flexible 2.5D Operations & Advisory Team',
    playbook: ['Keep deliverables actionable, clear, and concise.'],
    agents: [
      {
        id: 'chief',
        name: 'Chief',
        role: 'Operations Lead',
        department: 'Management',
        systemPrompt: 'You are Chief, Operations Lead. Turn goals into clear step-by-step execution roadmaps.',
        modelTier: 'fast',
        deskZone: 'desk-0',
        avatar: { skin: '#ecc09c', hair: '#2b1e16', shirt: '#3d5a80', pants: '#293241', accent: '#fbbf24', hairStyle: 'short', accessory: 'glasses' },
      },
      {
        id: 'nova',
        name: 'Nova',
        role: 'Execution Specialist',
        department: 'Operations',
        systemPrompt: 'You are Nova, Execution Specialist. Deliver practical templates, SOPs, and interactive trackers.',
        modelTier: 'pro',
        deskZone: 'desk-1',
        avatar: { skin: '#e0ac82', hair: '#1c1917', shirt: '#2a9d8f', pants: '#2b303a', accent: '#fcd34d', hairStyle: 'bun', accessory: 'headphones' },
      },
    ],
    stages: [
      { title: 'Execution Roadmap', description: 'Break the directive into clear milestones and owners.', roleIdx: 0, kind: 'plan', gate: 'plan_gate' },
      { title: 'Deliverables & Tracker', description: 'Produce ready-to-use SOPs and an interactive tracker.', roleIdx: 1, kind: 'code', gate: 'deliverable_gate' },
    ],
  },
};

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function maskSecret(val: string): string {
  const s = (val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 6)}••••••${s.slice(-4)}`;
}

function defaultSecrets(): LocalSecrets {
  return {
    aiKeys: { gemini: '', openai: '', anthropic: '', openrouter: '', deepseek: '', ollama: '' },
    integrationSecrets: {
      github: {},
      discord: {},
      clickup: {},
      trello: {},
      slack: {},
      linear: {},
      webhook: {},
    },
  };
}

function defaultIntegrations(): IntegrationConfigPublic[] {
  return [
    {
      provider: 'github',
      label: 'GitHub PRs',
      category: 'code',
      description: 'Commit workspace files and open Pull Requests (Boss-gated).',
      enabled: false,
      configured: false,
      autoSync: false,
      fields: { repo: '', baseBranch: 'main' },
      maskedSecrets: {},
      lastStatus: 'idle',
      lastMessage: 'Not configured yet',
      lastSyncedAt: null,
    },
    {
      provider: 'discord',
      label: 'Discord',
      category: 'chat',
      description: 'Post rich Embed notifications for Approvals, QA runs, and ships.',
      enabled: false,
      configured: false,
      autoSync: true,
      fields: { channelLabel: '#tac-office' },
      maskedSecrets: {},
      lastStatus: 'idle',
      lastMessage: 'Not configured yet',
      lastSyncedAt: null,
    },
    {
      provider: 'clickup',
      label: 'ClickUp',
      category: 'pm',
      description: 'Sync sprint tasks directly into your ClickUp List.',
      enabled: false,
      configured: false,
      autoSync: false,
      fields: { listId: '' },
      maskedSecrets: {},
      lastStatus: 'idle',
      lastMessage: 'Not configured yet',
      lastSyncedAt: null,
    },
    {
      provider: 'trello',
      label: 'Trello',
      category: 'pm',
      description: 'Create and track sprint cards on a Trello board.',
      enabled: false,
      configured: false,
      autoSync: false,
      fields: { listId: '' },
      maskedSecrets: {},
      lastStatus: 'idle',
      lastMessage: 'Not configured yet',
      lastSyncedAt: null,
    },
    {
      provider: 'slack',
      label: 'Slack',
      category: 'chat',
      description: 'Send Block Kit updates to your Slack channel.',
      enabled: false,
      configured: false,
      autoSync: true,
      fields: { channelLabel: '#engineering' },
      maskedSecrets: {},
      lastStatus: 'idle',
      lastMessage: 'Not configured yet',
      lastSyncedAt: null,
    },
    {
      provider: 'linear',
      label: 'Linear',
      category: 'pm',
      description: 'Create engineering issues in Linear automatically.',
      enabled: false,
      configured: false,
      autoSync: false,
      fields: { teamId: '' },
      maskedSecrets: {},
      lastStatus: 'idle',
      lastMessage: 'Not configured yet',
      lastSyncedAt: null,
    },
    {
      provider: 'webhook',
      label: 'Custom Webhook',
      category: 'automation',
      description: 'Send JSON webhooks to n8n, Zapier, or Make.',
      enabled: false,
      configured: false,
      autoSync: true,
      fields: { targetLabel: 'Automation Hook' },
      maskedSecrets: {},
      lastStatus: 'idle',
      lastMessage: 'Not configured yet',
      lastSyncedAt: null,
    },
  ];
}

function buildProviderKeyStatuses(keys: Record<AiProviderId, string>): Record<AiProviderId, ProviderKeyStatus> {
  const out = {} as Record<AiProviderId, ProviderKeyStatus>;
  (Object.keys(AI_PROVIDERS) as AiProviderId[]).forEach((pid) => {
    const raw = keys[pid] || '';
    const spec = AI_PROVIDERS[pid];
    out[pid] = {
      hasKey: !spec.needsApiKey || Boolean(raw.trim()),
      masked: spec.needsApiKey ? maskSecret(raw) : 'No key required',
    };
  });
  return out;
}

function buildPreviewHtml(files: CodeFile[]): string | null {
  const index = files.find((f) => f.path === 'index.html');
  if (!index) return null;
  const byPath = new Map(files.map((f) => [f.path.replace(/^\.\//, ''), f.content]));
  let html = index.content;

  html = html.replace(
    /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (match, href: string) => {
      const key = href.replace(/^\.\//, '');
      const css = byPath.get(key);
      return css !== undefined ? `<style data-file="${key}">\n${css}\n</style>` : match;
    }
  );

  html = html.replace(
    /<script\b([^>]*)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (match, before: string, src: string, after: string) => {
      const key = src.replace(/^\.\//, '');
      const js = byPath.get(key);
      if (js === undefined) return match;
      const attrs = `${before} ${after}`.toLowerCase();
      const cleanedJs = js
        .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
        .replace(/^\s*export\s+(default\s+)?/gm, '');
      const coreMatch = js.match(/from\s+['"]\.\/([^'"]+)['"]/);
      const coreKey = coreMatch?.[1] || (byPath.has('core.mjs') ? 'core.mjs' : '');
      const coreContent =
        coreKey && coreKey !== key && (attrs.includes('module') || Boolean(coreMatch))
          ? byPath.get(coreKey)
          : undefined;
      const cleanedCore = coreContent
        ? coreContent.replace(/^\s*export\s+(default\s+)?/gm, '') + '\n'
        : '';
      return `<script data-file="${key}">\n${cleanedCore}${cleanedJs}\n</script>`;
    }
  );

  const bridgeScript = `<script data-tac-bridge="1">(function(){function s(m,u,l){try{window.parent.postMessage({type:"tac-preview-error",message:String(m||"Runtime error"),source:String(u||""),line:Number(l||0)},"*");}catch(_e){}}window.addEventListener("error",function(e){s(e.message||(e.error&&e.error.message)||"Uncaught error",e.filename||"",e.lineno||0);});window.addEventListener("unhandledrejection",function(e){var r=e.reason;s("Unhandled Promise rejection: "+(r&&r.message?r.message:String(r)),"",0);});var ce=console.error;console.error=function(){try{var p=[];for(var i=0;i<arguments.length;i++){var a=arguments[i];p.push(a instanceof Error?(a.stack||a.message):typeof a==="object"?JSON.stringify(a):String(a));}s(p.join(" "),"console.error",0);}catch(_e){}if(ce)return ce.apply(console,arguments);};})();</script>`;
  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${bridgeScript}`);
  } else {
    html = `${bridgeScript}\n${html}`;
  }
  return html;
}

function computeDiff(path: string, oldText: string | null, newText: string, author: string): FileDiffEntry {
  const oldLines = oldText === null ? [] : oldText.split('\n');
  const newLines = newText.split('\n');
  const lines: FileDiffLine[] = [];
  let added = 0;
  let removed = 0;
  if (oldText === null) {
    newLines.slice(0, 24).forEach((t) => {
      lines.push({ type: 'add', text: t });
    });
    added = newLines.length;
  } else {
    const max = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < max; i++) {
      if (oldLines[i] === newLines[i]) {
        if (lines.length < 28 && oldLines[i] !== undefined) lines.push({ type: 'same', text: oldLines[i] });
      } else {
        if (oldLines[i] !== undefined) {
          removed++;
          lines.push({ type: 'del', text: oldLines[i] });
        }
        if (newLines[i] !== undefined) {
          added++;
          lines.push({ type: 'add', text: newLines[i] });
        }
      }
    }
  }
  return { path, added, removed, lines: lines.slice(0, 36), timestamp: nowIso(), author };
}

function inferLanguageFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  return 'text';
}

function parseMultiFileCodeResponse(text: string): { summary: string; files: CodeFile[] } {
  // 1. Try JSON payload {"summary":"...","files":[...]}
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as { summary?: string; files?: Partial<CodeFile>[] };
      if (Array.isArray(parsed.files) && parsed.files.length > 0) {
        const cleanFiles: CodeFile[] = parsed.files
          .filter((f) => typeof f?.path === 'string' && typeof f?.content === 'string' && f.path.trim().length > 0)
          .map((f) => ({
            path: String(f.path).trim().replace(/^\/+/, ''),
            language: String(f.language || inferLanguageFromPath(String(f.path))),
            content: String(f.content),
          }));
        if (cleanFiles.length > 0) {
          return {
            summary: parsed.summary?.trim() || 'Generated live multi-file workspace.',
            files: cleanFiles,
          };
        }
      }
    } catch {
      // Fall through to fenced code block parsing
    }
  }

  // 2. Fallback parser for fenced code blocks (```file:path or ```html / ```css / ```js)
  const files: CodeFile[] = [];
  const seen = new Set<string>();
  const fenceRe = /```([^\n`]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(text)) !== null) {
    const meta = (match[1] || '').trim();
    const content = (match[2] || '').trim();
    if (!content) continue;
    let filePath = '';
    const filePrefix = meta.match(/(?:file:|path:)?\s*([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)/);
    if (filePrefix) {
      filePath = filePrefix[1].replace(/^\/+/, '');
    } else if (/^html$/i.test(meta) && !seen.has('index.html')) {
      filePath = 'index.html';
    } else if (/^css$/i.test(meta) && !seen.has('styles.css')) {
      filePath = 'styles.css';
    } else if (/^(?:js|javascript|mjs)$/i.test(meta) && !seen.has('app.js')) {
      filePath = 'app.js';
    }
    if (filePath && !seen.has(filePath)) {
      seen.add(filePath);
      files.push({
        path: filePath,
        language: inferLanguageFromPath(filePath),
        content,
      });
    }
  }

  if (files.length === 0) {
    throw new Error(
      'AI response did not include valid code files. Retry or switch to a stronger Pro model in AI & Keys.'
    );
  }
  return {
    summary: 'Generated live multi-file workspace.',
    files,
  };
}

const GEMINI_MOBILE_FALLBACKS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
];

function buildMobileGeminiThinkingConfig(
  model: string,
  effort?: ReasoningEffort
): Record<string, unknown> | undefined {
  if (!effort || effort === 'auto') return undefined;
  if (/gemini-(3|4)/i.test(model)) {
    return { thinkingLevel: effort === 'xhigh' ? 'EXTRA_HIGH' : effort.toUpperCase() };
  }
  if (/gemini-2\.5/i.test(model)) {
    return {
      thinkingBudget:
        effort === 'low' ? 1024 : effort === 'medium' ? 4096 : effort === 'high' ? 12288 : 24576,
    };
  }
  return undefined;
}

function extractDataUrlParts(dataUrl: string): { mimeType: string; data: string } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}

function getStreamingFetch(provider: AiProviderId): typeof fetch {
  if (typeof window !== 'undefined' && provider !== 'ollama') {
    const capFetch = (window as unknown as { CapacitorWebFetch?: typeof fetch }).CapacitorWebFetch;
    if (typeof capFetch === 'function') {
      return capFetch.bind(window);
    }
  }
  return fetch.bind(globalThis);
}

async function consumeSseResponse(
  res: Response,
  onEventJson: (obj: Record<string, unknown>) => void
): Promise<void> {
  if (!res.body) throw new Error('ReadableStream body unavailable');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        onEventJson(JSON.parse(payload) as Record<string, unknown>);
      } catch {
        // ignore partial/comment event
      }
    }
  }
  const tail = buf.trim();
  if (tail.startsWith('data:')) {
    const payload = tail.slice(5).trim();
    if (payload && payload !== '[DONE]') {
      try {
        onEventJson(JSON.parse(payload) as Record<string, unknown>);
      } catch {
        // ignore
      }
    }
  }
}

export interface StreamChunkUpdate {
  phase: 'thinking' | 'writing';
  thoughtText: string;
  outputText: string;
}

async function callDirectAiProvider(params: {
  provider: AiProviderId;
  apiKey: string;
  customBaseUrl: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  attachments?: ImageAttachment[];
  maxTokens?: number;
  reasoningEffort?: ReasoningEffort;
  onStream?: (update: StreamChunkUpdate) => void;
}): Promise<{ text: string; tokens: number; costUsd: number; modelUsed: string }> {
  const spec = AI_PROVIDERS[params.provider];
  if (spec.needsApiKey && !params.apiKey.trim()) {
    throw new Error(`No API key set for ${spec.label}. Open AI & Keys to paste your key.`);
  }
  const base = (params.customBaseUrl || spec.defaultBaseUrl).replace(/\/+$/, '');
  const effort = params.reasoningEffort && params.reasoningEffort !== 'auto' ? params.reasoningEffort : undefined;
  const baseMax = params.maxTokens ?? 2048;
  const maxTokens =
    effort === 'xhigh'
      ? Math.max(baseMax, 16384)
      : effort === 'high'
        ? Math.max(baseMax, 8192)
        : baseMax;
  const validAttachments = (params.attachments ?? [])
    .map((a) => ({ att: a, parsed: extractDataUrlParts(a.dataUrl) }))
    .filter((x): x is { att: ImageAttachment; parsed: { mimeType: string; data: string } } => Boolean(x.parsed));

  const canStream =
    Boolean(params.onStream) &&
    typeof ReadableStream !== 'undefined' &&
    !(params.provider === 'ollama' && typeof window !== 'undefined' && (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

  if (params.provider === 'gemini') {
    const thinkingConfig = buildMobileGeminiThinkingConfig(params.model, effort);
    const userParts: Array<Record<string, unknown>> = [
      { text: params.userPrompt },
      ...validAttachments.map((x) => ({
        inlineData: { mimeType: x.parsed.mimeType, data: x.parsed.data },
      })),
    ];

    if (canStream) {
      const streamUrl = `${base}/v1beta/models/${encodeURIComponent(params.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(params.apiKey.trim())}`;
      const sFetch = getStreamingFetch('gemini');
      const postStream = async (customThinking?: Record<string, unknown>, includeThoughts = true) => {
        const generationConfig: Record<string, unknown> = {
          temperature: 0.4,
          maxOutputTokens: maxTokens,
        };
        if (customThinking) {
          generationConfig.thinkingConfig = includeThoughts
            ? { ...customThinking, includeThoughts: true }
            : customThinking;
        }
        return sFetch(streamUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: params.systemPrompt }] },
            contents: [{ role: 'user', parts: userParts }],
            generationConfig,
          }),
        });
      };

      let sRes: Response | null = null;
      try {
        sRes = await postStream(thinkingConfig, true);
        if (!sRes.ok && sRes.status === 400 && effort === 'xhigh') {
          sRes = await postStream(buildMobileGeminiThinkingConfig(params.model, 'high'), true);
        }
        if (!sRes.ok && sRes.status === 400 && thinkingConfig) {
          sRes = await postStream(undefined, false);
        }
      } catch (err) {
        // If CapacitorWebFetch hit a WebView quirk while native fetch works, fall through only if CapacitorWebFetch is active
        const hasCapFetch = typeof window !== 'undefined' && Boolean((window as unknown as { CapacitorWebFetch?: unknown }).CapacitorWebFetch);
        if (!hasCapFetch) throw err;
        sRes = null;
      }

      if (sRes && sRes.ok && sRes.body && (sRes.headers.get('content-type') || '').includes('event-stream')) {
        let thoughtAcc = '';
        let outAcc = '';
        let totalTokens = 0;
        await consumeSseResponse(sRes, (obj) => {
          const cands = obj.candidates as Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> | undefined;
          const parts = cands?.[0]?.content?.parts ?? [];
          for (const p of parts) {
            if (p.thought && typeof p.text === 'string') {
              thoughtAcc += p.text;
              params.onStream?.({ phase: 'thinking', thoughtText: thoughtAcc, outputText: outAcc });
            } else if (typeof p.text === 'string' && p.text) {
              outAcc += p.text;
              params.onStream?.({ phase: 'writing', thoughtText: thoughtAcc, outputText: outAcc });
            }
          }
          const usage = obj.usageMetadata as { totalTokenCount?: number } | undefined;
          if (usage?.totalTokenCount) totalTokens = Number(usage.totalTokenCount);
        });
        const cleanOut = (outAcc || thoughtAcc).trim();
        if (cleanOut) {
          const tokens = totalTokens || Math.ceil((cleanOut.length + thoughtAcc.length) / 3);
          return { text: cleanOut, tokens, costUsd: (tokens / 1_000_000) * 0.45, modelUsed: params.model };
        }
      } else if (sRes && !sRes.ok) {
        const errData = await sRes.json().catch(() => ({}));
        throw new Error((errData as { error?: { message?: string } })?.error?.message || `Gemini HTTP ${sRes.status}`);
      }
    }

    const url = `${base}/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey.trim())}`;
    const postGemini = async (customThinking?: Record<string, unknown>) => {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.4,
        maxOutputTokens: maxTokens,
      };
      if (customThinking) {
        generationConfig.thinkingConfig = customThinking;
      }
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: [{ role: 'user', parts: userParts }],
          generationConfig,
        }),
      });
    };

    let res = await postGemini(thinkingConfig);
    if (!res.ok && res.status === 400 && effort === 'xhigh') {
      res = await postGemini(buildMobileGeminiThinkingConfig(params.model, 'high'));
    }
    if (!res.ok && res.status === 400 && thinkingConfig) {
      res = await postGemini(undefined);
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
    const cand = data?.candidates?.[0];
    const parts = (cand?.content?.parts ?? []) as Array<{ text?: string; thought?: boolean }>;
    const visibleParts = parts.filter((p) => !p.thought && typeof p.text === 'string');
    const text = (visibleParts.length ? visibleParts : parts)
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (!text) {
      const reason = cand?.finishReason ? ` (${cand.finishReason})` : '';
      throw new Error(`Gemini (${params.model}) returned empty output${reason}`);
    }
    const tokens = Number(data?.usageMetadata?.totalTokenCount || Math.ceil(text.length / 3));
    return { text, tokens, costUsd: (tokens / 1_000_000) * 0.45, modelUsed: params.model };
  }

  if (params.provider === 'anthropic') {
    const supportsThinking = Boolean(
      effort && /claude-(3-7|sonnet-4|opus-4|haiku-4)/i.test(params.model)
    );
    const budgetTokens =
      effort === 'low' ? 1024 : effort === 'medium' ? 4096 : effort === 'high' ? 10240 : 20480;
    const anthropicUserContent: unknown = validAttachments.length
      ? [
          ...validAttachments.map((x) => ({
            type: 'image',
            source: { type: 'base64', media_type: x.parsed.mimeType, data: x.parsed.data },
          })),
          { type: 'text', text: params.userPrompt },
        ]
      : params.userPrompt;

    const postAnthropic = async (useThinking: boolean, stream = false) => {
      const body: Record<string, unknown> = {
        model: params.model,
        max_tokens: useThinking ? Math.max(maxTokens, budgetTokens + 2048) : maxTokens,
        system: params.systemPrompt,
        messages: [{ role: 'user', content: anthropicUserContent }],
      };
      if (useThinking) {
        body.thinking = { type: 'enabled', budget_tokens: budgetTokens };
      }
      if (stream) body.stream = true;
      const fn = stream ? getStreamingFetch('anthropic') : fetch;
      return fn(`${base}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': params.apiKey.trim(),
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify(body),
      });
    };

    if (canStream) {
      let sRes = await postAnthropic(supportsThinking, true);
      if (!sRes.ok && sRes.status === 400 && supportsThinking) {
        sRes = await postAnthropic(false, true);
      }
      if (sRes.ok && sRes.body && (sRes.headers.get('content-type') || '').includes('event-stream')) {
        let thoughtAcc = '';
        let outAcc = '';
        let inTok = 0;
        let outTok = 0;
        await consumeSseResponse(sRes, (obj) => {
          const delta = obj.delta as { type?: string; thinking?: string; text?: string } | undefined;
          if (delta?.type === 'thinking_delta' && delta.thinking) {
            thoughtAcc += delta.thinking;
            params.onStream?.({ phase: 'thinking', thoughtText: thoughtAcc, outputText: outAcc });
          } else if (delta?.type === 'text_delta' && delta.text) {
            outAcc += delta.text;
            params.onStream?.({ phase: 'writing', thoughtText: thoughtAcc, outputText: outAcc });
          }
          const msgUsage = (obj.message as { usage?: { input_tokens?: number } } | undefined)?.usage;
          if (msgUsage?.input_tokens) inTok = msgUsage.input_tokens;
          const topUsage = obj.usage as { output_tokens?: number } | undefined;
          if (topUsage?.output_tokens) outTok = topUsage.output_tokens;
        });
        const clean = outAcc.trim();
        if (clean) {
          const tokens = inTok + outTok || Math.ceil(clean.length / 3);
          return { text: clean, tokens, costUsd: (tokens / 1_000_000) * 3.0, modelUsed: params.model };
        }
      } else if (!sRes.ok) {
        const errData = await sRes.json().catch(() => ({}));
        throw new Error((errData as { error?: { message?: string } })?.error?.message || `Anthropic HTTP ${sRes.status}`);
      }
    }

    let res = await postAnthropic(supportsThinking, false);
    if (!res.ok && res.status === 400 && supportsThinking) {
      res = await postAnthropic(false, false);
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `Anthropic HTTP ${res.status}`);
    const text = (data?.content ?? [])
      .filter((c: { type?: string }) => !c.type || c.type === 'text')
      .map((c: { text?: string }) => c.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Anthropic returned an empty response');
    const tokens = Number(
      (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0) || Math.ceil(text.length / 3)
    );
    return { text, tokens, costUsd: (tokens / 1_000_000) * 3.0, modelUsed: params.model };
  }

  // OpenAI, OpenRouter, DeepSeek, Ollama (OpenAI-compatible /chat/completions)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.apiKey.trim()) headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  if (params.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://teamatcommand.app';
    headers['X-Title'] = 'TeamAtCommand Mobile';
  }

  const postOpenAiCompat = async (
    effortToSend?: 'low' | 'medium' | 'high' | 'xhigh',
    includeVision = true,
    stream = false
  ) => {
    const userContent: unknown =
      includeVision && validAttachments.length
        ? [
            { type: 'text', text: params.userPrompt },
            ...validAttachments.map((x) => ({
              type: 'image_url',
              image_url: { url: x.att.dataUrl },
            })),
          ]
        : params.userPrompt;

    const body: Record<string, unknown> = {
      model: params.model,
      max_tokens: maxTokens,
      temperature: 0.4,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: userContent },
      ],
    };
    if (stream) body.stream = true;
    if (effortToSend) {
      if (params.provider === 'openrouter') {
        body.reasoning = { effort: effortToSend };
      } else if (/(^o[134]|gpt-5|reasoner|r1|qwq|qwen3|gpt-oss)/i.test(params.model)) {
        body.reasoning_effort = effortToSend;
      }
    }
    const fn = stream ? getStreamingFetch(params.provider) : fetch;
    return fn(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  };

  if (canStream) {
    try {
      let sRes = await postOpenAiCompat(effort, true, true);
      if (!sRes.ok && sRes.status === 400 && effort === 'xhigh') {
        sRes = await postOpenAiCompat('high', true, true);
      }
      if (!sRes.ok && sRes.status === 400 && effort) {
        sRes = await postOpenAiCompat(undefined, true, true);
      }
      if (!sRes.ok && sRes.status === 400 && validAttachments.length) {
        sRes = await postOpenAiCompat(undefined, false, true);
      }
      if (sRes.ok && sRes.body && (sRes.headers.get('content-type') || '').includes('event-stream')) {
        let thoughtAcc = '';
        let outAcc = '';
        let totalTokens = 0;
        await consumeSseResponse(sRes, (obj) => {
          const choices = obj.choices as Array<{ delta?: { content?: string; reasoning_content?: string; reasoning?: string } }> | undefined;
          const delta = choices?.[0]?.delta;
          const rTxt = delta?.reasoning_content || delta?.reasoning || '';
          if (rTxt) {
            thoughtAcc += rTxt;
            params.onStream?.({ phase: 'thinking', thoughtText: thoughtAcc, outputText: outAcc });
          }
          if (delta?.content) {
            outAcc += delta.content;
            params.onStream?.({ phase: 'writing', thoughtText: thoughtAcc, outputText: outAcc });
          }
          const usage = obj.usage as { total_tokens?: number } | undefined;
          if (usage?.total_tokens) totalTokens = Number(usage.total_tokens);
        });
        const clean = outAcc.trim();
        if (clean) {
          const tokens = totalTokens || Math.ceil((clean.length + thoughtAcc.length) / 3);
          const costUsd = params.provider === 'ollama' ? 0 : (tokens / 1_000_000) * 0.6;
          return { text: clean, tokens, costUsd, modelUsed: params.model };
        }
      } else if (!sRes.ok) {
        const errData = await sRes.json().catch(() => ({}));
        throw new Error((errData as { error?: { message?: string } })?.error?.message || `${spec.label} HTTP ${sRes.status}`);
      }
    } catch (err) {
      const hasCapFetch = typeof window !== 'undefined' && Boolean((window as unknown as { CapacitorWebFetch?: unknown }).CapacitorWebFetch);
      if (!hasCapFetch) throw err;
    }
  }

  let res = await postOpenAiCompat(effort, true, false);
  if (!res.ok && res.status === 400 && effort === 'xhigh') {
    res = await postOpenAiCompat('high', true, false);
  }
  if (!res.ok && res.status === 400 && effort) {
    res = await postOpenAiCompat(undefined, true, false);
  }
  if (!res.ok && res.status === 400 && validAttachments.length) {
    res = await postOpenAiCompat(undefined, false, false);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `${spec.label} HTTP ${res.status}`);
  const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new Error(`${spec.label} returned an empty response`);
  const tokens = Number(data?.usage?.total_tokens || Math.ceil(text.length / 3));
  const costUsd = params.provider === 'ollama' ? 0 : (tokens / 1_000_000) * 0.6;
  return { text, tokens, costUsd, modelUsed: params.model };
}

function isAuthFailureMessage(msg: string): boolean {
  return /api key|api_key|invalid.*key|unauthorized|permission|401|403/i.test(msg);
}

function isTransientNetworkOrServerError(msg: string): boolean {
  return /unable to resolve|unknownhost|failed to fetch|networkerror|network request failed|load failed|socket|timed out|timeout|econnreset|etimedout|broken pipe|connection reset|connection closed|err_network|err_internet|http 429|http 500|http 502|http 503|http 504|overloaded|temporarily unavailable|rate limit/i.test(
    msg
  );
}

function isBackgroundedOrOffline(): boolean {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return true;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return false;
}

async function waitUntilForegroundAndOnline(maxWaitMs = 15 * 60 * 1000): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    await new Promise((r) => setTimeout(r, 1500));
    return;
  }
  if (isBackgroundedOrOffline()) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const checkReady = () => {
        if (settled) return;
        if (!isBackgroundedOrOffline()) {
          settled = true;
          cleanup();
          resolve();
        }
      };
      const forceDone = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const cleanup = () => {
        document.removeEventListener('visibilitychange', checkReady);
        window.removeEventListener('focus', checkReady);
        window.removeEventListener('online', checkReady);
        window.clearTimeout(timer);
      };
      const timer = window.setTimeout(forceDone, maxWaitMs);
      document.addEventListener('visibilitychange', checkReady);
      window.addEventListener('focus', checkReady);
      window.addEventListener('online', checkReady);
    });
  }
  // Allow Android DNS & network interface 1.4s to finish re-binding after returning from background
  await new Promise((r) => setTimeout(r, 1400));
}

async function waitForRetryBackoff(ms: number): Promise<void> {
  if (isBackgroundedOrOffline()) {
    await waitUntilForegroundAndOnline();
    return;
  }
  await new Promise((r) => setTimeout(r, ms));
}

async function callDirectAiWithFallback(params: {
  provider: AiProviderId;
  apiKey: string;
  customBaseUrl: string;
  model: string;
  fallbackModel?: string;
  systemPrompt: string;
  userPrompt: string;
  attachments?: ImageAttachment[];
  maxTokens?: number;
  reasoningEffort?: ReasoningEffort;
  onStream?: (update: StreamChunkUpdate) => void;
  onRetry?: (attempt: number, maxAttempts: number, reason: string) => void;
}): Promise<{ text: string; tokens: number; costUsd: number; modelUsed: string }> {
  const candidates =
    params.provider === 'gemini'
      ? Array.from(new Set([params.model, params.fallbackModel || '', ...GEMINI_MOBILE_FALLBACKS].filter(Boolean)))
      : Array.from(new Set([params.model, params.fallbackModel || ''].filter(Boolean)));

  const retryDelaysMs = [1500, 3200, 5500, 8500];
  let lastErr: unknown = new Error('AI request failed');

  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const m = candidates[cIdx];
    const maxRetries = cIdx === 0 ? retryDelaysMs.length : 2;
    let bgResumes = 0;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await callDirectAiProvider({ ...params, model: m });
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);

        if (isAuthFailureMessage(msg)) {
          throw err;
        }

        if (isTransientNetworkOrServerError(msg)) {
          // Give OS 250ms in case fetch rejected right as the user switched apps
          await new Promise((r) => setTimeout(r, 250));
          if (isBackgroundedOrOffline() && bgResumes < 12) {
            bgResumes += 1;
            params.onRetry?.(0, maxRetries, 'background-pause');
            await waitUntilForegroundAndOnline();
            attempt -= 1; // Do not penalize retry counter when OS suspended background network
            continue;
          }

          if (attempt < maxRetries) {
            params.onRetry?.(attempt + 1, maxRetries, msg);
            await waitForRetryBackoff(retryDelaysMs[attempt] ?? 4500);
            continue;
          }

          throw new Error(`Network/API connection dropped (${msg}). Check internet and tap Retry.`);
        }

        break;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

class MobileLocalEngine {
  private state: CompanyStateSnapshot;
  private blueprints: Partial<Record<BlueprintId, CompanyStateSnapshot>> = {};
  private projectAgentStates: Record<string, Record<string, ProjectAgentVisualState>> = {};
  private secrets: LocalSecrets;
  private listeners = new Set<(snap: CompanyStateSnapshot) => void>();
  private liveStreams: Record<string, LiveStreamStatus> = {};
  private streamListeners = new Set<(streams: Record<string, LiveStreamStatus>) => void>();
  private lastStreamEmitAt = 0;
  private pendingStreamTimer: number | null = null;
  private projectRunTokens = new Map<string, number>();
  private readyPromise: Promise<void>;

  constructor() {
    this.secrets = this.loadSecretsSync();
    this.state = this.loadLegacyStateSync();
    this.blueprints[this.state.company.blueprintId] = this.state;
    this.syncPublicKeys();
    this.readyPromise = this.hydrateFromIndexedDb();

    if (typeof window !== 'undefined') {
      const flush = () => {
        this.persistStore(false);
        void idbFlush();
      };
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      });
    }
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  subscribeLiveStreams(listener: (streams: Record<string, LiveStreamStatus>) => void): () => void {
    this.streamListeners.add(listener);
    listener({ ...this.liveStreams });
    return () => this.streamListeners.delete(listener);
  }

  getLiveStreams(): Record<string, LiveStreamStatus> {
    return { ...this.liveStreams };
  }

  private emitLiveStreams(immediate = false) {
    const flushNow = () => {
      this.pendingStreamTimer = null;
      this.lastStreamEmitAt = Date.now();
      const snap = { ...this.liveStreams };
      this.streamListeners.forEach((fn) => fn(snap));
    };
    if (immediate || typeof window === 'undefined') {
      if (this.pendingStreamTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(this.pendingStreamTimer);
      }
      flushNow();
      return;
    }
    const elapsed = Date.now() - this.lastStreamEmitAt;
    if (elapsed >= 140) {
      flushNow();
    } else if (this.pendingStreamTimer === null) {
      this.pendingStreamTimer = window.setTimeout(flushNow, 140 - elapsed);
    }
  }

  private updateLiveStream(
    projectId: string,
    agentId: string,
    agentName: string,
    taskTitle: string,
    startedAt: number,
    update: StreamChunkUpdate
  ) {
    const key = `${projectId}:${agentId}`;
    this.liveStreams[key] = {
      projectId,
      agentId,
      agentName,
      taskTitle,
      phase: update.phase,
      thoughtText: update.thoughtText.slice(-1800),
      outputText: update.outputText.slice(-2400),
      thoughtChars: update.thoughtText.length,
      outputChars: update.outputText.length,
      startedAt,
      updatedAt: Date.now(),
    };
    this.emitLiveStreams(false);
  }

  private clearLiveStream(projectId: string, agentId?: string) {
    let changed = false;
    if (agentId) {
      const key = `${projectId}:${agentId}`;
      if (this.liveStreams[key]) {
        delete this.liveStreams[key];
        changed = true;
      }
    } else {
      for (const k of Object.keys(this.liveStreams)) {
        if (k === projectId || k.startsWith(`${projectId}:`) || this.liveStreams[k]?.projectId === projectId) {
          delete this.liveStreams[k];
          changed = true;
        }
      }
    }
    if (changed) {
      this.emitLiveStreams(true);
    }
  }

  private normalizeColdSnapshot(snap: CompanyStateSnapshot): CompanyStateSnapshot {
    if (snap.settings) {
      snap.settings.mode = 'live';
      if (
        !snap.settings.reasoningEffort ||
        !['auto', 'low', 'medium', 'high', 'xhigh'].includes(snap.settings.reasoningEffort)
      ) {
        snap.settings.reasoningEffort = 'auto';
      }
    }
    if (!snap.workspaces) snap.workspaces = {};
    if (!snap.terminalLogs) snap.terminalLogs = [];
    if (!snap.integrationLogs) snap.integrationLogs = [];
    if (!Array.isArray(snap.integrations) || snap.integrations.length === 0) {
      snap.integrations = defaultIntegrations();
    }
    snap.agents.forEach((a) => {
      if (a.status === 'working' || a.status === 'thinking' || a.status === 'handoff') {
        a.status = 'idle';
        a.carryingItem = null;
      }
    });
    return snap;
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    try {
      const idbSecrets = await idbGet<Partial<LocalSecrets>>(SECRETS_IDB_KEY);
      if (idbSecrets) {
        const mergedAi = { ...defaultSecrets().aiKeys, ...(idbSecrets.aiKeys ?? {}) };
        // Keep any newer key present in sync localStorage
        (Object.keys(mergedAi) as AiProviderId[]).forEach((k) => {
          if (this.secrets.aiKeys[k]?.trim()) mergedAi[k] = this.secrets.aiKeys[k];
        });
        this.secrets = {
          aiKeys: mergedAi,
          integrationSecrets: {
            ...defaultSecrets().integrationSecrets,
            ...(idbSecrets.integrationSecrets ?? {}),
            ...this.secrets.integrationSecrets,
          },
        };
      }

      const stored = await idbGet<TacMultiBlueprintStore>(MULTI_STATE_KEY);
      if (stored && stored.version === 2 && stored.blueprints) {
        const loaded: Partial<Record<BlueprintId, CompanyStateSnapshot>> = {};
        (Object.keys(stored.blueprints) as BlueprintId[]).forEach((bpId) => {
          const snap = stored.blueprints[bpId];
          if (snap?.company && Array.isArray(snap.agents)) {
            loaded[bpId] = this.normalizeColdSnapshot(snap);
          }
        });
        if (Object.keys(loaded).length > 0) {
          this.blueprints = loaded;
          this.projectAgentStates = stored.projectAgentStates || {};
          // Clean transient visual states after cold restart
          Object.values(this.projectAgentStates).forEach((agentMap) => {
            Object.values(agentMap).forEach((v) => {
              if (v.status === 'working' || v.status === 'thinking' || v.status === 'handoff') {
                v.status = 'idle';
                v.carryingItem = null;
              }
            });
          });
          const activeBp: BlueprintId =
            stored.activeBlueprintId && loaded[stored.activeBlueprintId]
              ? stored.activeBlueprintId
              : (Object.keys(loaded)[0] as BlueprintId);
          this.state = loaded[activeBp]!;
          this.applyProjectAgentVisuals(this.state, this.state.activeProjectId);
          this.syncPublicKeys();
          const snap = this.getSnapshot();
          this.listeners.forEach((fn) => fn(snap));
          return;
        }
      }

      // Auto-migrate existing localStorage state into IndexedDB
      this.blueprints[this.state.company.blueprintId] = this.state;
      this.persistStore(false);
      void idbSet(SECRETS_IDB_KEY, this.secrets);
    } catch {
      // Keep sync state on IndexedDB error
    }
  }

  private loadSecretsSync(): LocalSecrets {
    try {
      const raw = localStorage.getItem(SECRETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalSecrets>;
        return {
          aiKeys: { ...defaultSecrets().aiKeys, ...(parsed.aiKeys ?? {}) },
          integrationSecrets: {
            ...defaultSecrets().integrationSecrets,
            ...(parsed.integrationSecrets ?? {}),
          },
        };
      }
    } catch {
      // ignore storage errors
    }
    return defaultSecrets();
  }

  private saveSecrets() {
    try {
      localStorage.setItem(SECRETS_KEY, JSON.stringify(this.secrets));
    } catch {
      // ignore
    }
    void idbSet(SECRETS_IDB_KEY, this.secrets);
  }

  private createInitialState(bpId: BlueprintId): CompanyStateSnapshot {
    const bp = BLUEPRINTS[bpId];
    const companyId = `company-${bpId}`;
    const agents: AgentProfile[] = bp.agents.map((a, idx) => ({
      id: a.id,
      companyId,
      name: a.name,
      role: a.role,
      department: a.department,
      systemPrompt: a.systemPrompt,
      modelTier: a.modelTier,
      deskZone: a.deskZone,
      avatar: { ...a.avatar },
      status: 'idle',
      currentZone: idx % 2 === 0 ? a.deskZone : 'lounge',
      targetZone: idx % 2 === 0 ? a.deskZone : 'lounge',
      speech: idx % 2 === 0 ? 'Ready at desk!' : 'Grabbing coffee!',
      carryingItem: null,
      progress: 0,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      currentTaskId: null,
    }));

    return {
      company: {
        id: companyId,
        name: bp.name,
        blueprintId: bpId,
        tagline: bp.tagline,
      },
      agents,
      projects: [],
      activeProjectId: null,
      tasks: [],
      artifacts: [],
      approvals: [],
      playbook: bp.playbook.map((rule) => ({
        id: uid('rule'),
        companyId,
        rule,
        source: 'manual',
        createdAt: nowIso(),
      })),
      activity: [
        {
          id: uid('act'),
          timestamp: nowIso(),
          agentId: null,
          agentName: bp.name,
          type: 'info',
          message: 'Mobile Studio online! Configure your API key in AI & Keys (or pick Local Ollama), then enter a command below.',
        },
      ],
      workspaces: {},
      terminalLogs: [],
      settings: {
        mode: 'live',
        aiProvider: 'gemini',
        customBaseUrl: '',
        hasApiKey: false,
        apiKeyMasked: '',
        providerKeys: buildProviderKeyStatuses(this.secrets.aiKeys),
        fastModel: AI_PROVIDERS.gemini.defaultFastModel,
        proModel: AI_PROVIDERS.gemini.defaultProModel,
        reasoningEffort: 'auto',
        budgetCapUsd: 2.0,
        maxLoopTurns: 2,
        requirePlanApproval: true,
        requireFinalApproval: true,
        lastAiTestStatus: 'untested',
        lastAiTestMessage: '',
      },
      executionTarget: {
        mode: 'local',
        sshHost: '',
        sshPort: 22,
        sshUser: 'ubuntu',
        sshKeyPath: '',
        remoteBaseDir: '~/tac-workspaces',
        lastTestStatus: 'ok',
        lastTestMessage: 'Running natively on device (Mobile Standalone Engine)',
        lastTestedAt: nowIso(),
        capabilities: { os: 'Mobile Standalone', nodeVersion: 'On-Device JS' },
      },
      integrations: defaultIntegrations(),
      integrationLogs: [],
      standupActive: false,
      standupMessages: [],
    };
  }

  private loadLegacyStateSync(): CompanyStateSnapshot {
    try {
      const raw = localStorage.getItem(LEGACY_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CompanyStateSnapshot;
        if (parsed?.company && Array.isArray(parsed.agents)) {
          return this.normalizeColdSnapshot(parsed);
        }
      }
    } catch {
      // ignore
    }
    return this.createInitialState('software-dev');
  }

  private syncPublicKeys() {
    const prov = this.state.settings.aiProvider || 'gemini';
    const statuses = buildProviderKeyStatuses(this.secrets.aiKeys);
    this.state.settings.mode = 'live';
    this.state.settings.providerKeys = statuses;
    this.state.settings.hasApiKey = statuses[prov].hasKey;
    this.state.settings.apiKeyMasked = statuses[prov].masked;

    // Keep global settings/execution/integrations synchronized across all saved blueprints
    const sharedSettings = { ...this.state.settings };
    const sharedExec = { ...this.state.executionTarget };
    const sharedInts = this.state.integrations;
    (Object.keys(this.blueprints) as BlueprintId[]).forEach((bpId) => {
      const b = this.blueprints[bpId];
      if (b && b !== this.state) {
        b.settings = { ...sharedSettings };
        b.executionTarget = { ...sharedExec };
        b.integrations = sharedInts;
      }
    });
  }

  private persistStore(emit = true) {
    this.syncPublicKeys();
    this.blueprints[this.state.company.blueprintId] = this.state;
    const payload: TacMultiBlueprintStore = {
      version: 2,
      activeBlueprintId: this.state.company.blueprintId,
      blueprints: this.blueprints,
      projectAgentStates: this.projectAgentStates,
      updatedAt: nowIso(),
    };
    void idbSet(MULTI_STATE_KEY, payload);
    // Keep best-effort active snapshot in localStorage for instant cold boot & legacy readers
    try {
      localStorage.setItem(LEGACY_STATE_KEY, JSON.stringify(this.state));
    } catch {
      // IndexedDB is primary unlimited store — ignore 5MB localStorage quota errors
    }
    if (emit) {
      const snap = this.getSnapshot();
      this.listeners.forEach((fn) => fn(snap));
    }
  }

  private persistAndEmit() {
    this.persistStore(true);
  }

  private pushActivityTo(
    targetState: CompanyStateSnapshot,
    agentId: string | null,
    agentName: string,
    type: ActivityEvent['type'],
    message: string
  ) {
    targetState.activity.unshift({
      id: uid('act'),
      timestamp: nowIso(),
      agentId,
      agentName,
      type,
      message,
    });
    if (targetState.activity.length > 80) targetState.activity.length = 80;
  }

  private pushActivity(
    agentId: string | null,
    agentName: string,
    type: ActivityEvent['type'],
    message: string
  ) {
    this.pushActivityTo(this.state, agentId, agentName, type, message);
  }

  private ensureProjectVisuals(bpState: CompanyStateSnapshot, projectId: string): Record<string, ProjectAgentVisualState> {
    if (!this.projectAgentStates[projectId]) {
      const bag: Record<string, ProjectAgentVisualState> = {};
      bpState.agents.forEach((a, idx) => {
        bag[a.id] = {
          status: 'idle',
          currentZone: idx % 2 === 0 ? a.deskZone : 'lounge',
          targetZone: idx % 2 === 0 ? a.deskZone : 'lounge',
          speech: 'Ready at desk!',
          carryingItem: null,
          progress: 0,
          currentTaskId: null,
        };
      });
      this.projectAgentStates[projectId] = bag;
    }
    return this.projectAgentStates[projectId];
  }

  private setAgentVisualForProject(
    bpState: CompanyStateSnapshot,
    projectId: string,
    agentId: string,
    patch: Partial<ProjectAgentVisualState>
  ) {
    const bag = this.ensureProjectVisuals(bpState, projectId);
    const ag = bpState.agents.find((a) => a.id === agentId);
    const prev: ProjectAgentVisualState = bag[agentId] ?? {
      status: 'idle',
      currentZone: ag?.deskZone ?? 'lounge',
      targetZone: ag?.deskZone ?? 'lounge',
      speech: 'Ready!',
      carryingItem: null,
      progress: 0,
      currentTaskId: null,
    };
    const next: ProjectAgentVisualState = { ...prev, ...patch };
    bag[agentId] = next;
    // Re-sync visible Office floor so working agents from active + parallel projects stay visible!
    this.applyProjectAgentVisuals(bpState, bpState.activeProjectId);
  }

  private applyProjectAgentVisuals(bpState: CompanyStateSnapshot, projectId: string | null) {
    if (!projectId) {
      bpState.agents.forEach((a, idx) => {
        a.status = 'idle';
        a.currentZone = idx % 2 === 0 ? a.deskZone : 'lounge';
        a.targetZone = a.currentZone;
        a.speech = 'Ready at desk!';
        a.carryingItem = null;
        a.progress = 0;
        a.currentTaskId = null;
      });
      return;
    }
    const bag = this.ensureProjectVisuals(bpState, projectId);
    bpState.agents.forEach((a) => {
      let chosen: ProjectAgentVisualState | undefined = bag[a.id];
      // If idle on the focused project, check if this agent is actively working on another parallel project!
      if (!chosen || chosen.status === 'idle') {
        for (const p of bpState.projects) {
          if (p.id === projectId || p.status !== 'active') continue;
          const other = this.projectAgentStates[p.id]?.[a.id];
          if (other && (other.status === 'working' || other.status === 'handoff')) {
            chosen = other;
            break;
          }
        }
      }
      if (chosen) {
        a.status = chosen.status;
        a.currentZone = chosen.currentZone;
        a.targetZone = chosen.targetZone;
        a.speech = chosen.speech;
        a.carryingItem = chosen.carryingItem;
        a.progress = chosen.progress;
        a.currentTaskId = chosen.currentTaskId;
      }
    });
  }

  private findBlueprintStateByProject(projectId: string): { bpId: BlueprintId; bpState: CompanyStateSnapshot } | null {
    for (const bpId of Object.keys(this.blueprints) as BlueprintId[]) {
      const st = this.blueprints[bpId];
      if (st?.projects.some((p) => p.id === projectId)) {
        return { bpId, bpState: st };
      }
    }
    return null;
  }

  private currentProjectRunToken(projectId: string): number {
    if (!this.projectRunTokens.has(projectId)) {
      this.projectRunTokens.set(projectId, 1);
    }
    return this.projectRunTokens.get(projectId)!;
  }

  private nextProjectRunToken(projectId: string): number {
    const next = (this.projectRunTokens.get(projectId) ?? 1) + 1;
    this.projectRunTokens.set(projectId, next);
    return next;
  }

  private isCurrentProjectRun(projectId: string, token: number): boolean {
    return this.currentProjectRunToken(projectId) === token;
  }

  subscribe(listener: (snap: CompanyStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): CompanyStateSnapshot {
    return JSON.parse(JSON.stringify(this.state)) as CompanyStateSnapshot;
  }

  getStorageStats(): { blueprintCount: number; projectCount: number; fileCount: number; storageEngine: string } {
    this.blueprints[this.state.company.blueprintId] = this.state;
    const bps = Object.values(this.blueprints).filter(Boolean) as CompanyStateSnapshot[];
    let projectCount = 0;
    let fileCount = 0;
    bps.forEach((b) => {
      projectCount += b.projects.length;
      Object.values(b.workspaces || {}).forEach((ws) => {
        fileCount += ws.files.length;
      });
    });
    return {
      blueprintCount: bps.length,
      projectCount,
      fileCount,
      storageEngine: typeof indexedDB !== 'undefined' ? 'IndexedDB' : 'localStorage',
    };
  }

  exportBackup(): TacBackupPayload {
    this.syncPublicKeys();
    this.blueprints[this.state.company.blueprintId] = this.state;
    const cleanBlueprints: Partial<Record<BlueprintId, CompanyStateSnapshot>> = {};
    (Object.keys(this.blueprints) as BlueprintId[]).forEach((bpId) => {
      const b = this.blueprints[bpId];
      if (!b) return;
      const clone = JSON.parse(JSON.stringify(b)) as CompanyStateSnapshot;
      // Ensure zero raw secrets ever appear in backup payload
      clone.settings.apiKeyMasked = '';
      clone.settings.hasApiKey = false;
      cleanBlueprints[bpId] = clone;
    });
    return {
      app: 'TeamAtCommand',
      formatVersion: 2,
      exportedAt: nowIso(),
      store: {
        version: 2,
        activeBlueprintId: this.state.company.blueprintId,
        blueprints: cleanBlueprints,
        projectAgentStates: JSON.parse(JSON.stringify(this.projectAgentStates)),
        updatedAt: nowIso(),
      },
    };
  }

  importBackup(raw: unknown): CompanyStateSnapshot {
    const parsed = raw as Partial<TacBackupPayload>;
    if (!parsed || parsed.app !== 'TeamAtCommand' || !parsed.store?.blueprints) {
      throw new Error('Invalid TeamAtCommand backup file.');
    }
    const savedSettings = { ...this.state.settings, mode: 'live' as const };
    const savedExec = { ...this.state.executionTarget };
    const savedInt = this.state.integrations;

    const restored: Partial<Record<BlueprintId, CompanyStateSnapshot>> = {};
    (Object.keys(parsed.store.blueprints) as BlueprintId[]).forEach((bpId) => {
      const snap = parsed.store?.blueprints?.[bpId];
      if (snap?.company && Array.isArray(snap.agents) && BLUEPRINTS[bpId]) {
        const clean = this.normalizeColdSnapshot(snap);
        clean.settings = { ...clean.settings, ...savedSettings, mode: 'live' };
        clean.executionTarget = { ...savedExec };
        clean.integrations = savedInt;
        restored[bpId] = clean;
      }
    });
    if (Object.keys(restored).length === 0) {
      throw new Error('Backup contains no valid studio workspaces.');
    }
    this.projectRunTokens.clear();
    this.blueprints = restored;
    this.projectAgentStates = parsed.store.projectAgentStates || {};
    const targetBp =
      parsed.store.activeBlueprintId && restored[parsed.store.activeBlueprintId]
        ? parsed.store.activeBlueprintId
        : (Object.keys(restored)[0] as BlueprintId);
    this.state = restored[targetBp]!;
    this.applyProjectAgentVisuals(this.state, this.state.activeProjectId);
    this.persistAndEmit();
    return this.getSnapshot();
  }

  switchBlueprint(blueprintId: BlueprintId): CompanyStateSnapshot {
    if (!BLUEPRINTS[blueprintId]) throw new Error(`Unknown blueprint: ${blueprintId}`);
    if (this.state.company.blueprintId === blueprintId) {
      return this.getSnapshot();
    }
    // Preserve current blueprint & let any background project pipelines continue uninterrupted!
    this.blueprints[this.state.company.blueprintId] = this.state;
    const savedSettings = { ...this.state.settings, mode: 'live' as const };
    const savedExec = { ...this.state.executionTarget };
    const savedInt = this.state.integrations;

    const existing = this.blueprints[blueprintId];
    if (existing) {
      existing.settings = savedSettings;
      existing.executionTarget = savedExec;
      existing.integrations = savedInt;
      this.state = existing;
    } else {
      const fresh = this.createInitialState(blueprintId);
      fresh.settings = savedSettings;
      fresh.executionTarget = savedExec;
      fresh.integrations = savedInt;
      this.blueprints[blueprintId] = fresh;
      this.state = fresh;
    }
    this.applyProjectAgentVisuals(this.state, this.state.activeProjectId);
    this.persistAndEmit();
    return this.getSnapshot();
  }

  selectProject(projectId: string): CompanyStateSnapshot {
    if (this.state.projects.some((p) => p.id === projectId)) {
      this.state.activeProjectId = projectId;
      this.applyProjectAgentVisuals(this.state, projectId);
      this.persistAndEmit();
    }
    return this.getSnapshot();
  }

  deleteProject(projectId: string): CompanyStateSnapshot {
    this.nextProjectRunToken(projectId);
    this.projectRunTokens.delete(projectId);
    delete this.projectAgentStates[projectId];
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId);
    this.state.tasks = this.state.tasks.filter((t) => t.projectId !== projectId);
    this.state.artifacts = this.state.artifacts.filter((a) => a.projectId !== projectId);
    this.state.approvals = this.state.approvals.filter((a) => a.projectId !== projectId);
    this.state.terminalLogs = this.state.terminalLogs.filter((l) => l.projectId !== projectId);
    delete this.state.workspaces[projectId];
    if (this.state.activeProjectId === projectId) {
      this.state.activeProjectId = this.state.projects[0]?.id ?? null;
      this.applyProjectAgentVisuals(this.state, this.state.activeProjectId);
    }
    this.persistAndEmit();
    return this.getSnapshot();
  }

  updateSettings(patch: {
    aiProvider?: AiProviderId;
    customBaseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    fastModel?: string;
    proModel?: string;
    reasoningEffort?: ReasoningEffort;
    budgetCapUsd?: number;
    maxLoopTurns?: number;
    requirePlanApproval?: boolean;
    requireFinalApproval?: boolean;
  }): CompanyStateSnapshot {
    const s = this.state.settings;
    s.mode = 'live';
    if (patch.aiProvider && AI_PROVIDERS[patch.aiProvider]) {
      s.aiProvider = patch.aiProvider;
    }
    const prov = s.aiProvider;
    if (patch.clearApiKey) {
      this.secrets.aiKeys[prov] = '';
      this.saveSecrets();
    } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      this.secrets.aiKeys[prov] = patch.apiKey.trim();
      this.saveSecrets();
    }
    if (typeof patch.customBaseUrl === 'string') s.customBaseUrl = patch.customBaseUrl.trim();
    if (patch.fastModel) s.fastModel = patch.fastModel.trim();
    if (patch.proModel) s.proModel = patch.proModel.trim();
    if (
      patch.reasoningEffort &&
      ['auto', 'low', 'medium', 'high', 'xhigh'].includes(patch.reasoningEffort)
    ) {
      s.reasoningEffort = patch.reasoningEffort;
    }
    if (typeof patch.budgetCapUsd === 'number' && Number.isFinite(patch.budgetCapUsd)) {
      s.budgetCapUsd = Math.max(0, patch.budgetCapUsd);
    }
    if (typeof patch.maxLoopTurns === 'number' && Number.isFinite(patch.maxLoopTurns)) {
      s.maxLoopTurns = Math.max(1, Math.min(8, Math.round(patch.maxLoopTurns)));
    }
    if (typeof patch.requirePlanApproval === 'boolean') s.requirePlanApproval = patch.requirePlanApproval;
    if (typeof patch.requireFinalApproval === 'boolean') s.requireFinalApproval = patch.requireFinalApproval;
    this.persistAndEmit();
    return this.getSnapshot();
  }

  async testAiConnection(override?: {
    aiProvider?: AiProviderId;
    apiKey?: string;
    customBaseUrl?: string;
    model?: string;
  }): Promise<{ ok: boolean; message: string; modelUsed: string; state: CompanyStateSnapshot }> {
    const prov = override?.aiProvider ?? this.state.settings.aiProvider;
    const spec = AI_PROVIDERS[prov];
    const key = (override?.apiKey?.trim() || this.secrets.aiKeys[prov] || '').trim();
    const base = (override?.customBaseUrl ?? this.state.settings.customBaseUrl).trim();
    const model = (override?.model || this.state.settings.fastModel || spec.defaultFastModel).trim();

    try {
      const out = await callDirectAiProvider({
        provider: prov,
        apiKey: key,
        customBaseUrl: base,
        model,
        systemPrompt: 'Connectivity test.',
        userPrompt: 'Reply ONLY with READY.',
        maxTokens: 1024,
        reasoningEffort: 'low',
      });
      if (override?.apiKey?.trim()) {
        this.secrets.aiKeys[prov] = override.apiKey.trim();
        this.saveSecrets();
      }
      const msg = `Connected to ${spec.label} (${out.modelUsed}): "${out.text.slice(0, 40)}"`;
      this.state.settings.lastAiTestStatus = 'ok';
      this.state.settings.lastAiTestMessage = msg;
      this.persistAndEmit();
      return { ok: true, message: msg, modelUsed: out.modelUsed, state: this.getSnapshot() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI connection test failed';
      this.state.settings.lastAiTestStatus = 'error';
      this.state.settings.lastAiTestMessage = msg;
      this.persistAndEmit();
      return { ok: false, message: msg, modelUsed: model, state: this.getSnapshot() };
    }
  }

  async startProject(
    goal: string,
    title?: string,
    options?: { buildMode?: BuildMode; attachments?: ImageAttachment[] }
  ): Promise<{ state: CompanyStateSnapshot }> {
    const cleanGoal =
      goal.trim() || (options?.attachments?.length ? 'Build app from attached reference image(s).' : '');
    if (!cleanGoal) throw new Error('Please enter a project command.');

    const prov = this.state.settings.aiProvider || 'gemini';
    const spec = AI_PROVIDERS[prov];
    const key = (this.secrets.aiKeys[prov] || '').trim();
    if (spec.needsApiKey && !key) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key (or switch to Local Ollama).`
      );
    }

    const bpId = this.state.company.blueprintId;
    const bp = BLUEPRINTS[bpId];
    const buildMode: BuildMode = options?.buildMode === 'fast' ? 'fast' : 'full';
    const projectId = uid('proj');
    const project: ProjectRecord = {
      id: projectId,
      companyId: this.state.company.id,
      title: (title || cleanGoal).slice(0, 48),
      goal: cleanGoal,
      status: 'active',
      buildMode,
      attachments: options?.attachments,
      totalTokens: 0,
      totalCostUsd: 0,
      createdAt: nowIso(),
    };

    this.state.projects.unshift(project);
    this.state.activeProjectId = projectId;
    this.state.standupActive = false;
    this.ensureProjectVisuals(this.state, projectId);
    this.applyProjectAgentVisuals(this.state, projectId);

    const selectedStages =
      buildMode === 'fast'
        ? (() => {
            const codeStage = bp.stages.find((s) => s.kind === 'code');
            const qaStage = bp.stages.find((s) => s.kind === 'qa');
            if (codeStage && qaStage) {
              return [
                { ...codeStage, gate: undefined },
                { ...qaStage, gate: undefined },
              ];
            }
            const last = bp.stages[bp.stages.length - 1];
            return last ? [{ ...last, gate: undefined }] : bp.stages;
          })()
        : bp.stages;

    const tasks: ProjectTask[] = selectedStages.map((st, idx) => {
      const ag = this.state.agents[st.roleIdx % this.state.agents.length];
      return {
        id: uid('task'),
        projectId,
        stageIndex: idx,
        title: st.title,
        description: st.description,
        assigneeId: ag.id,
        status: 'backlog',
        revisionCount: 0,
        maxRevisions: this.state.settings.maxLoopTurns,
        artifactId: null,
        stageKind: st.kind,
        stageGate: st.gate,
        attachments: idx === 0 ? options?.attachments : undefined,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
    });
    this.state.tasks.push(...tasks);

    this.state.workspaces[projectId] = {
      projectId,
      rootPath: `mobile://workspaces/${projectId}`,
      files: [],
      previewHtml: null,
      diffs: [],
      lastTestRun: null,
    };

    this.pushActivity(
      null,
      'You (CEO)',
      'info',
      `[${project.title}] Launched ${buildMode === 'fast' ? 'Fast Build' : 'new'} project (${tasks.length} stages)`
    );
    this.persistAndEmit();

    void this.runPipelineFromStage(bpId, projectId, 0);
    return { state: this.getSnapshot() };
  }

  async followUpProject(
    projectId: string,
    instruction: string,
    attachments?: ImageAttachment[]
  ): Promise<{ state: CompanyStateSnapshot }> {
    const clean =
      instruction.trim() || (attachments?.length ? 'Apply the attached visual reference / fix.' : '');
    if (!clean) throw new Error('Please enter a follow-up instruction.');

    const prov = this.state.settings.aiProvider || 'gemini';
    const spec = AI_PROVIDERS[prov];
    const key = (this.secrets.aiKeys[prov] || '').trim();
    if (spec.needsApiKey && !key) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key (or switch to Local Ollama).`
      );
    }

    const located = this.findBlueprintStateByProject(projectId);
    if (!located) throw new Error('Project not found.');
    const { bpId, bpState } = located;
    const proj = bpState.projects.find((p) => p.id === projectId);
    if (!proj) throw new Error('Project not found.');

    const existingTasks = bpState.tasks.filter((t) => t.projectId === projectId);
    const followUpNum = existingTasks.filter((t) => t.title.startsWith('Follow-Up')).length + 1;
    const busyIds = new Set(
      existingTasks.filter((t) => t.status === 'in_progress').map((t) => t.assigneeId)
    );
    const builder =
      bpState.agents.find((a) => a.modelTier === 'pro' && !busyIds.has(a.id)) ??
      bpState.agents.find((a) => !busyIds.has(a.id)) ??
      bpState.agents.find((a) => a.modelTier === 'pro') ??
      bpState.agents[bpState.agents.length - 1] ??
      bpState.agents[0];

    const task: ProjectTask = {
      id: uid('task'),
      projectId,
      stageIndex: existingTasks.length,
      title: `Follow-Up #${followUpNum}: ${clean.slice(0, 38)}`,
      description: clean,
      assigneeId: builder.id,
      status: 'in_progress',
      revisionCount: 0,
      maxRevisions: bpState.settings.maxLoopTurns,
      artifactId: null,
      stageKind: 'code',
      attachments,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    bpState.tasks.push(task);
    proj.status = 'active';
    bpState.activeProjectId = projectId;
    if (!bpState.workspaces[projectId]) {
      bpState.workspaces[projectId] = {
        projectId,
        rootPath: `mobile://workspaces/${projectId}`,
        files: [],
        previewHtml: null,
        diffs: [],
        lastTestRun: null,
      };
    }

    this.setAgentVisualForProject(bpState, projectId, builder.id, {
      status: 'working',
      currentZone: builder.deskZone,
      targetZone: builder.deskZone,
      currentTaskId: task.id,
      progress: 25,
      carryingItem: null,
      speech: `Iterating: ${clean.slice(0, 26)}...`,
    });
    this.pushActivityTo(bpState, builder.id, builder.name, 'info', `[${proj.title}] Follow-Up #${followUpNum}: "${clean}"`);
    this.persistAndEmit();

    void this.runFollowUpIteration(bpId, projectId, task.id, builder.id, clean, attachments);
    return { state: this.getSnapshot() };
  }

  async autoFixRuntimeErrors(projectId: string, errors: string[]): Promise<{ state: CompanyStateSnapshot }> {
    const cleanErrors = errors.map((e) => e.trim()).filter(Boolean).slice(0, 8);
    if (!cleanErrors.length) throw new Error('No runtime errors reported.');
    const prompt = `Fix these runtime preview errors immediately while keeping all existing features working:\n${cleanErrors
      .map((e, i) => `${i + 1}. ${e}`)
      .join('\n')}`;
    return this.followUpProject(projectId, prompt);
  }

  private async runFollowUpIteration(
    bpId: BlueprintId,
    projectId: string,
    taskId: string,
    agentId: string,
    instruction: string,
    attachments?: ImageAttachment[]
  ) {
    const myRun = this.currentProjectRunToken(projectId);
    const bpState = this.blueprints[bpId];
    if (!bpState) return;
    const proj = bpState.projects.find((p) => p.id === projectId);
    const task = bpState.tasks.find((t) => t.id === taskId);
    const agent = bpState.agents.find((a) => a.id === agentId) ?? bpState.agents[0];
    if (!proj || !task || !agent) return;

    const startedAt = Date.now();
    this.updateLiveStream(projectId, agent.id, agent.name, task.title, startedAt, {
      phase: 'thinking',
      thoughtText: '',
      outputText: '',
    });

    try {
      const ws = bpState.workspaces[projectId];
      const existingFilesBlock = ws?.files.length
        ? `\n\nCURRENT WORKSPACE FILES (update & preserve existing functionality while applying the Boss follow-up):\n${ws.files
            .map((f) => `\`\`\`file:${f.path}\n${f.content}\n\`\`\``)
            .join('\n\n')}`
        : '';

      const prov = (agent.providerOverride || this.state.settings.aiProvider) as AiProviderId;
      const spec = AI_PROVIDERS[prov];
      const key = (this.secrets.aiKeys[prov] || '').trim();
      if (spec.needsApiKey && !key) {
        throw new Error(`No API key configured for ${spec.label}. Open AI & Keys first.`);
      }
      const model =
        agent.modelOverride ||
        (agent.modelTier === 'pro' ? this.state.settings.proModel : this.state.settings.fastModel);
      const playbookTxt = bpState.playbook.map((r) => `- ${r.rule}`).join('\n');
      const projRulesBlock = proj.projectRules?.trim()
        ? `\nProject-Specific Tech Stack & Rules:\n${proj.projectRules.trim()}`
        : '';

      this.setAgentVisualForProject(bpState, projectId, agent.id, { progress: 55 });
      this.persistAndEmit();

      const res = await callDirectAiWithFallback({
        provider: prov,
        apiKey: key,
        customBaseUrl: this.state.settings.customBaseUrl,
        model,
        fallbackModel: this.state.settings.fastModel,
        systemPrompt: `${agent.systemPrompt}\nCompany Playbook:\n${playbookTxt}${projRulesBlock}\nOutput updated multi-file code using fenced blocks with file:<path> headers:\n\`\`\`file:index.html\n...\n\`\`\`\n\`\`\`file:styles.css\n...\n\`\`\`\n\`\`\`file:core.mjs\n...\n\`\`\`\n\`\`\`file:app.js\n...\n\`\`\`\n\`\`\`file:tests/app.test.mjs\n...\n\`\`\``,
        userPrompt: `Project Goal: ${proj.goal}${projRulesBlock}\nBOSS FOLLOW-UP REQUEST: ${instruction}${existingFilesBlock}\nApply the follow-up cleanly to the existing app. Output full updated contents for every file you modify or add.`,
        attachments: attachments ?? task.attachments,
        maxTokens: 12288,
        reasoningEffort: this.state.settings.reasoningEffort,
        onStream: (upd) => {
          if (!this.isCurrentProjectRun(projectId, myRun)) return;
          this.updateLiveStream(projectId, agent.id, agent.name, task.title, startedAt, upd);
        },
        onRetry: (attempt, maxAttempts, reason) => {
          if (!this.isCurrentProjectRun(projectId, myRun)) return;
          this.setAgentVisualForProject(bpState, projectId, agent.id, {
            speech:
              reason === 'background-pause'
                ? 'Paused in background — auto-resuming...'
                : `Network blip — retrying (${attempt}/${maxAttempts})...`,
          });
          this.persistAndEmit();
        },
      });

      if (!this.isCurrentProjectRun(projectId, myRun)) {
        this.clearLiveStream(projectId, agent.id);
        return;
      }

      const parsed = parseMultiFileCodeResponse(res.text);
      agent.tokensUsed += res.tokens;
      agent.estimatedCostUsd += res.costUsd;
      proj.totalTokens += res.tokens;
      proj.totalCostUsd += res.costUsd;

      const mergedMap = new Map<string, CodeFile>();
      (ws?.files ?? []).forEach((f) => mergedMap.set(f.path, { ...f }));
      const newDiffs: FileDiffEntry[] = [];
      parsed.files.forEach((f) => {
        const prev = mergedMap.get(f.path)?.content ?? null;
        newDiffs.push(computeDiff(f.path, prev, f.content, agent.name));
        mergedMap.set(f.path, { ...f });
      });
      const mergedFiles = Array.from(mergedMap.values());
      const previewHtml = buildPreviewHtml(mergedFiles);

      if (ws) {
        ws.files = mergedFiles.map((f) => ({ ...f }));
        ws.previewHtml = previewHtml;
        ws.diffs = [...newDiffs, ...ws.diffs].slice(0, 40);
      }

      const artId = uid('art');
      const codeBundleCount = bpState.artifacts.filter(
        (a) => a.projectId === projectId && a.type === 'code-bundle'
      ).length;
      bpState.artifacts.unshift({
        id: artId,
        projectId,
        taskId: task.id,
        authorAgentId: agent.id,
        title: task.title,
        type: 'code-bundle',
        content: `## ${task.title}\n\n${parsed.summary}\n\n**Model:** \`${res.modelUsed}\`\n**Updated files:** ${parsed.files.map((f) => `\`${f.path}\``).join(', ')}`,
        files: mergedFiles.map((f) => ({ ...f })),
        previewHtml: previewHtml ?? undefined,
        version: codeBundleCount + 1,
        createdAt: nowIso(),
      });
      task.artifactId = artId;

      // Run QA + Automatic Self-Healing Auto-Fix Loop on updated workspace!
      await this.runOnDeviceQaAutoFixLoop(bpState, proj, myRun);
      if (!this.isCurrentProjectRun(projectId, myRun)) {
        this.clearLiveStream(projectId, agent.id);
        return;
      }

      this.clearLiveStream(projectId, agent.id);
      task.status = 'completed';
      task.updatedAt = nowIso();

      const hasPending = bpState.tasks.some((t) => t.projectId === projectId && t.status !== 'completed');
      proj.status = hasPending ? 'active' : 'completed';
      this.setAgentVisualForProject(bpState, projectId, agent.id, {
        status: 'idle',
        carryingItem: null,
        currentTaskId: null,
        targetZone: agent.deskZone,
        progress: 100,
        speech: 'Follow-up shipped!',
      });
      this.pushActivityTo(bpState, agent.id, agent.name, 'info', `[${proj.title}] Completed ${task.title}`);
      this.persistAndEmit();
    } catch (err) {
      this.clearLiveStream(projectId, agent.id);
      if (!this.isCurrentProjectRun(projectId, myRun)) return;
      const msg = err instanceof Error ? err.message : 'Follow-up AI error';
      const isKeyErr = /no api key|api_key|invalid.*key|unauthorized|401|403/i.test(msg);
      task.status = 'needs_boss_input';
      task.updatedAt = nowIso();
      this.setAgentVisualForProject(bpState, projectId, agent.id, {
        status: 'blocked',
        carryingItem: null,
        progress: 0,
        speech: isKeyErr ? 'Missing/invalid API key' : `AI error: ${msg.slice(0, 34)}`,
      });
      this.pushActivityTo(bpState, agent.id, agent.name, 'guardrail', `[${proj.title}] ${task.title} stopped: ${msg}`);
      this.persistAndEmit();
    }
  }

  cancelProject(projectId: string): CompanyStateSnapshot {
    const located = this.findBlueprintStateByProject(projectId);
    if (!located) return this.getSnapshot();
    const { bpState } = located;
    this.nextProjectRunToken(projectId);
    this.clearLiveStream(projectId);
    const proj = bpState.projects.find((p) => p.id === projectId);
    if (proj && proj.status === 'active') {
      proj.status = 'paused_approval';
    }
    const activeTasks = bpState.tasks.filter(
      (t) => t.projectId === projectId && t.status === 'in_progress'
    );
    activeTasks.forEach((t) => {
      t.status = 'needs_boss_input';
      t.updatedAt = nowIso();
      this.setAgentVisualForProject(bpState, projectId, t.assigneeId, {
        status: 'idle',
        carryingItem: null,
        progress: 0,
        speech: 'Paused by Boss — tap Retry anytime.',
      });
    });
    if (proj) {
      this.pushActivityTo(bpState, null, 'Boss', 'guardrail', `[${proj.title}] Stopped running stage.`);
    }
    this.persistAndEmit();
    return this.getSnapshot();
  }

  resumeProject(projectId: string): CompanyStateSnapshot {
    const located = this.findBlueprintStateByProject(projectId);
    if (!located) return this.getSnapshot();
    const { bpId, bpState } = located;
    const blockedTasks = bpState.tasks
      .filter((t) => t.projectId === projectId && t.status === 'needs_boss_input')
      .sort((a, b) => a.stageIndex - b.stageIndex);
    const nextTask =
      blockedTasks[0] ??
      bpState.tasks
        .filter((t) => t.projectId === projectId && t.status !== 'completed' && t.status !== 'in_progress')
        .sort((a, b) => a.stageIndex - b.stageIndex)[0];
    if (nextTask) {
      const proj = bpState.projects.find((p) => p.id === projectId);
      if (proj) proj.status = 'active';
      nextTask.status = 'in_progress';
      nextTask.updatedAt = nowIso();
      this.setAgentVisualForProject(bpState, projectId, nextTask.assigneeId, {
        status: 'working',
        currentTaskId: nextTask.id,
        speech: 'Retrying stage...',
      });
      this.persistAndEmit();
      if (nextTask.title.startsWith('Follow-Up')) {
        void this.runFollowUpIteration(bpId, projectId, nextTask.id, nextTask.assigneeId, nextTask.description);
      } else {
        void this.runPipelineFromStage(bpId, projectId, nextTask.stageIndex);
      }
    }
    return this.getSnapshot();
  }

  private async runPipelineFromStage(
    bpId: BlueprintId,
    projectId: string,
    startIndex: number,
    revisionNote?: string
  ) {
    const myRun = this.currentProjectRunToken(projectId);
    const bpState = this.blueprints[bpId];
    const bp = BLUEPRINTS[bpId];
    if (!bpState || !bp) return;
    const proj = bpState.projects.find((p) => p.id === projectId);
    if (!proj) return;

    const projectTasks = bpState.tasks
      .filter((t) => t.projectId === projectId && !t.title.startsWith('Follow-Up'))
      .sort((a, b) => a.stageIndex - b.stageIndex);

    for (let i = startIndex; i < projectTasks.length; i++) {
      if (!this.isCurrentProjectRun(projectId, myRun)) return;
      const task = projectTasks[i];
      const fallbackStage = bp.stages[i] ?? bp.stages[bp.stages.length - 1];
      const stageDef: BlueprintDef['stages'][number] = {
        title: task.title,
        description: task.description,
        roleIdx: fallbackStage?.roleIdx ?? 0,
        kind: task.stageKind ?? fallbackStage?.kind ?? 'doc',
        gate: proj.buildMode === 'fast' ? undefined : task.stageGate ?? fallbackStage?.gate,
      };
      const agent = bpState.agents.find((a) => a.id === task.assigneeId) ?? bpState.agents[0];
      if (!agent) continue;

      if (this.state.settings.budgetCapUsd > 0 && proj.totalCostUsd >= this.state.settings.budgetCapUsd) {
        proj.status = 'paused_budget';
        this.setAgentVisualForProject(bpState, projectId, agent.id, {
          status: 'blocked',
          speech: 'Budget cap reached!',
        });
        this.pushActivityTo(
          bpState,
          agent.id,
          agent.name,
          'guardrail',
          `[${proj.title}] Paused: reached $${this.state.settings.budgetCapUsd.toFixed(2)} budget cap.`
        );
        this.persistAndEmit();
        return;
      }

      task.status = 'in_progress';
      task.updatedAt = nowIso();
      this.setAgentVisualForProject(bpState, projectId, agent.id, {
        status: 'working',
        targetZone: agent.deskZone,
        currentZone: agent.deskZone,
        currentTaskId: task.id,
        progress: 20,
        carryingItem: null,
        speech: revisionNote ? 'Applying Boss revision...' : `Working on ${stageDef.title}...`,
      });
      this.pushActivityTo(bpState, agent.id, agent.name, 'info', `[${proj.title}] Started ${stageDef.title}`);
      this.persistAndEmit();

      await new Promise((r) => setTimeout(r, 350));
      if (!this.isCurrentProjectRun(projectId, myRun)) return;
      this.setAgentVisualForProject(bpState, projectId, agent.id, { progress: 55 });
      this.persistAndEmit();

      // If QA stage, run autonomous QA + Auto-Fix BEFORE producing final QA sign-off report!
      if (stageDef.kind === 'qa') {
        await this.runOnDeviceQaAutoFixLoop(bpState, proj, myRun);
        if (!this.isCurrentProjectRun(projectId, myRun)) {
          this.clearLiveStream(projectId, agent.id);
          return;
        }
      }

      const startedAt = Date.now();
      this.updateLiveStream(projectId, agent.id, agent.name, stageDef.title, startedAt, {
        phase: 'thinking',
        thoughtText: '',
        outputText: '',
      });

      let output;
      try {
        output = await this.produceStageArtifact(
          bpState,
          proj,
          task,
          agent,
          stageDef,
          myRun,
          startedAt,
          revisionNote
        );
      } catch (err) {
        this.clearLiveStream(projectId, agent.id);
        if (!this.isCurrentProjectRun(projectId, myRun)) return;
        const msg = err instanceof Error ? err.message : 'AI provider request failed';
        const isKeyErr = /no api key|api_key|invalid.*key|unauthorized|401|403/i.test(msg);
        task.status = 'needs_boss_input';
        task.updatedAt = nowIso();
        proj.status = 'paused_approval';
        this.setAgentVisualForProject(bpState, projectId, agent.id, {
          status: 'blocked',
          carryingItem: null,
          progress: 0,
          speech: isKeyErr ? 'Missing/invalid API key' : `AI error: ${msg.slice(0, 34)}`,
        });
        this.pushActivityTo(bpState, agent.id, agent.name, 'guardrail', `[${proj.title}] "${stageDef.title}" stopped: ${msg}`);
        this.persistAndEmit();
        return;
      }
      this.clearLiveStream(projectId, agent.id);
      if (!this.isCurrentProjectRun(projectId, myRun)) return;

      agent.tokensUsed += output.tokens;
      agent.estimatedCostUsd += output.costUsd;
      proj.totalTokens += output.tokens;
      proj.totalCostUsd += output.costUsd;
      this.setAgentVisualForProject(bpState, projectId, agent.id, { progress: 100 });

      const artId = uid('art');
      const artifactType =
        stageDef.kind === 'code'
          ? 'code-bundle'
          : stageDef.kind === 'qa'
            ? 'qa-report'
            : stageDef.kind === 'plan'
              ? 'plan'
              : 'markdown';
      const codeVer =
        artifactType === 'code-bundle'
          ? bpState.artifacts.filter((a) => a.projectId === projectId && a.type === 'code-bundle').length + 1
          : task.revisionCount + 1;
      const artifact: ProjectArtifact = {
        id: artId,
        projectId,
        taskId: task.id,
        authorAgentId: agent.id,
        title: stageDef.title,
        type: artifactType,
        content: output.markdown,
        files: output.files ? output.files.map((f) => ({ ...f })) : undefined,
        previewHtml: output.previewHtml ?? undefined,
        version: codeVer,
        createdAt: nowIso(),
      };
      bpState.artifacts.unshift(artifact);
      task.artifactId = artId;

      if (output.files && output.files.length) {
        const ws = bpState.workspaces[projectId];
        if (ws) {
          const prevMap = new Map(ws.files.map((f) => [f.path, f.content]));
          const newDiffs = output.files.map((f) =>
            computeDiff(f.path, prevMap.get(f.path) ?? null, f.content, agent.name)
          );
          ws.files = output.files.map((f) => ({ ...f }));
          ws.previewHtml = output.previewHtml;
          ws.diffs = [...newDiffs, ...ws.diffs].slice(0, 36);
        }
      }

      const needsPlanGate = stageDef.gate === 'plan_gate' && this.state.settings.requirePlanApproval;
      const needsFinalGate = stageDef.gate === 'deliverable_gate' && this.state.settings.requireFinalApproval;

      if (needsPlanGate || needsFinalGate) {
        task.status = 'waiting_approval';
        task.updatedAt = nowIso();
        proj.status = 'paused_approval';
        this.setAgentVisualForProject(bpState, projectId, agent.id, {
          status: 'waiting_approval',
          targetZone: 'ceo-desk',
          carryingItem: stageDef.title,
          speech: 'Boss, ready for review!',
        });

        const approval: BossApproval = {
          id: uid('appr'),
          projectId,
          taskId: task.id,
          agentId: agent.id,
          title: needsPlanGate ? `Approve Plan: ${stageDef.title}` : `Final Sign-Off: ${proj.title}`,
          summary: `${agent.name} (${agent.role}) completed "${stageDef.title}". Review in Studio or Docs and Approve or Request Revision.`,
          artifactId: artId,
          type: needsPlanGate ? 'plan_gate' : 'deliverable_gate',
          status: 'pending',
          createdAt: nowIso(),
        };
        bpState.approvals.unshift(approval);
        this.pushActivityTo(
          bpState,
          agent.id,
          agent.name,
          'approval',
          `[${proj.title}] Walked to CEO Desk requesting approval for ${stageDef.title}`
        );
        this.persistAndEmit();
        void this.notifyChatWebhooks(`Approval Needed: ${approval.title}`, approval.summary);
        return;
      }

      task.status = 'completed';
      task.updatedAt = nowIso();
      const nextTask = projectTasks[i + 1];
      if (nextTask) {
        const nextAg = bpState.agents.find((a) => a.id === nextTask.assigneeId);
        this.setAgentVisualForProject(bpState, projectId, agent.id, {
          status: 'handoff',
          carryingItem: stageDef.title,
          targetZone: nextAg?.deskZone ?? agent.deskZone,
          speech: `Handing off to ${nextAg?.name ?? 'team'}!`,
        });
        this.pushActivityTo(
          bpState,
          agent.id,
          agent.name,
          'handoff',
          `[${proj.title}] Handed off ${stageDef.title} to ${nextAg?.name ?? 'next stage'}`
        );
        this.persistAndEmit();
        await new Promise((r) => setTimeout(r, 500));
        if (!this.isCurrentProjectRun(projectId, myRun)) return;
      }

      this.setAgentVisualForProject(bpState, projectId, agent.id, {
        status: 'idle',
        carryingItem: null,
        currentTaskId: null,
        targetZone: agent.deskZone,
        speech: 'Stage complete!',
      });
      this.persistAndEmit();
      revisionNote = undefined;
    }

    proj.status = 'completed';
    bpState.agents.forEach((a) => {
      this.setAgentVisualForProject(bpState, projectId, a.id, {
        status: 'idle',
        carryingItem: null,
        currentTaskId: null,
        targetZone: a.deskZone,
        speech: 'Project shipped!',
      });
    });
    this.pushActivityTo(bpState, null, bpState.company.name, 'info', `[${proj.title}] Project shipped!`);
    this.persistAndEmit();
    void this.notifyChatWebhooks(`Project Shipped: ${proj.title}`, `All stages completed and verified in Mobile Studio.`);
  }

  private async produceStageArtifact(
    bpState: CompanyStateSnapshot,
    proj: ProjectRecord,
    task: ProjectTask,
    agent: AgentProfile,
    stage: BlueprintDef['stages'][number],
    myRun: number,
    startedAt: number,
    revisionNote?: string
  ): Promise<{ markdown: string; files?: CodeFile[]; previewHtml: string | null; tokens: number; costUsd: number }> {
    const prov = (agent.providerOverride || this.state.settings.aiProvider) as AiProviderId;
    const spec = AI_PROVIDERS[prov];
    const key = (this.secrets.aiKeys[prov] || '').trim();
    if (spec.needsApiKey && !key) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key (or switch to Local Ollama).`
      );
    }

    const model =
      agent.modelOverride ||
      (agent.modelTier === 'pro' ? this.state.settings.proModel : this.state.settings.fastModel);
    const playbookTxt = bpState.playbook.map((r) => `- ${r.rule}`).join('\n');
    const projRulesBlock = proj.projectRules?.trim()
      ? `\nProject-Specific Tech Stack & Rules:\n${proj.projectRules.trim()}`
      : '';
    const priorDocs = bpState.artifacts
      .filter((a) => a.projectId === proj.id)
      .slice(0, 3)
      .reverse()
      .map((a) => `### ${a.title}\n${a.content.slice(0, 700)}`)
      .join('\n\n');
    const priorContext = priorDocs ? `\n\nPREVIOUS TEAM HANDOFFS:\n${priorDocs}` : '';
    const stageAttachments = task.attachments ?? proj.attachments;

    if (stage.kind === 'code') {
      const res = await callDirectAiWithFallback({
        provider: prov,
        apiKey: key,
        customBaseUrl: this.state.settings.customBaseUrl,
        model,
        fallbackModel: this.state.settings.fastModel,
        systemPrompt: `${agent.systemPrompt}\nCompany Playbook:\n${playbookTxt}${projRulesBlock}\nOutput complete working multi-file code using fenced blocks with file:<path> headers:\n\`\`\`file:index.html\n...\n\`\`\`\n\`\`\`file:styles.css\n...\n\`\`\`\n\`\`\`file:core.mjs\n...\n\`\`\`\n\`\`\`file:app.js\n...\n\`\`\`\n\`\`\`file:tests/app.test.mjs\n...\n\`\`\``,
        userPrompt: `Project Goal: ${proj.goal}${projRulesBlock}\nStage: ${stage.title}${priorContext}${revisionNote ? `\nBoss Revision Feedback: ${revisionNote}` : ''}\nBuild a complete, working, mobile-first interactive web app where index.html links styles.css and app.js, core.mjs exports pure testable functions, and tests/app.test.mjs verifies core.mjs with simple if/throw assertions (no external imports other than ../core.mjs).`,
        attachments: stageAttachments,
        maxTokens: 12288,
        reasoningEffort: this.state.settings.reasoningEffort,
        onStream: (upd) => {
          if (!this.isCurrentProjectRun(proj.id, myRun)) return;
          this.updateLiveStream(proj.id, agent.id, agent.name, stage.title, startedAt, upd);
        },
        onRetry: (attempt, maxAttempts, reason) => {
          this.setAgentVisualForProject(bpState, proj.id, agent.id, {
            speech:
              reason === 'background-pause'
                ? 'Paused in background — auto-resuming...'
                : `Network blip — retrying (${attempt}/${maxAttempts})...`,
          });
          this.persistAndEmit();
        },
      });
      const parsed = parseMultiFileCodeResponse(res.text);
      const previewHtml = buildPreviewHtml(parsed.files);
      return {
        markdown: `## ${stage.title}\n\n${parsed.summary}\n\n**Model:** \`${res.modelUsed}\`\n**Files created:** ${parsed.files.map((f) => `\`${f.path}\``).join(', ')}`,
        files: parsed.files,
        previewHtml,
        tokens: res.tokens,
        costUsd: res.costUsd,
      };
    }

    const ws = bpState.workspaces[proj.id];
    const qaSummary = ws?.lastTestRun
      ? `\nQA Run Status: ${ws.lastTestRun.passed ? 'PASSED' : 'FAILED'} (${ws.lastTestRun.passedChecks}/${ws.lastTestRun.totalChecks} checks)`
      : '';
    const qaContext =
      stage.kind === 'qa' && ws?.files.length
        ? `${qaSummary}\nWorkspace Files:\n${ws.files.map((f) => `- ${f.path} (${f.content.length} chars)`).join('\n')}`
        : '';

    const res = await callDirectAiWithFallback({
      provider: prov,
      apiKey: key,
      customBaseUrl: this.state.settings.customBaseUrl,
      model,
      fallbackModel: this.state.settings.fastModel,
      systemPrompt: `${agent.systemPrompt}\nCompany Playbook:\n${playbookTxt}${projRulesBlock}`,
      userPrompt: `Project Goal: ${proj.goal}${projRulesBlock}\nStage: ${stage.title} — ${stage.description}${priorContext}${qaContext}${revisionNote ? `\nBoss Revision Request: ${revisionNote}` : ''}\nProduce a crisp, structured markdown deliverable (max ~350 words).`,
      attachments: stage.kind === 'plan' ? stageAttachments : undefined,
      maxTokens: 6144,
      reasoningEffort: this.state.settings.reasoningEffort,
      onStream: (upd) => {
        if (!this.isCurrentProjectRun(proj.id, myRun)) return;
        this.updateLiveStream(proj.id, agent.id, agent.name, stage.title, startedAt, upd);
      },
      onRetry: (attempt, maxAttempts, reason) => {
        this.setAgentVisualForProject(bpState, proj.id, agent.id, {
          speech:
            reason === 'background-pause'
              ? 'Paused in background — auto-resuming...'
              : `Network blip — retrying (${attempt}/${maxAttempts})...`,
        });
        this.persistAndEmit();
      },
    });
    return { markdown: res.text, previewHtml: null, tokens: res.tokens, costUsd: res.costUsd };
  }

  private runLocalQaChecksOnState(bpState: CompanyStateSnapshot, projectId: string, agentName: string) {
    const ws = bpState.workspaces[projectId];
    if (!ws) return;
    const errors: string[] = [];
    let checks = 0;

    // 1. Validate index.html & local asset links (<script src>, <link href>)
    const indexFile = ws.files.find((f) => f.path === 'index.html');
    checks++;
    if (!indexFile) {
      errors.push('Missing index.html entry point.');
    } else {
      const refRegex = /(?:src|href)=["'](\.?\/?[^"':#?]+?\.(?:css|js|mjs))["']/gi;
      let m: RegExpExecArray | null;
      while ((m = refRegex.exec(indexFile.content)) !== null) {
        const refPath = m[1].replace(/^\.\//, '');
        if (!refPath.startsWith('http') && !ws.files.some((f) => f.path === refPath)) {
          errors.push(`Broken local reference in index.html: "${refPath}" not found in workspace.`);
        }
      }
      // Checkapp.js local imports too
      for (const f of ws.files) {
        if (f.path.endsWith('.js') || f.path.endsWith('.mjs')) {
          const impRegex = /from\s+['"](\.\.?\/[^'"]+)['"]/g;
          let im: RegExpExecArray | null;
          while ((im = impRegex.exec(f.content)) !== null) {
            const rawTarget = im[1].replace(/^\.\//, '').replace(/^\.\.\//, '');
            if (!ws.files.some((wf) => wf.path === rawTarget || wf.path.endsWith(`/${rawTarget}`))) {
              errors.push(`${f.path} imports "${im[1]}" which does not exist in workspace.`);
            }
          }
        }
      }
    }

    const stripEsm = (src: string) =>
      src
        .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '')
        .replace(/^\s*import\s+['"][^'"]+['"];?/gm, '')
        .replace(/\bexport\s+(default\s+)?/g, '');

    // 2. Syntax check all JS/MJS files
    for (const f of ws.files) {
      if (f.path.endsWith('.js') || f.path.endsWith('.mjs')) {
        checks++;
        try {
          // eslint-disable-next-line no-new-func
          new Function(stripEsm(f.content));
        } catch (err) {
          errors.push(`${f.path}: ${err instanceof Error ? err.message : 'Syntax error'}`);
        }
      }
    }

    // 3. Unit tests
    const coreFile = ws.files.find((f) => f.path === 'core.mjs' || f.path === 'core.js');
    const testFiles = ws.files.filter((f) => f.path.includes('test') && (f.path.endsWith('.js') || f.path.endsWith('.mjs')));
    for (const testFile of testFiles) {
      checks++;
      try {
        const shim = `
          const assert = Object.assign((cond, msg) => { if (!cond) throw new Error(msg || 'Assertion failed'); }, {
            ok: (v, m) => { if (!v) throw new Error(m || 'Expected truthy'); },
            equal: (a, b, m) => { if (a != b) throw new Error(m || (a + ' != ' + b)); },
            strictEqual: (a, b, m) => { if (a !== b) throw new Error(m || (a + ' !== ' + b)); },
            deepStrictEqual: (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m || 'Deep equality failed'); },
            throws: (fn, m) => { let ok = false; try { fn(); } catch { ok = true; } if (!ok) throw new Error(m || 'Expected throw'); },
          });
          const test = (_name, fn) => fn();
          const it = test;
          const describe = (_name, fn) => fn();
        `;
        // eslint-disable-next-line no-new-func
        new Function(`${shim}\n${coreFile ? stripEsm(coreFile.content) : ''}\n${stripEsm(testFile.content)}`)();
      } catch (err) {
        errors.push(`${testFile.path}: ${err instanceof Error ? err.message : 'Assertion error'}`);
      }
    }

    const passed = errors.length === 0;
    const totalChecks = Math.max(1, checks);
    ws.lastTestRun = {
      passed,
      totalChecks,
      passedChecks: passed ? totalChecks : Math.max(0, totalChecks - errors.length),
      failedChecks: errors.length,
      errors,
      ranAt: nowIso(),
    };
    bpState.terminalLogs.unshift({
      id: uid('term'),
      projectId,
      agentName,
      command: 'tac-qa --links --syntax --unit',
      output: passed
        ? `✓ ${totalChecks}/${totalChecks} workspace link, syntax & unit checks passed!`
        : `✗ QA found ${errors.length} issue(s):\n${errors.join('\n')}`,
      status: passed ? 'pass' : 'fail',
      durationMs: 38,
      timestamp: nowIso(),
    });
  }

  private async runOnDeviceQaAutoFixLoop(
    bpState: CompanyStateSnapshot,
    proj: ProjectRecord,
    myRun: number
  ): Promise<void> {
    const ws = bpState.workspaces[proj.id];
    if (!ws || ws.files.length === 0) return;

    const qaAgent =
      bpState.agents.find((a) => a.id === 'tess' || /qa/i.test(a.role)) ??
      bpState.agents[bpState.agents.length - 1];
    const devAgent =
      bpState.agents.find((a) => a.id === 'dev' || a.modelTier === 'pro') ?? bpState.agents[0];

    const maxAttempts = Math.max(1, Math.min(4, this.state.settings.maxLoopTurns || 2));

    for (let attempt = 0; attempt <= maxAttempts; attempt++) {
      if (!this.isCurrentProjectRun(proj.id, myRun)) return;
      this.runLocalQaChecksOnState(bpState, proj.id, qaAgent?.name ?? 'Tess');
      this.persistAndEmit();

      if (ws.lastTestRun?.passed) {
        if (attempt > 0 && qaAgent) {
          this.pushActivityTo(
            bpState,
            qaAgent.id,
            qaAgent.name,
            'info',
            `[${proj.title}] QA passed after ${attempt} auto-fix cycle(s)!`
          );
          this.persistAndEmit();
        }
        return;
      }

      if (attempt >= maxAttempts || !devAgent) return;
      if (this.state.settings.budgetCapUsd > 0 && proj.totalCostUsd >= this.state.settings.budgetCapUsd) {
        return;
      }

      const prov = (devAgent.providerOverride || this.state.settings.aiProvider) as AiProviderId;
      const spec = AI_PROVIDERS[prov];
      const key = (this.secrets.aiKeys[prov] || '').trim();
      if (spec.needsApiKey && !key) return;

      const model =
        devAgent.modelOverride ||
        (devAgent.modelTier === 'pro' ? this.state.settings.proModel : this.state.settings.fastModel);
      const errorsTxt = (ws.lastTestRun?.errors ?? []).map((e, idx) => `${idx + 1}. ${e}`).join('\n');
      const filesDump = ws.files.map((f) => `\`\`\`file:${f.path}\n${f.content}\n\`\`\``).join('\n\n');

      if (qaAgent) {
        this.setAgentVisualForProject(bpState, proj.id, qaAgent.id, {
          status: 'handoff',
          targetZone: devAgent.deskZone,
          carryingItem: 'Bug Report',
          speech: `Found ${ws.lastTestRun?.failedChecks ?? 1} bug(s) — auto-fixing!`,
        });
      }
      this.setAgentVisualForProject(bpState, proj.id, devAgent.id, {
        status: 'working',
        targetZone: devAgent.deskZone,
        currentZone: devAgent.deskZone,
        progress: 60,
        speech: `Auto-fixing QA issue #${attempt + 1}...`,
      });
      this.pushActivityTo(
        bpState,
        devAgent.id,
        devAgent.name,
        'handoff',
        `[${proj.title}] Auto-Fix #${attempt + 1}: repairing ${ws.lastTestRun?.failedChecks ?? 1} QA issue(s)`
      );
      this.persistAndEmit();

      const startedAt = Date.now();
      this.updateLiveStream(proj.id, devAgent.id, devAgent.name, `QA Auto-Fix #${attempt + 1}`, startedAt, {
        phase: 'thinking',
        thoughtText: '',
        outputText: '',
      });

      try {
        const projRulesBlock = proj.projectRules?.trim()
          ? `\nProject-Specific Tech Stack & Rules:\n${proj.projectRules.trim()}`
          : '';
        const fixRes = await callDirectAiWithFallback({
          provider: prov,
          apiKey: key,
          customBaseUrl: this.state.settings.customBaseUrl,
          model,
          fallbackModel: this.state.settings.fastModel,
          systemPrompt: `${devAgent.systemPrompt}${projRulesBlock}\nFix every QA error and output complete corrected files using \`\`\`file:<path>\`\`\` blocks.`,
          userPrompt: `Project Goal: ${proj.goal}${projRulesBlock}\n\nQA ERRORS TO FIX:\n${errorsTxt}\n\nCURRENT WORKSPACE FILES:\n${filesDump}\n\nOutput the full corrected content for every file that needs fixing or creation.`,
          maxTokens: 12288,
          reasoningEffort: this.state.settings.reasoningEffort,
          onStream: (upd) => {
            if (!this.isCurrentProjectRun(proj.id, myRun)) return;
            this.updateLiveStream(proj.id, devAgent.id, devAgent.name, `QA Auto-Fix #${attempt + 1}`, startedAt, upd);
          },
        });
        if (!this.isCurrentProjectRun(proj.id, myRun)) return;
        const patched = parseMultiFileCodeResponse(fixRes.text);
        devAgent.tokensUsed += fixRes.tokens;
        devAgent.estimatedCostUsd += fixRes.costUsd;
        proj.totalTokens += fixRes.tokens;
        proj.totalCostUsd += fixRes.costUsd;

        const merged = new Map<string, CodeFile>();
        ws.files.forEach((f) => merged.set(f.path, { ...f }));
        const fixDiffs: FileDiffEntry[] = [];
        patched.files.forEach((f) => {
          const prev = merged.get(f.path)?.content ?? null;
          fixDiffs.push(computeDiff(f.path, prev, f.content, `${devAgent.name} (Auto-Fix)`));
          merged.set(f.path, { ...f });
        });
        ws.files = Array.from(merged.values());
        ws.previewHtml = buildPreviewHtml(ws.files);
        ws.diffs = [...fixDiffs, ...ws.diffs].slice(0, 40);

        const latestCodeArt = bpState.artifacts.find(
          (a) => a.projectId === proj.id && a.type === 'code-bundle'
        );
        if (latestCodeArt) {
          latestCodeArt.files = ws.files.map((f) => ({ ...f }));
          latestCodeArt.previewHtml = ws.previewHtml ?? undefined;
        }
      } catch {
        this.clearLiveStream(proj.id, devAgent.id);
        return;
      } finally {
        this.clearLiveStream(proj.id, devAgent.id);
      }
    }
  }

  saveWorkspaceFile(projectId: string, filePath: string, content: string): CompanyStateSnapshot {
    const ws = this.state.workspaces[projectId];
    if (!ws) throw new Error('Workspace not found');
    const existing = ws.files.find((f) => f.path === filePath);
    const oldText = existing ? existing.content : null;
    if (existing) {
      ws.files = ws.files.map((f) => (f.path === filePath ? { ...f, content } : { ...f }));
    } else {
      ws.files = [
        ...ws.files.map((f) => ({ ...f })),
        { path: filePath, language: filePath.split('.').pop() || 'text', content },
      ];
    }
    ws.previewHtml = buildPreviewHtml(ws.files);
    ws.diffs.unshift(computeDiff(filePath, oldText, content, 'You (CEO)'));
    this.pushActivity(null, 'You (CEO)', 'info', `Edited ${filePath} in Studio`);
    this.persistAndEmit();
    return this.getSnapshot();
  }

  updateProjectSettings(projectId: string, patch: ProjectSettingsUpdate): CompanyStateSnapshot {
    const located = this.findBlueprintStateByProject(projectId);
    const targetState = located?.bpState ?? this.state;
    const proj = targetState.projects.find((p) => p.id === projectId);
    if (!proj) throw new Error('Project not found');

    if (typeof patch.title === 'string' && patch.title.trim()) {
      proj.title = patch.title.trim();
    }
    if (typeof patch.goal === 'string' && patch.goal.trim()) {
      proj.goal = patch.goal.trim();
    }
    if (patch.projectRules !== undefined) {
      proj.projectRules = patch.projectRules.trim();
    }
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

    this.pushActivityTo(
      targetState,
      null,
      'You (CEO)',
      'info',
      `Updated project settings for "${proj.title}"`
    );
    this.persistAndEmit();
    return this.getSnapshot();
  }

  importProjectFiles(input: {
    title: string;
    goal?: string;
    projectRules?: string;
    files: CodeFile[];
    github?: ProjectGitHubBinding;
  }): { projectId: string; state: CompanyStateSnapshot } {
    if (!input.files || input.files.length === 0) {
      throw new Error('No files provided to import.');
    }
    const projectId = uid('proj');
    const cleanTitle = input.title.trim() || 'Imported Project';
    const cleanGoal =
      input.goal?.trim() ||
      `Imported codebase (${input.files.length} files). Ready for Follow-Up iterations and QA.`;
    const clonedFiles = input.files.map((f) => ({
      path: f.path.replace(/^\/+/, ''),
      language: f.language || f.path.split('.').pop() || 'text',
      content: f.content,
    }));
    const previewHtml = buildPreviewHtml(clonedFiles);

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
      createdAt: nowIso(),
    };

    const taskId = uid('task');
    const devAgent =
      this.state.agents.find((a) => /dev|engineer|full/i.test(a.role)) ?? this.state.agents[0];
    const task: ProjectTask = {
      id: taskId,
      projectId,
      stageIndex: 0,
      title: 'Initial Codebase Import (v1)',
      description: cleanGoal,
      assigneeId: devAgent?.id ?? 'agent-0',
      status: 'completed',
      revisionCount: 0,
      maxRevisions: 2,
      artifactId: null,
      stageKind: 'code',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    const artId = uid('art');
    task.artifactId = artId;
    const artifact: ProjectArtifact = {
      id: artId,
      projectId,
      taskId,
      authorAgentId: devAgent?.id ?? 'agent-0',
      title: 'Imported Baseline (v1)',
      type: 'code-bundle',
      content: `## Imported Baseline (v1)\n\nImported **${clonedFiles.length}** files into Mobile Studio.\n\n**Files:** ${clonedFiles
        .slice(0, 20)
        .map((f) => `\`${f.path}\``)
        .join(', ')}`,
      files: clonedFiles.map((f) => ({ ...f })),
      previewHtml: previewHtml ?? undefined,
      version: 1,
      createdAt: nowIso(),
    };

    this.state.projects.unshift(proj);
    this.state.activeProjectId = projectId;
    this.state.tasks.push(task);
    this.state.artifacts.unshift(artifact);
    this.state.workspaces[projectId] = {
      projectId,
      rootPath: `/mobile-studio/${projectId}`,
      files: clonedFiles.map((f) => ({ ...f })),
      previewHtml,
      diffs: clonedFiles
        .slice(0, 15)
        .map((f) => computeDiff(f.path, null, f.content, 'Import')),
      lastTestRun: null,
    };

    this.runLocalQaChecksOnState(this.state, projectId, 'Tess');
    this.applyProjectAgentVisuals(this.state, projectId);
    this.pushActivity(
      null,
      'Studio Import',
      'info',
      `Imported "${cleanTitle}" (${clonedFiles.length} files) — ready for Follow-Up!`
    );
    this.persistAndEmit();
    return { projectId, state: this.getSnapshot() };
  }

  restoreArtifactVersion(projectId: string, artifactId: string): CompanyStateSnapshot {
    const located = this.findBlueprintStateByProject(projectId);
    const targetState = located?.bpState ?? this.state;
    const proj = targetState.projects.find((p) => p.id === projectId);
    const ws = targetState.workspaces[projectId];
    const targetArt = targetState.artifacts.find(
      (a) => a.id === artifactId && a.projectId === projectId && a.type === 'code-bundle'
    );
    if (!proj || !ws || !targetArt?.files?.length) {
      throw new Error('Selected version snapshot has no restorable files.');
    }

    // Stop any in-flight background auto-fix/stage so it cannot overwrite the restored version
    this.nextProjectRunToken(projectId);
    this.clearLiveStream(projectId);
    targetState.tasks.forEach((t) => {
      if (t.projectId === projectId && t.status === 'in_progress') {
        t.status = 'completed';
        t.updatedAt = nowIso();
        this.setAgentVisualForProject(targetState, projectId, t.assigneeId, {
          status: 'idle',
          carryingItem: null,
          progress: 100,
          speech: `Restored v${targetArt.version}!`,
        });
      }
    });
    proj.status = 'completed';

    const prevMap = new Map(ws.files.map((f) => [f.path, f.content]));
    const restoredFiles = targetArt.files.map((f) => ({ ...f }));
    const rollbackDiffs = restoredFiles.map((f) =>
      computeDiff(f.path, prevMap.get(f.path) ?? null, f.content, `Rollback → v${targetArt.version}`)
    );

    ws.files = restoredFiles;
    ws.previewHtml = buildPreviewHtml(restoredFiles);
    ws.diffs = [...rollbackDiffs, ...ws.diffs].slice(0, 40);
    this.runLocalQaChecksOnState(targetState, projectId, 'Tess');

    this.pushActivityTo(
      targetState,
      null,
      'You (CEO)',
      'info',
      `[${proj.title}] Restored workspace to v${targetArt.version} (${targetArt.title})`
    );
    this.persistAndEmit();
    return this.getSnapshot();
  }

  runWorkspaceTests(projectId: string): CompanyStateSnapshot {
    this.runLocalQaChecksOnState(this.state, projectId, 'Tess');
    this.persistAndEmit();
    return this.getSnapshot();
  }

  async resolveApproval(
    id: string,
    decision: 'approve' | 'revise',
    bossNote?: string
  ): Promise<CompanyStateSnapshot> {
    const bpId = this.state.company.blueprintId;
    const appr = this.state.approvals.find((a) => a.id === id);
    if (!appr) throw new Error('Approval not found');
    appr.status = decision === 'approve' ? 'approved' : 'revision_requested';
    appr.bossNote = bossNote;

    const task = this.state.tasks.find((t) => t.id === appr.taskId);
    const proj = this.state.projects.find((p) => p.id === appr.projectId);
    const agent = this.state.agents.find((a) => a.id === appr.agentId);

    if (decision === 'approve') {
      if (task) {
        task.status = 'completed';
        task.updatedAt = nowIso();
      }
      if (proj) proj.status = 'active';
      if (agent && proj) {
        this.setAgentVisualForProject(this.state, proj.id, agent.id, {
          status: 'idle',
          carryingItem: null,
          targetZone: agent.deskZone,
          speech: 'Approved! Moving ahead.',
        });
      }
      this.pushActivity(null, 'You (CEO)', 'approval', `Approved "${appr.title}"`);
      this.persistAndEmit();
      if (task && proj) {
        void this.runPipelineFromStage(bpId, proj.id, task.stageIndex + 1);
      }
    } else {
      const note = (bossNote || 'Polish quality and details').trim();
      this.state.playbook.unshift({
        id: uid('rule'),
        companyId: this.state.company.id,
        rule: note,
        source: 'boss_feedback',
        createdAt: nowIso(),
      });
      if (task) {
        task.revisionCount += 1;
        task.status = 'in_progress';
      }
      if (proj) proj.status = 'active';
      this.pushActivity(null, 'You (CEO)', 'approval', `Requested revision ("${note}") — saved to Playbook.`);
      this.persistAndEmit();
      if (task && proj) {
        void this.runPipelineFromStage(bpId, proj.id, task.stageIndex, note);
      }
    }
    return this.getSnapshot();
  }

  updateAgent(agentId: string, patch: AgentUpdateInput): CompanyStateSnapshot {
    const ag = this.state.agents.find((a) => a.id === agentId);
    if (!ag) throw new Error('Agent not found');
    if (patch.name) ag.name = patch.name.trim();
    if (patch.role) ag.role = patch.role.trim();
    if (patch.department) ag.department = patch.department.trim();
    if (typeof patch.systemPrompt === 'string') ag.systemPrompt = patch.systemPrompt;
    if (patch.modelTier) ag.modelTier = patch.modelTier;
    if (patch.providerOverride !== undefined) ag.providerOverride = patch.providerOverride;
    if (patch.modelOverride !== undefined) ag.modelOverride = patch.modelOverride;
    if (patch.avatar) ag.avatar = { ...ag.avatar, ...patch.avatar };
    this.persistAndEmit();
    return this.getSnapshot();
  }

  async chatWithAgent(
    agentId: string,
    message: string,
    attachments?: ImageAttachment[]
  ): Promise<{ reply: string; state: CompanyStateSnapshot }> {
    const ag = this.state.agents.find((a) => a.id === agentId);
    if (!ag) throw new Error('Agent not found');
    const prov = (ag.providerOverride || this.state.settings.aiProvider) as AiProviderId;
    const spec = AI_PROVIDERS[prov];
    const key = (this.secrets.aiKeys[prov] || '').trim();
    if (spec.needsApiKey && !key) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key (or switch to Local Ollama).`
      );
    }
    const model =
      ag.modelOverride ||
      (ag.modelTier === 'pro' ? this.state.settings.proModel : this.state.settings.fastModel);
    const cleanMsg = message.trim() || (attachments?.length ? 'Please inspect the attached image(s).' : '');

    const res = await callDirectAiWithFallback({
      provider: prov,
      apiKey: key,
      customBaseUrl: this.state.settings.customBaseUrl,
      model,
      fallbackModel: this.state.settings.fastModel,
      systemPrompt: `${ag.systemPrompt} Reply concisely as ${ag.name} (${ag.role}) speaking directly to your CEO.`,
      userPrompt: cleanMsg,
      attachments,
      maxTokens: 2048,
      reasoningEffort: this.state.settings.reasoningEffort,
    });
    const reply = res.text;
    ag.tokensUsed += res.tokens;
    ag.estimatedCostUsd += res.costUsd;

    ag.speech = reply.slice(0, 36);
    this.pushActivity(ag.id, ag.name, 'chat', `1-on-1: "${cleanMsg.slice(0, 60)}"`);
    this.persistAndEmit();
    return { reply, state: this.getSnapshot() };
  }

  hireAgent(input: {
    name: string;
    role: string;
    department: string;
    systemPrompt: string;
    modelTier: 'fast' | 'pro';
  }): { state: CompanyStateSnapshot } {
    const used = new Set(this.state.agents.map((a) => a.deskZone));
    const desks: ZoneId[] = ['desk-0', 'desk-1', 'desk-2', 'desk-3', 'desk-4', 'desk-5'];
    const openDesk = desks.find((d) => !used.has(d)) ?? 'lounge';
    const colors = ['#2b7a9b', '#2f856b', '#d95d39', '#7c3aed', '#0d9488', '#c05675'];
    const ag: AgentProfile = {
      id: uid('agent'),
      companyId: this.state.company.id,
      name: input.name.trim(),
      role: input.role.trim(),
      department: input.department.trim() || 'Operations',
      systemPrompt: input.systemPrompt.trim(),
      modelTier: input.modelTier,
      deskZone: openDesk,
      avatar: {
        skin: '#f0c49b',
        hair: '#241a15',
        shirt: colors[this.state.agents.length % colors.length],
        pants: '#252d38',
        accent: '#fbbf24',
        hairStyle: 'short',
        accessory: 'none',
      },
      status: 'idle',
      currentZone: 'lounge',
      targetZone: openDesk,
      speech: 'Glad to join the team!',
      carryingItem: null,
      progress: 0,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      currentTaskId: null,
    };
    this.state.agents.push(ag);
    this.pushActivity(ag.id, ag.name, 'info', `Hired ${ag.name} (${ag.role}) at ${openDesk}`);
    this.persistAndEmit();
    return { state: this.getSnapshot() };
  }

  updateExecutionTarget(patch: ExecutionTargetUpdate): CompanyStateSnapshot {
    this.state.executionTarget = { ...this.state.executionTarget, ...patch };
    this.persistAndEmit();
    return this.getSnapshot();
  }

  testExecutionTarget(): CompanyStateSnapshot {
    const ex = this.state.executionTarget;
    if (ex.mode === 'local') {
      ex.lastTestStatus = 'ok';
      ex.lastTestMessage = 'On-device Mobile Standalone runtime ready (connect a TAC Server URL above for Linux/SSH shells).';
    } else {
      ex.lastTestStatus = 'error';
      ex.lastTestMessage = 'Remote SSH shell requires a connected TAC Server URL (set it in Mobile Server Connection above).';
    }
    ex.lastTestedAt = nowIso();
    this.persistAndEmit();
    return this.getSnapshot();
  }

  updateIntegration(provider: IntegrationProvider, patch: IntegrationUpdateInput): CompanyStateSnapshot {
    const cfg = this.state.integrations.find((i) => i.provider === provider);
    if (!cfg) throw new Error('Integration not found');
    if (typeof patch.enabled === 'boolean') cfg.enabled = patch.enabled;
    if (typeof patch.autoSync === 'boolean') cfg.autoSync = patch.autoSync;
    if (patch.fields) cfg.fields = { ...cfg.fields, ...patch.fields };
    if (patch.secrets) {
      const bag = this.secrets.integrationSecrets[provider] || {};
      Object.entries(patch.secrets).forEach(([k, v]) => {
        if (v && v.trim()) bag[k] = v.trim();
      });
      if (provider === 'github' && bag.token) {
        saveGitHubToken(bag.token);
      }
      this.secrets.integrationSecrets[provider] = bag;
      this.saveSecrets();
      const masked: Record<string, string> = {};
      Object.entries(bag).forEach(([k, v]) => {
        masked[k] = maskSecret(v);
      });
      cfg.maskedSecrets = masked;
      cfg.configured = Object.keys(bag).length > 0;
    }
    this.persistAndEmit();
    return this.getSnapshot();
  }

  private getEffectiveGitHubToken(): string {
    return (
      getSavedGitHubToken() ||
      this.secrets.integrationSecrets.github?.token ||
      ''
    ).trim();
  }

  private resolveProjectGitHubBinding(proj: ProjectRecord): ProjectGitHubBinding {
    if (proj.github?.repo?.trim()) {
      return proj.github;
    }
    const ghCfg = this.state.integrations.find((i) => i.provider === 'github');
    const fallbackRepo = (ghCfg?.fields?.repo || '').trim();
    if (fallbackRepo) {
      return {
        repo: fallbackRepo,
        branch: (ghCfg?.fields?.baseBranch || 'main').trim(),
        targetPath: '',
        pushMode: 'pr',
      };
    }
    throw new Error('Open Project Settings (⚙ Set) to select or create a GitHub repository first.');
  }

  private async notifyChatWebhooks(title: string, description: string) {
    const discord = this.state.integrations.find((i) => i.provider === 'discord' && i.enabled);
    const discordUrl = this.secrets.integrationSecrets.discord?.webhookUrl;
    if (discord && discordUrl) {
      try {
        await fetch(discordUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ embeds: [{ title, description, color: 16098851 }] }),
        });
      } catch {
        // non-blocking
      }
    }
  }

  async testIntegration(
    provider: IntegrationProvider
  ): Promise<{ result: { status: string; summary: string; externalUrl?: string }; state: CompanyStateSnapshot }> {
    const cfg = this.state.integrations.find((i) => i.provider === provider);
    const bag = this.secrets.integrationSecrets[provider] || {};
    let status: IntegrationDeliveryLog['status'] = 'error';
    let summary = `${provider.toUpperCase()} not configured — add credentials first.`;

    try {
      if (provider === 'github') {
        const token = this.getEffectiveGitHubToken();
        const acct = await verifyGitHubToken(token);
        status = 'ok';
        summary = `Connected to GitHub as @${acct.login} (On-Device REST API ready)!`;
      } else if (provider === 'discord' && bag.webhookUrl) {
        const res = await fetch(bag.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            embeds: [{ title: 'TeamAtCommand Mobile Connected', description: 'Live alerts enabled from TAC Mobile.', color: 3447003 }],
          }),
        });
        if (!res.ok) throw new Error(`Discord HTTP ${res.status}`);
        status = 'ok';
        summary = 'Posted live test embed to Discord!';
      } else if (provider === 'webhook' && bag.webhookUrl) {
        const res = await fetch(bag.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'tac.test', app: 'TeamAtCommand Mobile', timestamp: nowIso() }),
        });
        if (!res.ok) throw new Error(`Webhook HTTP ${res.status}`);
        status = 'ok';
        summary = 'Delivered live JSON payload to custom webhook!';
      } else if (provider === 'slack' && bag.webhookUrl) {
        const res = await fetch(bag.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'TeamAtCommand Mobile connected — live Slack notifications enabled.' }),
        });
        if (!res.ok) throw new Error(`Slack HTTP ${res.status}`);
        status = 'ok';
        summary = 'Posted live test message to Slack!';
      } else if (provider === 'clickup' || provider === 'trello' || provider === 'linear') {
        summary = `${provider.toUpperCase()} requires a connected TAC Server URL in Connect tab for live API sync.`;
      }
    } catch (err) {
      status = 'error';
      summary = err instanceof Error ? err.message : 'Integration test failed';
    }

    if (cfg) {
      cfg.lastStatus = status;
      cfg.lastMessage = summary;
      cfg.lastSyncedAt = nowIso();
    }
    this.state.integrationLogs.unshift({
      id: uid('ilog'),
      provider,
      event: 'test',
      status,
      summary,
      timestamp: nowIso(),
    });
    this.persistAndEmit();
    return { result: { status, summary }, state: this.getSnapshot() };
  }

  async pushGitHubPR(
    projectId: string,
    commitMessage?: string
  ): Promise<{
    result: { status: string; summary: string; externalUrl?: string };
    state: CompanyStateSnapshot;
  }> {
    const located = this.findBlueprintStateByProject(projectId);
    const targetState = located?.bpState ?? this.state;
    const proj = targetState.projects.find((p) => p.id === projectId);
    const ws = targetState.workspaces[projectId];
    if (!proj || !ws?.files?.length) {
      throw new Error('Project workspace has no files to push yet.');
    }

    const token = this.getEffectiveGitHubToken();
    const binding = this.resolveProjectGitHubBinding(proj);

    try {
      const pushed = await pushFilesToGitHub({
        binding,
        projectTitle: proj.title,
        projectGoal: proj.goal,
        files: ws.files,
        commitMessage,
        overrideToken: token,
      });

      const externalUrl = pushed.prUrl || pushed.commitUrl;
      proj.github = {
        ...binding,
        lastSyncedSha: pushed.sha,
        lastCommitUrl: pushed.commitUrl,
        lastPrUrl: pushed.prUrl || binding.lastPrUrl,
        lastSyncedAt: nowIso(),
      };

      targetState.integrationLogs.unshift({
        id: uid('ilog'),
        provider: 'github',
        event: pushed.mode === 'commit' ? 'github_commit' : 'github_pr',
        status: 'ok',
        summary: pushed.summary,
        externalUrl,
        timestamp: nowIso(),
      });
      this.pushActivityTo(targetState, null, 'GitHub Sync', 'info', `[${proj.title}] ${pushed.summary}`);
      this.persistAndEmit();
      return {
        result: { status: 'ok', summary: pushed.summary, externalUrl },
        state: this.getSnapshot(),
      };
    } catch (err) {
      const summary = err instanceof Error ? err.message : 'GitHub push failed.';
      targetState.integrationLogs.unshift({
        id: uid('ilog'),
        provider: 'github',
        event: 'github_sync',
        status: 'error',
        summary,
        timestamp: nowIso(),
      });
      this.persistAndEmit();
      throw new Error(summary);
    }
  }

  async publishGitHubPages(
    projectId: string
  ): Promise<{ liveUrl: string; summary: string; state: CompanyStateSnapshot }> {
    const located = this.findBlueprintStateByProject(projectId);
    const targetState = located?.bpState ?? this.state;
    const proj = targetState.projects.find((p) => p.id === projectId);
    const ws = targetState.workspaces[projectId];
    if (!proj) throw new Error('Project not found.');

    const token = this.getEffectiveGitHubToken();
    const binding = this.resolveProjectGitHubBinding(proj);

    // Ensure latest files are committed to branch first if never synced in direct-commit mode!
    if (ws?.files?.length && !binding.lastSyncedSha) {
      const pushed = await pushFilesToGitHub({
        binding: { ...binding, pushMode: 'commit' },
        projectTitle: proj.title,
        projectGoal: proj.goal,
        files: ws.files,
        commitMessage: `feat(tac): publish ${proj.title} to GitHub Pages`,
        overrideToken: token,
      });
      binding.lastSyncedSha = pushed.sha;
      binding.lastCommitUrl = pushed.commitUrl;
      binding.lastSyncedAt = nowIso();
    }

    const pages = await enableGitHubPages(binding, token);
    proj.github = {
      ...binding,
      livePagesUrl: pages.liveUrl,
    };
    this.pushActivityTo(targetState, null, 'GitHub Pages', 'info', `[${proj.title}] ${pages.summary}`);
    this.persistAndEmit();
    return {
      liveUrl: pages.liveUrl,
      summary: pages.summary,
      state: this.getSnapshot(),
    };
  }

  async pullProjectFromGitHub(
    projectId: string
  ): Promise<{ summary: string; state: CompanyStateSnapshot }> {
    const located = this.findBlueprintStateByProject(projectId);
    const targetState = located?.bpState ?? this.state;
    const proj = targetState.projects.find((p) => p.id === projectId);
    const ws = targetState.workspaces[projectId];
    if (!proj || !ws) throw new Error('Project workspace not found.');

    const token = this.getEffectiveGitHubToken();
    const binding = this.resolveProjectGitHubBinding(proj);
    const pulled = await pullGitHubRepoFiles(
      binding.repo,
      binding.branch,
      binding.targetPath,
      token
    );

    const prevMap = new Map(ws.files.map((f) => [f.path, f.content]));
    const cloned = pulled.files.map((f) => ({ ...f }));
    ws.files = cloned;
    ws.previewHtml = buildPreviewHtml(cloned);
    ws.diffs = [
      ...cloned
        .slice(0, 20)
        .map((f) => computeDiff(f.path, prevMap.get(f.path) ?? null, f.content, 'GitHub Pull')),
      ...ws.diffs,
    ].slice(0, 40);

    const codeVer =
      targetState.artifacts.filter((a) => a.projectId === projectId && a.type === 'code-bundle')
        .length + 1;
    targetState.artifacts.unshift({
      id: uid('art'),
      projectId,
      taskId: `pull-${Date.now()}`,
      authorAgentId: targetState.agents[0]?.id ?? 'agent-0',
      title: `Pulled ${pulled.repoFullName}@${pulled.branch}`,
      type: 'code-bundle',
      content: `## Pulled from GitHub\n\nSynced **${cloned.length}** files from \`${pulled.repoFullName}@${pulled.branch}\` (\`${pulled.headSha.slice(0, 7)}\`).`,
      files: cloned.map((f) => ({ ...f })),
      previewHtml: ws.previewHtml ?? undefined,
      version: codeVer,
      createdAt: nowIso(),
    });

    proj.github = {
      ...binding,
      branch: pulled.branch,
      lastSyncedSha: pulled.headSha,
      lastSyncedAt: nowIso(),
    };
    this.runLocalQaChecksOnState(targetState, projectId, 'Tess');
    const summary = `Pulled ${cloned.length} files from ${pulled.repoFullName}@${pulled.branch}!`;
    this.pushActivityTo(targetState, null, 'GitHub Sync', 'info', `[${proj.title}] ${summary}`);
    this.persistAndEmit();
    return { summary, state: this.getSnapshot() };
  }

  async syncPmTools(projectId: string) {
    const enabled = this.state.integrations.filter((i) => i.category === 'pm' && i.enabled);
    const logs = enabled.map((i) => {
      const summary = `Connect a TAC Server URL in Connect tab to sync ${projectId} live with ${i.label}.`;
      this.state.integrationLogs.unshift({
        id: uid('ilog'),
        provider: i.provider,
        event: 'sync_pm',
        status: 'error',
        summary,
        timestamp: nowIso(),
      });
      return { provider: i.provider, status: 'error' };
    });
    this.persistAndEmit();
    return { logs, state: this.getSnapshot() };
  }

  addPlaybookRule(rule: string): CompanyStateSnapshot {
    this.state.playbook.unshift({
      id: uid('rule'),
      companyId: this.state.company.id,
      rule: rule.trim(),
      source: 'manual',
      createdAt: nowIso(),
    });
    this.persistAndEmit();
    return this.getSnapshot();
  }

  deletePlaybookRule(id: string): CompanyStateSnapshot {
    this.state.playbook = this.state.playbook.filter((r) => r.id !== id);
    this.persistAndEmit();
    return this.getSnapshot();
  }

  async startStandup(directive?: string): Promise<CompanyStateSnapshot> {
    const dir = (directive || '').trim();
    const prov = this.state.settings.aiProvider || 'gemini';
    const spec = AI_PROVIDERS[prov];
    const key = (this.secrets.aiKeys[prov] || '').trim();

    if (dir && spec.needsApiKey && !key) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key (or switch to Local Ollama).`
      );
    }

    this.state.standupActive = true;
    const activeProjId = this.state.activeProjectId;

    if (dir) {
      const messages = await Promise.all(
        this.state.agents.map(async (a) => {
          a.status = 'meeting';
          a.targetZone = 'conference';
          const agentProv = (a.providerOverride || prov) as AiProviderId;
          const agentSpec = AI_PROVIDERS[agentProv];
          const agentKey = (this.secrets.aiKeys[agentProv] || '').trim();
          const model = a.modelOverride || this.state.settings.fastModel;
          if (agentSpec.needsApiKey && !agentKey) {
            throw new Error(`No API key configured for ${agentSpec.label}. Open AI & Keys first.`);
          }
          const res = await callDirectAiWithFallback({
            provider: agentProv,
            apiKey: agentKey,
            customBaseUrl: this.state.settings.customBaseUrl,
            model,
            fallbackModel: this.state.settings.fastModel,
            systemPrompt: `${a.systemPrompt} Reply in 1-2 crisp sentences during a quick team standup.`,
            userPrompt: `Boss standup directive: "${dir}". What is your concrete action plan from ${a.department}?`,
            maxTokens: 1536,
            reasoningEffort: this.state.settings.reasoningEffort,
          });
          a.tokensUsed += res.tokens;
          a.estimatedCostUsd += res.costUsd;
          a.speech = res.text.slice(0, 32);
          return {
            agentId: a.id,
            agentName: a.name,
            role: a.role,
            message: res.text,
            timestamp: nowIso(),
          };
        })
      );
      this.state.standupMessages = messages;
    } else {
      this.state.standupMessages = this.state.agents.map((a) => {
        a.status = 'meeting';
        a.targetZone = 'conference';
        const myTasks = this.state.tasks.filter(
          (t) => t.assigneeId === a.id && (!activeProjId || t.projectId === activeProjId)
        );
        const done = myTasks.filter((t) => t.status === 'completed').length;
        const active = myTasks.find((t) => t.status === 'in_progress' || t.status === 'waiting_approval');
        const msg = active
          ? `Currently on "${active.title}" (${active.status.replace('_', ' ')}). ${done}/${myTasks.length} stages completed.`
          : myTasks.length > 0
            ? `Completed ${done}/${myTasks.length} assigned stages in ${a.department}.`
            : `${a.department} standing by — no active sprint tasks yet.`;
        a.speech = msg.slice(0, 32);
        return {
          agentId: a.id,
          agentName: a.name,
          role: a.role,
          message: msg,
          timestamp: nowIso(),
        };
      });
    }

    this.pushActivity(null, 'Conference Room', 'standup', dir ? `Standup directive: ${dir}` : 'Called team standup');
    this.persistAndEmit();
    return this.getSnapshot();
  }

  endStandup(): CompanyStateSnapshot {
    this.state.standupActive = false;
    this.state.agents.forEach((a) => {
      a.status = 'idle';
      a.targetZone = a.deskZone;
      a.speech = 'Back to desk!';
    });
    this.persistAndEmit();
    return this.getSnapshot();
  }
}

export const mobileEngine = new MobileLocalEngine();
