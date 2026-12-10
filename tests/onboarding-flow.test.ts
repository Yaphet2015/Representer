import { describe, expect, it } from 'vitest';
import { nextStep, skipToByok } from '../components/onboarding/OnboardingApp';
import { settingsForProvider } from '../lib/providers';
import { isLocalUrl } from '../lib/url';
import { DEFAULT_SETTINGS } from '../lib/types';
import { memKV, saveSettings, loadSettings, KEYS } from '../lib/storage';

describe('onboarding step helpers', () => {
  it('advances 1 → 2 → 3 and skip jumps straight to 3', () => {
    expect(nextStep(1)).toBe(2);
    expect(nextStep(2)).toBe(3);
    expect(nextStep(3)).toBe(3);
    expect(skipToByok()).toBe(3);
  });
});

describe('onboarding BYOK save path', () => {
  it('writing settings through the shared storage is what the options page reads', async () => {
    const kv = memKV();
    const patch = settingsForProvider('openrouter', DEFAULT_SETTINGS);
    const next = { ...DEFAULT_SETTINGS, ...patch, apiKey: 'sk-test' };
    await saveSettings(next, kv);
    expect(await loadSettings(kv)).toMatchObject({
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
      apiKey: 'sk-test',
    });
    expect(await kv.get(KEYS.settings)).toMatchObject({ apiKey: 'sk-test' });
  });

  it('local Ollama URLs hide the need for an API key', () => {
    const { baseUrl } = settingsForProvider('ollama', DEFAULT_SETTINGS);
    expect(isLocalUrl(baseUrl)).toBe(true);
  });
});
