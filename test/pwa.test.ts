import { describe, expect, it } from 'vitest';
import { PUBLIC_FILES, hashFiles, serviceWorkerSource, webManifest } from '../src/pwa/sw-source';

const icons = Object.keys(import.meta.glob('../public/**/*', { query: '?url', eager: false })).map((f) => f.replace('../public/', '')).sort();

describe('installable app (PWA)', () => {
  it('caches every file of public/ for offline use', () => {
    expect([...PUBLIC_FILES].sort()).toEqual(icons);
  });

  it('service worker caches only the app files and leaves other hosts alone', () => {
    const sw = serviceWorkerSource('1.2.3', ['index.html', 'assets/a.js', 'assets/b.wasm']);
    expect(sw).toContain('"./","assets/a.js","assets/b.wasm"');
    expect(sw).toContain("if (req.method !== 'GET') return;");
    expect(sw).toContain('if (url.origin !== self.location.origin) return;');
    // Nothing is ever written to the cache at run time (drawings never end up there).
    expect(sw).not.toMatch(/cache\.put|\.put\(/);
    expect(sw).toContain('csz-1.2.3-');
  });

  it('new version is fetched past the HTTP cache (no stale page in the new cache)', () => {
    const sw = serviceWorkerSource('1.2.3', ['index.html']);
    expect(sw).toContain("new Request(f, { cache: 'reload' })");
  });

  it('cache name changes with the file list (new build = new cache)', () => {
    expect(hashFiles(['a', 'b'])).toBe(hashFiles(['b', 'a']));
    expect(hashFiles(['a', 'b'])).not.toBe(hashFiles(['a', 'c']));
  });

  it('manifest: standalone app with icons and the file types CSZ opens', () => {
    const m = JSON.parse(webManifest('1.0.0'));
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('./');
    for (const i of m.icons) expect(PUBLIC_FILES).toContain(i.src);
    expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
    expect(Object.values(m.file_handlers[0].accept).flat()).toEqual(expect.arrayContaining(['.csz', '.cdxml', '.cdx', '.mol']));
  });
});
