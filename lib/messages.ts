/** Typed message contract between the content script / options page and the background worker. */
import type { CachedSummary } from './cache';
import type { OverviewStatus } from './overview-agent';
import type { VisualInspectReport } from './pdf-visual';
import type { TestResult } from './models';
import type { SessionsState } from './sessions';
import type { AttachedTab, ExternalSource, Settings, Summary } from './types';
import type { Anchors } from './locate';

/** request → response payload, keyed by message type */
export interface Api {
  getCached: { req: { url: string; /** pageHash of the page text: a summary of other text is not returned */ hash?: string }; res: { cached: CachedSummary | null } };
  summarize: { req: { url: string; title: string; content: string; force: boolean; anchors?: Anchors }; res: { summary: Summary; anchors?: Anchors } | { cancelled: true } };
  /** abort the running summarize of this page (no cache write, no error) */
  cancelSummarize: { req: { url: string }; res: {} };
  getShortcut: { req: {}; res: { shortcut: string } };
  listModels: { req: { settings: Pick<Settings, 'baseUrl' | 'apiKey'> }; res: { models: string[] } };
  testConnection: { req: { settings: Settings }; res: { result: TestResult } };
  getSessions: { req: { url: string }; res: { state: SessionsState } };
  forkSession: { req: { url: string; from: string }; res: { state: SessionsState; id: string } };
  newSession: { req: { url: string }; res: { state: SessionsState; id: string } };
  closeSession: { req: { url: string; id: string }; res: { state: SessionsState } };
  setActiveSession: { req: { url: string; id: string }; res: { state: SessionsState } };
  /** List readable http(s) tabs in the current window for explicit @Tab attachment. */
  listOpenTabs: { req: { excludeUrl?: string }; res: { tabs: AttachedTab[] } };
  /** Content scripts cannot call openOptionsPage; the worker opens the options page. */
  openOptions: { req: {}; res: {} };
}
export type MsgType = keyof Api;
export type Request = { [K in MsgType]: { type: K } & Api[K]['req'] }[MsgType];
export type Reply<K extends MsgType> = ({ ok: true } & Api[K]['res']) | { ok: false; error: string };

/** Content → background message telling a tab to toggle the overlay. */
export const TOGGLE = { type: 'toggle' } as const;

/** Call the background. Resolves with the typed reply (never rejects on handler errors). */
export async function rpc<K extends MsgType>(type: K, req: Api[K]['req']): Promise<Reply<K>> {
  try {
    return ((await chrome.runtime.sendMessage({ type, ...req })) as Reply<K>) ?? { ok: false, error: 'No response' };
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

/** Streaming chat over a long-lived port. */
export const CHAT_PORT = 'chat';
/** `page` is sent when the page has no summary: its text becomes the chat's attachment */
export interface ChatRequest {
  url: string;
  text: string;
  sid: string;
  label?: string;
  page?: { title: string; content: string };
  webSearch?: boolean;
  attachedTabIds?: number[];
}
export type ChatEvent =
  | { delta: string }
  | { sources: ExternalSource[] }
  | { done: true; text?: string; sources?: ExternalSource[] }
  | { error: string };

/**
 * Streaming overview over a long-lived port: the tab sends one SummaryRequest, the background answers with the model's
 * raw JSON as `delta`s (read progressively by lib/partial-json.ts), then exactly one of done / cancelled / error.
 * `done` carries the parsed, cached result, which is what the panel keeps. Disconnecting the port cancels the run.
 */
export const SUMMARY_PORT = 'summary';
export interface SummaryRequest { url: string; title: string; content: string; force: boolean; anchors?: Anchors }
/** `thinking`: the model's reasoning as it streams, for the status row only (never part of the summary or the cache) */
export type SummaryEvent = { delta: string } | { thinking: string } | { partial: Summary } | { status: OverviewStatus } | { done: true; summary: Summary; anchors?: Anchors; visualInspect?: VisualInspectReport } | { cancelled: true } | { error: string };
