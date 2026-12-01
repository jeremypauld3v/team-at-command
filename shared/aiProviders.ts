import type { AiProviderId, ReasoningEffort } from './types.js';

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

export interface EffortOptionSpec {
  id: ReasoningEffort;
  label: string;
  hint: string;
}

export interface ModelEffortCapabilities {
  supported: boolean;
  options: EffortOptionSpec[];
  description: string;
}

export function getEffortCapabilities(
  provider: AiProviderId,
  fastModel: string,
  proModel: string
): ModelEffortCapabilities {
  const models = [fastModel || '', proModel || ''].map((m) => m.trim().toLowerCase()).filter(Boolean);
  const has = (re: RegExp) => models.some((m) => re.test(m));

  if (provider === 'gemini') {
    if (has(/gemini-4/)) {
      return {
        supported: true,
        options: [
          { id: 'auto', label: 'Auto', hint: 'Default' },
          { id: 'low', label: 'Low', hint: 'Fast' },
          { id: 'medium', label: 'Medium', hint: 'Balanced' },
          { id: 'high', label: 'High', hint: 'Deep' },
          { id: 'xhigh', label: 'Extra High', hint: 'Max' },
        ],
        description: 'Gemini 4 native thinkingLevel (LOW / MEDIUM / HIGH / EXTRA_HIGH).',
      };
    }
    if (has(/gemini-(3|2\.5)/)) {
      return {
        supported: true,
        options: [
          { id: 'auto', label: 'Auto', hint: 'Default' },
          { id: 'low', label: 'Low', hint: 'Fast' },
          { id: 'medium', label: 'Medium', hint: 'Balanced' },
          { id: 'high', label: 'High', hint: 'Deep' },
        ],
        description: 'Gemini 2.5 / 3 thinkingConfig (Low / Medium / High).',
      };
    }
    return {
      supported: false,
      options: [],
      description: 'Selected Gemini models do not use thinking effort — pick Gemini 4 or 3.x to enable.',
    };
  }

  if (provider === 'openai') {
    if (has(/gpt-5|o3-pro/)) {
      return {
        supported: true,
        options: [
          { id: 'auto', label: 'Auto', hint: 'Default' },
          { id: 'low', label: 'Low', hint: 'Fast' },
          { id: 'medium', label: 'Medium', hint: 'Balanced' },
          { id: 'high', label: 'High', hint: 'Deep' },
          { id: 'xhigh', label: 'Extra High', hint: 'Max' },
        ],
        description: 'OpenAI reasoning_effort (low / medium / high / xhigh).',
      };
    }
    if (has(/(^|\/)o[134]/)) {
      return {
        supported: true,
        options: [
          { id: 'auto', label: 'Auto', hint: 'Default' },
          { id: 'low', label: 'Low', hint: 'Fast' },
          { id: 'medium', label: 'Medium', hint: 'Balanced' },
          { id: 'high', label: 'High', hint: 'Deep' },
        ],
        description: 'OpenAI reasoning_effort for o-series models (low / medium / high).',
      };
    }
    return {
      supported: false,
      options: [],
      description: 'Standard GPT-4 models do not use reasoning effort — pick o3-mini, o4-mini, or gpt-5 to enable.',
    };
  }

  if (provider === 'anthropic') {
    if (has(/claude-(3-7|sonnet-4|opus-4|haiku-4)/)) {
      return {
        supported: true,
        options: [
          { id: 'auto', label: 'Auto', hint: 'Off / Default' },
          { id: 'low', label: 'Low', hint: '1k budget' },
          { id: 'medium', label: 'Medium', hint: '4k budget' },
          { id: 'high', label: 'High', hint: '10k budget' },
          { id: 'xhigh', label: 'Extra High', hint: '20k budget' },
        ],
        description: 'Claude extended thinking token budget.',
      };
    }
    return {
      supported: false,
      options: [],
      description: 'Selected Claude models do not support extended thinking — pick Claude 4 or 3.7 Sonnet to enable.',
    };
  }

  if (provider === 'openrouter') {
    return {
      supported: true,
      options: [
        { id: 'auto', label: 'Auto', hint: 'Default' },
        { id: 'low', label: 'Low', hint: 'Fast' },
        { id: 'medium', label: 'Medium', hint: 'Balanced' },
        { id: 'high', label: 'High', hint: 'Deep' },
        { id: 'xhigh', label: 'Extra High', hint: 'Max' },
      ],
      description: 'OpenRouter unified reasoning.effort (applied to reasoning-capable models).',
    };
  }

  if (provider === 'deepseek') {
    if (has(/reasoner|r1/)) {
      return {
        supported: true,
        options: [
          { id: 'auto', label: 'Auto', hint: 'Default' },
          { id: 'low', label: 'Low', hint: 'Fast' },
          { id: 'medium', label: 'Medium', hint: 'Balanced' },
          { id: 'high', label: 'High', hint: 'Deep' },
        ],
        description: 'DeepSeek Reasoner thinking effort.',
      };
    }
    return {
      supported: false,
      options: [],
      description: 'deepseek-chat is a standard model — pick deepseek-reasoner to tune thinking effort.',
    };
  }

  // Local Ollama / LM Studio
  if (has(/deepseek-r1|qwen3|qwq|gpt-oss|reasoning|magistral/)) {
    return {
      supported: true,
      options: [
        { id: 'auto', label: 'Auto', hint: 'Default' },
        { id: 'low', label: 'Low', hint: 'Fast' },
        { id: 'medium', label: 'Medium', hint: 'Balanced' },
        { id: 'high', label: 'High', hint: 'Deep' },
      ],
      description: 'Local reasoning model thinking effort (deepseek-r1 / qwen3 / qwq).',
    };
  }
  return {
    supported: false,
    options: [],
    description: 'Standard local models do not expose thinking effort — pick deepseek-r1 or qwen3 to enable.',
  };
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
      'gemini-4-argon',
      'gemini-3.8-flash',
      'gemini-3.5-flash',
    ],
    proModels: [
      'gemini-4-carbon',
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-4-argon',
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
    fastModels: ['gpt-4.1-mini', 'o4-mini', 'gpt-4o-mini'],
    proModels: ['gpt-5', 'gpt-4.1', 'o3-mini', 'gpt-4o'],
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
    fastModels: ['qwen2.5-coder:7b', 'qwen3:8b', 'llama3.2'],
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
