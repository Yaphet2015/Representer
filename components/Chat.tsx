import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang, useT } from './i18n';
import { CHAT_PORT, rpc, type ChatEvent, type ChatRequest } from '@/lib/messages';
import { chromeKV, KEYS, onStorageChange } from '@/lib/storage';
import { getSession, MAIN_ID, parseNew, parseSide, sessionLabel, type SessionsState } from '@/lib/sessions';
import { createSkillStore, localizeSkill, renderTemplate, type Skill } from '@/lib/skills';
import { MAX_ATTACHED_TABS } from '@/lib/tabs-context';
import type { AttachedTab, ChatMessage } from '@/lib/types';
import { SessionChips } from './SessionChips';
import { Composer } from './Composer';
import { Markdown } from './Markdown';
import { CopyButton } from './CopyButton';
import { SourceStrip } from './SourceStrip';
import { messageMarkdown } from '@/lib/copy';
import { SettingsLead } from './Capsule';
import { quickItems, slashItems, type SlashItem } from './SlashMenu';


/** Skill chip label: icon, name, and the user's text after a language-appropriate separator. */
export function skillRunLabel(s: Pick<Skill, 'icon' | 'name'>, rawInput: string, sep: string): string {
  return `${s.icon ? s.icon + ' ' : ''}${s.name}${rawInput.trim() ? sep + rawInput.trim() : ''}`;
}

export function Chat({ url, pageTitle, disabled = false, hasSummary, getPage, scrollRef, draft, onDraftUsed }: { url: string; pageTitle: string; disabled?: boolean; /** without a summary the page text goes along with each message and serves as the attachment */ hasSummary: boolean; getPage: () => Promise<{ title: string; content: string }>; /** the messages scroller, so the panel can follow the reader's scrolling (floating capsule) */ scrollRef?: (el: HTMLDivElement | null) => void; /** text to put into the input (never sent for the user) */ draft?: { text: string; id: number } | null; onDraftUsed?: () => void }) {
  const t = useT();
  const [state, setState] = useState<SessionsState | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [webSearch, setWebSearch] = useState(false);
  const [attachedTabs, setAttachedTabs] = useState<AttachedTab[]>([]);
  const [openTabs, setOpenTabs] = useState<AttachedTab[]>([]);
  const [openTabsLoading, setOpenTabsLoading] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastSelection = useRef('');
  const lang = useLang();
  const skillStore = useRef(createSkillStore(chromeKV)).current;
  const sid = state?.active ?? MAIN_ID;
  const input = drafts[sid] ?? '';
  const setInput = (text: string) => setDrafts((d) => (d[sid] === text ? d : { ...d, [sid]: text }));

  useEffect(() => { // a clicked term in the overview: prefill the input and focus it, the user decides whether to send
    if (!draft) return;
    setInput(draft.text); onDraftUsed?.();
    requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const messages: ChatMessage[] = (state && getSession(state, sid)?.messages) || [];

  useEffect(() => { rpc('getSessions', { url }).then((r) => r.ok && setState(r.state)); }, [url]);
  const webSearchKey = KEYS.webSearchEnabled ?? 'webSearchEnabled';
  useEffect(() => {
    const sync = () => { void Promise.resolve(chromeKV?.get?.(webSearchKey)).then((v) => setWebSearch(v === true)); };
    sync();
    return onStorageChange([webSearchKey], sync);
  }, [webSearchKey]);
  const loadSkills = useCallback(() => skillStore.ordered().then((l) => setSkills(l.map((s) => localizeSkill(s, lang)))), [skillStore, lang]);
  useEffect(() => {
    loadSkills();
    return onStorageChange([KEYS.skills, KEYS.skillsRecent], loadSkills);
  }, [loadSkills]);
  useEffect(() => { // remember the page selection for {{selection}}
    const onSel = () => { const t = window.getSelection()?.toString().trim(); if (t) lastSelection.current = t; };
    document.addEventListener('selectionchange', onSel); return () => document.removeEventListener('selectionchange', onSel);
  }, []);
  // Scroll the list itself to the very bottom: scrollIntoView on the end marker would stop short of the
  // bottom padding, leaving the last message under the floating skills row. Also re-run on session switch/fork.
  useEffect(() => { const el = end.current?.parentElement; if (el) el.scrollTop = el.scrollHeight; }, [sid, messages.length, messages[messages.length - 1]?.content]);

  const toggleWebSearch = () => {
    const next = !webSearch;
    setWebSearch(next);
    void chromeKV?.set?.(webSearchKey, next);
  };

  const requestOpenTabs = useCallback(() => {
    setOpenTabsLoading(true);
    void rpc('listOpenTabs', { excludeUrl: url }).then((r) => {
      if (r.ok) setOpenTabs(r.tabs);
      setOpenTabsLoading(false);
    });
  }, [url]);

  const attachTab = (tab: AttachedTab) => {
    setAttachedTabs((prev) => (prev.some((x) => x.tabId === tab.tabId) || prev.length >= MAX_ATTACHED_TABS ? prev : [...prev, tab]));
  };
  const removeTab = (tabId: number) => {
    setAttachedTabs((prev) => prev.filter((x) => x.tabId !== tabId));
  };

  const patchMessages = (id: string, f: (m: ChatMessage[]) => ChatMessage[]) =>
    setState((s) => s && { ...s, sessions: s.sessions.map((x) => (x.id === id ? { ...x, messages: f(x.messages) } : x)) });

  const stream = (text: string, targetSid: string, label?: string) => {
    const tabIds = attachedTabs.map((x) => x.tabId);
    if (tabIds.length) setAttachedTabs([]);
    setBusy(true);
    patchMessages(targetSid, (m) => [...m, { role: 'user', content: text, ...(label ? { label } : {}) }, { role: 'assistant', content: '' }]);
    const port = chrome.runtime.connect({ name: CHAT_PORT });
    const patchLast = (f: (msg: ChatMessage) => ChatMessage) =>
      patchMessages(targetSid, (m) => { const c = [...m]; c[c.length - 1] = f(c[c.length - 1]!); return c; });
    port.onMessage.addListener((msg: ChatEvent) => {
      if ('delta' in msg) patchLast((prev) => ({ ...prev, content: prev.content + msg.delta }));
      else if ('sources' in msg && !('done' in msg)) patchLast((prev) => ({ ...prev, sources: msg.sources }));
      else {
        if ('done' in msg) {
          patchLast((prev) => ({
            ...prev,
            ...(msg.text ? { content: msg.text } : {}),
            ...(msg.sources?.length ? { sources: msg.sources } : {}),
          }));
        }
        if ('error' in msg) {
          const err = msg.error;
          patchLast((prev) => ({ ...prev, content: prev.content + (prev.content ? '\n\n' : '') + '⚠️ ' + err }));
        }
        setBusy(false); port.disconnect();
      }
    });
    void (async () => {
      let page: ChatRequest['page'];
      if (!hasSummary) { const p = await getPage(); page = { title: p.title, content: p.content }; }
      try {
        port.postMessage({
          url,
          text,
          sid: targetSid,
          label,
          ...(page ? { page } : {}),
          ...(webSearch ? { webSearch: true } : {}),
          ...(tabIds.length ? { attachedTabIds: tabIds } : {}),
        } satisfies ChatRequest);
      } catch (e: any) {
        patchLast((prev) => ({ ...prev, content: prev.content + (prev.content ? '\n\n' : '') + '⚠️ ' + String(e?.message ?? e) }));
        setBusy(false);
      }
    })();
  };

  const fork = async (firstMessage = '') => {
    const r = await rpc('forkSession', { url, from: sid });
    if (!r.ok) return;
    setState(r.state);
    if (firstMessage) stream(firstMessage, r.id);
    else requestAnimationFrame(() => inputRef.current?.focus());
  };
  const openNew = async (draftText = '') => {
    const r = await rpc('newSession', { url });
    if (!r.ok) return;
    setState(r.state);
    setDrafts((d) => ({ ...d, [r.id]: draftText }));
    requestAnimationFrame(() => { const el = inputRef.current; if (!el) return; el.focus(); const n = draftText.length; el.setSelectionRange(n, n); });
  };
  const switchTo = async (id: string) => { const r = await rpc('setActiveSession', { url, id }); if (r.ok) setState(r.state); };
  const closeIt = async (id: string) => {
    const r = await rpc('closeSession', { url, id });
    if (!r.ok) return;
    setState(r.state);
    setDrafts((d) => { const next = { ...d }; delete next[id]; return next; });
  };

  const runSkill = async (s: Skill, rawInput = input) => {
    if (busy || disabled) return;
    const prompt = renderTemplate(s.template, { input: rawInput, selection: lastSelection.current, page_title: pageTitle });
    setInput('');
    await skillStore.markUsed(s.id);
    stream(prompt, sid, skillRunLabel(s, rawInput, t.skillLabelSep));
  };

  const submit = () => {
    const text = input.trim();
    if (!text || busy || disabled) return;
    const created = parseNew(text);
    if (created) { setInput(''); void openNew(created.draft); return; }
    const side = parseSide(text);
    setInput('');
    if (side) { void fork(side.message); return; }
    stream(text, sid);
  };

  const items = slashItems(input, skills, t);
  const showSlash = items.length > 0 && !busy;
  const pickSlash = (it: SlashItem) => {
    if (it.skill) { runSkill(it.skill, ''); return; }
    if (it.key === 'new') { setInput(''); void openNew(); return; }
    setInput('/side '); inputRef.current?.focus();
  };
  // from the + menu: what is already typed becomes the Skill's input / the side chat's first message
  const pickQuick = (it: SlashItem) => {
    if (it.skill) { runSkill(it.skill, input); return; }
    if (it.key === 'new') { void openNew(); return; }
    setInput('/side ' + input.trimStart()); inputRef.current?.focus();
  };

  const canSend = !!input.trim() && !busy && !disabled;

  return (
    <div className="relative flex h-full flex-col">
      {/* same quiet settings control as Overview: top-left in the capsule row; session chips stay on the next row so they are not squeezed */}
      <SettingsLead className="h-11 shrink-0" />
      {state && <div className="shrink-0"><SessionChips state={state} onSwitch={switchTo} onClose={closeIt} onNew={() => { void openNew(); }} disabled={busy || disabled} /></div>}
      {/* messages start under the session row (or the capsule, before sessions load) and scroll beneath it; the bottom padding lets the last message scroll clear of the floating composer */}
      <div ref={scrollRef} className="rp-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pt-3 pb-[170px]">
        {!messages.length && (
          <p className="pt-8 text-center text-[13px] leading-relaxed text-ink-3">
            {sid === MAIN_ID ? t.emptyMain : state && getSession(state, sid)?.parent ? t.emptySide : t.emptyChat}<br />{!hasSummary && <><span data-no-summary-note>{t.noSummaryChat}</span><br /></>}<span data-quick-hint>{t.quickHintPre}<span className="text-ink-2">+</span>{t.quickHintMid}<span className="text-ink-2">/</span>{t.quickHintPost}</span>
          </p>
        )}
        {messages.map((m, i) => {
          const streaming = busy && i === messages.length - 1 && m.role === 'assistant';
          return m.role === 'user' ? (
            <div key={i} data-msg="user" className="group flex items-end justify-end gap-1 pl-8" style={{ animation: 'pop-in 200ms cubic-bezier(0.23,1,0.32,1) both' }}>
              <CopyButton reveal tip="bottom" className="mb-0.5" label={t.copyMessage} getText={() => messageMarkdown(m.content)} />
              <div className={`min-w-0 whitespace-pre-wrap break-words rounded-xl border px-3 py-1.5 text-[13px] leading-[1.4] ${m.label ? 'border-accent-ring bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] text-accent-ink' : 'border-[var(--edge)] bg-[color-mix(in_srgb,var(--ink)_7%,var(--surface))] text-ink'}`} title={m.label ? m.content : undefined}>
                {m.label ?? m.content}
              </div>
            </div>
          ) : (
            <div key={i} data-msg="assistant" className="group">
              <SourceStrip sources={m.sources} />
              <div className="break-words text-[13px] leading-[1.65] text-ink">
                {streaming && !m.content ? (
                  <span className="rp-thinking" role="status"><i /><i /><i /><span>{t.thinking}</span></span>
                ) : (
                  <Markdown text={m.content} streaming={streaming} />
                )}
              </div>
              {/* fixed-height row under the message so the button appearing (after streaming) never moves the layout */}
              <div className="-mb-0.5 mt-0.5 h-5">
                {!streaming && m.content.trim() && <CopyButton reveal label={t.copyMessage} getText={() => messageMarkdown(m.content)} />}
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {/* blue glow rising from the bottom behind the floating composer */}
      <div aria-hidden data-bottom-glow className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[180px]"
        style={{ background: 'radial-gradient(110% 100% at 50% 100%, color-mix(in srgb, var(--accent) 13%, transparent) 0%, color-mix(in srgb, var(--accent) 5%, transparent) 48%, transparent 100%)' }} />
      <Composer
        value={input} onChange={setInput} onSubmit={submit} disabled={disabled} canSend={canSend}
        slashItems={showSlash ? items : []} onPickSlash={pickSlash}
        quickItems={busy ? [] : quickItems(skills, t)} onPickQuick={pickQuick} inputRef={inputRef}
        webSearch={webSearch} onToggleWebSearch={toggleWebSearch}
        attachedTabs={attachedTabs} onAttachTab={attachTab} onRemoveTab={removeTab}
        openTabs={openTabs} openTabsLoading={openTabsLoading} onRequestOpenTabs={requestOpenTabs}
        status={sid === MAIN_ID ? '' : t.current(sessionLabel(getSession(state!, sid)!, lang))}
      />
    </div>
  );
}
