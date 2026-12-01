import type {
  ActivityEvent,
  AgentProfile,
  AgentUpdateInput,
  AiProviderId,
  BlueprintId,
  BossApproval,
  CodeFile,
  CompanyStateSnapshot,
  ExecutionTargetUpdate,
  FileDiffEntry,
  FileDiffLine,
  IntegrationConfigPublic,
  IntegrationDeliveryLog,
  IntegrationProvider,
  IntegrationUpdateInput,
  ProjectArtifact,
  ProjectRecord,
  ProjectTask,
  ProviderKeyStatus,
  ZoneId,
} from '../../shared/types';
import { AI_PROVIDERS } from '../../shared/aiProviders';

const STATE_KEY = 'tac_mobile_state_v1';
const SECRETS_KEY = 'tac_mobile_secrets_v1';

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
  let html = index.content;
  const css = files.find((f) => f.path.endsWith('.css'));
  if (css) {
    html = html.replace(/<link[^>]*href=["']\.?\/?styles\.css["'][^>]*>/i, `<style>\n${css.content}\n</style>`);
  }
  const core = files.find((f) => f.path === 'core.mjs');
  const appJs = files.find((f) => f.path === 'app.js');
  if (appJs) {
    const strippedCore = core ? core.content.replace(/export\s+/g, '') : '';
    const strippedApp = appJs.content.replace(/import\s+[^;]+from\s+['"][^'"]+['"];?/g, '');
    html = html.replace(
      /<script[^>]*src=["']\.?\/?app\.js["'][^>]*><\/script>/i,
      `<script>\n${strippedCore}\n${strippedApp}\n</script>`
    );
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

function buildStarterWorkspaceFiles(goal: string, blueprintId: BlueprintId): CodeFile[] {
  const safeTitle = (goal || 'TeamAtCommand App').replace(/[<>&"]/g, '').slice(0, 56);
  const subtitle =
    blueprintId === 'marketing-agency'
      ? 'Interactive Campaign Preview · Built by Growth Agency'
      : blueprintId === 'custom'
        ? 'Interactive Operations Tracker · Built by Custom HQ'
        : 'Interactive Web App · Built by Dev Studio';

  return [
    {
      path: 'index.html',
      language: 'html',
      content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="shell">
    <section class="card">
      <header class="head">
        <span class="badge">LIVE BUILD</span>
        <h1>${safeTitle}</h1>
        <p>${subtitle}</p>
      </header>
      <div id="metrics" class="metrics"></div>
      <form id="entryForm" class="entry-form">
        <input id="itemTitle" type="text" placeholder="Add item or milestone..." required />
        <input id="itemVal" type="number" placeholder="Value" value="100" required />
        <button type="submit">Add</button>
      </form>
      <ul id="itemList" class="item-list"></ul>
    </section>
  </main>
  <script type="module" src="app.js"></script>
</body>
</html>`,
    },
    {
      path: 'styles.css',
      language: 'css',
      content: `:root { --bg:#181310; --card:#241e18; --ink:#f7f1e8; --muted:#b8aa99; --acc:#f59e0b; --teal:#14b8a6; --bd:#3f342a; }
* { box-sizing:border-box; }
body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--ink); padding:14px; }
.shell { max-width:460px; margin:0 auto; }
.card { background:var(--card); border:1px solid var(--bd); border-radius:16px; padding:16px; }
.badge { display:inline-block; font-size:10px; font-weight:800; letter-spacing:.08em; padding:3px 8px; border-radius:99px; background:rgba(20,184,166,.18); color:#5eead4; }
.head h1 { margin:8px 0 4px; font-size:1.15rem; line-height:1.25; }
.head p { margin:0 0 14px; font-size:.82rem; color:var(--muted); }
.metrics { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px; }
.metric { background:#1a1512; border:1px solid var(--bd); border-radius:10px; padding:10px; }
.metric small { display:block; font-size:.7rem; color:var(--muted); }
.metric strong { font-size:1.05rem; color:var(--acc); }
.entry-form { display:flex; gap:6px; margin-bottom:12px; }
.entry-form input { background:#14100d; border:1px solid var(--bd); color:var(--ink); border-radius:8px; padding:9px; font-size:.85rem; }
#itemTitle { flex:1; min-width:0; }
#itemVal { width:78px; }
.entry-form button { border:none; border-radius:8px; background:var(--teal); color:#0b1918; font-weight:800; padding:0 14px; cursor:pointer; }
.item-list { list-style:none; padding:0; margin:0; display:grid; gap:6px; }
.item-list li { display:flex; justify-content:space-between; align-items:center; background:#1c1713; border:1px solid #332a22; border-radius:9px; padding:9px 11px; font-size:.84rem; }`,
    },
    {
      path: 'core.mjs',
      language: 'javascript',
      content: `export function summarizeEntries(entries) {
  const total = entries.reduce((sum, item) => sum + Number(item.value || 0), 0);
  return { count: entries.length, total };
}`,
    },
    {
      path: 'app.js',
      language: 'javascript',
      content: `import { summarizeEntries } from './core.mjs';

const entries = [
  { title: 'Phase 1 Deliverable', value: 250 },
  { title: 'Mobile QA Checklist', value: 150 },
  { title: 'Launch Readiness', value: 400 },
];

function render() {
  const { count, total } = summarizeEntries(entries);
  const metrics = document.getElementById('metrics');
  const list = document.getElementById('itemList');
  if (metrics) {
    metrics.innerHTML =
      '<div class="metric"><small>Total Items</small><strong>' + count + '</strong></div>' +
      '<div class="metric"><small>Total Score</small><strong>' + total.toLocaleString() + '</strong></div>';
  }
  if (list) {
    list.innerHTML = entries
      .map((e) => '<li><span>' + e.title + '</span><strong>' + Number(e.value).toLocaleString() + '</strong></li>')
      .join('');
  }
}

document.getElementById('entryForm')?.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const titleEl = document.getElementById('itemTitle');
  const valEl = document.getElementById('itemVal');
  if (!titleEl || !valEl || !titleEl.value.trim()) return;
  entries.unshift({ title: titleEl.value.trim(), value: Number(valEl.value || 0) });
  titleEl.value = '';
  render();
});

render();`,
    },
    {
      path: 'tests/app.test.mjs',
      language: 'javascript',
      content: `import { summarizeEntries } from '../core.mjs';
// Verifies numeric coercion and totals cleanly
const result = summarizeEntries([{ value: '120' }, { value: 280 }]);
if (result.count !== 2 || result.total !== 400) {
  throw new Error('Expected count=2, total=400');
}`,
    },
  ];
}

async function callDirectAiProvider(params: {
  provider: AiProviderId;
  apiKey: string;
  customBaseUrl: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
}): Promise<{ text: string; tokens: number; costUsd: number }> {
  const spec = AI_PROVIDERS[params.provider];
  if (spec.needsApiKey && !params.apiKey.trim()) {
    throw new Error(`No API key set for ${spec.label}. Open AI & Keys to paste your key.`);
  }
  const base = (params.customBaseUrl || spec.defaultBaseUrl).replace(/\/+$/, '');
  const maxTokens = params.maxTokens ?? 1024;

  if (params.provider === 'gemini') {
    const url = `${base}/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
    const parts = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p: { text?: string }) => p.text || '').join('').trim();
    if (!text) throw new Error('Gemini returned an empty response');
    const tokens = Number(data?.usageMetadata?.totalTokenCount || Math.ceil(text.length / 3));
    return { text, tokens, costUsd: (tokens / 1_000_000) * 0.45 };
  }

  if (params.provider === 'anthropic') {
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': params.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: params.model,
        max_tokens: maxTokens,
        system: params.systemPrompt,
        messages: [{ role: 'user', content: params.userPrompt }],
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Anthropic HTTP ${res.status}`);
    const text = (data?.content ?? [])
      .map((c: { text?: string }) => c.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Anthropic returned an empty response');
    const tokens = Number(
      (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0) || Math.ceil(text.length / 3)
    );
    return { text, tokens, costUsd: (tokens / 1_000_000) * 3.0 };
  }

  // OpenAI, OpenRouter, DeepSeek, Ollama (OpenAI-compatible /chat/completions)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.apiKey.trim()) headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  if (params.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://teamatcommand.app';
    headers['X-Title'] = 'TeamAtCommand Mobile';
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: params.model,
      max_tokens: maxTokens,
      temperature: 0.4,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `${spec.label} HTTP ${res.status}`);
  const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new Error(`${spec.label} returned an empty response`);
  const tokens = Number(data?.usage?.total_tokens || Math.ceil(text.length / 3));
  const costUsd = params.provider === 'ollama' ? 0 : (tokens / 1_000_000) * 0.6;
  return { text, tokens, costUsd };
}

class MobileLocalEngine {
  private state: CompanyStateSnapshot;
  private secrets: LocalSecrets;
  private listeners = new Set<(snap: CompanyStateSnapshot) => void>();
  private runToken = 0;

  constructor() {
    this.secrets = this.loadSecrets();
    this.state = this.loadState();
    this.syncPublicKeys();
  }

  private loadSecrets(): LocalSecrets {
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
          message: 'Mobile Studio online! Type a directive below or configure your AI key in AI & Keys.',
        },
      ],
      workspaces: {},
      terminalLogs: [],
      settings: {
        mode: 'demo',
        aiProvider: 'gemini',
        customBaseUrl: '',
        hasApiKey: false,
        apiKeyMasked: '',
        providerKeys: buildProviderKeyStatuses(this.secrets.aiKeys),
        fastModel: AI_PROVIDERS.gemini.defaultFastModel,
        proModel: AI_PROVIDERS.gemini.defaultProModel,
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

  private loadState(): CompanyStateSnapshot {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CompanyStateSnapshot;
        if (parsed?.company && Array.isArray(parsed.agents)) {
          // Reset transient walking/working statuses on cold mobile restart
          parsed.agents.forEach((a) => {
            if (a.status === 'working' || a.status === 'thinking' || a.status === 'handoff') {
              a.status = 'idle';
              a.carryingItem = null;
            }
          });
          return parsed;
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
    this.state.settings.providerKeys = statuses;
    this.state.settings.hasApiKey = statuses[prov].hasKey;
    this.state.settings.apiKeyMasked = statuses[prov].masked;
  }

  private persistAndEmit() {
    this.syncPublicKeys();
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(this.state));
    } catch {
      // ignore storage quota errors
    }
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private pushActivity(
    agentId: string | null,
    agentName: string,
    type: ActivityEvent['type'],
    message: string
  ) {
    this.state.activity.unshift({
      id: uid('act'),
      timestamp: nowIso(),
      agentId,
      agentName,
      type,
      message,
    });
    if (this.state.activity.length > 60) this.state.activity.length = 60;
  }

  subscribe(listener: (snap: CompanyStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): CompanyStateSnapshot {
    return JSON.parse(JSON.stringify(this.state)) as CompanyStateSnapshot;
  }

  switchBlueprint(blueprintId: BlueprintId): CompanyStateSnapshot {
    this.runToken++;
    const savedSettings = { ...this.state.settings };
    const savedExec = { ...this.state.executionTarget };
    const savedInt = this.state.integrations;
    this.state = this.createInitialState(blueprintId);
    this.state.settings = savedSettings;
    this.state.executionTarget = savedExec;
    this.state.integrations = savedInt;
    this.persistAndEmit();
    return this.getSnapshot();
  }

  selectProject(projectId: string): CompanyStateSnapshot {
    if (this.state.projects.some((p) => p.id === projectId)) {
      this.state.activeProjectId = projectId;
      this.persistAndEmit();
    }
    return this.getSnapshot();
  }

  updateSettings(patch: {
    mode?: 'live' | 'demo';
    aiProvider?: AiProviderId;
    customBaseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    fastModel?: string;
    proModel?: string;
    budgetCapUsd?: number;
    maxLoopTurns?: number;
    requirePlanApproval?: boolean;
    requireFinalApproval?: boolean;
  }): CompanyStateSnapshot {
    const s = this.state.settings;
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
    if (typeof patch.budgetCapUsd === 'number' && Number.isFinite(patch.budgetCapUsd)) {
      s.budgetCapUsd = Math.max(0, patch.budgetCapUsd);
    }
    if (typeof patch.maxLoopTurns === 'number' && Number.isFinite(patch.maxLoopTurns)) {
      s.maxLoopTurns = Math.max(1, Math.min(8, Math.round(patch.maxLoopTurns)));
    }
    if (typeof patch.requirePlanApproval === 'boolean') s.requirePlanApproval = patch.requirePlanApproval;
    if (typeof patch.requireFinalApproval === 'boolean') s.requireFinalApproval = patch.requireFinalApproval;
    if (patch.mode) s.mode = patch.mode;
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
        maxTokens: 256,
      });
      const msg = `Connected to ${spec.label} (${model}): "${out.text.slice(0, 40)}"`;
      this.state.settings.lastAiTestStatus = 'ok';
      this.state.settings.lastAiTestMessage = msg;
      this.persistAndEmit();
      return { ok: true, message: msg, modelUsed: model, state: this.getSnapshot() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI connection test failed';
      this.state.settings.lastAiTestStatus = 'error';
      this.state.settings.lastAiTestMessage = msg;
      this.persistAndEmit();
      return { ok: false, message: msg, modelUsed: model, state: this.getSnapshot() };
    }
  }

  async startProject(goal: string, title?: string): Promise<{ state: CompanyStateSnapshot }> {
    const cleanGoal = goal.trim();
    if (!cleanGoal) throw new Error('Please enter a project command.');

    const bp = BLUEPRINTS[this.state.company.blueprintId];
    const projectId = uid('proj');
    const project: ProjectRecord = {
      id: projectId,
      companyId: this.state.company.id,
      title: (title || cleanGoal).slice(0, 48),
      goal: cleanGoal,
      status: 'active',
      totalTokens: 0,
      totalCostUsd: 0,
      createdAt: nowIso(),
    };

    this.state.projects.unshift(project);
    this.state.activeProjectId = projectId;
    this.state.standupActive = false;

    const tasks: ProjectTask[] = bp.stages.map((st, idx) => {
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

    this.pushActivity(null, 'You (CEO)', 'info', `New command: "${cleanGoal}"`);
    this.persistAndEmit();

    void this.runPipelineFromStage(projectId, 0);
    return { state: this.getSnapshot() };
  }

  resumeProject(projectId: string): CompanyStateSnapshot {
    const nextTask = this.state.tasks
      .filter((t) => t.projectId === projectId && t.status !== 'completed')
      .sort((a, b) => a.stageIndex - b.stageIndex)[0];
    if (nextTask) {
      const proj = this.state.projects.find((p) => p.id === projectId);
      if (proj) proj.status = 'active';
      this.persistAndEmit();
      void this.runPipelineFromStage(projectId, nextTask.stageIndex);
    }
    return this.getSnapshot();
  }

  private async runPipelineFromStage(projectId: string, startIndex: number, revisionNote?: string) {
    const myRun = ++this.runToken;
    const bp = BLUEPRINTS[this.state.company.blueprintId];
    const proj = this.state.projects.find((p) => p.id === projectId);
    if (!proj) return;

    const projectTasks = this.state.tasks
      .filter((t) => t.projectId === projectId)
      .sort((a, b) => a.stageIndex - b.stageIndex);

    for (let i = startIndex; i < projectTasks.length; i++) {
      if (this.runToken !== myRun) return;
      const task = projectTasks[i];
      const stageDef = bp.stages[i];
      const agent = this.state.agents.find((a) => a.id === task.assigneeId) ?? this.state.agents[0];
      if (!agent || !stageDef) continue;

      // Budget cap check (0 = Unlimited)
      if (this.state.settings.budgetCapUsd > 0 && proj.totalCostUsd >= this.state.settings.budgetCapUsd) {
        proj.status = 'paused_budget';
        agent.status = 'blocked';
        agent.speech = 'Budget cap reached!';
        this.pushActivity(agent.id, agent.name, 'guardrail', `Paused: project reached $${this.state.settings.budgetCapUsd.toFixed(2)} budget cap.`);
        this.persistAndEmit();
        return;
      }

      // Walk to desk & start stage
      task.status = 'in_progress';
      task.updatedAt = nowIso();
      agent.status = 'working';
      agent.targetZone = agent.deskZone;
      agent.currentZone = agent.deskZone;
      agent.currentTaskId = task.id;
      agent.progress = 20;
      agent.speech = revisionNote ? 'Applying Boss revision...' : `Working on ${stageDef.title}...`;
      this.pushActivity(agent.id, agent.name, 'info', `Started ${stageDef.title}`);
      this.persistAndEmit();

      await new Promise((r) => setTimeout(r, 900));
      if (this.runToken !== myRun) return;
      agent.progress = 68;
      this.persistAndEmit();

      // Generate stage output (Live AI if enabled & key present, else Demo)
      const output = await this.produceStageArtifact(proj, task, agent, stageDef, revisionNote);
      if (this.runToken !== myRun) return;

      agent.tokensUsed += output.tokens;
      agent.estimatedCostUsd += output.costUsd;
      proj.totalTokens += output.tokens;
      proj.totalCostUsd += output.costUsd;
      agent.progress = 100;

      const artId = uid('art');
      const artifact: ProjectArtifact = {
        id: artId,
        projectId,
        taskId: task.id,
        authorAgentId: agent.id,
        title: stageDef.title,
        type: stageDef.kind === 'code' ? 'code-bundle' : stageDef.kind === 'qa' ? 'qa-report' : stageDef.kind === 'plan' ? 'plan' : 'markdown',
        content: output.markdown,
        files: output.files,
        previewHtml: output.previewHtml ?? undefined,
        version: task.revisionCount + 1,
        createdAt: nowIso(),
      };
      this.state.artifacts.unshift(artifact);
      task.artifactId = artId;

      if (output.files && output.files.length) {
        const ws = this.state.workspaces[projectId];
        if (ws) {
          const prevMap = new Map(ws.files.map((f) => [f.path, f.content]));
          const newDiffs = output.files.map((f) =>
            computeDiff(f.path, prevMap.get(f.path) ?? null, f.content, agent.name)
          );
          ws.files = output.files;
          ws.previewHtml = output.previewHtml;
          ws.diffs = [...newDiffs, ...ws.diffs].slice(0, 24);
        }
      }

      if (stageDef.kind === 'qa') {
        this.runLocalQaChecks(projectId, agent.name);
      }

      // Check Boss Approval Gates
      const needsPlanGate = stageDef.gate === 'plan_gate' && this.state.settings.requirePlanApproval;
      const needsFinalGate = stageDef.gate === 'deliverable_gate' && this.state.settings.requireFinalApproval;

      if (needsPlanGate || needsFinalGate) {
        task.status = 'waiting_approval';
        task.updatedAt = nowIso();
        proj.status = 'paused_approval';
        agent.status = 'waiting_approval';
        agent.targetZone = 'ceo-desk';
        agent.carryingItem = stageDef.title;
        agent.speech = 'Boss, ready for review!';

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
        this.state.approvals.unshift(approval);
        this.pushActivity(agent.id, agent.name, 'approval', `Walked to CEO Desk requesting approval for ${stageDef.title}`);
        this.persistAndEmit();
        void this.notifyChatWebhooks(`Approval Needed: ${approval.title}`, approval.summary);
        return;
      }

      // Handoff to next teammate
      task.status = 'completed';
      task.updatedAt = nowIso();
      const nextTask = projectTasks[i + 1];
      if (nextTask) {
        const nextAg = this.state.agents.find((a) => a.id === nextTask.assigneeId);
        agent.status = 'handoff';
        agent.carryingItem = stageDef.title;
        agent.targetZone = nextAg?.deskZone ?? agent.deskZone;
        agent.speech = `Handing off to ${nextAg?.name ?? 'team'}!`;
        this.pushActivity(agent.id, agent.name, 'handoff', `Handed off ${stageDef.title} to ${nextAg?.name ?? 'next stage'}`);
        this.persistAndEmit();
        await new Promise((r) => setTimeout(r, 850));
        if (this.runToken !== myRun) return;
      }

      agent.status = 'idle';
      agent.carryingItem = null;
      agent.currentTaskId = null;
      agent.targetZone = agent.deskZone;
      agent.speech = 'Stage complete!';
      this.persistAndEmit();
      revisionNote = undefined;
    }

    // All stages done!
    proj.status = 'completed';
    this.state.agents.forEach((a) => {
      a.status = 'idle';
      a.carryingItem = null;
      a.targetZone = a.deskZone;
    });
    this.pushActivity(null, this.state.company.name, 'info', `Project shipped: ${proj.title}`);
    this.persistAndEmit();
    void this.notifyChatWebhooks(`Project Shipped: ${proj.title}`, `All stages completed and verified in Mobile Studio.`);
  }

  private async produceStageArtifact(
    proj: ProjectRecord,
    _task: ProjectTask,
    agent: AgentProfile,
    stage: BlueprintDef['stages'][number],
    revisionNote?: string
  ): Promise<{ markdown: string; files?: CodeFile[]; previewHtml: string | null; tokens: number; costUsd: number }> {
    const prov = (agent.providerOverride || this.state.settings.aiProvider) as AiProviderId;
    const spec = AI_PROVIDERS[prov];
    const key = this.secrets.aiKeys[prov] || '';
    const canLive = this.state.settings.mode === 'live' && (!spec.needsApiKey || Boolean(key.trim()));
    const model =
      agent.modelOverride ||
      (agent.modelTier === 'pro' ? this.state.settings.proModel : this.state.settings.fastModel);
    const playbookTxt = this.state.playbook.map((r) => `- ${r.rule}`).join('\n');

    if (canLive) {
      try {
        if (stage.kind === 'code') {
          const res = await callDirectAiProvider({
            provider: prov,
            apiKey: key,
            customBaseUrl: this.state.settings.customBaseUrl,
            model,
            systemPrompt: `${agent.systemPrompt}\nCompany Playbook:\n${playbookTxt}\nReturn ONLY valid JSON: {"summary":"...","files":[{"path":"index.html","language":"html","content":"..."},{"path":"styles.css","language":"css","content":"..."},{"path":"core.mjs","language":"javascript","content":"..."},{"path":"app.js","language":"javascript","content":"..."}]}`,
            userPrompt: `Project Goal: ${proj.goal}\nStage: ${stage.title}${revisionNote ? `\nBoss Revision Feedback: ${revisionNote}` : ''}\nBuild a clean, working mobile-friendly interactive app with index.html linking styles.css and app.js.`,
            maxTokens: 3200,
          });
          const jsonMatch = res.text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]) as { summary?: string; files?: CodeFile[] };
            if (Array.isArray(parsed.files) && parsed.files.length > 0) {
              const previewHtml = buildPreviewHtml(parsed.files);
              return {
                markdown: `## ${stage.title}\n\n${parsed.summary || 'Generated live multi-file workspace.'}\n\n**Files created:** ${parsed.files.map((f) => `\`${f.path}\``).join(', ')}`,
                files: parsed.files,
                previewHtml,
                tokens: res.tokens,
                costUsd: res.costUsd,
              };
            }
          }
          const starter = buildStarterWorkspaceFiles(proj.goal, this.state.company.blueprintId);
          return {
            markdown: res.text,
            files: starter,
            previewHtml: buildPreviewHtml(starter),
            tokens: res.tokens,
            costUsd: res.costUsd,
          };
        }

        const res = await callDirectAiProvider({
          provider: prov,
          apiKey: key,
          customBaseUrl: this.state.settings.customBaseUrl,
          model,
          systemPrompt: `${agent.systemPrompt}\nCompany Playbook:\n${playbookTxt}`,
          userPrompt: `Project Goal: ${proj.goal}\nStage: ${stage.title} — ${stage.description}${revisionNote ? `\nBoss Revision Request: ${revisionNote}` : ''}\nProduce a crisp, structured markdown deliverable.`,
          maxTokens: 1200,
        });
        return { markdown: res.text, previewHtml: null, tokens: res.tokens, costUsd: res.costUsd };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Live AI error';
        this.pushActivity(agent.id, agent.name, 'guardrail', `Live AI fallback (${msg}) — used on-device draft.`);
      }
    }

    // Crisp on-device demo output
    const revLine = revisionNote ? `\n> **Boss Revision Applied:** ${revisionNote}\n` : '';
    if (stage.kind === 'code') {
      const files = buildStarterWorkspaceFiles(proj.goal, this.state.company.blueprintId);
      return {
        markdown: `## ${stage.title}\n${revLine}\nBuilt a responsive multi-file web app for **${proj.goal}**.\n\n- \`index.html\` — Mobile-first semantic layout\n- \`styles.css\` — Dark studio palette with responsive grid\n- \`core.mjs\` — Pure testable logic module\n- \`app.js\` — Interactive form & live state rendering\n- \`tests/app.test.mjs\` — Automated verification test`,
        files,
        previewHtml: buildPreviewHtml(files),
        tokens: 920,
        costUsd: 0.0005,
      };
    }
    if (stage.kind === 'qa') {
      return {
        markdown: `## ${stage.title}\n${revLine}\n- Verified JS syntax and DOM bindings across all workspace files.\n- Confirmed mobile viewport & touch targets pass.\n- Deliverable ready for Boss sign-off.`,
        previewHtml: null,
        tokens: 480,
        costUsd: 0.0002,
      };
    }
    return {
      markdown: `## ${stage.title} — ${proj.title}\n${revLine}\n### Objective\n${proj.goal}\n\n### Key Decisions (${agent.name} · ${agent.role})\n1. Prioritize mobile usability, speed, and zero-clutter navigation.\n2. Keep state modular and clean for rapid iteration.\n3. Verify deliverables before Boss sign-off.\n\n*Tip: Add your API key in **AI & Keys** to run this stage with live Gemini, OpenAI, Claude, DeepSeek, or OpenRouter models.*`,
      previewHtml: null,
      tokens: 420,
      costUsd: 0.0002,
    };
  }

  private runLocalQaChecks(projectId: string, agentName: string) {
    const ws = this.state.workspaces[projectId];
    if (!ws) return;
    const errors: string[] = [];
    let checks = 0;

    for (const f of ws.files) {
      if (f.path.endsWith('.js') || f.path.endsWith('.mjs')) {
        checks++;
        try {
          const clean = f.content
            .replace(/^\s*import\s+.*$/gm, '')
            .replace(/\bexport\s+(default\s+)?/g, '');
          // eslint-disable-next-line no-new-func
          new Function(clean);
        } catch (err) {
          errors.push(`${f.path}: ${err instanceof Error ? err.message : 'Syntax error'}`);
        }
      }
    }

    const coreFile = ws.files.find((f) => f.path === 'core.mjs');
    const testFile = ws.files.find((f) => f.path.includes('test'));
    if (coreFile && testFile) {
      checks++;
      try {
        const cleanCore = coreFile.content.replace(/\bexport\s+/g, '');
        const cleanTest = testFile.content.replace(/^\s*import\s+.*$/gm, '');
        // eslint-disable-next-line no-new-func
        new Function(`${cleanCore}\n${cleanTest}`)();
      } catch (err) {
        errors.push(`Unit test failed: ${err instanceof Error ? err.message : 'Assertion error'}`);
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
    this.state.terminalLogs.unshift({
      id: uid('term'),
      projectId,
      agentName,
      command: 'tac-qa --syntax --unit',
      output: passed
        ? `✓ ${totalChecks}/${totalChecks} workspace syntax & unit checks passed!`
        : `✗ QA found ${errors.length} issue(s):\n${errors.join('\n')}`,
      status: passed ? 'pass' : 'fail',
      durationMs: 42,
      timestamp: nowIso(),
    });
  }

  saveWorkspaceFile(projectId: string, filePath: string, content: string): CompanyStateSnapshot {
    const ws = this.state.workspaces[projectId];
    if (!ws) throw new Error('Workspace not found');
    const existing = ws.files.find((f) => f.path === filePath);
    const oldText = existing ? existing.content : null;
    if (existing) {
      existing.content = content;
    } else {
      ws.files.push({ path: filePath, language: filePath.split('.').pop() || 'text', content });
    }
    ws.previewHtml = buildPreviewHtml(ws.files);
    ws.diffs.unshift(computeDiff(filePath, oldText, content, 'You (CEO)'));
    this.pushActivity(null, 'You (CEO)', 'info', `Edited ${filePath} in Studio`);
    this.persistAndEmit();
    return this.getSnapshot();
  }

  runWorkspaceTests(projectId: string): CompanyStateSnapshot {
    this.runLocalQaChecks(projectId, 'Tess');
    this.persistAndEmit();
    return this.getSnapshot();
  }

  async resolveApproval(
    id: string,
    decision: 'approve' | 'revise',
    bossNote?: string
  ): Promise<CompanyStateSnapshot> {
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
      if (agent) {
        agent.status = 'idle';
        agent.carryingItem = null;
        agent.targetZone = agent.deskZone;
        agent.speech = 'Approved! Moving ahead.';
      }
      this.pushActivity(null, 'You (CEO)', 'approval', `Approved "${appr.title}"`);
      this.persistAndEmit();
      if (task && proj) {
        void this.runPipelineFromStage(proj.id, task.stageIndex + 1);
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
        void this.runPipelineFromStage(proj.id, task.stageIndex, note);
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
    message: string
  ): Promise<{ reply: string; state: CompanyStateSnapshot }> {
    const ag = this.state.agents.find((a) => a.id === agentId);
    if (!ag) throw new Error('Agent not found');
    const prov = (ag.providerOverride || this.state.settings.aiProvider) as AiProviderId;
    const spec = AI_PROVIDERS[prov];
    const key = this.secrets.aiKeys[prov] || '';
    const model =
      ag.modelOverride ||
      (ag.modelTier === 'pro' ? this.state.settings.proModel : this.state.settings.fastModel);

    let reply = '';
    if (this.state.settings.mode === 'live' && (!spec.needsApiKey || key.trim())) {
      try {
        const res = await callDirectAiProvider({
          provider: prov,
          apiKey: key,
          customBaseUrl: this.state.settings.customBaseUrl,
          model,
          systemPrompt: `${ag.systemPrompt} Reply concisely as ${ag.name} (${ag.role}) speaking directly to your CEO.`,
          userPrompt: message,
          maxTokens: 512,
        });
        reply = res.text;
        ag.tokensUsed += res.tokens;
        ag.estimatedCostUsd += res.costUsd;
      } catch (err) {
        reply = `Copy that, Boss! (${err instanceof Error ? err.message : 'Check AI key in AI & Keys to use live mode.'})`;
      }
    } else {
      reply = `Got it, Boss! As ${ag.role}, I'll prioritize "${message.slice(0, 72)}" on the next sprint step.`;
    }

    ag.speech = reply.slice(0, 36);
    this.pushActivity(ag.id, ag.name, 'chat', `1-on-1: "${message.slice(0, 60)}"`);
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
    let status: IntegrationDeliveryLog['status'] = 'dry_run';
    let summary = `${provider.toUpperCase()} preview verified (add credentials to send live requests).`;

    try {
      if (provider === 'discord' && bag.webhookUrl) {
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

  async pushGitHubPR(projectId: string) {
    const gh = this.state.integrations.find((i) => i.provider === 'github');
    const summary =
      gh?.configured && gh.fields.repo
        ? `Ready to push ${projectId} to ${gh.fields.repo}. Connect a TAC Server URL in Connect tab for full Git branch PR creation.`
        : 'Dry-run preview: configure GitHub repo + PAT in Connect tab (or connect a TAC Server) to open live PRs.';
    this.state.integrationLogs.unshift({
      id: uid('ilog'),
      provider: 'github',
      event: 'github_pr',
      status: 'dry_run',
      summary,
      timestamp: nowIso(),
    });
    this.persistAndEmit();
    return { result: { status: 'dry_run', summary }, state: this.getSnapshot() };
  }

  async syncPmTools(projectId: string) {
    const enabled = this.state.integrations.filter((i) => i.category === 'pm' && i.enabled);
    const logs = enabled.map((i) => {
      const summary = `Synced sprint for ${projectId} to ${i.label}.`;
      this.state.integrationLogs.unshift({
        id: uid('ilog'),
        provider: i.provider,
        event: 'sync_pm',
        status: 'dry_run',
        summary,
        timestamp: nowIso(),
      });
      return { provider: i.provider, status: 'dry_run' };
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
    this.state.standupActive = true;
    const dir = (directive || '').trim();
    this.state.standupMessages = this.state.agents.map((a) => {
      a.status = 'meeting';
      a.targetZone = 'conference';
      const msg = dir
        ? `Noted "${dir.slice(0, 48)}" — aligning ${a.department} now.`
        : `${a.department} is online and ready for your next brief, Boss.`;
      a.speech = msg.slice(0, 32);
      return {
        agentId: a.id,
        agentName: a.name,
        role: a.role,
        message: msg,
        timestamp: nowIso(),
      };
    });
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
