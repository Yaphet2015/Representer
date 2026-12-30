// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LangProvider } from '../components/i18n';
import { SourceStrip } from '../components/SourceStrip';
import { Chat } from '../components/Chat';
import { PdfChat } from '../components/pdf/PdfChat';
import type { AttachedTab, ExternalSource } from '../lib/types';

const openTabsFixture: AttachedTab[] = [
  { tabId: 101, title: 'GitHub PR #42', url: 'https://github.com/org/repo/pull/42' },
  { tabId: 102, title: 'MDN Fetch API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API' },
];

const storageMap = new Map<string, unknown>();
const postedRequests: any[] = [];
let portMessageHandler: ((msg: any) => void) | null = null;

beforeEach(() => {
  storageMap.clear();
  postedRequests.length = 0;
  portMessageHandler = null;
  (globalThis as any).chrome = {
    i18n: { getUILanguage: () => 'zh-CN' },
    storage: {
      local: {
        get: vi.fn(async (k: string) => ({ [k]: storageMap.get(k) })),
        set: vi.fn(async (obj: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(obj)) storageMap.set(k, v);
        }),
        remove: vi.fn(async (k: string) => { storageMap.delete(k); }),
      },
      onChanged: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
    },
    runtime: {
      sendMessage: vi.fn(async (msg: any) => {
        if (msg.type === 'getSessions') {
          return { ok: true, state: { active: 'main', sessions: [{ id: 'main', messages: [] }] } };
        }
        if (msg.type === 'listOpenTabs') {
          return { ok: true, tabs: openTabsFixture };
        }
        return { ok: true };
      }),
      connect: vi.fn(() => ({
        onMessage: { addListener: (fn: any) => { portMessageHandler = fn; } },
        onDisconnect: { addListener: vi.fn() },
        postMessage: (req: any) => { postedRequests.push(req); },
        disconnect: vi.fn(),
      })),
    },
  };
});

afterEach(() => cleanup());

describe('SourceStrip', () => {
  it('renders grouped summary counts and expands/collapses details', () => {
    const sources: ExternalSource[] = [
      { id: 's1', kind: 'web_search', title: 'DuckDuckGo Result', url: 'https://docs.example.com/a', snippet: 'Key fact A' },
      { id: 's2', kind: 'web_fetch', title: 'Fetched Page', url: 'https://blog.example.com/b', snippet: 'Excerpt B' },
      { id: 's3', kind: 'tab', tabId: 101, title: 'GitHub PR #42', url: 'https://github.com/org/repo/pull/42', snippet: 'PR diff summary' },
    ];
    const { container } = render(
      <LangProvider>
        <SourceStrip sources={sources} />
      </LangProvider>,
    );

    const toggle = container.querySelector('[data-source-toggle]') as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('联网 · 2 条');
    expect(toggle.textContent).toContain('Tab · 1 个');
    expect(container.querySelector('[data-source-list]')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const list = container.querySelector('[data-source-list]');
    expect(list).toBeTruthy();
    expect(list?.textContent).toContain('DuckDuckGo Result');
    expect(list?.textContent).toContain('GitHub PR #42');
    const link = list?.querySelector('a[href="https://docs.example.com/a"]');
    expect(link).toBeTruthy();
  });
});

describe('Chat external search & @Tab UI', () => {
  it('has no web search toggle, attaches/removes @Tab chips, sends them in ChatRequest, and shows SourceStrip', async () => {
    const { container } = render(
      <LangProvider>
        <Chat
          url="https://example.com/article"
          pageTitle="Article"
          hasSummary={true}
          getPage={async () => ({ title: 'Article', content: 'body' })}
        />
      </LangProvider>,
    );

    await waitFor(() => expect(container.querySelector('[data-tab-btn]')).toBeTruthy());
    expect(container.querySelector('[data-web-toggle]')).toBeNull();
    expect(screen.queryByRole('button', { name: /联网|Public web/i })).toBeNull();
    expect(container.querySelector('[data-plus]')).toBeTruthy();
    expect(container.querySelector('[data-send]')).toBeTruthy();

    // Open @Tab picker by typing '@'
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '对比一下 @git' } });

    await waitFor(() => expect(container.querySelector('[data-tab-picker]')).toBeTruthy());
    expect(screen.getByText('GitHub PR #42')).toBeTruthy();
    expect(screen.queryByText('MDN Fetch API')).toBeNull();

    // Pick GitHub tab → chip appears and @git is stripped
    fireEvent.click(screen.getByText('GitHub PR #42'));
    expect(container.querySelector('[data-tab-chip="101"]')).toBeTruthy();
    expect(textarea.value).toBe('对比一下 ');

    // Also attach second tab via button and remove it
    fireEvent.click(container.querySelector('[data-tab-btn]') as HTMLButtonElement);
    await waitFor(() => expect(screen.getByText('MDN Fetch API')).toBeTruthy());
    fireEvent.click(screen.getByText('MDN Fetch API'));
    expect(container.querySelector('[data-tab-chip="102"]')).toBeTruthy();
    const removeMdn = container.querySelector('[data-tab-chip="102"] button') as HTMLButtonElement;
    fireEvent.click(removeMdn);
    expect(container.querySelector('[data-tab-chip="102"]')).toBeNull();

    // Send message → ChatRequest includes attachedTabIds: [101], chips cleared
    fireEvent.click(container.querySelector('[data-send]') as HTMLButtonElement);
    await waitFor(() => expect(postedRequests.length).toBe(1));
    expect(postedRequests[0]).toMatchObject({
      url: 'https://example.com/article',
      text: '对比一下',
      attachedTabIds: [101],
    });
    expect(postedRequests[0]).not.toHaveProperty('webSearch');
    expect(container.querySelector('[data-tab-chip="101"]')).toBeNull();

    // Receive live sources + done event → SourceStrip renders on assistant message
    portMessageHandler?.({
      sources: [
        { id: 'tab_101', kind: 'tab', tabId: 101, title: 'GitHub PR #42', url: 'https://github.com/org/repo/pull/42' },
        { id: 'src_2', kind: 'web_fetch', title: 'External Doc', url: 'https://docs.example.com/' },
      ],
    });
    portMessageHandler?.({ done: true, text: '这是结合外部来源的回答。' });

    await waitFor(() => expect(container.querySelector('[data-source-strip]')).toBeTruthy());
    expect(container.querySelector('[data-source-toggle]')?.textContent).toContain('联网 · 1 条');
    expect(container.querySelector('[data-source-toggle]')?.textContent).toContain('Tab · 1 个');
  });
});

describe('PDF chat default public web UI', () => {
  it('shows no web search toggle and sends chat without a toggle flag', async () => {
    const validate = vi.fn(async () => {});
    const { container } = render(
      <LangProvider>
        <PdfChat url="https://example.com/doc.pdf" validate={validate} />
      </LangProvider>,
    );
    expect(container.querySelector('[data-web-toggle]')).toBeNull();
    expect(screen.queryByRole('button', { name: /联网|Public web/i })).toBeNull();
    expect(container.querySelector('[data-tab-btn]')).toBeTruthy();
    fireEvent.change(container.querySelector('textarea')!, { target: { value: 'Read https://example.com/public' } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(postedRequests.length).toBe(1));
    expect(validate).toHaveBeenCalled();
    expect(postedRequests[0]).not.toHaveProperty('webSearch');
  });
});

describe('Search error visibility', () => {
  it('shows a rate-limit error even when the source strip is collapsed', () => {
    const { container } = render(
      <LangProvider>
        <SourceStrip sources={[{
          id: 'error-1', kind: 'web_search', title: 'DuckDuckGo',
          url: 'https://html.duckduckgo.com/html/?q=test', status: 'error',
          snippet: 'DuckDuckGo web search was rate-limited (HTTP 429).',
        }]} />
      </LangProvider>,
    );
    expect(container.querySelector('[data-source-toggle]')?.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('status').textContent).toContain('HTTP 429');
  });
});
