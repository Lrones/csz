import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import pkg from './package.json' with { type: 'json' };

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

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    plugins: [csp(single), ...(single ? [viteSingleFile({ removeViteModuleLoader: true })] : [])],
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
