import { cn } from '@/lib/cn';
import type { Lang } from '@/lib/i18n';

export type MockMode = 'overview' | 'chat';

/** Intrinsic size shared by the four panel shots. Empty lower area of the overview shots is cropped
 *  so the panel is wider and its text reads larger; chat shots use the same canvas. */
const PANEL_SIZE = { width: 760, height: 1120 };

function asset(path: string): string {
  try { return chrome.runtime.getURL(path); } catch { return path; }
}

/** Desktop browser chrome with page backdrop + sliding side panel (real product shots). */
export function BrowserMock({ lang, mode, animateIn, className, pdfBadge }: {
  lang: Lang; mode: MockMode; animateIn?: boolean; className?: string; pdfBadge?: string;
}) {
  const tag = lang === 'zh-CN' ? 'zh' : 'en';
  const page = asset(`onboarding/page-${tag}.jpg`);
  const panel = asset(`onboarding/panel-${mode === 'chat' ? 'chat' : 'overview'}-${tag}.png`);

  return (
    <div className={cn('relative w-full overflow-hidden rounded-[14px] bg-surface shadow-float', className)} data-browser-mock data-mode={mode}>
      <div className="relative flex h-10 items-center gap-2 border-b border-line bg-inset px-3">
        <span className="flex gap-1.5" aria-hidden>
          <i className="size-2.5 rounded-full bg-[#ff5f57]" /><i className="size-2.5 rounded-full bg-[#febc2e]" /><i className="size-2.5 rounded-full bg-[#28c840]" />
        </span>
        <div className="mx-auto flex h-6 w-[46%] max-w-[360px] items-center justify-center truncate rounded-full bg-field px-3 text-[11px] text-ink-3">
          blog.example.com/ai-native-design
        </div>
        {pdfBadge && (
          <span data-pdf-badge className="inline-flex h-5 items-center rounded-full bg-hover px-2 text-[10px] font-medium text-ink-2">
            {pdfBadge}
          </span>
        )}
      </div>
      <div className="relative aspect-[16/10] bg-page">
        <img src={page} alt="" className="absolute inset-0 h-full w-full object-cover object-left-top" draggable={false} />
        {/* Frame is pinned top+bottom and takes its width from the image aspect ratio, so the
            whole panel (tabs, header icons, input) is always visible — never cropped. */}
        <div
          className={cn(
            'absolute bottom-[4%] right-[2.5%] top-[3%] aspect-[760/1120] w-auto drop-shadow-[0_6px_18px_rgba(0,0,0,0.14)]',
            animateIn && 'rp-panel-slide',
          )}
          data-side-panel
        >
          <img
            key={mode}
            src={panel}
            alt=""
            width={PANEL_SIZE.width}
            height={PANEL_SIZE.height}
            className={cn('block h-full w-full object-contain', mode === 'chat' && 'rp-panel-fade')}
            draggable={false}
          />
        </div>
      </div>
    </div>
  );
}
