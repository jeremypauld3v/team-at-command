import { GoogleGenAI } from '@google/genai';
import type {
  AgentProfile,
  AiProviderId,
  ArtifactType,
  CodeFile,
  ImageAttachment,
  PlaybookRule,
  ProjectTask,
  ReasoningEffort,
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
  attachments?: ImageAttachment[];
  artifactType: ArtifactType;
  provider: AiProviderId;
  apiKey: string;
  baseUrl?: string;
  preferredModel: string;
  reasoningEffort?: ReasoningEffort;
}

export interface RunAgentOutput {
  content: string;
  summary: string;
  files?: CodeFile[];
  previewHtml?: string;
  modelUsed: string;
  usage: TokenUsage;
}

const GEMINI_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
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

export function extractBase64Image(dataUrl: string): { mimeType: string; data: string } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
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

export interface ProviderCallParams {
  provider: AiProviderId;
  apiKey: string;
  baseUrl?: string;
  model: string;
  systemInstruction: string;
  prompt: string;
  attachments?: ImageAttachment[];
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
  reasoningEffort?: ReasoningEffort;
}

export interface ProviderCallResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  modelUsed: string;
}

function buildGeminiThinkingConfig(model: string, effort?: ReasoningEffort): Record<string, unknown> | undefined {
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

/**
 * Unified multi-AI completion adapter supporting:
 * - Google Gemini (@google/genai) with native thinkingLevel (LOW/MEDIUM/HIGH/EXTRA_HIGH) / thinkingBudget & inlineData Vision
 * - Anthropic Claude (Messages REST API) with extended thinking & base64 Vision
 * - OpenAI, OpenRouter, DeepSeek, & Local Ollama / LM Studio with reasoning_effort / reasoning & image_url Vision
 */
export async function callAiProvider(
  params: ProviderCallParams,
  fetchImpl: FetchLike = fetch
): Promise<ProviderCallResult> {
  const spec = AI_PROVIDERS[params.provider];
  const baseUrl = (params.baseUrl?.trim() || spec.defaultBaseUrl).replace(/\/+$/, '');
  const effort = params.reasoningEffort && params.reasoningEffort !== 'auto' ? params.reasoningEffort : undefined;
  const effectiveMaxTokens =
    effort === 'xhigh'
      ? Math.max(params.maxOutputTokens, 16384)
      : effort === 'high'
        ? Math.max(params.maxOutputTokens, 8192)
        : params.maxOutputTokens;
  const effectiveTimeoutMs =
    effort === 'xhigh' ? Math.max(params.timeoutMs, 180_000) : params.timeoutMs;
  const validAttachments = (params.attachments ?? [])
    .map((a) => ({ att: a, parsed: extractBase64Image(a.dataUrl) }))
    .filter((x): x is { att: ImageAttachment; parsed: { mimeType: string; data: string } } => Boolean(x.parsed));

  // 1. GOOGLE GEMINI
  if (params.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: params.apiKey.trim() });
    const thinkingConfig = buildGeminiThinkingConfig(params.model, effort);
    const geminiContents = validAttachments.length
      ? [
          {
            role: 'user',
            parts: [
              { text: params.prompt },
              ...validAttachments.map((x) => ({
                inlineData: { mimeType: x.parsed.mimeType, data: x.parsed.data },
              })),
            ],
          },
        ]
      : params.prompt;

    const callGemini = async (customThinking?: Record<string, unknown>) => {
      const cfg: Record<string, unknown> = {
        systemInstruction: params.systemInstruction,
        temperature: params.temperature,
        maxOutputTokens: effectiveMaxTokens,
      };
      if (customThinking) {
        cfg.thinkingConfig = customThinking;
      }
      return withTimeout(
        ai.models.generateContent({
          model: params.model,
          contents: geminiContents,
          config: cfg,
        }),
        effectiveTimeoutMs,
        `Gemini (${params.model})`
      );
    };

    let response;
    try {
      response = await callGemini(thinkingConfig);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (thinkingConfig && /thinking|invalid_argument|400/i.test(msg)) {
        if (effort === 'xhigh') {
          try {
            response = await callGemini(buildGeminiThinkingConfig(params.model, 'high'));
          } catch {
            response = await callGemini(undefined);
          }
        } else {
          response = await callGemini(undefined);
        }
      } else {
        throw err;
      }
    }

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
    const supportsThinking = Boolean(effort && /claude-(3-7|sonnet-4|opus-4|haiku-4)/i.test(params.model));
    const budgetTokens =
      effort === 'low' ? 1024 : effort === 'medium' ? 4096 : effort === 'high' ? 10240 : 20480;

    const anthropicUserContent: unknown = validAttachments.length
      ? [
          ...validAttachments.map((x) => ({
            type: 'image',
            source: {
              type: 'base64',
              media_type: x.parsed.mimeType,
              data: x.parsed.data,
            },
          })),
          { type: 'text', text: params.prompt },
        ]
      : params.prompt;

    const sendAnthropic = async (useThinking: boolean) => {
      const body: Record<string, unknown> = {
        model: params.model,
        max_tokens: useThinking ? Math.max(effectiveMaxTokens, budgetTokens + 2048) : effectiveMaxTokens,
        system: params.systemInstruction,
        messages: [{ role: 'user', content: anthropicUserContent }],
      };
      if (useThinking) {
        body.thinking = { type: 'enabled', budget_tokens: budgetTokens };
      } else {
        body.temperature = params.temperature;
      }
      return withTimeout(
        fetchImpl(`${baseUrl}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': params.apiKey.trim(),
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(body),
        }),
        effectiveTimeoutMs,
        `Anthropic (${params.model})`
      );
    };

    let res = await sendAnthropic(supportsThinking);
    if (!res.ok && res.status === 400 && supportsThinking) {
      res = await sendAnthropic(false);
    }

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

  const sendOpenAiCompat = async (
    effortToSend?: 'low' | 'medium' | 'high' | 'xhigh',
    includeVision = true
  ) => {
    const userContent: unknown =
      includeVision && validAttachments.length
        ? [
            { type: 'text', text: params.prompt },
            ...validAttachments.map((x) => ({
              type: 'image_url',
              image_url: { url: x.att.dataUrl },
            })),
          ]
        : params.prompt;

    const body: Record<string, unknown> = {
      model: params.model,
      temperature: params.temperature,
      max_tokens: effectiveMaxTokens,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: userContent },
      ],
    };
    if (effortToSend) {
      if (params.provider === 'openrouter') {
        body.reasoning = { effort: effortToSend };
      } else if (/(^o[134]|gpt-5|reasoner|r1|qwq|qwen3|gpt-oss)/i.test(params.model)) {
        body.reasoning_effort = effortToSend;
      }
    }
    return withTimeout(
      fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      }),
      effectiveTimeoutMs,
      `${spec.label} (${params.model})`
    );
  };

  let res = await sendOpenAiCompat(effort, true);
  if (!res.ok && res.status === 400 && effort === 'xhigh') {
    res = await sendOpenAiCompat('high', true);
  }
  if (!res.ok && res.status === 400 && effort) {
    res = await sendOpenAiCompat(undefined, true);
  }
  if (!res.ok && res.status === 400 && validAttachments.length) {
    res = await sendOpenAiCompat(undefined, false);
  }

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
          maxOutputTokens: 1024,
          timeoutMs: 25_000,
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
    if (spec.needsApiKey && !input.apiKey.trim()) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key (or select Local Ollama).`
      );
    }

    const modelsToTry = this.getModelsToTry(input.provider, input.preferredModel);
    const prompt = this.buildTaskPrompt(input);
    const systemInstruction = `${input.agent.systemPrompt}${buildPlaybookBlock(input.playbook)}`;
    let lastError = 'AI provider request failed.';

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
            attachments: input.attachments,
            temperature: input.artifactType === 'code-bundle' ? 0.35 : 0.7,
            maxOutputTokens: input.artifactType === 'code-bundle' ? 16384 : 6144,
            timeoutMs: input.artifactType === 'code-bundle' ? 150_000 : 60_000,
            reasoningEffort: input.reasoningEffort,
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
          const files = parseMultiFileBlocks(res.text);
          if (files.length === 0) {
            lastError = `${spec.label} (${model}) did not return parseable code file blocks.`;
            continue;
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
        lastError = err instanceof Error ? err.message : String(err);
        console.warn(`[AgentRunner] ${input.provider}/${model} failed: ${lastError.slice(0, 160)}`);
        continue;
      }
    }

    throw new Error(`${spec.label} failed: ${lastError}`);
  }

  async fixCodebase(params: {
    agent: AgentProfile;
    projectGoal: string;
    qaErrors: string[];
    existingFiles: CodeFile[];
    playbook: PlaybookRule[];
    provider: AiProviderId;
    apiKey: string;
    baseUrl?: string;
    preferredModel: string;
    reasoningEffort?: ReasoningEffort;
  }): Promise<{ files: CodeFile[]; notes: string; usage: TokenUsage; modelUsed: string }> {
    const spec = AI_PROVIDERS[params.provider];
    if (spec.needsApiKey && !params.apiKey.trim()) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key.`
      );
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
    let lastError = 'AI auto-fix failed.';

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
            maxOutputTokens: 12288,
            timeoutMs: 90_000,
            reasoningEffort: params.reasoningEffort,
          },
          this.fetchImpl
        );
        const parsed = parseMultiFileBlocks(res.text);
        if (parsed.length === 0) {
          lastError = `${spec.label} (${model}) did not return patched file blocks.`;
          continue;
        }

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
        lastError = err instanceof Error ? err.message : String(err);
        console.warn(`[AgentRunner] Fix ${params.provider}/${model} failed: ${lastError.slice(0, 140)}`);
        continue;
      }
    }

    throw new Error(`${spec.label} auto-fix failed: ${lastError}`);
  }

  async chatWithAgent(params: {
    agent: AgentProfile;
    message: string;
    attachments?: ImageAttachment[];
    playbook: PlaybookRule[];
    projectContext: string;
    provider: AiProviderId;
    apiKey: string;
    baseUrl?: string;
    preferredModel: string;
    reasoningEffort?: ReasoningEffort;
  }): Promise<{ reply: string; usage: TokenUsage; modelUsed: string }> {
    const spec = AI_PROVIDERS[params.provider];
    if (spec.needsApiKey && !params.apiKey.trim()) {
      throw new Error(
        `No API key configured for ${spec.label}. Open AI & Keys to paste your API key (or select Local Ollama).`
      );
    }

    const modelsToTry = this.getModelsToTry(params.provider, params.preferredModel);
    const fullPrompt = `Active Project Context:\n${params.projectContext || 'No active project yet.'}\n\nBoss says directly to you:\n"${params.message || 'Please inspect the attached image(s).'}"\n\nReply concisely (2-4 sentences) in character as ${params.agent.name} (${params.agent.role}). You may respond naturally in English or Taglish matching the Boss's language.`;
    const systemInstruction = `${params.agent.systemPrompt}${buildPlaybookBlock(params.playbook)}`;
    let lastError = 'AI chat request failed.';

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
            attachments: params.attachments,
            temperature: 0.7,
            maxOutputTokens: 2048,
            timeoutMs: 45_000,
            reasoningEffort: params.reasoningEffort,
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
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        continue;
      }
    }

    throw new Error(`${spec.label} chat failed: ${lastError}`);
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
}
