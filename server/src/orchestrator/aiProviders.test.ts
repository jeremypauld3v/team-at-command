import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentRunner, callAiProvider, extractBase64Image, type FetchLike } from './AgentRunner.js';
import { estimateTokenCost, maskApiKey } from './Guardrails.js';
import { getEffortCapabilities } from '../../../shared/aiProviders.js';
import { WorkspaceManager } from '../workspace/WorkspaceManager.js';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('callAiProvider routes OpenAI Chat Completions with Bearer header and parses usage', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const fakeFetch: FetchLike = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = (init?.headers as Record<string, string>) ?? {};
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return mockJsonResponse({
      choices: [{ message: { content: 'READY from OpenAI' } }],
      usage: { prompt_tokens: 18, completion_tokens: 6 },
    });
  };

  const res = await callAiProvider(
    {
      provider: 'openai',
      apiKey: 'sk-proj-test-secret-9999',
      model: 'gpt-4.1-mini',
      systemInstruction: 'Be concise.',
      prompt: 'Ping',
      temperature: 0,
      maxOutputTokens: 32,
      timeoutMs: 5000,
    },
    fakeFetch
  );

  assert.equal(capturedUrl, 'https://api.openai.com/v1/chat/completions');
  assert.equal(capturedHeaders.Authorization, 'Bearer sk-proj-test-secret-9999');
  assert.equal(capturedBody.model, 'gpt-4.1-mini');
  assert.equal(res.text, 'READY from OpenAI');
  assert.equal(res.inputTokens, 18);
  assert.equal(res.outputTokens, 6);
});

test('callAiProvider routes Anthropic Claude Messages API with x-api-key and anthropic-version', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const fakeFetch: FetchLike = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = (init?.headers as Record<string, string>) ?? {};
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return mockJsonResponse({
      content: [{ type: 'text', text: 'READY from Claude' }],
      usage: { input_tokens: 24, output_tokens: 8 },
    });
  };

  const res = await callAiProvider(
    {
      provider: 'anthropic',
      apiKey: 'sk-ant-test-1234',
      model: 'claude-sonnet-4-5',
      systemInstruction: 'Act as Senior Architect.',
      prompt: 'Ping',
      temperature: 0.2,
      maxOutputTokens: 64,
      timeoutMs: 5000,
    },
    fakeFetch
  );

  assert.equal(capturedUrl, 'https://api.anthropic.com/v1/messages');
  assert.equal(capturedHeaders['x-api-key'], 'sk-ant-test-1234');
  assert.equal(capturedHeaders['anthropic-version'], '2023-06-01');
  assert.equal(capturedBody.system, 'Act as Senior Architect.');
  assert.equal(res.text, 'READY from Claude');
  assert.equal(res.inputTokens, 24);
  assert.equal(res.outputTokens, 8);
});

test('callAiProvider routes OpenRouter with HTTP-Referer and X-Title headers', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};

  const fakeFetch: FetchLike = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = (init?.headers as Record<string, string>) ?? {};
    return mockJsonResponse({
      choices: [{ message: { content: 'READY from OpenRouter' } }],
      usage: { prompt_tokens: 10, completion_tokens: 4 },
    });
  };

  const res = await callAiProvider(
    {
      provider: 'openrouter',
      apiKey: 'sk-or-v1-abc',
      model: 'anthropic/claude-sonnet-4',
      systemInstruction: 'Hi',
      prompt: 'Ping',
      temperature: 0,
      maxOutputTokens: 32,
      timeoutMs: 5000,
    },
    fakeFetch
  );

  assert.equal(capturedUrl, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(capturedHeaders.Authorization, 'Bearer sk-or-v1-abc');
  assert.equal(capturedHeaders['X-Title'], 'TeamAtCommand (TAC)');
  assert.equal(res.text, 'READY from OpenRouter');
});

test('callAiProvider routes Local Ollama with custom baseUrl and zero API key + $0 cost', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};

  const fakeFetch: FetchLike = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = (init?.headers as Record<string, string>) ?? {};
    return mockJsonResponse({
      choices: [{ message: { content: 'READY local' } }],
      usage: { prompt_tokens: 1000, completion_tokens: 500 },
    });
  };

  const res = await callAiProvider(
    {
      provider: 'ollama',
      apiKey: '',
      baseUrl: 'http://192.168.1.25:11434/v1/',
      model: 'qwen2.5-coder:14b',
      systemInstruction: 'Local dev',
      prompt: 'Ping',
      temperature: 0,
      maxOutputTokens: 32,
      timeoutMs: 5000,
    },
    fakeFetch
  );

  assert.equal(capturedUrl, 'http://192.168.1.25:11434/v1/chat/completions');
  assert.equal(capturedHeaders.Authorization, undefined);
  assert.equal(res.text, 'READY local');

  const cost = estimateTokenCost('qwen2.5-coder:14b', res.inputTokens, res.outputTokens, true);
  assert.equal(cost.estimatedCostUsd, 0);
  assert.equal(cost.totalTokens, 1500);
});

test('AgentRunner.testConnection enforces required API keys and succeeds when provider replies', async () => {
  const runner = new AgentRunner(async () =>
    mockJsonResponse({
      choices: [{ message: { content: 'READY' } }],
      usage: { prompt_tokens: 5, completion_tokens: 2 },
    })
  );

  const missingKey = await runner.testConnection({
    provider: 'deepseek',
    apiKey: '',
    model: 'deepseek-chat',
  });
  assert.equal(missingKey.ok, false);
  assert.match(missingKey.message, /DeepSeek API key/i);

  const okRes = await runner.testConnection({
    provider: 'deepseek',
    apiKey: 'sk-deepseek-valid',
    model: 'deepseek-chat',
  });
  assert.equal(okRes.ok, true);
  assert.match(okRes.message, /Connected to DeepSeek/);
  assert.equal(maskApiKey('sk-deepseek-valid'), 'sk-dee••••••alid');
});

test('callAiProvider forwards provider-native reasoningEffort for Claude, OpenRouter, and OpenAI reasoning models', async () => {
  let claudeBody: Record<string, unknown> = {};
  await callAiProvider(
    {
      provider: 'anthropic',
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4-5',
      systemInstruction: 'Arch',
      prompt: 'Plan',
      temperature: 0.4,
      maxOutputTokens: 2048,
      timeoutMs: 5000,
      reasoningEffort: 'medium',
    },
    async (_url, init) => {
      claudeBody = JSON.parse(String(init?.body || '{}'));
      return mockJsonResponse({
        content: [{ type: 'text', text: 'OK' }],
        usage: { input_tokens: 10, output_tokens: 5 },
      });
    }
  );
  assert.deepEqual(claudeBody.thinking, { type: 'enabled', budget_tokens: 4096 });
  assert.equal(claudeBody.temperature, undefined);

  let openRouterBody: Record<string, unknown> = {};
  await callAiProvider(
    {
      provider: 'openrouter',
      apiKey: 'sk-or-test',
      model: 'google/gemini-2.5-pro',
      systemInstruction: 'Dev',
      prompt: 'Code',
      temperature: 0.3,
      maxOutputTokens: 2048,
      timeoutMs: 5000,
      reasoningEffort: 'high',
    },
    async (_url, init) => {
      openRouterBody = JSON.parse(String(init?.body || '{}'));
      return mockJsonResponse({
        choices: [{ message: { content: 'OK' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      });
    }
  );
  assert.deepEqual(openRouterBody.reasoning, { effort: 'high' });

  let openAiBody: Record<string, unknown> = {};
  await callAiProvider(
    {
      provider: 'openai',
      apiKey: 'sk-openai-test',
      model: 'o3-mini',
      systemInstruction: 'Dev',
      prompt: 'Solve',
      temperature: 0.2,
      maxOutputTokens: 2048,
      timeoutMs: 5000,
      reasoningEffort: 'low',
    },
    async (_url, init) => {
      openAiBody = JSON.parse(String(init?.body || '{}'));
      return mockJsonResponse({
        choices: [{ message: { content: 'OK' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      });
    }
  );
  assert.equal(openAiBody.reasoning_effort, 'low');

  let openRouterXHigh: Record<string, unknown> = {};
  await callAiProvider(
    {
      provider: 'openrouter',
      apiKey: 'sk-or-test',
      model: 'google/gemini-4-neon',
      systemInstruction: 'Arch',
      prompt: 'Design',
      temperature: 0.3,
      maxOutputTokens: 2048,
      timeoutMs: 5000,
      reasoningEffort: 'xhigh',
    },
    async (_url, init) => {
      openRouterXHigh = JSON.parse(String(init?.body || '{}'));
      return mockJsonResponse({
        choices: [{ message: { content: 'OK' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      });
    }
  );
  assert.deepEqual(openRouterXHigh.reasoning, { effort: 'xhigh' });
});

test('getEffortCapabilities dynamically adapts options to selected provider and models', () => {
  const g4 = getEffortCapabilities('gemini', 'gemini-4-hydrogen', 'gemini-4-neon');
  assert.equal(g4.supported, true);
  assert.deepEqual(
    g4.options.map((o) => o.id),
    ['auto', 'low', 'medium', 'high', 'xhigh']
  );

  const g3 = getEffortCapabilities('gemini', 'gemini-3.8-flash', 'gemini-3.5-flash');
  assert.equal(g3.supported, true);
  assert.deepEqual(
    g3.options.map((o) => o.id),
    ['auto', 'low', 'medium', 'high']
  );

  const ollamaStandard = getEffortCapabilities('ollama', 'qwen2.5-coder:7b', 'qwen2.5-coder:14b');
  assert.equal(ollamaStandard.supported, false);

  const ollamaReasoner = getEffortCapabilities('ollama', 'qwen2.5-coder:7b', 'deepseek-r1:14b');
  assert.equal(ollamaReasoner.supported, true);
  assert.deepEqual(
    ollamaReasoner.options.map((o) => o.id),
    ['auto', 'low', 'medium', 'high']
  );

  const gpt4 = getEffortCapabilities('openai', 'gpt-4.1-mini', 'gpt-4.1');
  assert.equal(gpt4.supported, false);

  const gpt5 = getEffortCapabilities('openai', 'gpt-4.1-mini', 'gpt-5');
  assert.equal(gpt5.supported, true);
  assert.equal(gpt5.options.some((o) => o.id === 'xhigh'), true);
});

test('callAiProvider formats Vision ImageAttachment blocks for Anthropic and OpenAI-compatible providers', async () => {
  const sampleImg = {
    id: 'img-1',
    name: 'mockup.png',
    mimeType: 'image/png' as const,
    dataUrl:
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    width: 1,
    height: 1,
  };

  const parsed = extractBase64Image(sampleImg.dataUrl);
  assert.ok(parsed);
  assert.equal(parsed.mimeType, 'image/png');

  let claudeBody: Record<string, unknown> = {};
  await callAiProvider(
    {
      provider: 'anthropic',
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4-5',
      systemInstruction: 'UI Reviewer',
      prompt: 'Inspect screenshot',
      attachments: [sampleImg],
      temperature: 0.3,
      maxOutputTokens: 512,
      timeoutMs: 5000,
    },
    async (_url, init) => {
      claudeBody = JSON.parse(String(init?.body || '{}'));
      return mockJsonResponse({
        content: [{ type: 'text', text: 'Looks sharp!' }],
        usage: { input_tokens: 50, output_tokens: 10 },
      });
    }
  );
  const claudeMsgs = claudeBody.messages as Array<{ content: Array<{ type: string }> }>;
  assert.equal(Array.isArray(claudeMsgs[0].content), true);
  assert.equal(claudeMsgs[0].content[0].type, 'image');
  assert.equal(claudeMsgs[0].content[1].type, 'text');

  let openAiBody: Record<string, unknown> = {};
  await callAiProvider(
    {
      provider: 'openai',
      apiKey: 'sk-openai-test',
      model: 'gpt-4.1',
      systemInstruction: 'UI Reviewer',
      prompt: 'Inspect screenshot',
      attachments: [sampleImg],
      temperature: 0.3,
      maxOutputTokens: 512,
      timeoutMs: 5000,
    },
    async (_url, init) => {
      openAiBody = JSON.parse(String(init?.body || '{}'));
      return mockJsonResponse({
        choices: [{ message: { content: 'Verified!' } }],
        usage: { prompt_tokens: 40, completion_tokens: 8 },
      });
    }
  );
  const openAiMsgs = openAiBody.messages as Array<{ role: string; content: unknown }>;
  const userContent = openAiMsgs.find((m) => m.role === 'user')?.content as Array<{ type: string }>;
  assert.equal(Array.isArray(userContent), true);
  assert.equal(userContent[0].type, 'text');
  assert.equal(userContent[1].type, 'image_url');
});

test('WorkspaceManager.buildPreviewHtml injects safe runtime error postMessage bridge', () => {
  const wm = new WorkspaceManager();
  const html = wm.buildPreviewHtml([
    {
      path: 'index.html',
      language: 'html',
      content: '<!doctype html><html><head><title>App</title></head><body><h1>Hi</h1></body></html>',
    },
  ]);
  assert.ok(html);
  assert.match(html, /data-tac-bridge="1"/);
  assert.match(html, /tac-preview-error/);
});

