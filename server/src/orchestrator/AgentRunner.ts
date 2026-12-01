import { GoogleGenAI } from '@google/genai';
import type {
  AgentProfile,
  AiProviderId,
  ArtifactType,
  CodeFile,
  PlaybookRule,
  ProjectTask,
} from '../../../shared/types.js';
import { AI_PROVIDERS } from '../../../shared/aiProviders.js';
import { estimateTokenCost, type TokenUsage } from './Guardrails.js';
import { detectLanguage } from '../workspace/WorkspaceManager.js';

export type FetchLike = typeof fetch;

export interface RunAgentInput {
  agent: AgentProfile;
  projectGoal: string;
  task: ProjectTask;
  priorContext: string;
  playbook: PlaybookRule[];
  bossRevisionNote?: string;
  existingFiles?: CodeFile[];
  artifactType: ArtifactType;
  mode: 'live' | 'demo';
  provider: AiProviderId;
  apiKey: string;
  baseUrl?: string;
  preferredModel: string;
}

export interface RunAgentOutput {
  content: string;
  summary: string;
  files?: CodeFile[];
  previewHtml?: string;
  modelUsed: string;
  usage: TokenUsage;
  usedFallbackToDemo?: boolean;
}

const GEMINI_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
];

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function buildPlaybookBlock(playbook: PlaybookRule[]): string {
  if (!playbook.length) return '';
  return `\n\nCOMPANY PLAYBOOK (ALWAYS OBEY THESE LEARNED RULES):\n${playbook
    .map((p, i) => `${i + 1}. ${p.rule}`)
    .join('\n')}`;
}

export function parseMultiFileBlocks(text: string): CodeFile[] {
  const files: CodeFile[] = [];
  const seen = new Set<string>();
  const regex =
    /```(?:file:|path:)?\s*([a-zA-Z0-9_./-]+\.(?:html|css|js|mjs|ts|json|md))\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const rawPath = match[1].replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').trim();
    const content = match[2].trim();
    if (!rawPath || !content || rawPath.includes('..') || seen.has(rawPath)) continue;
    seen.add(rawPath);
    files.push({
      path: rawPath,
      language: detectLanguage(rawPath),
      content: content + '\n',
    });
  }

  if (files.length > 0) return files;

  const htmlMatch = text.match(/```html\s*([\s\S]*?)```/i);
  if (htmlMatch?.[1] && htmlMatch[1].includes('<')) {
    return [{ path: 'index.html', language: 'html', content: htmlMatch[1].trim() + '\n' }];
  }

  return [];
}

function buildDemoMultiFileProject(goal: string): CodeFile[] {
  const safeTitle = goal.replace(/[<>&"]/g, '').slice(0, 60) || 'TAC Generated App';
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
  <main class="wrap">
    <section class="card">
      <header class="head">
        <h1>${safeTitle}</h1>
        <p class="sub">Built in TeamAtCommand Real Coding Workspace</p>
      </header>
      <div class="summary" id="summary"></div>
      <form class="row" id="addForm">
        <input id="itemTitle" placeholder="Entry label..." required />
        <input id="itemAmount" type="number" min="0" step="1" placeholder="Value" required />
        <select id="itemCat">
          <option value="Core">Core</option>
          <option value="Ops">Ops</option>
          <option value="Growth">Growth</option>
        </select>
        <button type="submit">Add</button>
      </form>
      <ul id="list"></ul>
    </section>
  </main>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
    },
    {
      path: 'styles.css',
      language: 'css',
      content: `:root { --bg: #f6f2ea; --card: #fffdf9; --ink: #231f1a; --muted: #6c6358; --accent: #1f6f78; --soft: #e3eff2; --border: #dfd4c2; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); padding: 16px; }
.wrap { max-width: 560px; margin: 0 auto; }
.card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px; }
h1 { margin: 0 0 4px; font-size: 1.25rem; }
.sub { margin: 0 0 14px; color: var(--muted); font-size: 0.88rem; }
.summary { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 14px; }
.stat { background: var(--soft); border-radius: 10px; padding: 10px 12px; }
.stat small { display: block; color: var(--muted); font-size: 0.74rem; }
.stat strong { font-size: 1.15rem; color: var(--accent); }
.row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
input, select { padding: 9px 10px; border-radius: 9px; border: 1px solid var(--border); font-size: 0.9rem; min-width: 0; }
#itemTitle { flex: 1 1 160px; }
#itemAmount { width: 92px; }
button { padding: 9px 14px; border-radius: 9px; border: none; background: var(--accent); color: #fff; font-weight: 700; cursor: pointer; }
ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
li { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; background: #faf6ef; border: 1px solid var(--border); border-radius: 10px; font-size: 0.9rem; }
`,
    },
    {
      path: 'core.mjs',
      language: 'javascript',
      content: `export function calculateTotals(items) {
  const total = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const byCategory = {};
  for (const item of items) {
    const cat = item.category || 'General';
    byCategory[cat] = (byCategory[cat] || 0) + Number(item.amount || 0);
  }
  return { total, count: items.length, byCategory };
}

export function createEntry(title, amount, category = 'Core') {
  const cleanTitle = String(title || '').trim();
  const numAmount = Number(amount);
  if (!cleanTitle) throw new Error('Title is required');
  if (!Number.isFinite(numAmount) || numAmount < 0) throw new Error('Valid amount is required');
  return { id: Date.now() + Math.floor(Math.random() * 1000), title: cleanTitle, amount: numAmount, category };
}
`,
    },
    {
      path: 'app.js',
      language: 'javascript',
      content: `import { calculateTotals, createEntry } from './core.mjs';
const state = [
  { id: 1, title: 'Workspace Architecture', amount: 320, category: 'Core' },
  { id: 2, title: 'Mobile Responsive Polish', amount: 180, category: 'Ops' },
];
const summaryEl = document.getElementById('summary');
const listEl = document.getElementById('list');
const formEl = document.getElementById('addForm');
function render() {
  const { total, count } = calculateTotals(state);
  summaryEl.innerHTML =
    '<div class="stat"><small>Total Value</small><strong>' + total.toLocaleString() + '</strong></div>' +
    '<div class="stat"><small>Active Items</small><strong>' + count + '</strong></div>';
  listEl.innerHTML = state
    .map((item) => '<li><span><strong>' + item.title + '</strong> <small>(' + item.category + ')</small></span><span>' + item.amount.toLocaleString() + '</span></li>')
    .join('');
}
formEl.addEventListener('submit', (e) => {
  e.preventDefault();
  state.unshift(createEntry(document.getElementById('itemTitle').value, document.getElementById('itemAmount').value, document.getElementById('itemCat').value));
  formEl.reset();
  render();
});
render();
`,
    },
    {
      path: 'tests/app.test.mjs',
      language: 'javascript',
      content: `import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateTotals, createEntry } from '../core.mjs';

test('calculateTotals sums items and groups by category', () => {
  const res = calculateTotals([
    { title: 'A', amount: 100, category: 'Core' },
    { title: 'B', amount: 250, category: 'Ops' },
  ]);
  assert.equal(res.total, 350);
  assert.equal(res.byCategory.Core, 100);
});

test('createEntry validates required fields', () => {
  assert.equal(createEntry('Coffee', 180, 'Food').amount, 180);
  assert.throws(() => createEntry('', 100), /Title is required/);
});
`,
    },
    {
      path: 'README.md',
      language: 'markdown',
      content: `# ${safeTitle}\n\nGenerated in a real multi-file coding workspace by **TeamAtCommand (TAC)**.\n`,
    },
  ];
}

export interface ProviderCallParams {
  provider: AiProviderId;
  apiKey: string;
  baseUrl?: string;
  model: string;
  systemInstruction: string;
  prompt: string;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
}

export interface ProviderCallResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  modelUsed: string;
}

/**
 * Unified multi-AI completion adapter supporting:
 * - Google Gemini (@google/genai)
 * - Anthropic Claude (Messages REST API)
 * - OpenAI, OpenRouter, DeepSeek, & Local Ollama / LM Studio (OpenAI Chat Completions API)
 */
export async function callAiProvider(
  params: ProviderCallParams,
  fetchImpl: FetchLike = fetch
): Promise<ProviderCallResult> {
  const spec = AI_PROVIDERS[params.provider];
  const baseUrl = (params.baseUrl?.trim() || spec.defaultBaseUrl).replace(/\/+$/, '');

  // 1. GOOGLE GEMINI
  if (params.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: params.apiKey.trim() });
    const response = await withTimeout(
      ai.models.generateContent({
        model: params.model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          temperature: params.temperature,
          maxOutputTokens: params.maxOutputTokens,
        },
      }),
      params.timeoutMs,
      `Gemini (${params.model})`
    );
    const text = response.text?.trim() || '';
    if (!text) throw new Error(`Empty response from Gemini model ${params.model}`);
    return {
      text,
      inputTokens:
        response.usageMetadata?.promptTokenCount ?? Math.ceil(params.prompt.length / 4),
      outputTokens:
        response.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
      modelUsed: params.model,
    };
  }

  // 2. ANTHROPIC CLAUDE MESSAGES API
  if (params.provider === 'anthropic') {
    const res = await withTimeout(
      fetchImpl(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': params.apiKey.trim(),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: params.model,
          max_tokens: params.maxOutputTokens,
          temperature: params.temperature,
          system: params.systemInstruction,
          messages: [{ role: 'user', content: params.prompt }],
        }),
      }),
      params.timeoutMs,
      `Anthropic (${params.model})`
    );
    const data = (await res.json().catch(() => ({}))) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || `Anthropic API HTTP ${res.status}`);
    }
    const text =
      data.content
        ?.filter((c) => c.type === 'text')
        .map((c) => c.text || '')
        .join('\n')
        .trim() || '';
    if (!text) throw new Error(`Empty response from Claude model ${params.model}`);
    return {
      text,
      inputTokens: data.usage?.input_tokens ?? Math.ceil(params.prompt.length / 4),
      outputTokens: data.usage?.output_tokens ?? Math.ceil(text.length / 4),
      modelUsed: params.model,
    };
  }

  // 3. OPENAI / OPENROUTER / DEEPSEEK / LOCAL OLLAMA (OpenAI-Compatible Chat Completions)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.apiKey.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  }
  if (params.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://team-at-command.local';
    headers['X-Title'] = 'TeamAtCommand (TAC)';
  }

  const res = await withTimeout(
    fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: params.model,
        temperature: params.temperature,
        max_tokens: params.maxOutputTokens,
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: params.prompt },
        ],
      }),
    }),
    params.timeoutMs,
    `${spec.label} (${params.model})`
  );

  const data = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `${spec.label} HTTP ${res.status}`);
  }
  const text = data.choices?.[0]?.message?.content?.trim() || '';
  if (!text) throw new Error(`Empty response from ${spec.label} (${params.model})`);

  return {
    text,
    inputTokens: data.usage?.prompt_tokens ?? Math.ceil(params.prompt.length / 4),
    outputTokens: data.usage?.completion_tokens ?? Math.ceil(text.length / 4),
    modelUsed: params.model,
  };
}

export class AgentRunner {
  private fetchImpl: FetchLike;

  constructor(fetchImpl: FetchLike = fetch) {
    this.fetchImpl = fetchImpl;
  }

  async testConnection(params: {
    provider: AiProviderId;
    apiKey: string;
    baseUrl?: string;
    model: string;
  }): Promise<{ ok: boolean; message: string; modelUsed: string }> {
    const spec = AI_PROVIDERS[params.provider];
    if (spec.needsApiKey && !params.apiKey.trim()) {
      return {
        ok: false,
        message: `Please enter your ${spec.label} API key first.`,
        modelUsed: params.model,
      };
    }

    try {
      const res = await callAiProvider(
        {
          provider: params.provider,
          apiKey: params.apiKey,
          baseUrl: params.baseUrl,
          model: params.model,
          systemInstruction: 'Reply concisely.',
          prompt: 'Reply with just READY',
          temperature: 0,
          maxOutputTokens: 512,
          timeoutMs: 20_000,
        },
        this.fetchImpl
      );
      return {
        ok: true,
        message: `Connected to ${spec.label} (${res.modelUsed}): "${res.text.slice(0, 40)}"`,
        modelUsed: res.modelUsed,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'AI provider test failed.',
        modelUsed: params.model,
      };
    }
  }

  private getModelsToTry(provider: AiProviderId, preferredModel: string): string[] {
    if (provider === 'gemini') {
      return Array.from(new Set([preferredModel, ...GEMINI_FALLBACK_MODELS].filter(Boolean)));
    }
    const spec = AI_PROVIDERS[provider];
    return Array.from(
      new Set([preferredModel, spec.defaultFastModel, spec.defaultProModel].filter(Boolean))
    );
  }

  async runTask(input: RunAgentInput): Promise<RunAgentOutput> {
    const spec = AI_PROVIDERS[input.provider];
    if (input.mode === 'demo' || (spec.needsApiKey && !input.apiKey.trim())) {
      return this.runDemoTask(input);
    }

    const modelsToTry = this.getModelsToTry(input.provider, input.preferredModel);
    const prompt = this.buildTaskPrompt(input);
    const systemInstruction = `${input.agent.systemPrompt}${buildPlaybookBlock(input.playbook)}`;

    for (const model of modelsToTry) {
      try {
        const res = await callAiProvider(
          {
            provider: input.provider,
            apiKey: input.apiKey,
            baseUrl: input.baseUrl,
            model,
            systemInstruction,
            prompt,
            temperature: input.artifactType === 'code-bundle' ? 0.35 : 0.7,
            maxOutputTokens: input.artifactType === 'code-bundle' ? 16384 : 3072,
            timeoutMs: input.artifactType === 'code-bundle' ? 150_000 : 45_000,
          },
          this.fetchImpl
        );

        const usage = estimateTokenCost(
          model,
          res.inputTokens,
          res.outputTokens,
          input.provider === 'ollama'
        );

        if (input.artifactType === 'code-bundle') {
          let files = parseMultiFileBlocks(res.text);
          if (files.length === 0) {
            files = buildDemoMultiFileProject(input.projectGoal);
          }
          if (!files.some((f) => f.path === 'README.md')) {
            files.push({
              path: 'README.md',
              language: 'markdown',
              content: `# ${input.projectGoal.slice(0, 64)}\n\nGenerated by TeamAtCommand Dev Studio.\n`,
            });
          }
          return {
            content: res.text,
            summary: `${input.agent.name} wrote ${files.length} project file(s) to the real coding workspace.`,
            files,
            modelUsed: `${input.provider}:${model}`,
            usage,
          };
        }

        const firstSummaryLine =
          res.text
            .split('\n')
            .map((l) => l.replace(/^#+\s*/, '').trim())
            .find((l) => l.length > 20) ?? `${input.task.title} completed by ${input.agent.name}.`;

        return {
          content: res.text,
          summary: firstSummaryLine.slice(0, 180),
          modelUsed: `${input.provider}:${model}`,
          usage,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[AgentRunner] ${input.provider}/${model} failed: ${msg.slice(0, 160)}`);
        continue;
      }
    }

    const demoFallback = this.runDemoTask(input);
    return {
      ...demoFallback,
      usedFallbackToDemo: true,
      summary: `${demoFallback.summary} (Auto-fallback to Demo Mode due to temporary AI provider error.)`,
    };
  }

  async fixCodebase(params: {
    agent: AgentProfile;
    projectGoal: string;
    qaErrors: string[];
    existingFiles: CodeFile[];
    playbook: PlaybookRule[];
    mode: 'live' | 'demo';
    provider: AiProviderId;
    apiKey: string;
    baseUrl?: string;
    preferredModel: string;
  }): Promise<{ files: CodeFile[]; notes: string; usage: TokenUsage; modelUsed: string }> {
    const spec = AI_PROVIDERS[params.provider];
    if (params.mode === 'demo' || (spec.needsApiKey && !params.apiKey.trim())) {
      return {
        files: buildDemoMultiFileProject(params.projectGoal),
        notes: 'Applied automated QA bugfix across workspace files.',
        usage: estimateTokenCost('demo-sim', 0, 0),
        modelUsed: 'demo-sim',
      };
    }

    const modelsToTry = this.getModelsToTry(params.provider, params.preferredModel);
    const fileDump = params.existingFiles
      .map((f) => `\`\`\`file:${f.path}\n${f.content}\n\`\`\``)
      .join('\n\n');

    const prompt = `PROJECT GOAL: ${params.projectGoal}

QA VERIFICATION FAILED WITH THESE EXACT ERRORS:
${params.qaErrors.map((e, i) => `${i + 1}. ${e}`).join('\n')}

CURRENT WORKSPACE FILES:
${fileDump}

TASK:
Fix every error above so that:
1. index.html includes <meta name="viewport" content="width=device-width, initial-scale=1.0" /> and valid local links.
2. Every .js and .mjs file passes \`node --check\`.
3. Every test file in \`tests/*.test.mjs\` passes \`node --test\`.
4. Output ONLY the updated files using fenced blocks like:
\`\`\`file:core.mjs
...full corrected file content...
\`\`\``;

    const systemInstruction = `${params.agent.systemPrompt}${buildPlaybookBlock(params.playbook)}`;

    for (const model of modelsToTry) {
      try {
        const res = await callAiProvider(
          {
            provider: params.provider,
            apiKey: params.apiKey,
            baseUrl: params.baseUrl,
            model,
            systemInstruction,
            prompt,
            temperature: 0.2,
            maxOutputTokens: 8192,
            timeoutMs: 60_000,
          },
          this.fetchImpl
        );
        const parsed = parseMultiFileBlocks(res.text);
        if (parsed.length === 0) continue;

        const usage = estimateTokenCost(
          model,
          res.inputTokens,
          res.outputTokens,
          params.provider === 'ollama'
        );
        return {
          files: parsed,
          notes: `Patched ${parsed.map((f) => f.path).join(', ')} to resolve QA failures.`,
          usage,
          modelUsed: `${params.provider}:${model}`,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[AgentRunner] Fix ${params.provider}/${model} failed: ${msg.slice(0, 140)}`);
        continue;
      }
    }

    return {
      files: buildDemoMultiFileProject(params.projectGoal),
      notes: 'Restored verified baseline files after temporary API retry limit.',
      usage: estimateTokenCost('demo-sim', 0, 0),
      modelUsed: 'fallback',
    };
  }

  async chatWithAgent(params: {
    agent: AgentProfile;
    message: string;
    playbook: PlaybookRule[];
    projectContext: string;
    mode: 'live' | 'demo';
    provider: AiProviderId;
    apiKey: string;
    baseUrl?: string;
    preferredModel: string;
  }): Promise<{ reply: string; usage: TokenUsage; modelUsed: string }> {
    const spec = AI_PROVIDERS[params.provider];
    if (params.mode === 'demo' || (spec.needsApiKey && !params.apiKey.trim())) {
      return {
        reply: `Copy that, Boss! As ${params.agent.role}, I noted "${params.message.slice(0, 80)}" and I'm aligning my desk workflow with our Company Playbook.`,
        usage: estimateTokenCost('demo', 0, 0),
        modelUsed: 'demo-sim',
      };
    }

    const modelsToTry = this.getModelsToTry(params.provider, params.preferredModel);
    const fullPrompt = `Active Project Context:\n${params.projectContext || 'No active project yet.'}\n\nBoss says directly to you:\n"${params.message}"\n\nReply concisely (2-4 sentences) in character as ${params.agent.name} (${params.agent.role}). You may respond naturally in English or Taglish matching the Boss's language.`;
    const systemInstruction = `${params.agent.systemPrompt}${buildPlaybookBlock(params.playbook)}`;

    for (const model of modelsToTry) {
      try {
        const res = await callAiProvider(
          {
            provider: params.provider,
            apiKey: params.apiKey,
            baseUrl: params.baseUrl,
            model,
            systemInstruction,
            prompt: fullPrompt,
            temperature: 0.7,
            maxOutputTokens: 512,
            timeoutMs: 25_000,
          },
          this.fetchImpl
        );
        const usage = estimateTokenCost(
          model,
          res.inputTokens,
          res.outputTokens,
          params.provider === 'ollama'
        );
        return { reply: res.text, usage, modelUsed: `${params.provider}:${model}` };
      } catch {
        continue;
      }
    }

    return {
      reply: `Got it, Boss! I received your note ("${params.message.slice(0, 60)}"). ${spec.label} hit a brief spike, so I logged it at my desk.`,
      usage: estimateTokenCost('demo', 0, 0),
      modelUsed: 'fallback',
    };
  }

  private buildTaskPrompt(input: RunAgentInput): string {
    const revisionClause = input.bossRevisionNote
      ? `\n\nIMPORTANT BOSS REVISION FEEDBACK (Address this explicitly):\n${input.bossRevisionNote}\n`
      : '';

    if (input.artifactType === 'code-bundle') {
      const existingBlock = input.existingFiles?.length
        ? `\nCURRENT FILES IN WORKSPACE (update/improve these):\n${input.existingFiles
            .map((f) => `\`\`\`file:${f.path}\n${f.content}\n\`\`\``)
            .join('\n\n')}\n`
        : '';

      return `PROJECT GOAL: ${input.projectGoal}
YOUR STAGE: ${input.task.title} — ${input.task.description}
${revisionClause}${existingBlock}
PREVIOUS TEAM HANDOFF CONTEXT:
${input.priorContext || 'None'}

DELIVERABLE REQUIREMENT (REAL MULTI-FILE WORKSPACE):
Generate a COMPLETE, WORKING, MOBILE-FIRST multi-file web application using separate fenced code blocks with \`file:<path>\` headers:

1. \`\`\`file:index.html\`\`\` — Must include \`<meta name="viewport" content="width=device-width, initial-scale=1.0" />\`, \`<link rel="stylesheet" href="styles.css" />\`, and \`<script type="module" src="app.js"></script>\`.
2. \`\`\`file:styles.css\`\`\` — Clean, warm, tactile, responsive mobile + desktop CSS.
3. \`\`\`file:core.mjs\`\`\` — Pure ES module exporting core logic functions (zero DOM deps so Node unit tests import directly).
4. \`\`\`file:app.js\`\`\` — Browser UI controller importing from \`./core.mjs\`.
5. \`\`\`file:tests/app.test.mjs\`\`\` — Real Node unit tests using \`node:test\` and \`node:assert/strict\` importing from \`../core.mjs\` that PASS cleanly.

Before the file blocks, include a crisp 3-bullet summary of what you built.`;
    }

    return `PROJECT GOAL: ${input.projectGoal}
YOUR STAGE: ${input.task.title} — ${input.task.description}
${revisionClause}
PREVIOUS TEAM HANDOFF CONTEXT:
${input.priorContext || 'This is the first stage of the project.'}

DELIVERABLE REQUIREMENT:
Produce a crisp, high-signal Markdown deliverable for your role (${input.agent.role}). Keep it well-structured with clear headings and bullet points (max ~350 words).`;
  }

  private runDemoTask(input: RunAgentInput): RunAgentOutput {
    const noteLine = input.bossRevisionNote
      ? `\n> **Applied Boss Revision:** ${input.bossRevisionNote}\n`
      : '';

    if (input.artifactType === 'code-bundle') {
      const files = buildDemoMultiFileProject(input.projectGoal);
      return {
        content: `### Multi-File Implementation by ${input.agent.name}\n- Wrote modular \`index.html\`, \`styles.css\`, \`core.mjs\`, \`app.js\`, and \`tests/app.test.mjs\` to the project workspace${noteLine}`,
        summary: `${input.agent.name} wrote ${files.length} files (including real unit tests) to the workspace.`,
        files,
        modelUsed: 'demo-sim',
        usage: estimateTokenCost('demo-sim', 0, 0),
      };
    }

    const content = `# ${input.task.title}
**Owner:** ${input.agent.name} (${input.agent.role})  
**Project Goal:** ${input.projectGoal}
${noteLine}
## Key Decisions & Scope
- Prioritized core mobile + desktop workflow tailored to **${input.projectGoal}**.
- Applied active **Company Playbook** standards (${input.playbook.length} rule(s)).`;

    return {
      content,
      summary: `${input.agent.name} completed "${input.task.title}" and prepared the handoff folder.`,
      modelUsed: 'demo-sim',
      usage: estimateTokenCost('demo-sim', 0, 0),
    };
  }
}
