#!/usr/bin/env node
/**
 * Drawing speed benchmark: starts the Vite development server, opens the editor in headless
 * Chromium (Playwright) and times what a user waits for on large drawings:
 *
 * - redraw (Editor.render) with nothing changed;
 * - a drawing from scratch (as for an export): building the SVG text (renderBody), and putting
 *   it into the page;
 * - dragging one atom and dragging a whole structure (select tool, pointer events);
 * - moving the pointer over the drawing (hover marks only);
 * - panning (Alt + drag).
 *
 * Each step is timed synchronously, including the browser's style and layout work (forced by
 * reading a layout value), not the paint. Times are medians in milliseconds.
 *
 * Usage: node scripts/bench-render.mjs [--json out.json] [--runs 3]
 * Needs Playwright with Chromium (not a dependency of the project): NODE_PATH must reach it.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const jsonOut = opt('--json');
const runs = Number(opt('--runs', '3'));

/** Test structures (SMILES) and how many copies of each make up a drawing. */
const CASES = [
  { name: 'taxol (1 structure)', smiles: ['CC1=C2[C@@]([C@]([C@H]([C@@H]3[C@]4([C@H](OC4)C[C@@H]([C@]3(C(=O)[C@@H]2OC(=O)C)C)O)OC(=O)C)OC(=O)c5ccccc5)(C[C@@H]1OC(=O)[C@H](O)[C@@H](NC(=O)c6ccccc6)c7ccccc7)O)(C)C'], copies: 1, scheme: false },
  {
    name: 'scheme (6 structures, 5 arrows, 6 texts)',
    smiles: [
      'O=C7N2c1ccccc1[C@@]64[C@@H]2[C@@H]3[C@@H](OC/C=C5\\[C@@H]3C[C@@H]6N(CC4)C5)C7',
      'CC(C)CCC[C@@H](C)[C@H]1CC[C@H]2[C@@H]3CC=C4C[C@@H](O)CC[C@]4(C)[C@H]3CC[C@]12C',
      'Cn1cnc2c1c(=O)n(C)c(=O)n2C',
      'CC(=O)Oc1ccccc1C(=O)O',
      'C[N+](C)(C)CC(=O)[O-]',
      'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O',
    ],
    copies: 1,
    scheme: true,
  },
  {
    name: 'large (8 × taxol, 8 × strychnine, ~770 atoms)',
    smiles: [
      'CC1=C2[C@@]([C@]([C@H]([C@@H]3[C@]4([C@H](OC4)C[C@@H]([C@]3(C(=O)[C@@H]2OC(=O)C)C)O)OC(=O)C)OC(=O)c5ccccc5)(C[C@@H]1OC(=O)[C@H](O)[C@@H](NC(=O)c6ccccc6)c7ccccc7)O)(C)C',
      'O=C7N2c1ccccc1[C@@]64[C@@H]2[C@@H]3[C@@H](OC/C=C5\\[C@@H]3C[C@@H]6N(CC4)C5)C7',
    ],
    copies: 8,
    scheme: false,
  },
];

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
}

const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(url);
await page.waitForFunction(() => window.__cszBench?.editor);

const results = {};
for (const c of CASES) {
  const r = await page.evaluate(
    async ({ c, runs }) => {
      const { smilesToMolecule } = await import('/src/chem/rdkit.ts');
      const { Molecule } = await import('/src/model/molecule.ts');
      const { renderBody } = await import('/src/render/render.ts');
      const ed = window.__cszBench.editor;
      const mol = new Molecule();
      let x = 0;
      let y = 0;
      const parts = [];
      for (let k = 0; k < c.copies; k++)
        for (const smi of c.smiles) {
          const m = await smilesToMolecule(smi);
          if (!m) throw new Error(`SMILES not read: ${smi}`);
          const xs = [...m.atoms.values()].map((a) => a.x);
          const ys = [...m.atoms.values()].map((a) => a.y);
          const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          const ids = mol.merge(m, x - x0, y - y0);
          parts.push({ ids, x: x - x0, w: x1 - x0, cy: y + (y1 - y0) / 2 });
          x += x1 - x0 + (c.scheme ? 4 : 2);
          if (x > 40) {
            x = 0;
            y += 14;
          }
        }
      if (c.scheme) {
        for (let i = 0; i + 1 < parts.length; i++) {
          const a = parts[i];
          const b = parts[i + 1];
          if (b.x < a.x) continue;
          mol.addArrow('forward', a.x + a.w + 0.6, a.cy, b.x - 0.6, a.cy);
        }
        parts.forEach((p, i) => mol.addText(p.x + p.w / 2, p.cy + 4, `${i + 1}`));
      }
      ed.tool = 'select';
      ed.setMolecule(mol);
      const svg = document.getElementById('canvas');
      const body = () => svg.children[1];
      const flush = () => svg.getBoundingClientRect() && document.body.offsetHeight;
      const settings = ed.settings;
      const opts = () => ({
        style: ed.style,
        colors: settings.colors,
        dativeArrows: settings.dativeArrows,
        aromaticCircles: settings.aromaticCircles,
        lonePairs: settings.lonePairs,
        hapticStyle: settings.hapticStyle,
        bondGradient: settings.bondGradient,
        endGradient: settings.endGradient,
        bondColoring: settings.bondColoring,
        editor: true,
      });
      const time = (f) => {
        const t0 = performance.now();
        f();
        flush();
        return performance.now() - t0;
      };
      const screen = (q) => {
        const rect = svg.getBoundingClientRect();
        const v = ed.view;
        return { clientX: rect.left + (q.x - v.ox) * v.s, clientY: rect.top + (q.y - v.oy) * v.s };
      };
      const ev = (type, q, extra = {}) =>
        svg.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...screen(q), ...extra }));
      const out = { atoms: mol.atoms.size, bonds: mol.bonds.size, redraw: [], svg: [], page: [], dragAtom: [], dragPart: [], hover: [], pan: [] };
      for (let run = 0; run < runs; run++) {
        for (let i = 0; i < 10; i++) out.redraw.push(time(() => ed.render()));
        for (let i = 0; i < 10; i++) {
          let s = '';
          out.svg.push(time(() => (s = renderBody(ed.mol, opts()))));
          out.page.push(time(() => (body().innerHTML = s)));
        }
        ed.render();
        // Drag one atom (an end atom of the first structure: a methyl group).
        const first = parts[0].ids;
        const end = first.find((id) => ed.mol.bondsOf(id).length === 1) ?? first[0];
        let a = ed.mol.atom(end);
        let q = { x: a.x, y: a.y };
        ev('pointermove', q);
        ev('pointerdown', q, { button: 0, buttons: 1 });
        // Steps of a few screen pixels; the first one leaves the press-and-hold (rotate) zone.
        const px = 1 / ed.view.s;
        q = { x: q.x + 10 * px, y: q.y + 5 * px };
        ev('pointermove', q, { buttons: 1 });
        for (let i = 0; i < 30; i++) {
          q = { x: q.x + 3 * px, y: q.y + 1.5 * px };
          out.dragAtom.push(time(() => ev('pointermove', q, { buttons: 1 })));
        }
        ev('pointerup', q, { button: 0 });
        ed.undo();
        // Drag the whole first structure (selected).
        ed.clearSelection();
        ed.selection = new Set(first);
        ed.render();
        a = ed.mol.atom(first[Math.floor(first.length / 2)]);
        q = { x: a.x, y: a.y };
        ev('pointermove', q);
        ev('pointerdown', q, { button: 0, buttons: 1 });
        q = { x: q.x + 10 * px, y: q.y + 5 * px };
        ev('pointermove', q, { buttons: 1 });
        for (let i = 0; i < 30; i++) {
          q = { x: q.x + 3 * px, y: q.y + 2 * px };
          out.dragPart.push(time(() => ev('pointermove', q, { buttons: 1 })));
        }
        ev('pointerup', q, { button: 0 });
        ed.undo();
        ed.clearSelection();
        // Hover: the pointer passes over the drawing (marks change from atom to bond to empty).
        const atoms = [...ed.mol.atoms.values()];
        for (let i = 0; i < 60; i++) {
          const t = atoms[(i * 7) % atoms.length];
          const off = (i % 3) * 0.25;
          out.hover.push(time(() => ev('pointermove', { x: t.x + off, y: t.y })));
        }
        // Pan with Alt + drag.
        q = { x: 0, y: 0 };
        ev('pointerdown', q, { button: 0, buttons: 1, altKey: true });
        for (let i = 0; i < 30; i++) {
          const rect = svg.getBoundingClientRect();
          const cx = rect.left + 300 + i * 4;
          out.pan.push(
            time(() =>
              svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: cx, clientY: rect.top + 300, buttons: 1, altKey: true })),
            ),
          );
        }
        ev('pointerup', q, { button: 0 });
      }
      return out;
    },
    { c, runs },
  );
  results[c.name] = { atoms: r.atoms, bonds: r.bonds };
  for (const k of ['redraw', 'svg', 'page', 'dragAtom', 'dragPart', 'hover', 'pan']) results[c.name][k] = Number(median(r[k]).toFixed(2));
}

await browser.close();
await server.close();

const cols = ['redraw', 'svg', 'page', 'dragAtom', 'dragPart', 'hover', 'pan'];
console.log(['case', 'atoms', ...cols].join('\t'));
for (const [name, r] of Object.entries(results)) console.log([name, r.atoms, ...cols.map((k) => r[k])].join('\t'));
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2));
