import { useEffect, useState } from 'react';
import { Button } from '@/components/bui/Button';
import { useLang, useT } from '@/components/i18n';
import { useTheme } from '@/components/theme';
import { cn } from '@/lib/cn';
import { BrowserMock } from './BrowserMock';
import { ByokForm } from './ByokForm';

export type Step = 1 | 2 | 3;

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Pure step helper — skip always jumps to BYOK (screen 3). */
export function nextStep(step: Step): Step { return step === 1 ? 2 : 3; }
export function skipToByok(): Step { return 3; }

export function OnboardingApp({ initialStep = 1 as Step }: { initialStep?: Step }) {
  const t = useT();
  const lang = useLang();
  const theme = useTheme();
  const [step, setStep] = useState<Step>(initialStep);
  const [done, setDone] = useState(false);
  const [configured, setConfigured] = useState(false);
  const mod = isMac ? '⌘' : 'Ctrl+';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);
  useEffect(() => { document.title = t.onboardTitle; }, [t]);

  const finish = (didConfigure: boolean) => {
    setConfigured(didConfigure);
    setDone(true);
  };

  return (
    <div className="min-h-screen bg-page font-sans text-ink antialiased" data-onboarding data-step={done ? 'done' : step}>
      <header className="flex h-14 items-center justify-between px-6 min-[900px]:px-10">
        <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
          <img src={(typeof chrome !== 'undefined' && chrome.runtime?.getURL) ? chrome.runtime.getURL('icon/32.png') : 'icon/32.png'} alt="" className="size-6 rounded-[6px]" />
          Representer
        </div>
        {!done && step !== 3 && (
          <button type="button" className="text-[13px] text-ink-3 hover:text-ink-2" data-skip onClick={() => setStep(skipToByok())}>
            {t.onboardSkip}
          </button>
        )}
      </header>

      <main className={cn(
        'mx-auto grid min-h-[calc(100vh-3.5rem)] w-full max-w-[1200px] items-center gap-10 px-6 pb-16 pt-4 min-[900px]:px-10',
        step === 3 || done ? 'min-[900px]:grid-cols-[minmax(0,1fr)_440px]' : 'min-[900px]:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]',
      )}>
        {/* Visual column — same window mock across screens 1–2; fades on 3 / done */}
        <div className={cn('order-2 min-[900px]:order-1', (step === 3 || done) && 'opacity-[0.68] max-[899px]:hidden')}>
          {(step === 1 || (step === 3 && !done) || (done && !configured)) && (
            <BrowserMock lang={lang} mode="overview" animateIn={step === 1} pdfBadge={undefined} />
          )}
          {step === 2 && <BrowserMock lang={lang} mode="chat" pdfBadge={t.onboardPdfBadge} />}
          {done && configured && <BrowserMock lang={lang} mode="overview" />}
        </div>

        {/* Copy / form column */}
        <div className="order-1 flex flex-col justify-center min-[900px]:order-2">
          {!done && step === 1 && (
            <div className="rp-copy-in" data-screen="1">
              <h1 className="text-[clamp(28px,4vw,40px)] font-semibold leading-[1.2] tracking-[-0.02em] text-ink [font-family:ui-serif,Georgia,'Times New Roman',serif]">
                <HeadlineLines text={t.onboardPainTitle} />
              </h1>
              <p className="mt-3 text-[16px] leading-relaxed text-ink-2">{t.onboardPainSub(mod)}</p>
              <div className="mt-8">
                <Button variant="primary" size="md" data-next onClick={() => setStep(2)}>{t.onboardNext}</Button>
              </div>
            </div>
          )}

          {!done && step === 2 && (
            <div className="rp-copy-in" data-screen="2">
              <h1 className="text-[clamp(28px,4vw,40px)] font-semibold leading-[1.2] tracking-[-0.02em] text-ink [font-family:ui-serif,Georgia,'Times New Roman',serif]">
                <HeadlineLines text={t.onboardFeatureTitle} />
              </h1>
              <p className="mt-3 text-[16px] leading-relaxed text-ink-2">{t.onboardFeatureSub}</p>
              <div className="mt-8 flex items-center gap-4">
                <Button variant="primary" size="md" data-next onClick={() => setStep(3)}>{t.onboardNext}</Button>
              </div>
            </div>
          )}

          {!done && step === 3 && (
            <div className="rp-copy-in" data-screen="3">
              <h1 className="text-[clamp(26px,3.5vw,34px)] font-semibold leading-[1.2] tracking-[-0.02em] text-ink [font-family:ui-serif,Georgia,'Times New Roman',serif]">
                {t.onboardByokTitle}
              </h1>
              <p className="mt-2 mb-6 text-[15px] leading-relaxed text-ink-2">{t.onboardByokSub}</p>
              <ByokForm onDone={(ok) => finish(ok)} onLater={() => finish(false)} />
            </div>
          )}

          {done && (
            <div className="rp-copy-in" data-screen="done">
              <h1 className="text-[clamp(26px,3.5vw,34px)] font-semibold leading-[1.25] tracking-[-0.02em] text-ink [font-family:ui-serif,Georgia,'Times New Roman',serif]">
                {t.onboardFinishTitle(mod)}
              </h1>
              <div className="mt-5 flex items-center gap-2" aria-hidden>
                {mod === '⌘'
                  ? <><Kbd>⌘</Kbd><Kbd>E</Kbd></>
                  : <><Kbd>Ctrl</Kbd><span className="text-ink-3">+</span><Kbd>E</Kbd></>}
              </div>
              {!configured && <p className="mt-4 text-[14px] text-ink-2" data-demo-note>{t.onboardDemoNote}</p>}
              <p className="mt-8 text-[13px] text-ink-3">
                <button type="button" className="text-accent hover:underline" onClick={() => chrome.runtime.openOptionsPage()}>
                  {t.settingsShort} ↗
                </button>
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

/** Renders a headline with explicit line breaks ('\n') at its punctuation beats, so a
 *  trailing character never ends up alone on the second line. */
function HeadlineLines({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, i) => (
        <span key={i} className="block">{line}</span>
      ))}
    </>
  );
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-10 min-w-10 items-center justify-center rounded-[8px] bg-surface px-3 font-sans text-[15px] font-medium text-ink shadow-[0_0_0_1px_var(--line-strong),0_2px_0_var(--line-strong)]">
      {children}
    </kbd>
  );
}
