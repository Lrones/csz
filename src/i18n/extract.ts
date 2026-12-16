/**
 * Collects the English texts of the user interface for translators (scripts/extract-strings.mjs
 * writes them to src/i18n/strings.json; test/i18n.test.ts checks that the list is up to date).
 * No imports: the script runs this file directly with Node.
 */

const ATTRS = ['title', 'placeholder', 'aria-label', 'label', 'alt'];

/** Collapses white space like the page lookup does. */
function key(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Texts worth translating: with at least two letters (not symbols, numbers, element symbols, shortcuts). */
export function translatable(s: string): boolean {
  const k = key(s);
  if (!/\p{L}.*\p{L}/su.test(k)) return false;
  if (/^[A-Z][a-z]?$/.test(k)) return false; // element symbol
  if (/^(Ctrl|Shift|Alt|Del|Esc|Tab)([+ ].*)?$/.test(k)) return false; // key names
  return true;
}

function decode(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

/** Texts of an HTML page: text nodes and the text attributes (not inside script, style, kbd, code, svg). */
export function extractHtml(html: string): string[] {
  const out: string[] = [];
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|kbd|code|svg)\b[\s\S]*?<\/\1>/gi, (m, tag: string) => (tag.toLowerCase() === 'svg' ? m.replace(/>[^<]*</g, '><') : ''));
  for (const m of body.matchAll(/<[a-zA-Z][^>]*>/g)) {
    for (const a of ATTRS) {
      const v = new RegExp(`\\s${a}="([^"]*)"`).exec(m[0]);
      if (v) out.push(key(decode(v[1])));
    }
  }
  for (const m of body.matchAll(/>([^<>]+)</g)) out.push(key(decode(m[1])));
  return out.filter(translatable);
}

/** The first argument of every t('…') or N_('…') call with a plain string (no ${…}). */
export function extractCalls(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/\b(?:t|N_)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? '';
    out.push(raw.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'));
  }
  return out.filter((s) => s.trim());
}

/** The sorted, unique list for translators. */
export function stringList(html: string[], sources: string[]): string[] {
  const all = new Set<string>();
  for (const h of html) for (const s of extractHtml(h)) all.add(s);
  for (const src of sources) for (const s of extractCalls(src)) all.add(s);
  return [...all].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
