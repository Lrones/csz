import { describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
import { contentSecurityPolicy, inlineScripts, SEARCH_HOSTS, STRICT_OFFLINE_POLICY } from '../src/pwa/csp';
import { serviceWorkerSource } from '../src/pwa/sw-source';
import { searchStructures } from '../src/io/structure-search';

/** Confidentiality checks (docs/privacy.md, CLAUDE.md rule 1). */

const sources = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function directives(policy: string): Map<string, string[]> {
  return new Map(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
}

describe('Content Security Policy', () => {
  for (const single of [false, true]) {
    const label = single ? 'single file' : 'hosted';
    const d = directives(contentSecurityPolicy(single));
    it(`${label}: everything closed by default`, () => {
      expect(d.get('default-src')).toEqual(["'none'"]);
      for (const k of ['object-src', 'base-uri', 'form-action', 'frame-src']) expect(d.get(k)).toEqual(["'none'"]);
    });
    it(`${label}: connections only to the app itself and the two search databases`, () => {
      const allowed = d.get('connect-src')!.filter((v) => v !== "'self'");
      expect(allowed).toEqual([...SEARCH_HOSTS]);
      expect(d.get('connect-src')).not.toContain('*');
    });
    it(`${label}: images and fonts never from other hosts`, () => {
      expect(d.get('img-src')!.every((v) => ["'self'", 'data:', 'blob:'].includes(v))).toBe(true);
      expect(d.get('font-src')).toEqual(["'self'"]);
    });
    it(`${label}: no inline scripts or event handlers, no eval`, () => {
      const script = d.get('script-src')!;
      expect(script).not.toContain("'unsafe-inline'");
      expect(script).not.toContain("'unsafe-eval'");
      expect(script).not.toContain("'unsafe-hashes'");
    });
  }

  it('Strictly offline adds a policy without any outside host', () => {
    expect(STRICT_OFFLINE_POLICY).toBe("connect-src 'self'");
  });

  it('the page source has no inline scripts or event handler attributes', () => {
    expect(inlineScripts(indexHtml)).toEqual([]);
    expect(/\son[a-z]+\s*=/i.test(indexHtml.replace(/<!--[\s\S]*?-->/g, ''))).toBe(false);
  });
});

describe('network access in the source', () => {
  // Every API that can send data off the device, and the only files allowed to use it.
  const RULES: [RegExp, string[]][] = [
    [/\bfetch\s*\(/, ['../src/io/structure-search.ts', '../src/pwa/sw-source.ts']],
    [/\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b|\bRTCPeerConnection\b|\bWebTransport\b/, []],
    [/\bwindow\.open\s*\(|\blocation\.(href|assign|replace)\b/, []],
    [/\bnew\s+(Shared)?Worker\s*\(/, []],
    [/https?:\/\/(?!www\.w3\.org\/|www\.cambridgesoft\.com\/xml\/cdxml\.dtd|github\.com\/lrones\/csz\/ns\/)/, ['../src/io/structure-search.ts', '../src/pwa/csp.ts', '../src/help.ts']], // help.ts: links the user can click (new tab, no data)
  ];
  it('the source files were found', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
  });
  for (const [re, allowed] of RULES) {
    it(`${re.source.slice(0, 50)}… only in ${allowed.length ? allowed.join(', ') : 'no file'}`, () => {
      const users = Object.entries(sources)
        .filter(([, text]) => re.test(text.replace(/^\s*(\/\/|\*).*$/gm, '')))
        .map(([file]) => file)
        .sort();
      expect(users.filter((f) => !allowed.includes(f))).toEqual([]);
    });
  }

  it('the only mailto: link carries no drawing data', () => {
    const main = sources['../src/main.ts'];
    const lines = main.split('\n').filter((l) => l.includes('mailto:') && !/^\s*(\/\/|\*)/.test(l));
    expect(lines.length).toBe(1);
    expect(lines[0]).not.toMatch(/csz|smiles|svg|mol\b/i);
  });
});

describe('online structure search', () => {
  it('sends only the typed text to the search host, nothing about the drawing', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ IdentifierList: { CID: [] } }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    await searchStructures('caffeine', { fetchFn }).catch(() => undefined);
    expect(seen.length).toBeGreaterThan(0);
    for (const r of seen) {
      expect(SEARCH_HOSTS.some((h) => r.url.startsWith(`${h}/`))).toBe(true);
      expect(r.init?.body).toBeUndefined();
      expect(decodeURIComponent(r.url)).toContain('caffeine');
    }
  });

  it('a CAS token goes only to CAS', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ count: 0, results: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    await searchStructures('caffeine', { fetchFn, token: 'SECRET' }).catch(() => undefined);
    for (const r of seen) {
      const sent = JSON.stringify(r.init?.headers ?? {}) + r.url;
      if (!r.url.startsWith('https://commonchemistry.cas.org/')) expect(sent).not.toContain('SECRET');
    }
  });
});

describe('offline service worker', () => {
  it('handles only GET requests to the app itself and stores nothing else', () => {
    const sw = serviceWorkerSource('1.0.0', ['index.html', 'assets/a.js']);
    expect(sw).toContain("if (req.method !== 'GET') return;");
    expect(sw).toContain('if (url.origin !== self.location.origin) return;');
    expect(sw).not.toMatch(/cache\.put|\.put\(/);
  });
});
