import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { luminance, over, parseColor } from '../lib/glass';
import { GLASS_STRONG } from '../lib/glass';

const c = (s: string) => parseColor(s)!;
const WHITE = c('#ffffff');

function glass(alpha: number, page: ReturnType<typeof c>) {
  return over({ ...WHITE, a: alpha }, page);
}

describe('white inset seam on frosted glass over the host page', () => {
  // 18% white sitting on the glass is a highlight (slightly lighter than the
  // surface), not a gray ink line. On a light page the step is almost gone;
  // on a dark page it reads as a faint bright seam.
  it('sits slightly lighter than the glass on both light and dark pages', () => {
    const highlight = { r: 255, g: 255, b: 255, a: 0.18 };
    for (const page of [c('#fafaf7'), c('#0b0b16')]) {
      const g = glass(GLASS_STRONG, page);
      expect(luminance(over(highlight, g)), `#${page.r}`).toBeGreaterThan(luminance(g));
    }
  });
});

describe('panel session-row seam', () => {
  const css = readFileSync('assets/tailwind.css', 'utf8');
  const panel = css.match(/\.rp-panel-glass \{[^}]*\}/)![0];
  const lightSeam = css.match(/\.rp-session-chips \{[^}]*\}/)![0];
  const darkSeam = css.match(/\.rp-panel-glass\[data-theme="dark"\] \.rp-session-chips \{[^}]*\}/)![0];
  const chips = readFileSync('components/SessionChips.tsx', 'utf8');

  it('does not redefine --line or --line-strong on the frosted panel', () => {
    expect(panel).not.toMatch(/--line(-strong)?:/);
  });

  it('the session-chip row uses the dedicated seam class, not border-line or a one-off ink color', () => {
    expect(chips).toMatch(/data-session-chips[^>]*rp-session-chips/);
    expect(chips).not.toMatch(/border-b border-line/);
    expect(chips).not.toMatch(/border-\[#|border-\[rgb|border-\[oklch|color-mix\(in srgb, var\(--ink\)/);
  });

  it('the light seam is an inset white 18% highlight; the dark seam uses --edge', () => {
    expect(lightSeam).toContain('border-bottom: 0');
    expect(lightSeam).toContain('box-shadow: inset 0 -1px 0 color-mix(in srgb, #fff 18%, transparent)');
    expect(darkSeam).toContain('box-shadow: inset 0 -1px 0 var(--edge)');
    expect(lightSeam).not.toMatch(/var\(--ink\)/);
    expect(darkSeam).not.toMatch(/var\(--ink\)|--line/);
  });
});
