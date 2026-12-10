/**
 * A small XML reader and writer for the file formats CSZ reads and writes itself (CDXML).
 * Runs the same in the browser and in Node (no DOMParser needed). Supports elements,
 * attributes, text, CDATA, comments, processing instructions and DOCTYPE (skipped), and the
 * predefined and numeric character references. Namespaces are kept as part of the names.
 */

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Text directly inside the element (all text nodes joined, references resolved). */
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Parses an XML document; returns its root element. Throws on malformed markup. */
export function parseXml(src: string): XmlElement {
  let i = 0;
  const n = src.length;
  const root: XmlElement = { name: '#document', attrs: {}, children: [], text: '' };
  const stack: XmlElement[] = [root];
  const top = () => stack[stack.length - 1];
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      top().text += decodeEntities(src.slice(i));
      break;
    }
    if (lt > i) top().text += decodeEntities(src.slice(i, lt));
    i = lt;
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      i = end < 0 ? n : end + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      top().text += src.slice(i + 9, end < 0 ? n : end);
      i = end < 0 ? n : end + 3;
    } else if (src.startsWith('<?', i)) {
      const end = src.indexOf('?>', i + 2);
      i = end < 0 ? n : end + 2;
    } else if (src.startsWith('<!', i)) {
      // DOCTYPE, possibly with an internal subset in [...].
      let depth = 0;
      let j = i + 2;
      for (; j < n; j++) {
        if (src[j] === '[') depth++;
        else if (src[j] === ']') depth--;
        else if (src[j] === '>' && depth <= 0) break;
      }
      i = j + 1;
    } else if (src[i + 1] === '/') {
      const end = src.indexOf('>', i);
      if (end < 0) throw new Error('Unclosed end tag');
      const name = src.slice(i + 2, end).trim();
      const el = stack.pop();
      if (!el || el.name !== name) throw new Error(`Unexpected </${name}>`);
      i = end + 1;
    } else {
      // Start tag: name, attributes, optional "/".
      const m = /^<([^\s/>]+)/.exec(src.slice(i, i + 256));
      if (!m) throw new Error('Malformed tag');
      const el: XmlElement = { name: m[1], attrs: {}, children: [], text: '' };
      let j = i + m[0].length;
      for (;;) {
        while (j < n && /\s/.test(src[j])) j++;
        if (src[j] === '>') {
          j++;
          top().children.push(el);
          stack.push(el);
          break;
        }
        if (src[j] === '/' && src[j + 1] === '>') {
          j += 2;
          top().children.push(el);
          break;
        }
        const am = /^([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/.exec(src.slice(j, j + 65536));
        if (!am) {
          // Huge attribute values (embedded data): find the closing quote directly.
          const nm = /^([^\s=/>]+)\s*=\s*(["'])/.exec(src.slice(j, j + 256));
          if (!nm) throw new Error(`Malformed attribute in <${el.name}>`);
          const start = j + nm[0].length;
          const close = src.indexOf(nm[2], start);
          if (close < 0) throw new Error('Unclosed attribute');
          el.attrs[nm[1]] = decodeEntities(src.slice(start, close));
          j = close + 1;
          continue;
        }
        el.attrs[am[1]] = decodeEntities(am[3] ?? am[4] ?? '');
        j += am[0].length;
      }
      i = j;
    }
  }
  if (stack.length > 1) throw new Error(`Unclosed <${top().name}>`);
  const rootEl = root.children[0];
  if (!rootEl) throw new Error('No root element');
  return rootEl;
}

/** All descendants (depth first) with this name. */
export function findAll(el: XmlElement, name: string, out: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) {
    if (c.name === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}

/** Writes an element (and its children) as indented XML. */
export function writeXml(el: XmlElement, indent = ''): string {
  const attrs = Object.entries(el.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
    .join('');
  if (!el.children.length && !el.text) return `${indent}<${el.name}${attrs}/>`;
  if (!el.children.length) return `${indent}<${el.name}${attrs}>${escapeXml(el.text)}</${el.name}>`;
  // Text and children together (mixed content) do not occur in what CSZ writes.
  const inner = el.children.map((c) => writeXml(c, `${indent}  `)).join('\n');
  return `${indent}<${el.name}${attrs}>\n${inner}\n${indent}</${el.name}>`;
}

export const xml = (name: string, attrs: Record<string, string | number | undefined> = {}, children: XmlElement[] = [], text = ''): XmlElement => {
  const a: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) a[k] = String(v);
  return { name, attrs: a, children, text };
};
