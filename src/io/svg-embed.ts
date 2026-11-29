/**
 * Embeds the CSZ source document in exported SVG so that a drawing can be reopened
 * and edited later (round-trip). The JSON is stored as escaped text in <metadata>.
 */
const NS = 'https://github.com/lrones/csz/ns/1';

export function cszMetadata(cszJson: string): string {
  const text = cszJson.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<metadata><csz:document xmlns:csz="${NS}">${text}</csz:document></metadata>`;
}

/** Returns the embedded CSZ JSON, or null if the SVG has none. */
export function extractCszFromSvg(svg: string): string | null {
  const m = svg.match(/<csz:document[^>]*>([\s\S]*?)<\/csz:document>/);
  if (!m) return null;
  return m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
