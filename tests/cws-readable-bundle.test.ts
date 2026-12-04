/** CWS rejected v0.1.24 (minified) and v0.1.25 (readable) for the core-js Object.create / NullProtoObject polyfill from the PDF.js legacy build. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('..', import.meta.url));

/** Single-letter bindings for prototype/script/IE_PROTO plus the ActiveX htmlfile iframe path cited for v0.1.24. */
function hasMinifiedNullProtoPolyfill(source: string): boolean {
  const minifiedBindings = /\b[a-zA-Z]\s*=\s*[`'"']prototype[`'"'][\s\S]{0,200}\b[a-zA-Z]\s*=\s*[`'"']script[`'"'][\s\S]{0,250}IE_PROTO/.test(source);
  const activeX = /ActiveXObject\s*\(\s*[`'"']htmlfile[`'"']\s*\)/.test(source);
  return minifiedBindings && activeX && source.includes('document.F=Object');
}

/** Readable form cited for v0.1.25, including the distinctive identifiers even in comments. */
function hasReadableNullProtoPolyfill(source: string): boolean {
  if (source.includes('NullProtoObject')) return true;
  if (source.includes('IE_PROTO')) return true;
  if (source.includes('zloirock/core-js/issues/475')) return true;
  const hasActiveX = /ActiveXObject\s*\(\s*[`'"']htmlfile[`'"']\s*\)/.test(source);
  return hasActiveX && source.includes('document.F=Object');
}

function hasForbiddenNullProtoPolyfill(source: string): boolean {
  return hasMinifiedNullProtoPolyfill(source) || hasReadableNullProtoPolyfill(source);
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

function assertCwsSafePdfBundle(root: string) {
  const files = walkJs(root);
  const minWorkers = files.filter((f) => f.includes('pdf.worker.min'));
  expect(minWorkers, `minified pdf.worker emitted: ${minWorkers.join(', ')}`).toEqual([]);
  const hits = files.filter((f) => hasForbiddenNullProtoPolyfill(readFileSync(f, 'utf8')));
  expect(hits, `NullProtoObject/IE_PROTO polyfill (minified or readable) in:\n${hits.join('\n')}`).toEqual([]);
  const dataWorkers = files.filter((f) => /workerSrc\s*=\s*[`"']data:/.test(readFileSync(f, 'utf8')));
  expect(dataWorkers, `workerSrc is a data: URL instead of a bundled worker: ${dataWorkers.join(', ')}`).toEqual([]);
  const bundledWorkers = files.filter((f) => readFileSync(f, 'utf8').includes('globalThis.pdfjsWorker ='));
  expect(bundledWorkers.length, 'no bundled pdf.js worker with pdfjsWorker was emitted').toBeGreaterThan(0);
  for (const f of bundledWorkers) expect(statSync(f).size).toBeGreaterThan(1_000_000);
}

describe('CWS-safe PDF.js bundle', () => {
  it('imports the unminified modern worker, not the legacy or .min worker', () => {
    const src = readFileSync(join(repo, 'lib/pdf-read.ts'), 'utf8');
    expect(src).toContain("from 'pdfjs-dist/build/pdf.mjs'");
    expect(src).toContain("from './pdfjs-worker.mjs?worker&url'");
    expect(src).not.toContain('pdf.worker.min');
    expect(src).not.toContain('legacy/build');
    const worker = readFileSync(join(repo, 'lib/pdfjs-worker.mjs'), 'utf8');
    expect(worker).toContain("pdfjs-dist/build/pdf.worker.mjs");
    expect(worker).toContain("pdfjs-modern-polyfills");
    expect(worker).not.toContain('legacy/build');
    expect(worker).not.toContain('pdf.worker.min');
    const render = readFileSync(join(repo, 'lib/pdf-render.ts'), 'utf8');
    expect(render).toContain("from 'pdfjs-dist/build/pdf.mjs'");
    expect(render).not.toContain('legacy/build');
  });

  it('disables Vite production minify so vendor identifiers are not remangled', () => {
    const src = readFileSync(join(repo, 'wxt.config.ts'), 'utf8');
    expect(src).toMatch(/build:\s*\{\s*minify:\s*false\s*\}/);
  });

  it('modern pdfjs-dist builds omit the polyfill that the legacy builds still contain', () => {
    const modern = join(repo, 'node_modules/pdfjs-dist/build');
    const legacy = join(repo, 'node_modules/pdfjs-dist/legacy/build');
    expect(hasForbiddenNullProtoPolyfill(readFileSync(join(modern, 'pdf.mjs'), 'utf8'))).toBe(false);
    expect(hasForbiddenNullProtoPolyfill(readFileSync(join(modern, 'pdf.worker.mjs'), 'utf8'))).toBe(false);
    expect(hasReadableNullProtoPolyfill(readFileSync(join(legacy, 'pdf.mjs'), 'utf8'))).toBe(true);
    expect(hasReadableNullProtoPolyfill(readFileSync(join(legacy, 'pdf.worker.mjs'), 'utf8'))).toBe(true);
    expect(hasMinifiedNullProtoPolyfill(readFileSync(join(legacy, 'pdf.worker.min.mjs'), 'utf8'))).toBe(true);
  });

  it('production build does not emit a minified worker or the NullProtoObject polyfill', () => {
    execFileSync('npx', ['wxt', 'build'], { cwd: repo, stdio: 'pipe', timeout: 180_000 });
    const out = join(repo, '.output/chrome-mv3');
    expect(existsSync(out)).toBe(true);
    assertCwsSafePdfBundle(out);
  }, 180_000);
});
