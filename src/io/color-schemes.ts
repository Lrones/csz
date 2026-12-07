/**
 * The user's own element colour schemes: a name and the element colours that differ from the
 * built-in element colours. Kept in the browser (localStorage) and, for the scheme in use,
 * in each saved .csz file, so a drawing reopens with the same colours on any computer.
 */
export interface ColorScheme {
  name: string;
  /** Element symbol -> #rrggbb; elements not listed keep the built-in element colour. */
  colors: Record<string, string>;
}

export const SCHEMES_KEY = 'csz.colorSchemes.v1';
export const ACTIVE_SCHEME_KEY = 'csz.colorScheme.active.v1';
/** Before named schemes, the periodic table stored one set of colours under this key. */
export const LEGACY_COLORS_KEY = 'csz.elementColors.v1';
/** File format marker of an exported scheme. */
export const SCHEME_FORMAT = 'csz-color-scheme';

const HEX = /^#[0-9a-f]{6}$/i;
const SYMBOL = /^[A-Z][a-z]?$/;

/** A clean copy: valid symbols and colours only, lower-case hex, trimmed name. */
export function cleanScheme(s: unknown): ColorScheme | null {
  if (!s || typeof s !== 'object') return null;
  const o = s as { name?: unknown; colors?: unknown };
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 60) : '';
  if (!name || !o.colors || typeof o.colors !== 'object') return null;
  const colors: Record<string, string> = {};
  for (const [el, hex] of Object.entries(o.colors as Record<string, unknown>)) {
    if (SYMBOL.test(el) && typeof hex === 'string' && HEX.test(hex)) colors[el] = hex.toLowerCase();
  }
  return { name, colors };
}

export function sameColors(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** `base`, or `base 2`, `base 3`… whichever is not taken yet. */
export function uniqueName(schemes: ColorScheme[], base: string): string {
  const taken = new Set(schemes.map((s) => s.name));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

/**
 * Reads the saved schemes. Colours saved by the periodic table before schemes existed become
 * the scheme "My colours" (once; the old key is removed).
 */
export function loadSchemes(storage: Storage | undefined): ColorScheme[] {
  if (!storage) return [];
  let list: ColorScheme[] = [];
  try {
    const raw = JSON.parse(storage.getItem(SCHEMES_KEY) ?? '[]');
    if (Array.isArray(raw)) list = raw.map(cleanScheme).filter((s): s is ColorScheme => !!s);
  } catch {
    list = [];
  }
  try {
    const legacy = storage.getItem(LEGACY_COLORS_KEY);
    if (legacy !== null) {
      const s = cleanScheme({ name: uniqueName(list, 'My colours'), colors: JSON.parse(legacy) });
      if (s && Object.keys(s.colors).length) {
        list.push(s);
        storage.setItem(ACTIVE_SCHEME_KEY, s.name);
      }
      storage.removeItem(LEGACY_COLORS_KEY);
      saveSchemes(storage, list);
    }
  } catch {
    /* corrupt legacy entry: ignore it */
  }
  return list;
}

export function saveSchemes(storage: Storage | undefined, schemes: ColorScheme[]): void {
  try {
    storage?.setItem(SCHEMES_KEY, JSON.stringify(schemes));
  } catch {
    /* storage full or unavailable: the schemes live until the page closes */
  }
}

/**
 * Adds a scheme that came with a file or an import. The same name with the same colours is
 * the same scheme; the same name with other colours gets a new name. Returns the stored scheme.
 */
export function adoptScheme(schemes: ColorScheme[], s: ColorScheme): ColorScheme {
  const same = schemes.find((x) => x.name === s.name);
  if (same && sameColors(same.colors, s.colors)) return same;
  const added = { name: same ? uniqueName(schemes, s.name) : s.name, colors: { ...s.colors } };
  schemes.push(added);
  return added;
}

/** JSON file of one scheme, for sharing with colleagues. */
export function exportScheme(s: ColorScheme): string {
  return JSON.stringify({ format: SCHEME_FORMAT, version: 1, name: s.name, colors: s.colors }, null, 1);
}

export function importScheme(text: string): ColorScheme {
  const doc = JSON.parse(text) as { format?: unknown };
  if (doc.format !== SCHEME_FORMAT) throw new Error('Not a CSZ colour scheme file');
  const s = cleanScheme(doc);
  if (!s) throw new Error('The colour scheme has no name or no colours');
  return s;
}
