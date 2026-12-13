/**
 * Helpers for the system clipboard: what kind of structure a pasted text holds, and the HTML
 * flavour CSZ writes (a picture for Word and PowerPoint that carries the CSZ data, so a paste
 * into another CSZ window keeps everything).
 */

export type PastedKind = 'csz' | 'svg' | 'cdxml' | 'molfile' | 'inchi' | 'smiles' | 'none';

/** Recognises a structure in pasted text. SMILES is the fallback for one word without blanks. */
export function pastedKind(text: string): PastedKind {
  const t = text.trim();
  if (!t) return 'none';
  if (t.startsWith('{') && /"format"\s*:\s*"csz"/.test(t)) return 'csz';
  if (/<CDXML[\s>]/.test(t)) return 'cdxml';
  if (/<svg[\s>]/.test(t)) return 'svg';
  if (/^M {2}END\s*$/m.test(t) || /\bV[23]000\b/.test(t)) return 'molfile';
  if (/^InChI=/.test(t)) return 'inchi';
  const word = smilesWord(t);
  return word ? 'smiles' : 'none';
}

/**
 * The SMILES in pasted text: the first word of the first line ("CCO ethanol" gives CCO), if it
 * looks like SMILES (only characters SMILES uses, at least one atom letter). Null otherwise.
 */
export function smilesWord(text: string): string | null {
  const line = text.trim().split(/\r?\n/)[0] ?? '';
  const word = line.split(/\s+/)[0] ?? '';
  if (!word || word.length > 2000) return null;
  if (!/^[A-Za-z0-9@+\-[\]()=#$%:/\\.*~&!?<>,;{}^']+$/.test(word)) return null;
  if (!/[BCNOPSFIHKLMRTVWXYZbcnops]/.test(word)) return null;
  // Plain words ("Hello", "Benzene") are names, not SMILES: SMILES has no lower-case run
  // of three letters outside brackets, except aromatic atom runs (c, n, o, s, p, b).
  const outside = word.replace(/\[[^\]]*\]/g, '');
  if (/[a-z]{2,}/.test(outside.replace(/[cnospb]/g, ''))) return null;
  if (/^[A-Z][a-z]{3,}$/.test(word)) return null;
  return word;
}

/** Base64 of bytes (chunked, so large pictures do not overflow the call stack). */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const toBase64 = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const fromBase64 = (b64: string): string => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

/**
 * HTML for the clipboard: one picture (data URL) at its size in points, with the drawing's CSZ
 * data in a data attribute. Office programs paste the picture; CSZ reads the data back.
 */
export function clipboardHtml(imageUrl: string, widthPt: number, heightPt: number, csz: string, alt: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<img src="${imageUrl}" width="${Math.round((widthPt * 96) / 72)}" height="${Math.round((heightPt * 96) / 72)}" style="width:${widthPt.toFixed(1)}pt;height:${heightPt.toFixed(1)}pt" alt="${esc(alt)}" data-csz="${toBase64(csz)}">`;
}

/** The CSZ data in HTML written by clipboardHtml (another CSZ window), or null. */
export function cszFromHtml(html: string): string | null {
  const m = /data-csz="([A-Za-z0-9+/=]+)"/.exec(html);
  if (!m) return null;
  try {
    return fromBase64(m[1]);
  } catch {
    return null;
  }
}

/** "⌘" on Apple devices, "Ctrl" elsewhere, for key names shown to the user. */
export function isApple(platform: string): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(platform);
}

/** Key names in a text for Apple devices: Ctrl+Z → ⌘Z, "Ctrl/⌘" → ⌘. Other systems unchanged. */
export function appleKeys(text: string): string {
  return text.replace(/Ctrl\s*\/\s*⌘/g, '⌘').replace(/Strg\s*\/\s*⌘/g, '⌘').replace(/\bCtrl\+/g, '⌘').replace(/\bCtrl\b/g, '⌘');
}
