import chemdrawTest from './fixtures/chemdraw-test.cdxml?raw';
import { describe, expect, it } from 'vitest';
import { parseCdxml, toCdxml } from '../src/io/cdxml';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { fromMolfileV3000 } from '../src/io/molfile';
import type { Molecule } from '../src/model/molecule';
import { renderBody, renderSvgDocument, type RenderOptions } from '../src/render/render';
import { normalizeStyle, STYLES } from '../src/render/style';

/**
 * Confidentiality (docs/privacy.md): a manipulated file must not be able to put its own markup
 * into the page. The drawing is drawn as SVG markup (innerHTML), so every value read from a
 * file is either checked (numbers, colours, kinds) or escaped (text). These tests put a
 * payload into every single value of a CSZ document, a CDXML file and a Molfile, one at a time,
 * and check that it never comes out as markup: no element of its own and no attribute of its own.
 */
const PAYLOAD = 'x" data-pwn="1" onload="alert(1)"><zz/><script>alert(1)</script>';

/**
 * Where the payload came out as markup (with some context), or null. Only real tags count:
 * escaped text (&lt;zz…) and quotes in text content are harmless.
 */
function leaks(markup: string): string | null {
  for (const m of markup.matchAll(/<\/?([a-zA-Z][\w:-]*)([^>]*)>/g)) {
    if (/^(zz|script)$/i.test(m[1]) || /\s(data-pwn|onload)\s*=\s*["'\w]/i.test(m[2])) return markup.slice(Math.max(0, m.index - 200), m.index + m[0].length);
  }
  return null;
}

const OPTION_SETS: Omit<RenderOptions, 'style'>[] = [
  { colors: 'mono', dativeArrows: true },
  { colors: 'jmol', dativeArrows: false, editor: true, aromaticCircles: false, bondGradient: true, endGradient: true, bondColoring: 'half', lonePairs: 'bar', hapticStyle: 'dashed' },
];

function renderAll(mol: Molecule, settings?: Record<string, unknown>): string[] {
  const style = settings?.customStyle ? normalizeStyle(settings.customStyle) : STYLES[0];
  const out: string[] = [];
  for (const o of OPTION_SETS) {
    out.push(renderBody(mol, { style, ...o }));
    out.push(renderSvgDocument(mol, { style, ...o, padding: 4 }));
  }
  out.push(toCdxml(mol, { style }));
  return out;
}

/** Every leaf of a JSON value, with a setter that puts something else there. */
function leaves(root: unknown): { path: string; set: (v: unknown) => void }[] {
  const out: { path: string; set: (v: unknown) => void }[] = [];
  const walk = (v: unknown, path: string, set: (x: unknown) => void) => {
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, (y) => ((v as Record<string, unknown>)[k] = y));
    } else out.push({ path, set });
  };
  walk(root, '$', () => {});
  return out;
}

/** A drawing that uses every kind of object and most optional fields. */
const SAMPLE = {
  format: 'csz',
  version: 1,
  molecule: {
    atoms: [
      { id: 1, el: 'C', x: 0, y: 0, charge: 1, chargeKind: 'formal', isotope: 13, partial: '+', partialAngle: 45, radical: 1, lonePairs: 1, hCount: 1, hAngle: 90, color: '#ff0000', highlight: '#fff59d', colorBonds: 'half', z: 0.5 },
      { id: 2, el: 'O', x: 1, y: 0, charge: 0 },
      { id: 3, el: 'C', x: 1.5, y: 0.86, charge: 0, abbr: 'CO2Et', labelAngle: 30, colorLabel: true },
      { id: 4, el: 'Fe', x: 3, y: 0, charge: 0 },
      { id: 5, el: 'C', x: 4, y: 0.5, charge: 0 },
      { id: 6, el: 'C', x: 4, y: -0.5, charge: 0 },
      { id: 7, el: 'C', x: 4.8, y: 0, charge: 0 },
    ],
    bonds: [
      { id: 10, a: 1, b: 2, order: 2, kind: 'covalent', stereo: 'none', color: '#00ff00', highlight: '#fff59d', colored: 'full', colorFrom: 1 },
      { id: 11, a: 2, b: 3, order: 1, kind: 'covalent', stereo: 'wedge' },
      { id: 12, a: 5, b: 6, order: 1, kind: 'covalent', stereo: 'none' },
      { id: 13, a: 6, b: 7, order: 1, kind: 'covalent', stereo: 'none' },
      { id: 14, a: 7, b: 5, order: 1, kind: 'covalent', stereo: 'none' },
    ],
    haptics: [{ id: 20, metal: 4, atoms: [5, 6, 7] }],
    brackets: [{ id: 30, kind: 'square', x1: -1, y1: -1, x2: 2, y2: 2, sup: '2+', sub: 'n' }],
    texts: [{ id: 40, x: 0, y: 3, text: 'H_2O, *cat.* \\alpha' }, { id: 41, x: 2, y: 3, text: '1', kind: 'number', auto: true }],
    ringFills: [{ id: 50, atoms: [5, 6, 7], color: '#dbeafe' }],
    arrows: [{ id: 60, kind: 'forward', x1: 6, y1: 0, x2: 9, y2: 0, above: 'LDA, THF', below: '−78 °C', color: '#0000ff', via: [{ x: 7.5, y: -1 }] }],
    shapes: [{ id: 70, kind: 'rect', x1: -2, y1: -2, x2: 10, y2: 4, radius: 0.5, dashed: true, fill: '#eeeeee', color: '#333333' }],
    curves: [{ id: 80, kind: 'pair', from: { atom: 2 }, to: { bond: 10 }, bend: 0.4, color: '#aa0000' }],
  },
  settings: {
    style: 'custom',
    colors: 'jmol',
    customStyle: { id: 'custom', name: 'Mine', fontFamily: 'Arimo', bondLength: 14.4, lineWidth: 0.6 },
    colorScheme: { name: 'Mine', colors: { O: '#ff0000' } },
    exportScale: 100,
  },
};

describe('confidentiality: files cannot inject markup', () => {
  it('the sample drawing itself opens and renders', () => {
    const { molecule, settings } = parseCsz(JSON.stringify(SAMPLE));
    expect(molecule.atoms.size).toBe(7);
    for (const m of renderAll(molecule, settings)) expect(leaks(m)).toBeNull();
  });

  it('a payload in any value of a CSZ document never becomes markup', () => {
    const paths = leaves(structuredClone(SAMPLE)).map((l) => l.path);
    let parsed = 0;
    for (const [i, path] of paths.entries()) {
      for (const mode of ['replace', 'append'] as const) {
        const doc = structuredClone(SAMPLE);
        const leaf = leaves(doc)[i];
        const old = path.split('.').reduce<unknown>((o, k) => (k === '$' ? o : (o as Record<string, unknown>)[k]), doc);
        leaf.set(mode === 'replace' ? PAYLOAD : `${String(old)}${PAYLOAD}`);
        let res: ReturnType<typeof parseCsz>;
        try {
          res = parseCsz(JSON.stringify(doc));
        } catch {
          continue; // refused as invalid: safe
        }
        parsed++;
        for (const m of [...renderAll(res.molecule, res.settings), serializeCsz(res.molecule, res.settings)]) {
          const where = leaks(m.startsWith('{') ? '' : m);
          if (where) console.log(`LEAK ${mode} ${path}: ${where}`);
          expect(where, `${mode} ${path}`).toBeNull();
        }
        // Settings keep only known keys with valid values.
        for (const v of Object.values(res.settings ?? {})) if (typeof v === 'string') expect(v.includes('<'), `${mode} ${path}`).toBe(false);
      }
    }
    expect(parsed).toBeGreaterThan(paths.length);
  });

  it('unknown settings keys are dropped', () => {
    const doc = structuredClone(SAMPLE) as typeof SAMPLE & { settings: Record<string, unknown> };
    doc.settings.evil = PAYLOAD;
    doc.settings.__proto__x = 1;
    const { settings } = parseCsz(JSON.stringify(doc));
    expect(Object.keys(settings ?? {}).sort()).toEqual(['colorScheme', 'colors', 'customStyle', 'exportScale', 'style']);
  });

  it('a payload in any attribute or text of a CDXML file never becomes markup', () => {
    const src = chemdrawTest;
    const esc = PAYLOAD.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const attrs = [...src.matchAll(/="([^"]*)"/g)];
    const texts = [...src.matchAll(/>([^<>]+)</g)].filter((m) => m[1].trim());
    expect(attrs.length).toBeGreaterThan(100);
    let parsed = 0;
    for (const m of [...attrs, ...texts]) {
      const start = m.index! + m[0].indexOf(m[1]);
      const variant = src.slice(0, start) + m[1] + esc + src.slice(start + m[1].length);
      let mol: Molecule;
      try {
        mol = parseCdxml(variant);
      } catch {
        continue;
      }
      parsed++;
      for (const out of renderAll(mol)) {
        const where = leaks(out);
        if (where) console.log(`LEAK ${m[0].slice(0, 40)}: ${where}`);
        expect(where, m[0].slice(0, 60)).toBeNull();
      }
    }
    expect(parsed).toBeGreaterThan(50);
  });

  it('a payload in a Molfile atom never becomes markup', () => {
    const mol = (sym: string) => `
  CSZ

  0  0  0     0  0            999 V3000
M  V30 BEGIN CTAB
M  V30 COUNTS 2 1 0 0 0
M  V30 BEGIN ATOM
M  V30 1 ${sym} 0 0 0 0
M  V30 2 C 1.5 0 0 0
M  V30 END ATOM
M  V30 BEGIN BOND
M  V30 1 1 1 2
M  V30 END BOND
M  V30 END CTAB
M  END
`;
    for (const sym of ['"<zz/>"', 'O"data-pwn="1"', '<script>']) {
      let m: Molecule;
      try {
        m = fromMolfileV3000(mol(sym));
      } catch {
        continue;
      }
      for (const out of renderAll(m)) expect(leaks(out), sym).toBeNull();
    }
  });
});
