import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import pkg from './package.json' with { type: 'json' };
import { PUBLIC_FILES, serviceWorkerSource, webManifest } from './src/pwa/sw-source.ts';

/**
 * Content Security Policy for production builds. connect-src allows only the two structure
 * databases used by the online structure search (PubChem, CAS Common Chemistry), which runs on an explicit
 * click and sends only the text the user typed; everything else (beacons, WebSockets, other hosts) is blocked. WebAssembly needs 'wasm-unsafe-eval'.
 * The single-file build has to allow inline scripts/styles because everything is inlined.
 */
function csp(single: boolean): Plugin {
  const script = single ? "'unsafe-inline' 'wasm-unsafe-eval'" : "'self' 'wasm-unsafe-eval'";
  const policy = [
    "default-src 'none'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${single ? '' : "'self' "}https://pubchem.ncbi.nlm.nih.gov https://commonchemistry.cas.org`,
    // The installed app (PWA): its manifest and its offline service worker, both from this site.
    ...(single ? [] : ["manifest-src 'self'", "worker-src 'self'"]),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'csz-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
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
    plugins: [oclNoResourceUrl(), csp(single), ...(single ? [viteSingleFile({ removeViteModuleLoader: true })] : [pwa()])],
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
