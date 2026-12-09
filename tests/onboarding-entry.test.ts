import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('onboarding entrypoint wiring', () => {
  it('is included in the WXT build and ships a first-install opener', () => {
    const wxt = readFileSync('wxt.config.ts', 'utf8');
    expect(wxt).toMatch(/'onboarding'/);
    expect(existsSync('entrypoints/onboarding/index.html')).toBe(true);
    expect(existsSync('entrypoints/onboarding/main.tsx')).toBe(true);
    const bg = readFileSync('entrypoints/background.ts', 'utf8');
    expect(bg).toMatch(/onInstalled/);
    expect(bg).toMatch(/reason !== 'install'/);
    expect(bg).toMatch(/onboarding\.html/);
    expect(existsSync('public/onboarding/page-en.jpg')).toBe(true);
    expect(existsSync('public/onboarding/panel-chat-zh.jpg')).toBe(true);
  });
});
