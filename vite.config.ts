import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import pkg from './package.json' with { type: 'json' };
import { PUBLIC_FILES, serviceWorkerSource, webManifest } from './src/pwa/sw-source.ts';
import { contentSecurityPolicy, inlineScripts, SCRIPT_HASH_PLACEHOLDER } from './src/pwa/csp.ts';

/** Writes the Content Security Policy (src/pwa/csp.ts) into the page. */
function csp(single: boolean): Plugin {
  const policy = contentSecurityPolicy(single);
  return {
    name: 'csz-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  };
}

/**
 * Single-file build: once everything is inlined, the SHA-256 hashes of the inline scripts take
 * the place of the placeholder in script-src, so no other inline script or event handler runs.
 */
function cspScriptHashes(): Plugin {
  const sha256 = async (text: string) => {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    let bin = '';
    for (const b of digest) bin += String.fromCharCode(b);
    return `'sha256-${btoa(bin)}'`;
  };
  let outDir = '';
  return {
    name: 'csz-csp-hashes',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = `${config.root}/${config.build.outDir}`;
    },
    // After vite-plugin-singlefile has inlined the scripts (it does so while the bundle is written).
    async closeBundle() {
      // Node's fs without @types/node: the module name as a plain string keeps tsc out of it.
      const fsName: string = 'node:fs/promises';
      const fs = (await import(/* @vite-ignore */ fsName)) as { readFile(p: string, e: string): Promise<string>; writeFile(p: string, d: string): Promise<void> };
      const file = `${outDir}/index.html`;
      const html = await fs.readFile(file, 'utf8');
      if (!html.includes(SCRIPT_HASH_PLACEHOLDER)) return;
      const hashes = await Promise.all(inlineScripts(html).map(sha256));
      if (!hashes.length) throw new Error('csz-csp-hashes: no inline script found for the script hashes');
      await fs.writeFile(file, html.replace(SCRIPT_HASH_PLACEHOLDER, hashes.join(' ')));
    },
  };
}

/**
 * Installable app (PWA) for the hosted build: a web app manifest, the icons and a service
 * worker that keeps the app's own files for offline use. Not part of the single-file build
 * (a file opened from disk or an embedded preview cannot install a service worker).
 */
function pwa(): Plugin {
  return {
    name: 'csz-pwa',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<title>',
        [
          '<link rel="manifest" href="manifest.webmanifest" />',
          '<meta name="theme-color" content="#ffffff" />',
          '<link rel="icon" href="icons/icon.svg" type="image/svg+xml" />',
          '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png" />',
          '<meta name="mobile-web-app-capable" content="yes" />',
          '<title>',
        ].join('\n    '),
      ),
    generateBundle(_options, bundle) {
      const files = [...Object.keys(bundle), ...PUBLIC_FILES].filter((f) => !f.endsWith('.map')).sort();
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: webManifest(pkg.version) });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource(pkg.version, [...files, 'manifest.webmanifest']) });
    },
  };
}

/**
 * OpenChemLib points at its resources.json with new URL(…, import.meta.url) for an optional
 * fetch, which would copy the 1.3 MB file a second time; CSZ registers the tables itself
 * (chem/geometry3d.ts), so that reference is dropped.
 */
function oclNoResourceUrl(): Plugin {
  return {
    name: 'csz-ocl-no-resource-url',
    enforce: 'pre',
    transform(code, id) {
      if (!/openchemlib[\\/]dist[\\/]openchemlib\.js$/.test(id)) return null;
      return code.replace('new URL("resources.json",import.meta.url)', '"resources.json"');
    },
  };
}

/** Absolute file path of a file next to this config (Windows: without the leading slash). */
function filePath(relative: string): string {
  return decodeURIComponent(new URL(relative, import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    define: { __APP_VERSION__: JSON.stringify(pkg.version), __PWA__: JSON.stringify(!single) },
    publicDir: single ? false : 'public',
    // OpenChemLib's data tables (torsion statistics, MMFF94 parameters); the package does not export the file.
    resolve: { alias: { '@ocl-resources': filePath('./node_modules/openchemlib/dist/resources.json') } },
    plugins: [oclNoResourceUrl(), csp(single), ...(single ? [viteSingleFile({ removeViteModuleLoader: true }), cspScriptHashes()] : [pwa()])],
    build: {
      outDir: single ? 'dist-single' : 'dist',
      target: 'es2022',
      // Single file: inline everything, including the RDKit WebAssembly binary.
      assetsInlineLimit: single ? Number.MAX_SAFE_INTEGER : 4096,
      chunkSizeWarningLimit: 12000,
    },
    test: {
      environment: 'node',
      testTimeout: 30000,
    },
  };
});
