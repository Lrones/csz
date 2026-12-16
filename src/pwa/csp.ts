/**
 * Content Security Policy of CSZ (confidentiality, CLAUDE.md rule 1). It is written into the
 * page at build time (vite.config.ts) and checked by test/privacy.test.ts.
 *
 * - connect-src allows only the two structure databases of the online structure search
 *   (PubChem, CAS Common Chemistry). That search runs only on an explicit click and sends only
 *   the text the user typed; "Strictly offline" (Settings) blocks even these two.
 * - Everything else that could reach a server is closed: default-src 'none', no frames,
 *   objects, form targets, base URL, remote images or fonts.
 * - Scripts: only the app's own files (hosted build) or, in the single-file build, only the
 *   one inline script whose SHA-256 hash is written in at build time. Event handler
 *   attributes (onload=, onerror=…) never run, so even a manipulated file that smuggled markup
 *   into the drawing could not execute code. WebAssembly (RDKit) needs 'wasm-unsafe-eval'.
 */

/** The hosts the online structure search may talk to (and nothing else). */
export const SEARCH_HOSTS = ['https://pubchem.ncbi.nlm.nih.gov', 'https://commonchemistry.cas.org'] as const;

/** Placeholder for the inline script hashes of the single-file build, replaced after bundling. */
export const SCRIPT_HASH_PLACEHOLDER = '__CSZ_SCRIPT_HASHES__';

export function contentSecurityPolicy(single: boolean): string {
  const script = single ? `${SCRIPT_HASH_PLACEHOLDER} 'wasm-unsafe-eval'` : "'self' 'wasm-unsafe-eval'";
  return [
    "default-src 'none'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${single ? '' : "'self' "}${SEARCH_HOSTS.join(' ')}`,
    // The installed app (PWA): its manifest and its offline service worker, both from this site.
    ...(single ? [] : ["manifest-src 'self'", "worker-src 'self'"]),
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/** The policy that "Strictly offline" adds on top (policies only ever tighten): no outside host at all. */
export const STRICT_OFFLINE_POLICY = "connect-src 'self'";

/** Inline <script> bodies of an HTML page (for the hashes of the single-file build). */
export function inlineScripts(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc\s*=/.test(m[1])) out.push(m[2]);
  }
  return out;
}
