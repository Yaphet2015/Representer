/** CWS rejected v0.1.24 (Red Titanium) for a minified core-js Object.create polyfill in the PDF.js worker and pdf-render chunk. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('..', import.meta.url));

/** Single-letter bindings for prototype/script/IE_PROTO plus the ActiveX htmlfile iframe path cited by CWS. */
function hasMinifiedNullProtoPolyfill(source: string): boolean {
  const minifiedBindings = /\b[a-zA-Z]\s*=\s*[`'"]prototype[`'"][\s\S]{0,200}\b[a-zA-Z]\s*=\s*[`'"]script[`'"][\s\S]{0,250}IE_PROTO/.test(source);
  const activeX = /ActiveXObject\s*\(\s*[`'"]htmlfile[`'"]\s*\)/.test(source);
  return minifiedBindings && activeX && source.includes('document.F=Object');
}

function walkJs(root: string): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const st = statSync(path);
      if (st.isDirectory()) visit(path);
      else if (/\.(m?js)$/.test(name)) out.push(path);
    }
  };
  visit(root);
  return out;
}

function assertReadablePdfBundle(root: string) {
  const files = walkJs(root);
  const minWorkers = files.filter((f) => f.includes('pdf.worker.min'));
  expect(minWorkers, `minified pdf.worker emitted: ${minWorkers.join(', ')}`).toEqual([]);
  const hits = files.filter((f) => hasMinifiedNullProtoPolyfill(readFileSync(f, 'utf8')));
  expect(hits, `minified NullProtoObject/IE_PROTO polyfill in:\n${hits.join('\n')}`).toEqual([]);
}

describe('CWS-readable PDF.js bundle', () => {
  it('imports the unminified legacy worker, not pdf.worker.min', () => {
    const src = readFileSync(join(repo, 'lib/pdf-read.ts'), 'utf8');
    expect(src).toContain("from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url'");
    expect(src).not.toContain('pdf.worker.min');
  });

  it('disables Vite production minify so pdf-render is not remangled', () => {
    const src = readFileSync(join(repo, 'wxt.config.ts'), 'utf8');
    expect(src).toMatch(/build:\s*\{\s*minify:\s*false\s*\}/);
  });

  it('treats the packaged .min worker as the forbidden pattern and the unminified worker as readable', () => {
    const root = join(repo, 'node_modules/pdfjs-dist/legacy/build');
    expect(hasMinifiedNullProtoPolyfill(readFileSync(join(root, 'pdf.worker.min.mjs'), 'utf8'))).toBe(true);
    expect(hasMinifiedNullProtoPolyfill(readFileSync(join(root, 'pdf.mjs'), 'utf8'))).toBe(false);
    expect(hasMinifiedNullProtoPolyfill(readFileSync(join(root, 'pdf.worker.mjs'), 'utf8'))).toBe(false);
  });

  it('production build does not emit a minified worker or the cited polyfill', () => {
    execFileSync('npx', ['wxt', 'build'], { cwd: repo, stdio: 'pipe', timeout: 180_000 });
    const out = join(repo, '.output/chrome-mv3');
    expect(existsSync(out)).toBe(true);
    assertReadablePdfBundle(out);
  }, 180_000);
});
