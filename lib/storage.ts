/** All chrome.storage.local access goes through a tiny KV interface so logic stays testable. */
import { DEFAULT_SETTINGS, type Settings } from './types';
import { resolveSearchConfig } from './external-sources';

export interface KV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export const chromeKV: KV = {
  async get(k) { return (await chrome.storage?.local?.get?.(k))?.[k]; },
  async set(k, v) { await chrome.storage?.local?.set?.({ [k]: v }); },
  async remove(k) { await chrome.storage?.local?.remove?.(k); },
};

/** In-memory KV (tests). Values are cloned like chrome.storage does. */
export function memKV(): KV {
  const m = new Map<string, unknown>();
  return { get: async (k) => structuredClone(m.get(k)), set: async (k, v) => void m.set(k, structuredClone(v)), remove: async (k) => void m.delete(k) };
}

/** Storage keys (single source of truth). */
export const KEYS = {
  settings: 'settings',
  panelWidth: 'panelWidth',
  skills: 'skills',
  skillsRecent: 'skillsRecent',
  webSearchEnabled: 'webSearchEnabled',
} as const;

export async function loadSettings(kv: KV = chromeKV): Promise<Settings> {
  const raw = (await kv.get(KEYS.settings)) as Partial<Settings> | undefined;
  return { ...DEFAULT_SETTINGS, ...raw, search: resolveSearchConfig(raw?.search) };
}
export const saveSettings = (s: Settings, kv: KV = chromeKV) => kv.set(KEYS.settings, s);

export async function loadWebSearchEnabled(kv: KV = chromeKV): Promise<boolean> {
  return (await kv.get(KEYS.webSearchEnabled)) === true;
}
export const saveWebSearchEnabled = (enabled: boolean, kv: KV = chromeKV) => kv.set(KEYS.webSearchEnabled, enabled);

/** Subscribe to chrome.storage changes of the given keys; returns an unsubscribe function. */
export function onStorageChange(keys: string[], fn: () => void): () => void {
  const h = (c: Record<string, unknown>, area: string) => { if (area === 'local' && keys.some((k) => k in c)) fn(); };
  chrome.storage?.onChanged?.addListener?.(h);
  return () => chrome.storage?.onChanged?.removeListener?.(h);
}
