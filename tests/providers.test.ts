import { describe, expect, it } from 'vitest';
import { matchProvider, PROVIDERS, providerById, settingsForProvider } from '../lib/providers';

describe('providers', () => {
  it('lists the five BYOK choices with official key pages where needed', () => {
    expect(PROVIDERS.map((p) => p.id)).toEqual(['openai', 'openrouter', 'deepseek', 'ollama', 'custom']);
    expect(providerById('openai').keyUrl).toBe('https://platform.openai.com/api-keys');
    expect(providerById('openrouter').keyUrl).toBe('https://openrouter.ai/keys');
    expect(providerById('deepseek').keyUrl).toBe('https://platform.deepseek.com/api_keys');
    expect(providerById('ollama').keyUrl).toBeNull();
    expect(providerById('ollama').baseUrl).toContain('localhost:11434');
  });

  it('fills base URL and default model when a preset is selected', () => {
    expect(settingsForProvider('deepseek', { baseUrl: 'x', model: 'y' })).toEqual({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    });
    expect(settingsForProvider('custom', { baseUrl: 'https://my.proxy/v1', model: 'mine' })).toEqual({
      baseUrl: 'https://my.proxy/v1',
      model: 'mine',
    });
  });

  it('matches a saved Base URL back to a provider', () => {
    expect(matchProvider('https://api.openai.com/v1')).toBe('openai');
    expect(matchProvider('https://api.openai.com/v1/')).toBe('openai');
    expect(matchProvider('http://localhost:11434/v1')).toBe('ollama');
    expect(matchProvider('https://example.com/v1')).toBe('custom');
  });
});
