// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Editor } from '../src/editor/editor';
import { formula } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';

function editor(): Editor {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const menu = document.createElement('div');
  document.body.append(svg, menu);
  return new Editor(svg as unknown as SVGSVGElement, menu);
}

/** C, N and O atoms in a chain, one bond length apart. */
function chain(...els: string[]): Molecule {
  const m = new Molecule();
  const ids = els.map((el, i) => m.addAtom(el, i, 0).id);
  ids.slice(1).forEach((id, i) => m.addBond(ids[i], id));
  return m;
}

describe('inserting a structure next to the drawing (as SMILES do)', () => {
  it('keeps radicals: a nitroxide does not become the hydroxylamine', () => {
    const nitroxide = chain('C', 'N', 'O'); // CH3-NH-O•
    [...nitroxide.atoms.values()][2].radical = 1;
    expect(formula(nitroxide).formula).toBe('CH4NO');
    const ed = editor();
    ed.setMolecule(chain('C'));
    ed.insert(nitroxide);
    expect(formula(ed.mol).formula).toBe('C2H8NO');
    expect([...ed.mol.atoms.values()].filter((x) => x.radical)).toHaveLength(1);
  });

  it('keeps texts, arrows and shapes of a drawing without atoms, and goes to their right', () => {
    const mol = new Molecule();
    mol.addText(0, 0, 'conditions');
    mol.addArrow('forward', 0, 1, 4, 1);
    const ed = editor();
    ed.setMolecule(mol);
    ed.insert(chain('C', 'C', 'O'));
    expect([ed.mol.texts.size, ed.mol.arrows.size, ed.mol.atoms.size]).toEqual([1, 1, 3]);
    expect(Math.min(...[...ed.mol.atoms.values()].map((a) => a.x))).toBeGreaterThanOrEqual(6 - 1e-9);
    ed.undo();
    expect([ed.mol.texts.size, ed.mol.arrows.size, ed.mol.atoms.size]).toEqual([1, 1, 0]);
  });
});
