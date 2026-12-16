import { describe, expect, it } from 'vitest';
import { smilesToMolecule } from '../src/chem/rdkit';
import { arrangeScheme } from '../src/editor/arrange';
import { addNumbers } from '../src/editor/numbers';
import { arrangeWilkinson, ferrocene, zeise } from '../src/examples';
import { EXAMPLES } from '../src/examples/gallery';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { normalizeStyle, styleById } from '../src/render/style';

/**
 * The example drawings of the Help window (src/examples/*.csz). They are built here from SMILES
 * with the app's own layout and saved as files; rebuild them with
 *   GEN_EXAMPLES=1 npx vitest run test/examples.test.ts
 * Without GEN_EXAMPLES the test checks the saved files.
 */

type Part = string | Molecule | { arrow: 'forward' | 'equilibrium' | 'retro'; above?: string; below?: string } | '+';

async function mol(p: string | Molecule): Promise<Molecule> {
  if (p instanceof Molecule) return p.clone();
  const m = await smilesToMolecule(p);
  if (!m) throw new Error(`SMILES ${p}`);
  return m;
}

/** A row: structures, + signs and arrows from left to right, lined up, with compound numbers. */
async function row(m: Molecule, parts: Part[], y: number, styleId: string, numbers = true): Promise<void> {
  let x = 0;
  const style = styleById(styleId);
  for (const p of parts) {
    if (p === '+') {
      m.addText(x, y - 0.3, '+');
      x += 1.2;
    } else if (typeof p === 'object' && !(p instanceof Molecule)) {
      const len = Math.max(2.5, 0.35 * Math.max(p.above?.length ?? 0, p.below?.length ?? 0));
      m.addArrow(p.arrow, x, y, x + len, y, { ...(p.above ? { above: p.above } : {}), ...(p.below ? { below: p.below } : {}) });
      x += len + 0.8;
    } else {
      const part = await mol(p);
      const xs = [...part.atoms.values()].map((a) => a.x);
      const ys = [...part.atoms.values()].map((a) => a.y);
      const dx = x - Math.min(...xs);
      const dy = y - (Math.min(...ys) + Math.max(...ys)) / 2;
      m.merge(part, dx, dy);
      x += Math.max(...xs) - Math.min(...xs) + 1.2;
    }
  }
  arrangeScheme(m, style);
  if (numbers) addNumbers(m, style);
}

function atomBy(m: Molecule, test: (a: { el: string; charge: number }) => boolean, after = 0): number {
  const a = [...m.atoms.values()].find((x) => x.id > after && test(x));
  if (!a) throw new Error('atom not found');
  return a.id;
}

async function build(): Promise<Record<string, { molecule: Molecule; settings: Record<string, unknown> }>> {
  const out: Record<string, { molecule: Molecule; settings: Record<string, unknown> }> = {};

  // 1. A reaction scheme with conditions and compound numbers (Claisen–Schmidt condensation).
  {
    const m = new Molecule();
    await row(m, ['O=Cc1ccccc1', '+', 'CC(C)=O', { arrow: 'forward', above: 'NaOH (aq)', below: 'EtOH, 25 °C, 2 h' }, 'CC(=O)/C=C/c1ccccc1'], 0, 'acs');
    out['reaction-scheme'] = { molecule: m, settings: { style: 'acs', colors: 'mono', showCip: true, aromaticCircles: false } };
  }

  // 2. A mechanism with curved arrows (SN2: hydroxide attacks bromomethane).
  {
    const m = new Molecule();
    await row(m, ['[OH-]', 'CBr', { arrow: 'forward' }, 'CO', '+', '[Br-]'], 0, 'acs', false);
    const o = atomBy(m, (a) => a.el === 'O' && a.charge === -1);
    const c = atomBy(m, (a) => a.el === 'C');
    const br = atomBy(m, (a) => a.el === 'Br' && a.charge === 0);
    const cbr = m.bondBetween(c, br)!;
    // A longer C–Br bond leaves room for the arrow that breaks it.
    const [ca, ba] = [m.atom(c), m.atom(br)];
    const len = Math.hypot(ba.x - ca.x, ba.y - ca.y);
    ba.x = ca.x + ((ba.x - ca.x) / len) * 1.6;
    ba.y = ca.y + ((ba.y - ca.y) / len) * 1.6;
    // Lone pairs where they matter: the nucleophile and the leaving bromide.
    m.atom(o).lonePairs = true;
    m.atom(atomBy(m, (a) => a.el === 'Br' && a.charge === -1)).lonePairs = true;
    // Methyl groups written out (H3C), as usual in mechanisms; then line the row up again.
    for (const a of m.atoms.values()) if (a.el === 'C') a.showLabel = true;
    arrangeScheme(m, styleById('acs'));
    m.addCurve('pair', { atom: o }, { atom: c }, { bend: 0.6 });
    m.addCurve('pair', { bond: cbr.id }, { atom: br }, { bend: 0.9 });
    out['mechanism'] = { molecule: m, settings: { style: 'acs', colors: 'mono', lonePairs: 'off', aromaticCircles: false } };
  }

  // 3. Metal complexes: η bonds, dative bonds, square-planar and textbook layouts.
  {
    const m = new Molecule();
    const wilkinson = (await mol('Cl[Rh](<-P(c1ccccc1)(c1ccccc1)c1ccccc1)(<-P(c1ccccc1)(c1ccccc1)c1ccccc1)<-P(c1ccccc1)(c1ccccc1)c1ccccc1'))!;
    arrangeWilkinson(wilkinson);
    await row(m, [ferrocene(), zeise(), 'N->[Pt](Cl)(Cl)<-N', wilkinson], 0, 'acs');
    out['metal-complexes'] = { molecule: m, settings: { style: 'acs', colors: 'mono', dativeArrows: true, aromaticCircles: false, hapticStyle: 'circle' } };
  }

  // 4. Stereochemistry with CIP labels (R/S, E/Z) shown.
  {
    const m = new Molecule();
    await row(m, ['CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O', 'C[C@@H](C(=O)O)N', 'O=C/C=C/c1ccccc1', 'C/C=C\\C(=O)O'], 0, 'acs');
    out['stereochemistry'] = { molecule: m, settings: { style: 'acs', colors: 'mono', showCip: true, aromaticCircles: false } };
  }

  // 5. Colours: element colours, filled rings, Angewandte style.
  {
    const m = new Molecule();
    await row(m, ['CN1C=NC2=C1C(=O)N(C)C(=O)N2C', 'CC(=O)OC1=CC=CC=C1C(=O)O', 'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O'], 0, 'angew');
    const fills = ['#dcfce7', '#fef3c7', '#dbeafe', '#fde2e4'];
    m.rings().forEach((r, i) => m.setRingFill(r, fills[i % fills.length]));
    out['colours'] = { molecule: m, settings: { style: 'angew', colors: 'jmol', bondColoring: 'half', aromaticCircles: false } };
  }
  return out;
}

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const files = import.meta.glob('../src/examples/*.csz', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('example drawings', () => {
  it.runIf(env.GEN_EXAMPLES === '1')('are generated', async () => {
    const fsName: string = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsName)) as { writeFileSync(p: string, d: string): void };
    for (const [key, ex] of Object.entries(await build())) {
      // Through the reader once, so the file is exactly what the app saves.
      const back = parseCsz(serializeCsz(ex.molecule, ex.settings));
      fs.writeFileSync(new URL(`../src/examples/${key}.csz`, import.meta.url).pathname, serializeCsz(back.molecule, back.settings) + '\n');
    }
  }, 120000);

  it('every gallery entry has its file, and every file is in the gallery', () => {
    const keys = Object.keys(files).map((f) => /([\w-]+)\.csz$/.exec(f)![1]).sort();
    expect(EXAMPLES.map((e) => e.key).sort()).toEqual(keys);
  });

  for (const [file, text] of Object.entries(files)) {
    it(`${file} opens, renders and has no valence warning`, () => {
      const { molecule, settings } = parseCsz(text);
      expect(molecule.atoms.size).toBeGreaterThan(5);
      const style = settings?.customStyle ? normalizeStyle(settings.customStyle) : styleById(String(settings?.style ?? 'acs'));
      const svg = renderBody(molecule, { style, colors: 'mono', dativeArrows: true, editor: true });
      expect(svg.length).toBeGreaterThan(1000);
      expect(svg).not.toMatch(/valence-warning|class="warn/);
      // Saved as the app saves it.
      expect(serializeCsz(molecule, settings) + '\n').toBe(text);
    });
  }
});
