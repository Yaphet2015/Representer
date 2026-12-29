import { describe, expect, it, vi } from 'vitest';
import { extractReadableHtml, fetchPublicUrl, validatePublicUrl } from '../lib/public-fetch';

describe('validatePublicUrl', () => {
  it('allows public http and https URLs', () => {
    expect(validatePublicUrl('https://example.com/docs?q=1').ok).toBe(true);
    expect(validatePublicUrl('http://news.ycombinator.com/').ok).toBe(true);
    expect(validatePublicUrl('https://8.8.8.8/dns').ok).toBe(true);
  });

  it('rejects non-http protocols and embedded credentials', () => {
    for (const u of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', 'ftp://example.com/a', 'https://user:pass@example.com/']) {
      expect(validatePublicUrl(u).ok, u).toBe(false);
    }
  });

  it('rejects localhost, private IPs, metadata IPs, obfuscated IPs, and private IPv6', () => {
    const blocked = [
      'http://localhost:3000/',
      'http://sub.localhost/',
      'http://printer.local/',
      'http://wiki.internal/',
      'http://intranet/',
      'http://127.0.0.1/',
      'http://127.12.34.56/',
      'http://0.0.0.0/',
      'http://10.0.0.5/',
      'http://172.16.0.1/',
      'http://172.31.255.254/',
      'http://192.168.1.10/',
      'http://169.254.169.254/latest/meta-data/',
      'http://100.64.0.1/',
      'http://224.0.0.1/',
      'http://2130706433/',
      'http://0x7f000001/',
      'http://[::1]/',
      'http://[fe80::1]/',
      'http://[fc00::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/',
    ];
    for (const u of blocked) {
      expect(validatePublicUrl(u).ok, u).toBe(false);
    }
  });
});

describe('extractReadableHtml', () => {
  it('extracts title and strips scripts, styles, nav, footer, and comments', () => {
    const html = `<!doctype html><html><head><title>Hello &amp; World</title><style>.x{color:red}</style></head>
      <body>
        <nav>Menu Item</nav>
        <!-- secret comment -->
        <main><h1>Heading</h1><p>First paragraph.</p><script>alert("xss")</script><p>Second &mdash; line.</p></main>
        <footer>Copyright 2026</footer>
      </body></html>`;
    const out = extractReadableHtml(html);
    expect(out.title).toBe('Hello & World');
    expect(out.text).toContain('Heading');
    expect(out.text).toContain('First paragraph.');
    expect(out.text).toContain('Second — line.');
    expect(out.text).not.toContain('alert');
    expect(out.text).not.toContain('color:red');
    expect(out.text).not.toContain('Menu Item');
    expect(out.text).not.toContain('Copyright 2026');
    expect(out.text).not.toContain('secret comment');
  });
});

describe('fetchPublicUrl', () => {
  it('always fetches with credentials: omit and caps returned text', async () => {
    const mockFetch = vi.fn(async () => new Response(`<html><head><title>Doc</title></head><body><p>${'A'.repeat(500)}</p></body></html>`, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }));
    const res = await fetchPublicUrl('https://example.com/page', { fetch: mockFetch as any, maxChars: 120 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const init = (mockFetch.mock.calls[0] as any)[1] as RequestInit;
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('manual');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.title).toBe('Doc');
      expect(res.text.length).toBe(120);
      expect(res.truncated).toBe(true);
    }
  });

  it('rejects binary content types', async () => {
    const mockFetch = vi.fn(async () => new Response('binary', { status: 200, headers: { 'content-type': 'image/png' } }));
    const res = await fetchPublicUrl('https://example.com/a.png', { fetch: mockFetch as any });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Unsupported content type/);
  });

  it('blocks redirects to private/loopback targets', async () => {
    const mockFetch = vi.fn(async () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } }));
    const res = await fetchPublicUrl('https://example.com/redirect', { fetch: mockFetch as any });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Redirect blocked/);
  });

  it('follows safe public redirects with credentials: omit', async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 301, headers: { location: 'https://docs.example.com/final' } }))
      .mockResolvedValueOnce(new Response('<title>Final</title><p>Clean body</p>', { status: 200, headers: { 'content-type': 'text/html' } }));
    const res = await fetchPublicUrl('https://example.com/old', { fetch: mockFetch as any });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.url).toBe('https://docs.example.com/final');
      expect(res.title).toBe('Final');
      expect(res.text).toBe('Clean body');
    }
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect((mockFetch.mock.calls[1] as any)[1].credentials).toBe('omit');
  });
});
