import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { luminance, over, parseColor } from '../lib/glass';
import { GLASS_LIGHT, GLASS_STRONG } from '../lib/glass';

const c = (s: string) => parseColor(s)!;

/** Opaque light --line as used on solid surfaces (oklch 0.946 ≈ #ededed). */
const LINE = c('#ededed');
const WHITE = c('#ffffff');

function glass(alpha: number, page: ReturnType<typeof c>) {
  return over({ ...WHITE, a: alpha }, page);
}

describe('opaque --line on frosted glass over the host page', () => {
  // Session chips use border-b border-line under the 主线 1 / + row. The default
  // --line token is an opaque near-white, designed for solid light surfaces.
  it('is slightly darker than glass over a light page, but lighter (inverted) over a dark page', () => {
    const light = glass(GLASS_LIGHT, c('#fafaf7'));
    const dark = glass(GLASS_STRONG, c('#0b0b16'));
    expect(luminance(LINE)).toBeLessThan(luminance(light));
    expect(luminance(LINE)).toBeGreaterThan(luminance(dark));
  });

  it('a 16% ink mix stays darker than the glass on both light and dark pages', () => {
    const ink = { r: 33, g: 33, b: 33, a: 0.16 };
    for (const page of [c('#fafaf7'), c('#0b0b16')]) {
      const g = glass(GLASS_STRONG, page);
      expect(luminance(over(ink, g)), `#${page.r}`).toBeLessThan(luminance(g));
    }
  });
});

describe('panel hairline tokens', () => {
  const css = readFileSync('assets/tailwind.css', 'utf8');
  const rule = css.match(/\.rp-panel-glass \{[^}]*\}/)![0];
  const chips = readFileSync('components/SessionChips.tsx', 'utf8');

  it('the frosted panel redefines --line and --line-strong as opaque-safe ink mixes', () => {
    expect(rule).toContain('--line: color-mix(in srgb, var(--ink) 16%, transparent)');
    expect(rule).toContain('--line-strong: color-mix(in srgb, var(--ink) 24%, transparent)');
  });

  it('the session-chip row still uses the shared --line token, not a one-off color', () => {
    expect(chips).toMatch(/data-session-chips[^>]*border-b border-line/);
    expect(chips).not.toMatch(/border-\[#|border-\[rgb|border-\[oklch/);
  });
});
