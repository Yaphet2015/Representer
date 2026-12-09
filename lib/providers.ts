/** Known OpenAI-compatible providers for BYOK setup (options + onboarding). */
export type ProviderId = 'openai' | 'openrouter' | 'deepseek' | 'ollama' | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  /** Display label (language-neutral brand names, except 自定义 which is localized in UI). */
  label: string;
  baseUrl: string;
  defaultModel: string;
  /** Official page to create an API key; null when no key is needed / unknown. */
  keyUrl: string | null;
}

export const PROVIDERS: readonly ProviderPreset[] = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini', keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini', keyUrl: 'https://openrouter.ai/keys' },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat', keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'ollama', label: 'Ollama', baseUrl: 'http://localhost:11434/v1', defaultModel: 'llama3.2', keyUrl: null },
  { id: 'custom', label: 'custom', baseUrl: '', defaultModel: 'gpt-4o-mini', keyUrl: null },
] as const;

export function providerById(id: ProviderId): ProviderPreset {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[PROVIDERS.length - 1]!;
}

/** Match a saved Base URL to a known provider (custom when none match). */
export function matchProvider(baseUrl: string): ProviderId {
  const n = baseUrl.replace(/\/+$/, '').toLowerCase();
  for (const p of PROVIDERS) {
    if (p.id === 'custom') continue;
    if (n === p.baseUrl.replace(/\/+$/, '').toLowerCase()) return p.id;
  }
  return 'custom';
}

/** Settings patch when the user picks a provider chip. Custom keeps the current URL/model. */
export function settingsForProvider(
  id: ProviderId,
  current: { baseUrl: string; model: string },
): { baseUrl: string; model: string } {
  if (id === 'custom') return { baseUrl: current.baseUrl || 'https://api.openai.com/v1', model: current.model || 'gpt-4o-mini' };
  const p = providerById(id);
  return { baseUrl: p.baseUrl, model: p.defaultModel };
}
