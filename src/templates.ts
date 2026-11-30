import type { BondStereo } from './model/molecule';
import { Molecule } from './model/molecule';

/**
 * Template library: coordination geometries (drawn the usual textbook way, wedges in front,
 * hashes behind) and example molecules.
 */

export interface Geometry {
  id: string;
  name: string;
  /** Coordination number. */
  cn: number;
  /** Ligand directions in screen degrees (0 = right, 90 = down) and how each bond is drawn. */
  bonds: [number, BondStereo][];
}

export const GEOMETRIES: Geometry[] = [
  { id: 'linear', name: 'Linear', cn: 2, bonds: [[180, 'none'], [0, 'none']] },
  { id: 'trigonal-planar', name: 'Trigonal planar', cn: 3, bonds: [[-90, 'none'], [30, 'none'], [150, 'none']] },
  { id: 'tetrahedral', name: 'Tetrahedral', cn: 4, bonds: [[-150, 'none'], [-30, 'none'], [115, 'wedge'], [65, 'hash']] },
  { id: 'square-planar', name: 'Square planar', cn: 4, bonds: [[-90, 'none'], [0, 'none'], [90, 'none'], [180, 'none']] },
  { id: 'seesaw', name: 'Seesaw', cn: 4, bonds: [[-90, 'none'], [90, 'none'], [30, 'wedge'], [-30, 'hash']] },
  { id: 'trigonal-bipyramidal', name: 'Trigonal bipyramidal', cn: 5, bonds: [[-90, 'none'], [90, 'none'], [180, 'none'], [30, 'wedge'], [-30, 'hash']] },
  { id: 'square-pyramidal', name: 'Square pyramidal', cn: 5, bonds: [[-90, 'none'], [150, 'wedge'], [30, 'wedge'], [200, 'hash'], [-20, 'hash']] },
  { id: 'octahedral', name: 'Octahedral', cn: 6, bonds: [[-90, 'none'], [90, 'none'], [150, 'wedge'], [30, 'wedge'], [210, 'hash'], [-30, 'hash']] },
  { id: 'trigonal-prismatic', name: 'Trigonal prismatic', cn: 6, bonds: [[-150, 'none'], [-30, 'none'], [-90, 'hash'], [150, 'none'], [30, 'none'], [90, 'hash']] },
  {
    id: 'pentagonal-bipyramidal',
    name: 'Pentagonal bipyramidal',
    cn: 7,
    bonds: [[-90, 'none'], [90, 'none'], [180, 'none'], [135, 'wedge'], [45, 'wedge'], [-30, 'hash'], [210, 'hash']],
  },
];

export const LIGAND_DISTANCE = 1.6;

/** Metals offered for the centre of a geometry template. */
export const TEMPLATE_METALS = ['Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ru', 'Rh', 'Pd', 'Ag', 'Ir', 'Pt', 'Au', 'Ti', 'Cr', 'Mn', 'Mo', 'W'];

/** Ligands: the donor atom, its hydrogens (implicit) and whether the bond is dative. */
export const TEMPLATE_LIGANDS: { id: string; label: string; el: string; dative: boolean }[] = [
  { id: 'Cl', label: 'Cl', el: 'Cl', dative: false },
  { id: 'Br', label: 'Br', el: 'Br', dative: false },
  { id: 'CH3', label: 'CH₃', el: 'C', dative: false },
  { id: 'NH3', label: 'NH₃ (dative)', el: 'N', dative: true },
  { id: 'PH3', label: 'PH₃ (dative)', el: 'P', dative: true },
  { id: 'H2O', label: 'H₂O (dative)', el: 'O', dative: true },
];

/**
 * A metal centre with `cn` ligands in the given geometry. Bonds between two labels are drawn
 * 60 % longer so that a visible line remains between the symbols.
 */
export function buildGeometry(id: string, metal: string, ligandId: string): Molecule {
  const g = GEOMETRIES.find((x) => x.id === id)!;
  const lig = TEMPLATE_LIGANDS.find((x) => x.id === ligandId) ?? TEMPLATE_LIGANDS[0];
  const m = new Molecule();
  const c = m.addAtom(metal, 0, 0);
  for (const [deg, stereo] of g.bonds) {
    const t = (deg * Math.PI) / 180;
    const l = m.addAtom(lig.el, Math.cos(t) * LIGAND_DISTANCE, Math.sin(t) * LIGAND_DISTANCE, lig.el === 'C' ? { showLabel: true } : {});
    // Wedges start at the metal (the stereocentre); a dative bond points from donor to metal.
    if (lig.dative) m.addBond(l.id, c.id, 1, { kind: 'dative', stereo });
    else m.addBond(c.id, l.id, 1, { stereo });
  }
  return m;
}

/** Small SVG icon of a geometry: plain lines, wedges and hashes around a dot. */
export function geometryIcon(g: Geometry): string {
  const parts: string[] = [];
  for (const [deg, stereo] of g.bonds) {
    const t = (deg * Math.PI) / 180;
    const [x, y] = [Math.cos(t) * 9, Math.sin(t) * 9];
    const [nx, ny] = [-Math.sin(t), Math.cos(t)];
    if (stereo === 'wedge') {
      parts.push(`<polygon points="0,0 ${(x + nx * 2.2).toFixed(1)},${(y + ny * 2.2).toFixed(1)} ${(x - nx * 2.2).toFixed(1)},${(y - ny * 2.2).toFixed(1)}" fill="currentColor" stroke="none"/>`);
    } else if (stereo === 'hash') {
      for (let k = 1; k <= 4; k++) {
        const f = k / 4.2;
        const w = 2.2 * f;
        parts.push(`<line x1="${(x * f + nx * w).toFixed(1)}" y1="${(y * f + ny * w).toFixed(1)}" x2="${(x * f - nx * w).toFixed(1)}" y2="${(y * f - ny * w).toFixed(1)}"/>`);
      }
    } else parts.push(`<line x1="0" y1="0" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`);
  }
  return `<svg class="geo-icon" viewBox="-12 -12 24 24" width="24" height="24" aria-hidden="true">${parts.join('')}<circle r="2" fill="currentColor" stroke="none"/></svg>`;
}
