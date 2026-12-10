import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetModules(); });

function stubWorker() {
  const onMessage: Array<(msg: unknown, sender: object, reply: (r: unknown) => void) => unknown> = [];
  const onInstalled: Array<(details: { reason: string }) => void> = [];
  const event = () => ({ addListener: vi.fn() });
  const pending = () => new Promise<never>(() => {});
  const tabsCreate = vi.fn(async () => ({ id: 1 }));
  const getURL = vi.fn((path: string) => `chrome-extension://ext/${path}`);
  vi.stubEnv('VITE_RP_ENTRY_DIAG', '0');
  vi.stubGlobal('defineBackground', (main: () => void) => main);
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'ext',
      onMessage: { addListener: (f: (typeof onMessage)[number]) => onMessage.push(f) },
      onConnect: event(),
      onInstalled: { addListener: (f: (typeof onInstalled)[number]) => onInstalled.push(f) },
      sendMessage: async () => {},
      getURL,
      openOptionsPage: vi.fn(async () => {}),
    },
    storage: { local: { get: vi.fn(pending) }, session: { get: vi.fn(pending), set: async () => {}, remove: async () => {} } },
    action: { onClicked: event(), setBadgeText: async () => {}, setTitle: async () => {} },
    commands: { onCommand: { addListener: vi.fn() } },
    sidePanel: { setOptions: vi.fn(pending), setPanelBehavior: vi.fn(pending), open: vi.fn(async () => {}),
      onClosed: { addListener: vi.fn() }, onOpened: { addListener: vi.fn() } },
    tabs: { create: tabsCreate, get: async (id: number) => ({ id, active: true }), onUpdated: event(), onRemoved: event(), query: vi.fn(), sendMessage: async () => {} },
    scripting: { executeScript: vi.fn() },
  });
  return { onInstalled, tabsCreate, getURL };
}

it('opens the onboarding page only on first install, not on update', async () => {
  const { onInstalled, tabsCreate, getURL } = stubWorker();
  const start: unknown = (await import('../entrypoints/background')).default;
  expect(typeof start).toBe('function');
  if (typeof start !== 'function') throw new Error('Worker main must be synchronous');
  expect(start()).toBeUndefined();
  expect(onInstalled).toHaveLength(1);

  onInstalled[0]!({ reason: 'update' });
  expect(tabsCreate).not.toHaveBeenCalled();

  onInstalled[0]!({ reason: 'install' });
  expect(getURL).toHaveBeenCalledWith('onboarding.html');
  expect(tabsCreate).toHaveBeenCalledExactlyOnceWith({ url: 'chrome-extension://ext/onboarding.html' });
});
