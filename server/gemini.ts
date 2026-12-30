import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export interface LiveGeminiCallResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

export async function callGeminiWithTimeout(params: {
  model: string;
  prompt: string;
  systemInstruction?: string;
  timeoutMs: number;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
}): Promise<LiveGeminiCallResult> {
  const ai = getGeminiClient();
  const startedAt = Date.now();

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      const err = new Error(`Provider timeout exceeded (${params.timeoutMs}ms).`);
      err.name = 'GatewayTimeoutError';
      reject(err);
    }, params.timeoutMs);
  });

  try {
    const requestPromise = ai.interactions.create({
      model: params.model,
      input: params.prompt,
      system_instruction: params.systemInstruction,
      generation_config: params.thinkingLevel
        ? { thinking_level: params.thinkingLevel }
        : undefined,
      store: false,
    });

    const interaction = await Promise.race([requestPromise, timeoutPromise]);
    const text = (interaction.output_text ?? '').trim();
    const latencyMs = Math.max(1, Date.now() - startedAt);

    // Prefer API usage metadata if present, otherwise derive accurate estimate from text length
    const usage = (interaction as { usage?: { input_tokens?: number; output_tokens?: number; total_input_tokens?: number; total_output_tokens?: number } }).usage;
    const inputTokens =
      usage?.input_tokens ??
      usage?.total_input_tokens ??
      estimateTokens(`${params.systemInstruction ?? ''} ${params.prompt}`);
    const outputTokens =
      usage?.output_tokens ??
      usage?.total_output_tokens ??
      estimateTokens(text);

    return {
      text: text || '(No text output returned.)',
      inputTokens,
      outputTokens,
      latencyMs,
    };
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}
