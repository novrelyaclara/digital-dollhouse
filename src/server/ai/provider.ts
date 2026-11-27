/**
 * LLM provider abstraction. The assistant never depends on a specific vendor, and an
 * LLM is only ever used to *phrase* answers from facts the deterministic engine computed.
 * It cannot create, change or delete user data.
 */

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmProvider {
  readonly name: string;
  complete(input: { system: string; messages: ChatTurn[]; maxTokens?: number }): Promise<string>;
}

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 20_000,
  ) {}

  async complete(input: { system: string; messages: ChatTurn[]; maxTokens?: number }): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({ model: this.model, max_tokens: input.maxTokens ?? 700, system: input.system, messages: input.messages }),
      });
      if (!res.ok) throw new Error(`Anthropic API error ${res.status}`);
      const data = (await res.json()) as { content?: { type: string; text?: string }[] };
      const text = (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n').trim();
      if (!text) throw new Error('Empty response from Anthropic API');
      return text;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Build the configured provider, or null to use the deterministic engine alone. */
export function providerFromEnv(env: NodeJS.ProcessEnv = process.env): LlmProvider | null {
  const key = env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  return new AnthropicProvider(key, env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5');
}
