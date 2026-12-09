/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FixedLang } from '../components/i18n';
import { OnboardingApp, skipToByok } from '../components/onboarding/OnboardingApp';
import { ByokForm } from '../components/onboarding/ByokForm';
import { DEFAULT_SETTINGS } from '../lib/types';

vi.mock('../lib/storage', async () => {
  const actual = await vi.importActual<typeof import('../lib/storage')>('../lib/storage');
  const store: Record<string, unknown> = {};
  const kv = {
    get: async (k: string) => store[k],
    set: async (k: string, v: unknown) => { store[k] = structuredClone(v); },
    remove: async (k: string) => { delete store[k]; },
  };
  return {
    ...actual,
    chromeKV: kv,
    loadSettings: () => actual.loadSettings(kv),
    saveSettings: (s: unknown) => actual.saveSettings(s as any, kv),
    onStorageChange: () => () => {},
    __store: store,
  };
});

vi.mock('../lib/messages', () => ({
  rpc: vi.fn(async () => ({ ok: false, error: 'offline' })),
}));

beforeEach(() => {
  vi.stubGlobal('chrome', {
    runtime: { getURL: (p: string) => `chrome-extension://ext/${p}`, openOptionsPage: vi.fn() },
    tabs: { create: vi.fn() },
    storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() }, local: { get: async () => ({}), set: async () => {} } },
    commands: { getAll: vi.fn(async () => []) },
  });
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((q: string) => ({
    matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('OnboardingApp', () => {
  it('skip jumps to the BYOK screen', async () => {
    expect(skipToByok()).toBe(3);
    render(<FixedLang lang="zh-CN"><OnboardingApp /></FixedLang>);
    // Headline is split into two block lines at the comma; textContent keeps the full sentence.
    const h1 = document.querySelector('[data-screen="1"] h1')!;
    expect(h1.textContent).toBe('长文读不完，重点抓不住。');
    expect([...h1.querySelectorAll('span')].map((n) => n.textContent)).toEqual(['长文读不完，', '重点抓不住。']);
    fireEvent.click(screen.getByRole('button', { name: '跳过' }));
    await waitFor(() => expect(screen.getByText('连上你的模型')).toBeTruthy());
    expect(document.querySelector('[data-step="3"]')).toBeTruthy();
  });
});

describe('ByokForm', () => {
  it('selecting a provider fills Base URL defaults and Ollama hides the key field', async () => {
    const onDone = vi.fn(), onLater = vi.fn();
    render(<FixedLang lang="en"><ByokForm onDone={onDone} onLater={onLater} /></FixedLang>);

    fireEvent.click(screen.getByRole('radio', { name: 'DeepSeek' }));
    // Base URL collapsed for presets — key field still visible
    expect(document.querySelector('[data-api-key]')).toBeTruthy();
    expect(document.querySelector('[data-base-url]')).toBeNull();
    expect(screen.getByRole('link', { name: /Get a key/i }).getAttribute('href')).toBe('https://platform.deepseek.com/api_keys');

    fireEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
    await waitFor(() => expect(document.querySelector('[data-api-key]')).toBeNull());

    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }));
    await waitFor(() => expect(document.querySelector('[data-base-url]')).toBeTruthy());
  });

  it('Done saves shared settings', async () => {
    const storage = await import('../lib/storage') as any;
    const onDone = vi.fn(), onLater = vi.fn();
    render(<FixedLang lang="en"><ByokForm onDone={onDone} onLater={onLater} /></FixedLang>);
    fireEvent.click(screen.getByRole('radio', { name: 'OpenAI' }));
    const key = document.querySelector('[data-api-key]') as HTMLInputElement;
    fireEvent.change(key, { target: { value: 'sk-onboard' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const saved = await storage.loadSettings();
    expect(saved.apiKey).toBe('sk-onboard');
    expect(saved.baseUrl).toBe(DEFAULT_SETTINGS.baseUrl);
  });
});
