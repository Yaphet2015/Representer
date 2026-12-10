import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/bui/Button';
import { ModelCombobox } from '@/components/ModelCombobox';
import { Icon, Ic, Input } from '@/components/options/ui';
import { useT } from '@/components/i18n';
import { createAutosaver, errorKind, failedField } from '@/lib/autosave';
import { cn } from '@/lib/cn';
import { rpc } from '@/lib/messages';
import type { TestResult } from '@/lib/models';
import { matchProvider, PROVIDERS, settingsForProvider, type ProviderId } from '@/lib/providers';
import { loadSettings, saveSettings } from '@/lib/storage';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/types';
import { isLocalUrl } from '@/lib/url';

type Conn = { state: 'idle' } | { state: 'testing' } | { state: 'ok'; ms: number; reply: string } | { state: 'fail'; error: string };

export function ByokForm({ onDone, onLater }: { onDone: (configured: boolean) => void; onLater: () => void }) {
  const t = useT();
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  const sRef = useRef(s); sRef.current = s;
  const [provider, setProvider] = useState<ProviderId>('openai');
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [mLoading, setMLoading] = useState(false);
  const [mError, setMError] = useState('');
  const [conn, setConn] = useState<Conn>({ state: 'idle' });
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saver = useMemo(() => createAutosaver<Settings>((v) => saveSettings(v), setStatus), []);
  const testId = useRef(0);
  const reqId = useRef(0);

  useEffect(() => {
    loadSettings().then((v) => {
      sRef.current = v; setS(v);
      setProvider(matchProvider(v.baseUrl));
    });
  }, []);

  const isLocal = isLocalUrl(s.baseUrl);
  const canFetch = /^https?:\/\//.test(s.baseUrl) && (!!s.apiKey || isLocal);
  const showBaseUrl = provider === 'custom';
  const showKeyField = !isLocal;
  const bad = conn.state === 'fail' ? failedField(conn.error) : null;

  const update = (patch: Partial<Settings>, mode: 'debounce' | 'now' | 'local' = 'debounce') => {
    const next = { ...sRef.current, ...patch }; sRef.current = next; setS(next);
    if ('baseUrl' in patch || 'apiKey' in patch || 'model' in patch) { testId.current++; setConn({ state: 'idle' }); }
    if (mode === 'debounce') saver.schedule(next); else if (mode === 'now') void saver.flush(next);
  };

  const pickProvider = (id: ProviderId) => {
    setProvider(id);
    const patch = settingsForProvider(id, sRef.current);
    update(patch, 'now');
  };

  const fetchModels = async () => {
    if (!canFetch) return;
    const id = ++reqId.current;
    setMLoading(true); setMError('');
    const r = await rpc('listModels', { settings: { baseUrl: s.baseUrl, apiKey: s.apiKey } });
    if (id !== reqId.current) return;
    setMLoading(false);
    if (r.ok) setModels(r.models); else { setModels([]); setMError(r.error || t.unknownError); }
  };

  useEffect(() => {
    if (!canFetch) { setModels([]); setMError(''); return; }
    setMLoading(true); setMError(''); reqId.current++;
    const h = setTimeout(fetchModels, 600);
    return () => clearTimeout(h);
  }, [s.baseUrl, s.apiKey]);

  const runTest = async () => {
    if (conn.state === 'testing') { testId.current++; setConn({ state: 'idle' }); return; }
    const id = ++testId.current;
    setConn({ state: 'testing' });
    await saver.flush(sRef.current);
    const r = await rpc('testConnection', { settings: sRef.current });
    if (id !== testId.current) return;
    const res: TestResult = r.ok ? r.result : { ok: false, ms: 0, error: r.error || t.unknownError };
    setConn(res.ok ? { state: 'ok', ms: res.ms, reply: res.reply ?? '' } : { state: 'fail', error: res.error ?? t.unknownError });
  };

  const finish = async (configured: boolean) => {
    await saver.flush(sRef.current);
    const ok = configured && (!!sRef.current.apiKey || isLocalUrl(sRef.current.baseUrl));
    if (configured) onDone(ok); else onLater();
  };

  const keyUrl = PROVIDERS.find((p) => p.id === provider)?.keyUrl ?? null;
  return (
    <div className="w-full max-w-[440px]" data-byok-form>
      <div className="mb-5">
        <p className="mb-2 text-[12.5px] font-medium text-ink-2">{t.onboardProvider}</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.onboardProvider}>
          {PROVIDERS.map((p) => {
            const label = p.id === 'custom' ? t.onboardCustom : p.label;
            const on = provider === p.id;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} data-provider={p.id}
                onClick={() => pickProvider(p.id)}
                className={cn(
                  'h-8 rounded-full px-3 text-[13px] font-medium transition-colors',
                  on ? 'bg-ink text-surface' : 'bg-surface text-ink shadow-btn hover:bg-inset',
                )}>
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-4 rounded-[14px] bg-surface p-5 shadow-card">
        {showBaseUrl && (
          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-2">Base URL</span>
            <Input invalid={bad === 'baseUrl'} value={s.baseUrl} placeholder="https://api.openai.com/v1" spellCheck={false}
              className="font-mono text-[13px]" data-base-url
              onChange={(e) => update({ baseUrl: e.target.value })} onBlur={() => saver.flush()} />
          </label>
        )}

        {showKeyField && (
          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-[12.5px] font-medium text-ink-2">
              <span>API Key</span>
              {keyUrl && (
                <a href={keyUrl} target="_blank" rel="noreferrer" className="font-normal text-accent hover:underline" data-get-key>
                  {t.onboardGetKey}
                </a>
              )}
            </span>
            <div className="relative">
              <Input invalid={bad === 'apiKey'} type={showKey ? 'text' : 'password'} value={s.apiKey} placeholder="sk-..."
                spellCheck={false} autoComplete="off" className="pr-9 font-mono text-[13px]" data-api-key
                onChange={(e) => update({ apiKey: e.target.value }, 'local')} onBlur={() => saver.flush(sRef.current)} />
              <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? t.hideKey : t.showKey} aria-pressed={showKey}
                className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-[7px] text-ink-3 hover:text-ink-2">
                <Icon d={showKey ? Ic.eyeOff : Ic.eye} className="size-[15px]" />
              </button>
            </div>
          </label>
        )}

        <label className="block">
          <span className="mb-1.5 block text-[12.5px] font-medium text-ink-2">{t.modelLabel}</span>
          <ModelCombobox id="ob-model" value={s.model} invalid={bad === 'model'} onChange={(model) => update({ model })} onCommit={() => saver.flush()}
            models={models} loading={mLoading} error={mError} onRefresh={fetchModels} canFetch={canFetch} />
        </label>

        {/* Stacked, button left-aligned under the hint: beside the button the Chinese hint would wrap
            and leave 「息。」 alone on the second line, and a right-aligned button on its own row looked detached. */}
        <div className="flex flex-col items-start gap-3 border-t border-line pt-4" data-test-row>
          <div className="text-[12.5px] leading-relaxed [text-wrap:pretty]" data-test-result>
            {conn.state === 'idle' && <span className="text-ink-3">{t.footUntested}</span>}
            {conn.state === 'testing' && <span className="text-ink-2">{t.footTesting(s.model)}</span>}
            {conn.state === 'ok' && <span className="text-green">{t.testOk(conn.ms, conn.reply)}</span>}
            {conn.state === 'fail' && (
              <span className="text-red">
                {t.errKind[errorKind(conn.error)]}
                <details className="mt-1 text-ink-3">
                  <summary className="cursor-pointer text-[12px] hover:text-ink-2">{t.errDetails}</summary>
                  <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-[8px] bg-inset px-2 py-1.5 font-mono text-[11px]">{conn.error}</pre>
                </details>
              </span>
            )}
          </div>
          <Button variant="secondary" size="sm" className="shrink-0 whitespace-nowrap" onClick={runTest} disabled={conn.state !== 'testing' && (!s.model || !canFetch)} data-test-conn>
            {conn.state === 'testing' ? t.cancel : t.testConnection}
          </Button>
        </div>
      </div>

      <p className="mt-3 text-[12px] text-ink-3" data-privacy>{t.onboardPrivacy}</p>
      <div className="mt-6 flex items-center justify-between gap-4">
        <button type="button" className="text-[13px] text-ink-3 hover:text-ink-2" onClick={() => void finish(false)} data-later>
          {t.onboardLater}
          <span className="ml-1 text-[12px] text-ink-3">· {t.onboardLaterHint}</span>
        </button>
        <Button variant="primary" size="md" onClick={() => void finish(true)} data-done>{t.onboardDone}</Button>
      </div>
      {status === 'saving' && <p className="mt-2 text-[11px] text-ink-3">{t.savingNow}</p>}
    </div>
  );
}
