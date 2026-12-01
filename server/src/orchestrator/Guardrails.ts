export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

const MODEL_PRICING_PER_MILLION: Record<string, { input: number; output: number }> = {
  // Google Gemini
  'gemini-3.5-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-3.5-flash': { input: 0.3, output: 1.2 },
  'gemini-3.8-flash': { input: 0.35, output: 1.5 },
  'gemini-4-hydrogen': { input: 0.2, output: 0.8 },
  'gemini-4-neon': { input: 1.25, output: 5.0 },
  'gemini-4-carbon': { input: 2.5, output: 10.0 },
  // OpenAI
  'gpt-4.1-nano': { input: 0.1, output: 0.4 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4.1': { input: 2.0, output: 8.0 },
  'gpt-4o': { input: 2.5, output: 10.0 },
  'o3-mini': { input: 1.1, output: 4.4 },
  // Anthropic Claude
  'claude-haiku-4-5': { input: 0.8, output: 4.0 },
  'claude-3-5-haiku-latest': { input: 0.8, output: 4.0 },
  'claude-sonnet-4-5': { input: 3.0, output: 15.0 },
  'claude-3-7-sonnet-latest': { input: 3.0, output: 15.0 },
  'claude-opus-4-1': { input: 15.0, output: 75.0 },
  // DeepSeek
  'deepseek-chat': { input: 0.27, output: 1.1 },
  'deepseek-reasoner': { input: 0.55, output: 2.19 },
  // Local / Demo
  demo: { input: 0, output: 0 },
  'demo-sim': { input: 0, output: 0 },
};

export function estimateTokenCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  isLocal = false
): TokenUsage {
  if (isLocal || model.startsWith('ollama:') || model.includes(':')) {
    return {
      inputTokens: Math.max(0, inputTokens),
      outputTokens: Math.max(0, outputTokens),
      totalTokens: Math.max(0, inputTokens) + Math.max(0, outputTokens),
      estimatedCostUsd: 0,
    };
  }
  const rates = MODEL_PRICING_PER_MILLION[model] ?? { input: 0.5, output: 2.0 };
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * rates.input +
    (Math.max(0, outputTokens) / 1_000_000) * rates.output;
  return {
    inputTokens: Math.max(0, inputTokens),
    outputTokens: Math.max(0, outputTokens),
    totalTokens: Math.max(0, inputTokens) + Math.max(0, outputTokens),
    estimatedCostUsd: Number(cost.toFixed(6)),
  };
}

export function checkBudgetCap(
  currentCostUsd: number,
  budgetCapUsd: number
): { allowed: boolean; remainingUsd: number; percentUsed: number } {
  if (budgetCapUsd <= 0) {
    return {
      allowed: true,
      remainingUsd: Number.POSITIVE_INFINITY,
      percentUsed: 0,
    };
  }
  const safeCap = Math.max(0.01, budgetCapUsd);
  const remainingUsd = Math.max(0, Number((safeCap - currentCostUsd).toFixed(6)));
  const percentUsed = Math.min(100, Math.round((currentCostUsd / safeCap) * 100));
  return {
    allowed: currentCostUsd < safeCap,
    remainingUsd,
    percentUsed,
  };
}

export function checkRevisionLoop(
  revisionCount: number,
  maxLoopTurns: number
): { shouldEscalate: boolean; remainingTurns: number } {
  const safeMax = Math.max(1, maxLoopTurns);
  return {
    shouldEscalate: revisionCount >= safeMax,
    remainingTurns: Math.max(0, safeMax - revisionCount),
  };
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}
