/**
 * Localisation (requirement 36: English first; 37: more languages later). See docs/localization.md.
 *
 * The English text itself is the key (as in gettext): code and index.html stay readable, and a
 * missing translation simply shows the English text. A catalogue maps English → translation.
 *
 * - Text built in code goes through t(), with {name} placeholders for values:
 *   t('Your last drawing ({age}) is back', { age }).
 * - Fixed texts of the page (index.html and menus built in code) need no call: with a catalogue
 *   loaded, translatePage() swaps every text node and the title, placeholder, aria-label and
 *   label attributes whose English text is in the catalogue, also in parts added later.
 *
 * English needs no catalogue, so nothing of this runs in the English app.
 */

export type Catalog = Record<string, string>;

let lang = 'en';
let catalog: Catalog = {};

/** The current language (BCP 47 code). */
export function locale(): string {
  return lang;
}

/** Switches the language; an empty catalogue (or 'en') means English. */
export function setLocale(code: string, messages: Catalog = {}): void {
  lang = code || 'en';
  catalog = lang === 'en' ? {} : { ...messages };
}

/** Fills {name} placeholders. */
function fill(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

/**
 * Marks a text for translation where it is defined (a list of menu entries, a table of
 * shortcuts…) without translating it yet: the code that shows it calls t() then.
 */
export function N_(english: string): string {
  return english;
}

/** The text in the current language (the English text when there is no translation). */
export function t(english: string, vars?: Record<string, string | number>): string {
  return fill(catalog[english] ?? english, vars);
}

/** Attributes that hold text for the user. */
export const TEXT_ATTRIBUTES = ['title', 'placeholder', 'aria-label', 'label', 'alt'] as const;

/** The key under which a page text is looked up: trimmed, inner white space collapsed. */
export function textKey(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Translates one text (keeping its leading and trailing white space), or returns null. */
function swap(s: string): string | null {
  const key = textKey(s);
  if (!key || !(key in catalog)) return null;
  const lead = /^\s*/.exec(s)![0];
  const tail = /\s*$/.exec(s)![0];
  return lead + catalog[key] + tail;
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'KBD']);

/** Translates the fixed texts in `root` (text nodes and text attributes) in place. */
export function translateTree(root: Node): void {
  if (lang === 'en') return;
  const visit = (n: Node) => {
    if (n.nodeType === 3) {
      const out = swap(n.nodeValue ?? '');
      if (out !== null) n.nodeValue = out;
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    if (SKIP.has(el.tagName.toUpperCase()) || el.id === 'canvas' || el.hasAttribute('data-no-i18n')) return;
    for (const a of TEXT_ATTRIBUTES) {
      const v = el.getAttribute(a);
      const out = v === null ? null : swap(v);
      if (out !== null) el.setAttribute(a, out);
    }
    for (const c of el.childNodes) visit(c);
  };
  visit(root);
}

let observer: MutationObserver | null = null;

/**
 * Translates the whole page and keeps translating what is added later (menus, pop-ups, status
 * line). The drawing itself is never touched: it is the user's content.
 */
export function translatePage(doc: Document = document): void {
  observer?.disconnect();
  observer = null;
  if (lang === 'en') return;
  doc.documentElement.lang = lang;
  translateTree(doc.body);
  observer = new MutationObserver((records) => {
    observer!.disconnect();
    for (const r of records) {
      if (r.type === 'characterData') translateTree(r.target);
      else if (r.type === 'attributes') translateTree(r.target);
      else for (const n of r.addedNodes) translateTree(n);
    }
    observer!.observe(doc.body, OBSERVE);
  });
  observer.observe(doc.body, OBSERVE);
}

const OBSERVE: MutationObserverInit = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...TEXT_ATTRIBUTES] };
