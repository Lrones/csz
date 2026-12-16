import { setLocale, translatePage, type Catalog } from './i18n';

/**
 * The languages CSZ can be shown in, each a catalogue English → translation loaded on demand
 * (docs/localization.md). English is built in; more languages are added here, e.g.
 *   de: () => import('./de.json').then((m) => m.default),
 */
export const LOCALES: Record<string, () => Promise<Catalog>> = {};

const KEY = 'csz.locale.v1';

/** The language chosen in this browser (?lang=de in the address wins), if a catalogue exists for it. */
export function chosenLocale(search = location.search, stored = safeGet(KEY)): string {
  const fromUrl = new URLSearchParams(search).get('lang');
  for (const code of [fromUrl, stored]) if (code && code in LOCALES) return code;
  return 'en';
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Loads and applies the chosen language before the page is shown; English does nothing. */
export async function initLocale(): Promise<void> {
  const code = chosenLocale();
  if (code === 'en') return;
  setLocale(code, await LOCALES[code]());
  translatePage();
}
