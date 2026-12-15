import { describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import { parseCdxml, toCdxml } from '../src/io/cdxml';
import { parseCdx, toCdx } from '../src/io/cdx';
import { STYLES } from '../src/render/style';

const style = STYLES[0];

/** Ethane with a label and an arrow grouped, a free text, a shape moved over the structure and a text sent under it. */
function figure(): Molecule {
  const m = new Molecule();
  const a = m.addAtom('C', 0, 0);
  const b = m.addAtom('C', 1, 0);
  m.addBond(a.id, b.id);
  const g = m.newId();
  a.group = g;
  b.group = g;
  const t = m.addText(0.5, 1.5, 'Label');
  t.group = g;
  const arrow = m.addArrow('forward', 2, 0, 4, 0);
  arrow.group = g;
  m.addText(5, 0, 'Free');
  const sh = m.addShape('rect', -0.5, -0.5, 1.5, 0.5);
  sh.order = 2;
  const under = m.addText(0, -1.5, 'Under');
  under.order = -1;
  return m;
}

function check(back: Molecule): void {
  const texts = [...back.texts.values()];
  const byText = (s: string) => texts.find((t) => t.text === s)!;
  const atoms = [...back.atoms.values()];
  const g = atoms[0].group;
  expect(g).toBeDefined();
  expect(atoms.every((x) => x.group === g)).toBe(true);
  expect(byText('Label').group).toBe(g);
  expect([...back.arrows.values()][0].group).toBe(g);
  expect(byText('Free').group).toBeUndefined();
  // Stacking: Under below the structures, the shape over them and above the earlier objects.
  const order = (o: { order?: number }, d: number) => o.order ?? d;
  const shape = [...back.shapes.values()][0];
  expect(order(byText('Under'), 1)).toBeLessThan(0);
  expect(order(shape, -1)).toBeGreaterThan(0);
  expect(order(shape, -1)).toBeGreaterThan(order(byText('Free'), 1));
}

describe('groups and stacking order in ChemDraw files', () => {
  it('CDXML writes one <group> per group and Z in stacking order', () => {
    const xml = toCdxml(figure(), { style });
    expect(xml.match(/<group /g)?.length).toBe(1);
    check(parseCdxml(xml, style));
  });

  it('CDX round trip keeps groups and stacking order', () => {
    check(parseCdx(toCdx(figure(), { style }), style));
  });

  it('a file in default order sets no stacking order', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    m.addBond(a.id, b.id);
    m.addShape('rect', -0.5, -0.5, 1.5, 0.5);
    m.addText(0, 1.5, 'T');
    const back = parseCdxml(toCdxml(m, { style }), style);
    expect([...back.shapes.values()][0].order).toBeUndefined();
    expect([...back.texts.values()][0].order).toBeUndefined();
    expect([...back.atoms.values()][0].group).toBeUndefined();
  });
});
