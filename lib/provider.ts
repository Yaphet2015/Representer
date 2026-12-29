/** Picks the real (pi durable) provider, or the mock one in dev builds, so callers never branch on it. */
import { runTurn, type InputModality } from './llm';
import type { Usage } from '@earendil-works/pi-ai';
import { defineExtension } from '@earendil-works/pi-durable';
import { OutputTruncated, MAX_OUTPUT_CEILING, maxOutputFor, isMaxTokensError, SAFE_MAX_OUTPUT } from './budget';
import { OVERVIEW_INLINE_MAX, OverviewIncomplete, runOverviewAgent, ToolsUnsupported, type OverviewStatus } from './overview-agent';
import { extractNotes, notesInput, sectionPlan } from './chunked-overview';
import { AbortError } from './abort';
import { mockOverviewAgent, mockStream, useMock } from './mock';
import { summarizeWithSteps } from './steps';
import { messages, type Lang } from './i18n';
import { pageTools, readTools } from './page-tools';
import { isInline, MAX_PAGE_CHARS } from './attachment';
import { isImageInputRejected, inspectPdfPageTools, rejectUnsupportedVision, VisionUnsupportedError, type PdfVisualSession } from './pdf-visual';
import { chatSystem, overviewAgentInstructions, summaryInstructions, summaryInput } from './prompts';
import type { ChatMessage, ExtractedTab, Settings, Summary } from './types';
import type { SourceCollector } from './external-sources';
import { externalChatTools } from './external-tools';
import { isSearchConfigured } from './web-search';

export interface Provider {
  /** `onDelta` receives the raw JSON text as the model writes it (a provider that does not stream just never calls it) */
  summarize(title: string, url: string, content: string, signal?: AbortSignal, onDelta?: (t: string) => void, onThinking?: (t: string) => void, more?: SummarizeHooks): Promise<Summary>;
  /** `summary` is null when there is no overview: the page is then an attachment the model reads on demand */
  chat(ctx: ChatContext, history: ChatMessage[], input: string, onDelta: (t: string) => void, signal?: AbortSignal): Promise<string>;
}

export interface ChatContext { title: string; summary: Summary | null; content: string; visual?: PdfVisualSession; attachedTabs?: readonly ExtractedTab[]; sources?: SourceCollector }

export interface SummarizeHooks {
  /** the overview agent hands over the summary built so far after each accepted piece */
  onPartial?: (s: Summary) => void;
  /** what the agent is doing besides thinking: reading the page, or repairing a rejected piece */
  onStatus?: (s: OverviewStatus) => void;
  /** token usage of each model reply (for measurement) */
  onUsage?: (u: Usage) => void;
  /** PDF page-image session; ordinary webpages omit this */
  visual?: PdfVisualSession;
}

/** output cap of one chunk-notes call (no reasoning: the notes alone) */
const EXTRACT_MAX_OUTPUT = 8192;

export function providerFor(s: Settings, lang: Lang = 'zh-CN'): Provider {
  // Mock mode is a dev-only tool: production builds ignore the stored flag and drop the mock code.
  const dev = import.meta.env?.DEV;
  if (useMock(dev ? s : { ...s, mock: false })) {
    if (dev) return { summarize: (title, _url, content, signal, _onDelta, onThinking, more = {}) => mockOverviewAgent(title, lang, signal, content, onThinking, more), chat: (_c, _h, input, onDelta, signal) => mockStream(input, onDelta, signal, 30, lang) };
    const fail = () => Promise.reject(new Error(messages(lang).noApiKey));
    return { summarize: fail, chat: fail };
  }
  return {
    summarize: async (title, url, content, signal, onDelta, onThinking, more = {}) => {
      const visual = more.visual;
      try {
        // a long page: its chunks are read in parallel first (reasoning off; only progress is shown), then the agent
        // writes the overview from their notes
        let input: string | undefined;
        let minSections: number | undefined;
        if (content.length > OVERVIEW_INLINE_MAX) {
          const { notes, chunks } = await extractNotes({
            title, content, replyLanguage: messages(lang).replyLanguage, signal, onProgress: (read, total) => more.onStatus?.({ read, total }),
          }, { extract: (instructions, history, input, sig) => runTurn(s, instructions, history, input, undefined, sig, null, undefined, { reasoning: 'off', maxTokens: EXTRACT_MAX_OUTPUT, onUsage: more.onUsage }) });
          input = notesInput(title, url, content, notes, chunks);
          minSections = sectionPlan(chunks.length, { chunks }).groups.length;
          more.onStatus?.(null);
        }
        return await runOverviewAgent({
          instructions: overviewAgentInstructions(lang, s.systemPrompt, { long: !!input }), title, url, content, model: s.model, signal, input, minSections,
          onPartial: more.onPartial, onStatus: more.onStatus, visual,
        }, { turn: (instructions, turnInput, tools, sig, maxTokens, onStop, onToolArgs) =>
          runVisualTurn(s, lang, visual, more, instructions, turnInput, tools, sig, maxTokens, onStop, onToolArgs, onThinking) });
      } catch (e) {
        if (e instanceof AbortError || signal?.aborted) throw e;
        if (e instanceof VisionUnsupportedError) throw e;
        if (visual && e instanceof ToolsUnsupported) {
          more.onStatus?.({ vision: 'unsupported', reason: messages(lang).visionToolsUnsupported });
          rejectUnsupportedVision(visual, messages(lang).visionToolsUnsupported);
        }
        if (!(e instanceof ToolsUnsupported)) throw friendly(e, lang);
      }
      // a model without tool calling: the single JSON reply, but never parsed when it was cut off
      try {
        return await summarizeWithSteps(content, (feedback, attemptSignal, delta, thinking) => singleCall(s, lang, feedback ? `${summaryInput(title, url, content)}\n\n${feedback}` : summaryInput(title, url, content), delta, attemptSignal, thinking), signal, onDelta, onThinking);
      } catch (e) {
        if (e instanceof AbortError || signal?.aborted) throw e;
        throw friendly(e, lang);
      }
    },
    chat: (c, history, input, onDelta, signal) => runVisualChat(s, lang, c, history, input, onDelta, signal),
  };
}

function modalitiesOf(visual?: PdfVisualSession): readonly InputModality[] {
  return visual && visual.vision().kind !== 'unsupported' ? ['text', 'image'] : ['text'];
}

async function runVisualTurn(s: Settings, lang: Lang, visual: PdfVisualSession | undefined, more: SummarizeHooks, instructions: string, input: string, tools: Parameters<typeof runTurn>[6], sig: AbortSignal, maxTokens: number, onStop: (reason: string) => void, onToolArgs: (name: string, args: unknown) => void, onThinking?: (t: string) => void): Promise<string> {
  try {
    return await runTurn(s, instructions, [], input, undefined, sig, tools, onThinking, { maxTokens, onStop, onToolArgs, onUsage: more.onUsage, reasoning: input ? 'off' : 'low', modalities: modalitiesOf(visual) });
  } catch (e) {
    if (!visual || visual.vision().kind === 'unsupported' || !isImageInputRejected(e)) throw e;
    more.onStatus?.({ vision: 'unsupported', reason: messages(lang).visionUnsupported });
    rejectUnsupportedVision(visual, messages(lang).visionUnsupported);
  }
}

export function chatTools(c: ChatContext, s?: Settings, signal?: AbortSignal) {
  const inspect = c.visual ? inspectPdfPageTools(c.visual) : [];
  const page = !c.summary && !isInline(c.content.slice(0, MAX_PAGE_CHARS)) ? readTools(c.content.slice(0, MAX_PAGE_CHARS)) : [];
  const ext = externalChatTools({
    searchConfig: s?.search,
    attachedTabs: c.attachedTabs,
    sources: c.sources,
    signal,
  });
  if (!inspect.length && !page.length && !ext.length) return c.summary ? null : pageTools(c.content);
  return defineExtension({ name: 'chat-tools', tools: [...page, ...inspect, ...ext] });
}

async function runVisualChat(s: Settings, lang: Lang, c: ChatContext, history: ChatMessage[], input: string, onDelta: (t: string) => void, signal?: AbortSignal): Promise<string> {
  const tools = chatTools(c, s, signal);
  const instructions = chatSystem(c.title, c.summary, c.content, s.systemPrompt, c.visual?.prompt(), {
    webSearch: isSearchConfigured(s.search),
    attachedTabs: c.attachedTabs,
  });
  try {
    return await runTurn(s, instructions, history, input, onDelta, signal, tools, undefined, { modalities: modalitiesOf(c.visual) });
  } catch (e) {
    if (!c.visual || c.visual.vision().kind === 'unsupported' || !isImageInputRejected(e)) throw e;
    rejectUnsupportedVision(c.visual, messages(lang).visionUnsupported);
  }
}

/** One JSON reply. Cut off (stop reason "length"): try again with twice the budget, up to two more times. */
async function singleCall(s: Settings, lang: Lang, input: string, onDelta?: (t: string) => void, signal?: AbortSignal, onThinking?: (t: string) => void): Promise<string> {
  let budget = maxOutputFor(s.model);
  for (let attempt = 0; ; attempt++) {
    try {
      // a retry is not streamed: the panel keeps the first attempt's partial overview until the answer is complete
      return await runTurn(s, summaryInstructions(lang, s.systemPrompt), [], input, attempt ? undefined : onDelta, signal, undefined, onThinking, { maxTokens: budget, failOnLength: true });
    } catch (e) {
      if (signal?.aborted) throw new AbortError();
      if (isMaxTokensError(e) && budget > SAFE_MAX_OUTPUT) { budget = SAFE_MAX_OUTPUT; continue; }
      if (!(e instanceof OutputTruncated) || attempt >= 2 || budget >= MAX_OUTPUT_CEILING) throw e;
      budget = Math.min(budget * 2, MAX_OUTPUT_CEILING);
    }
  }
}

/** What the panel shows when no overview came out: never a parser message or raw model output. */
function friendly(e: unknown, lang: Lang): Error {
  const t = messages(lang);
  if (e instanceof VisionUnsupportedError) return e;
  if (e instanceof OutputTruncated || e instanceof OverviewIncomplete || e instanceof SyntaxError || /JSON|Missing "overview"|Invalid summary/.test(String((e as any)?.message))) return new Error(t.overviewIncomplete);
  return e instanceof Error ? e : new Error(String(e));
}
