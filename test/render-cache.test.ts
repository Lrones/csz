import { describe, expect, it } from 'vitest';
import { addRing } from '../src/editor/sketch';
import { Molecule } from '../src/model/molecule';
import { RenderCache, renderBody, renderBodyParts, type RenderOptions } from '../src/render/render';
import { STYLES } from '../src/render/style';

/** Ids of gradients and masks differ between a cached and a fresh drawing; nothing else may. */
const ids = (s: string) => s.replace(/csz-gap-\d+/g, 'gap').replace(/csz-g\d+/g, 'grad');

/** A benzene ring and a chain with an O and a Cl, two separate structures that overlap. */
function drawing(): Molecule {
  const m = new Molecule();
  const ring = addRing(m, 6, { center: { x: 0, y: 0 } });
  m.bondBetween(ring[0].id, ring[1].id)!.order = 2;
  m.bondBetween(ring[2].id, ring[3].id)!.order = 2;
  m.bondBetween(ring[4].id, ring[5].id)!.order = 2;
  const a = m.addAtom('C', -1.5, 0.2);
  const b = m.addAtom('O', 1.5, 0.3);
  const c = m.addAtom('Cl', 3, -0.4);
  m.addBond(a.id, b.id);
  m.addBond(b.id, c.id);
  m.addText(0, 2, 'test');
  return m;
}

const opts: RenderOptions = { style: STYLES[0], colors: 'jmol', dativeArrows: true, editor: true, bondGradient: true, bondColoring: 'half' };

describe('render cache', () => {
  it('draws the same as without a cache, also after changes', () => {
    const m = drawing();
    const cache = new RenderCache();
    expect(ids(renderBodyParts(m, opts, cache).join('\n'))).toBe(ids(renderBody(m, opts)));
    expect(ids(renderBodyParts(m, opts, cache).join('\n'))).toBe(ids(renderBody(m, opts)));
    // Move the chain: the ring is reused, the chain is drawn again.
    for (const a of m.atoms.values()) if (a.el !== 'C' || a.x < -1) a.x += 0.25;
    expect(ids(renderBodyParts(m, opts, cache).join('\n'))).toBe(ids(renderBody(m, opts)));
    // Change an option and an atom.
    const jmolOff = { ...opts, colors: 'mono' as const };
    expect(ids(renderBodyParts(m, jmolOff, cache).join('\n'))).toBe(ids(renderBody(m, jmolOff)));
    [...m.atoms.values()][0].el = 'N';
    expect(ids(renderBodyParts(m, opts, cache).join('\n'))).toBe(ids(renderBody(m, opts)));
    // A new bond joins the two structures.
    m.addBond([...m.atoms.values()][0].id, [...m.atoms.values()][6].id);
    expect(ids(renderBodyParts(m, opts, cache).join('\n'))).toBe(ids(renderBody(m, opts)));
  });

  it('reuses what an unchanged structure drew', () => {
    const m = drawing();
    const cache = new RenderCache();
    const first = renderBodyParts(m, opts, cache);
    const chlorine = [...m.atoms.values()].find((a) => a.el === 'Cl')!;
    chlorine.y += 0.2;
    const second = renderBodyParts(m, opts, cache);
    // The ring's pieces are the very same strings; the chain's changed.
    const same = second.filter((p) => first.includes(p)).length;
    expect(same).toBeGreaterThan(6);
    expect(second.length - same).toBeGreaterThan(0);
  });

  it('keeps gradient ids unique when parts are reused', () => {
    const m = drawing();
    const cache = new RenderCache();
    renderBodyParts(m, opts, cache);
    for (const a of m.atoms.values()) if (a.el === 'O' || a.el === 'Cl') a.x += 0.1;
    const svg = renderBodyParts(m, opts, cache).join('\n');
    const defined = [...svg.matchAll(/id="(csz-g\d+)"/g)].map((x) => x[1]);
    expect(defined.length).toBeGreaterThan(0);
    expect(new Set(defined).size).toBe(defined.length);
    for (const ref of svg.matchAll(/url\(#(csz-g\d+)\)/g)) expect(defined).toContain(ref[1]);
  });
});

describe('molecule index', () => {
  it('answers bond questions the same with and without the index', () => {
    const m = drawing();
    const plain = [...m.atoms.keys()].map((id) => [m.bondsOf(id).map((b) => b.id), m.neighbors(id).map((a) => a.id)]);
    const rings = m.rings();
    const indexed = m.indexed(() => [...m.atoms.keys()].map((id) => [m.bondsOf(id).map((b) => b.id), m.neighbors(id).map((a) => a.id)]));
    expect(indexed).toEqual(plain);
    expect(m.indexed(() => m.rings())).toEqual(rings);
    const [a, b] = [...m.atoms.keys()];
    expect(m.indexed(() => m.bondBetween(a, b)?.id)).toBe(m.bondBetween(a, b)?.id);
  });

  it('drops the index when bonds change inside', () => {
    const m = drawing();
    const [a, , c] = [...m.atoms.keys()];
    m.indexed(() => {
      expect(m.bondBetween(a, c)).toBeUndefined();
      m.addBond(a, c);
      expect(m.bondBetween(a, c)).toBeDefined();
      expect(m.bondsOf(a).length).toBe(3);
    });
  });
});
