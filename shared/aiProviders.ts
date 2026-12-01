import type { AiProviderId } from './types.js';

export interface AiProviderSpec {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  needsApiKey: boolean;
  keyPlaceholder: string;
  defaultBaseUrl: string;
  defaultFastModel: string;
  defaultProModel: string;
  fastModels: string[];
  proModels: string[];
  note: string;
}

export const AI_PROVIDERS: Record<AiProviderId, AiProviderSpec> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'GEMINI',
    needsApiKey: true,
    keyPlaceholder: 'AIza... or AQ...',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultFastModel: 'gemini-4-hydrogen',
    defaultProModel: 'gemini-4-neon',
    fastModels: [
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
    ],
    proModels: [
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'gemini-3.5-flash',
    ],
    note: 'Works with your Google AI Studio key & Google AI Ultra monthly Cloud credits.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI (GPT)',
    shortLabel: 'OPENAI',
    needsApiKey: true,
    keyPlaceholder: 'sk-proj-...',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultFastModel: 'gpt-4.1-mini',
    defaultProModel: 'gpt-4.1',
    fastModels: ['gpt-4.1-mini', 'gpt-4.1-nano', 'gpt-4o-mini'],
    proModels: ['gpt-4.1', 'gpt-4o', 'o3-mini'],
    note: 'Uses standard OpenAI Chat Completions API.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'CLAUDE',
    needsApiKey: true,
    keyPlaceholder: 'sk-ant-...',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultFastModel: 'claude-haiku-4-5',
    defaultProModel: 'claude-sonnet-4-5',
    fastModels: ['claude-haiku-4-5', 'claude-3-5-haiku-latest'],
    proModels: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-7-sonnet-latest'],
    note: 'Uses Anthropic Messages API — strong for software architecture & refactoring.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (200+ Models)',
    shortLabel: 'OPENROUTER',
    needsApiKey: true,
    keyPlaceholder: 'sk-or-v1-...',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultFastModel: 'google/gemini-2.5-flash',
    defaultProModel: 'anthropic/claude-sonnet-4',
    fastModels: [
      'google/gemini-2.5-flash',
      'openai/gpt-4.1-mini',
      'deepseek/deepseek-chat-v3',
    ],
    proModels: [
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-pro',
      'openai/gpt-4.1',
      'deepseek/deepseek-r1',
    ],
    note: 'One API key to route across Gemini, Claude, OpenAI, DeepSeek, Llama, and Qwen.',
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    shortLabel: 'DEEPSEEK',
    needsApiKey: true,
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultFastModel: 'deepseek-chat',
    defaultProModel: 'deepseek-reasoner',
    fastModels: ['deepseek-chat'],
    proModels: ['deepseek-reasoner', 'deepseek-chat'],
    note: 'Ultra-budget coding & reasoning models via OpenAI-compatible API.',
  },
  ollama: {
    id: 'ollama',
    label: 'Local Ollama / LM Studio',
    shortLabel: 'LOCAL AI',
    needsApiKey: false,
    keyPlaceholder: 'Not required (leave blank for local Ollama)',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultFastModel: 'qwen2.5-coder:7b',
    defaultProModel: 'qwen2.5-coder:14b',
    fastModels: ['qwen2.5-coder:7b', 'llama3.2', 'gemma3:4b'],
    proModels: ['qwen2.5-coder:14b', 'deepseek-r1:14b', 'llama3.3'],
    note: 'Zero API cost — runs against your local Ollama, LM Studio, or vLLM endpoint.',
  },
};

export const AI_PROVIDER_LIST: AiProviderSpec[] = [
  AI_PROVIDERS.gemini,
  AI_PROVIDERS.openai,
  AI_PROVIDERS.anthropic,
  AI_PROVIDERS.openrouter,
  AI_PROVIDERS.deepseek,
  AI_PROVIDERS.ollama,
];
