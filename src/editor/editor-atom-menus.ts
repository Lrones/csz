/** Editor: context menus of atoms, bonds, rings and η bonds. */
import { hapticRing, isPerspective, setPerspective } from '../model/perspective';
import { chargeKind } from '../model/chemistry';
import { bondsIn as chargeFormBondsIn, drawnForm, groupBonds, modelForm, setForm, type ChargeForm } from '../model/charge-form';
import { findAbbreviation } from '../model/abbreviations';
import { defaultHighlight, elementColor, genericFromTyped, isElementSymbol, shownSymbol } from '../model/elements';
import { sameRing, type Atom, type Bond, type BondColoring, type Point } from '../model/molecule';
import { hydrogenPosition, labelPartPositions, colorsWholeLabel, aromaticRings, hasLabel, ringCircleOverride } from '../render/render';
import { applyBondTool, combineDativeWedge, type BondTool } from './sketch';
import { BOND_ICONS } from './bond-tools';
import { esc, BOND_HIGHLIGHT, RING_FILLS, isBlack, coloringButtons, FLIP_ICON, DELETE_BOND_ICON, pointInPolygon } from './editor-shared';
import type { Editor } from './editor';

export function onContextMenu(this: Editor, e: MouseEvent): void {
  e.preventDefault();
  // A touch long press opens the menu itself (some browsers also send contextmenu).
  if (!this.menu.hidden) return;
  this.openMenuAt(this.toModel(e), e.clientX, e.clientY);
}

export function openMenuAt(this: Editor, p: Point, clientX: number, clientY: number): void {
  let h = this.hitTest(p);
  // The size handle of a ring fill opens the ring's menu.
  if (h?.type === 'fill') h = null;
  const ring = h ? null : this.ringAt(p);
  if (!h && !ring) return this.closeMenu();
  const wrap = this.svg.parentElement!.getBoundingClientRect();
  this.menu.style.left = `${Math.min(clientX - wrap.left + 4, wrap.width - 260)}px`;
  this.menu.style.top = `${clientY - wrap.top + 4}px`;
  this.menu.hidden = false;
  if (!h) this.ringMenu(ring!);
  else if (h.type === 'bracket') this.bracketMenu(h.id);
  else if (h.type === 'text') this.textMenu(h.id);
  else if (h.type === 'arrow') this.arrowMenu(h.id);
  else if (h.type === 'curve') this.curveMenu(h.id);
  else if (h.type === 'shape') this.shapeMenu(h.id);
  else if (h.type === 'atom' || h.type === 'partial' || h.type === 'part') this.atomMenu(h.id);
  else if (h.type === 'bond') this.bondMenu(h.id);
  else this.hapticMenu(h.id);
}

/** The smallest ring whose inside contains p (for the ring's context menu). */
export function ringAt(this: Editor, p: Point): number[] | null {
  let best: number[] | null = null;
  for (const ring of this.mol.rings()) {
    if (pointInPolygon(p, ring.map((id) => this.mol.atom(id))) && (!best || ring.length < best.length)) best = ring;
  }
  return best;
}

/** Buttons for the aromatic circle of a ring: as the global option, always on, always off. */
export function ringCircleRow(this: Editor, ring: number[]): string {
  const cur = ringCircleOverride(this.mol, ring);
  const k = cur === undefined ? 'auto' : cur ? 'on' : 'off';
  const b = (v: string, l: string, t: string) => `<button data-aro="${v}" class="${k === v ? 'active' : ''}" title="${t}">${l}</button>`;
  return `<div class="row"><span>Aromatic circle</span>${b('auto', 'auto', 'As the global "Aromatic circles" option')}${b('on', 'on', 'Always draw the circle in this ring')}${b('off', 'off', 'Always draw the double bonds in this ring')}</div>`;
}

export function bindRingCircle(this: Editor, ring: number[]): void {
  this.menu.querySelectorAll<HTMLButtonElement>('[data-aro]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const v = btn.dataset.aro === 'auto' ? undefined : btn.dataset.aro === 'on';
      ring.forEach((id, i) => {
        const bond = this.mol.bondBetween(id, ring[(i + 1) % ring.length]);
        if (bond) bond.aroCircle = v;
      });
      this.commit();
      this.closeMenu();
    }),
  );
}

/** Menu opened inside a ring: fill colour, and for aromatic rings the circle. */
export function ringMenu(this: Editor, ring: number[]): void {
  const aromatic = aromaticRings(this.mol).some((r) => sameRing(r, ring));
  this.menu.innerHTML = this.ringFillRow(ring) + (aromatic ? this.ringCircleRow(ring) : '');
  this.bindRingFill(ring);
  if (aromatic) this.bindRingCircle(ring);
}

/** Fill row of the ring menu: on/off, colour picker, preset pastels and colours already used. */
export function ringFillRow(this: Editor, ring: number[]): string {
  const fill = this.mol.ringFillOf(ring);
  const used = [...this.mol.ringFills.values()].map((f) => f.color);
  const swatches = [...new Set([...RING_FILLS, ...used])];
  return `<div class="row ring-fill-row"><span>Fill</span><button data-rf-toggle class="${fill ? 'active' : ''}" title="Fill this ring">${fill ? 'on' : 'off'}</button><input type="color" data-rf-pick value="${fill?.color ?? RING_FILLS[0]}" title="Choose the fill colour"/>${swatches
    .map((c) => `<button data-rf="${c}" class="swatch${fill?.color === c ? ' active' : ''}" style="background:${c}" title="Fill colour">&nbsp;</button>`)
    .join('')}</div>`;
}

export function bindRingFill(this: Editor, ring: number[]): void {
  this.menu.querySelector('[data-rf-toggle]')?.addEventListener('click', () => {
    this.mol.setRingFill(ring, this.mol.ringFillOf(ring) ? undefined : (this.lastRingFill ?? RING_FILLS[0]));
    this.commit();
    this.closeMenu();
  });
  const pick = this.menu.querySelector<HTMLInputElement>('[data-rf-pick]');
  pick?.addEventListener('input', () => {
    this.mol.setRingFill(ring, pick.value); // live preview while choosing
    this.render();
  });
  pick?.addEventListener('change', () => {
    this.lastRingFill = pick.value;
    this.mol.setRingFill(ring, pick.value);
    this.commit();
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-rf]').forEach((btn) =>
    btn.addEventListener('click', () => {
      this.lastRingFill = btn.dataset.rf;
      this.mol.setRingFill(ring, btn.dataset.rf);
      this.commit();
      this.closeMenu();
    }),
  );
}

/** Menu of an η^n bond: which atoms it binds, conversion to single bonds, delete. */
export function hapticMenu(this: Editor, id: number): void {
  const hp = this.mol.haptics.get(id)!;
  const metal = this.mol.atom(hp.metal);
  this.menu.innerHTML =
    `<div class="row"><span>η<sup>${hp.atoms.length}</sup> bond</span><b>${metal.el} → ${hp.atoms.length} atoms</b></div>` +
    (hapticRing(this.mol, hp)
      ? `<div class="row"><span>View</span><button data-persp="0" class="${isPerspective(this.mol, hp) ? '' : 'active'}" title="Flat ring facing the metal with an edge">flat</button><button data-persp="1" class="${isPerspective(this.mol, hp) ? 'active' : ''}" title="Ring seen slightly from above, front edge bold (sandwich view)">perspective</button></div>`
      : '') +
    `<div class="row"><button data-split title="Replace by ${hp.atoms.length} single bonds from the metal (σ bonds)">Split into single bonds</button></div>` +
    `<div class="row"><button data-del>Delete η bond</button></div>`;
  for (const b of this.menu.querySelectorAll<HTMLButtonElement>('[data-persp]')) {
    b.addEventListener('click', () => {
      setPerspective(this.mol, hp, b.dataset.persp === '1');
      this.commit();
      this.hapticMenu(id);
    });
  }
  this.menu.querySelector('[data-split]')!.addEventListener('click', () => {
    this.mol.haptics.delete(id);
    for (const a of hp.atoms) this.mol.addBond(hp.metal, a);
    this.hover = null;
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.deleteItem({ type: 'haptic', id });
    this.closeMenu();
  });
}

export function closeMenu(this: Editor): void {
  // A right-click menu was open: the pointer over the drawing is set afresh (see refreshCursor).
  if (!this.menu.hidden) this.refreshCursor();
  this.menu.hidden = true;
  this.menu.innerHTML = '';
  const done = this.onMenuClose;
  this.onMenuClose = null;
  done?.();
}

/** Formal (circled) or ionic (plain) charge, or automatic. */
export function chargeKindRow(this: Editor, a: Atom): string {
  const auto = chargeKind(this.mol, { ...a, chargeKind: undefined });
  const opt = (v: string, label: string, title: string) =>
    `<button data-ck="${v}" class="${(a.chargeKind ?? '') === v ? 'active' : ''}" title="${title}">${label}</button>`;
  // A charged complex ion (more than one atom, ionic charge) not yet in square brackets:
  // offer to write its charge outside the brackets, as IUPAC recommends: [Co(NH3)6]3+.
  const group = this.connected(a.id);
  const inBracket = [...this.mol.brackets.values()].some((b) => b.kind === 'square' && this.mol.atomsInBracket(b).includes(a.id));
  const offer = chargeKind(this.mol, a) === 'ionic' && group.length > 1 && !inBracket;
  return `<div class="row"><span>Charge type</span>${opt('', `auto: ${auto}`, 'Formal charge (circled) in a neutral bonded structure, ionic charge (plain) otherwise')}${opt('formal', 'formal', 'Formal charge: drawn circled (⊕ ⊖)')}${opt('ionic', 'ionic', 'Ionic charge: drawn plain (+ −)')}</div>${
    offer ? `<div class="row"><span></span><button data-ion-bracket title="Put the complex ion in square brackets with its total charge at the top right">[ ]${'<sup>±</sup>'} charge outside brackets</button></div>` : ''
  }`;
}

/**
 * Bonds the charge-separated / double-bond switch acts on: every such group in the selection
 * when the atom is part of a larger selection, else the atom's own group.
 */
export function chargeFormBonds(this: Editor, id: number): Bond[] {
  if (this.selection.size > 1 && this.selection.has(id)) return chargeFormBondsIn(this.mol, this.selection);
  return groupBonds(this.mol, id);
}

/** Switch between N⊕–O⊖ and N=O (sulfoxides, ylides, azides...) for the atom's group. */
export function chargeFormRow(this: Editor, a: Atom): string {
  const bonds = this.chargeFormBonds(a.id);
  if (!bonds.length) return '';
  const forms = new Set(bonds.map((b) => drawnForm(this.mol, b)));
  const many = this.selection.size > 1 && this.selection.has(a.id);
  // Example from the first bond, e.g. N⊕–O⊖ / N=O.
  const m = modelForm(this.mol, bonds[0])!;
  const p = this.mol.atom(m.pos).el;
  const n = this.mol.atom(m.neg).el;
  const order = bonds[0].order - (m.form === 'separated' ? 0 : 1);
  const sep = `${p}<sup>+</sup>${order === 2 ? '=' : '–'}${n}<sup>−</sup>`;
  const dbl = `${p}${order === 2 ? '≡' : '='}${n}`;
  const btn = (f: ChargeForm, label: string, title: string) =>
    `<button data-form="${f}" class="${forms.size === 1 && forms.has(f) ? 'active' : ''}" title="${title}">${label}</button>`;
  return `<div class="row"><span>${many ? 'Groups' : 'Group'}</span>${btn('separated', sep, 'Charge-separated: formal charges drawn (IUPAC: required for N, e.g. nitro groups and N-oxides)')}${btn(
    'double',
    dbl,
    'Double-bond form without charges (hypervalent notation, usual for S and P; for N only a drawing convention). The structure itself is unchanged.',
  )}</div>`;
}

/** Side of the symbol for the label's H: automatic or one of the four sides (any angle by dragging). */
export function hPosRow(this: Editor, a: Atom): string {
  if (!hydrogenPosition(this.mol, a, this.style)) return '';
  const cur = a.hAngle === undefined ? '' : String(a.hAngle);
  const btn = (v: string, label: string, title: string) => `<button data-hpos="${v}" class="${cur === v ? 'active' : ''}" title="${title}">${label}</button>`;
  return `<div class="row"><span>H side</span>${btn('', 'auto', 'Away from the bonds (default); drag the H for any other angle')}${btn('180', '←', 'H left of the symbol (HN)')}${btn('-90', '↑', 'H above the symbol')}${btn('90', '↓', 'H below the symbol')}${btn('0', '→', 'H right of the symbol (NH)')}</div>${
    a.chargeAngle !== undefined || a.isoAngle !== undefined ? '<div class="row"><span></span><button data-parts-auto title="Charge and mass number back to their automatic places">charge / mass number: auto place</button></div>' : ''
  }`;
}

export function atomMenu(this: Editor, id: number): void {
  const a = this.mol.atom(id);
  this.menu.innerHTML = `
    <div class="row"><span>Label</span><input data-f="el" value="${esc(a.abbr ?? shownSymbol(a.el))}" maxlength="40" title="Element symbol, group abbreviation (OMe, Ph, Boc...) or any text (R, X, Nu...). Ar is the aryl group; argon: type ar or pick it in the periodic table. More generic groups (R¹, Hal, Nu, LG...) below the periodic table."/></div>
    <div class="row"><span>Charge</span><button data-c="-1">−</button><b data-f="charge">${a.charge > 0 ? '+' : ''}${a.charge}</b><button data-c="1">+</button></div>
    ${a.charge ? this.chargeKindRow(a) : ''}
    ${this.chargeFormRow(a)}
    <div class="row"><span>Partial</span><button data-p="δ+" class="${a.partial === 'δ+' ? 'active' : ''}">δ+</button><button data-p="δ−" class="${a.partial === 'δ−' ? 'active' : ''}">δ−</button><button data-p="">none</button>${a.partial && a.partialAngle !== undefined ? '<button data-p-auto title="Back to the freest spot around the atom">auto place</button>' : ''}</div>
    <div class="row"><span>Radical</span>${(
      [
        ['0', 'none'],
        ['1', '•'],
        ['2', '••'],
      ] as const
    )
      .map(([k, l]) => `<button data-rad="${k}" class="${String(a.radical ?? 0) === k ? 'active' : ''}">${l}</button>`)
      .join('')}</div>
    <div class="row"><span>Lone pairs</span>${(
      [
        ['auto', 'as view'],
        ['show', 'show'],
        ['hide', 'hide'],
      ] as const
    )
      .map(([k, l]) => {
        const cur = a.lonePairs === undefined ? 'auto' : a.lonePairs ? 'show' : 'hide';
        return `<button data-lp="${k}" class="${cur === k ? 'active' : ''}">${l}</button>`;
      })
      .join('')}</div>
    <div class="row"><span>Isotope</span><input data-f="iso" type="number" min="1" max="300" placeholder="natural" value="${a.isotope ?? ''}"/></div>
    ${this.hPosRow(a)}
    <div class="row"><span>H count</span><input data-f="h" type="number" min="0" max="4" placeholder="auto" value="${a.hCount ?? ''}"/>${
      this.settings.colors === 'jmol'
        ? `<button data-colh class="${a.colorH ? 'active' : ''}" title="Draw the attached H in the element colour too">coloured</button>`
        : ''
    }</div>
    ${hasLabel(this.mol, a) ? this.highlightRow(a) : ''}
    ${this.colorRow(a)}
    ${this.settings.colors === 'jmol' && !isBlack(elementColor(a.el, 'jmol')) ? `<div class="row"><span>Colored bond</span>${coloringButtons(a.colorBonds ?? this.settings.bondColoring ?? 'no', elementColor(a.el, 'jmol'), esc(a.el))}</div>` : ''}
    ${a.abbr && this.settings.colors === 'jmol' ? `<div class="row"><span>Label colours</span><button data-collab="" class="${colorsWholeLabel(a) ? '' : 'active'}" title="Only the attachment atom in its element colour">head atom</button><button data-collab="1" class="${colorsWholeLabel(a) ? 'active' : ''}" title="Every element in the label in its colour (O in CO2Et, Cl in CH2Cl)">all elements</button></div>` : ''}
    ${a.abbr && labelPartPositions(this.mol, a, this.style).length ? `<div class="row"><span>Label layout</span>${(
      [
        ['', 'as written', 'Left to right, or reversed when the bond comes from the right'],
        ['side', 'sideways', 'First part (e.g. O2 of CO2Et) anywhere round the head atom, the rest running on to the right or left. Drag the first part to turn it.'],
        ['line', 'in a line', 'Every part on a straight line away from the head atom, letters upright. Drag the first part to turn it.'],
      ] as const
    )
      .map(([k, l, t]) => {
        const cur = a.labelAngle === undefined ? '' : a.labelMode === 'line' ? 'line' : 'side';
        return `<button data-labmode="${k}" class="${cur === k ? 'active' : ''}" title="${t}">${l}</button>`;
      })
      .join('')}</div>` : ''}
    ${a.abbr ? '<div class="row"><span>Group</span><button data-expand title="Draw the group as skeletal formula again">Expand to structure</button></div>' : ''}
    ${this.selection.size > 1 && this.selection.has(a.id) ? '<div class="row"><span>Selection</span><button data-collapse title="Write the selected substituent as a text label at its attachment point (CO2Et, CH2CH2OH...)">Collapse to label</button></div>' : ''}
    <div class="row"><button data-del>Delete atom</button></div>`;
  const apply = () => {
    const el = (this.menu.querySelector('[data-f=el]') as HTMLInputElement).value.trim();
    // Case carries meaning (CO is carbon monoxide, Co cobalt): only an all-lowercase entry
    // ("cl", "co") is read as the element with that symbol.
    const norm = el === el.toLowerCase() ? el.charAt(0).toUpperCase() + el.slice(1) : el;
    const group = isElementSymbol(norm) ? undefined : findAbbreviation(el);
    // "Ar" typed is the aryl group (argon: "ar" or the periodic table).
    const generic = genericFromTyped(el);
    if (el === (a.abbr ?? shownSymbol(a.el))) {
      // unchanged
    } else if (generic) {
      this.setElement(id, generic);
    } else if (group) {
      if (group.label !== a.abbr) this.setLabel(id, group.label, true);
    } else if (isElementSymbol(norm) && (norm !== a.el || a.abbr)) {
      this.setElement(id, norm);
      this.cb.onElementUsed?.(norm, false);
    } else if (el && !isElementSymbol(norm) && (el !== a.el || a.abbr)) {
      // Any other text becomes a free label (a pseudo-atom without hydrogens).
      this.setElement(id, el);
    }
    const iso = (this.menu.querySelector('[data-f=iso]') as HTMLInputElement).value;
    a.isotope = iso ? Number(iso) : undefined;
    const hc = (this.menu.querySelector('[data-f=h]') as HTMLInputElement).value;
    a.hCount = hc === '' ? undefined : Number(hc);
    this.commit();
  };
  this.menu.querySelectorAll<HTMLButtonElement>('[data-collab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.colorLabel = !!btn.dataset.collab;
      this.commit();
      this.atomMenu(id);
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-labmode]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const k = btn.dataset.labmode;
      if (!k) [a.labelAngle, a.labelMode] = [undefined, undefined];
      else {
        // Start from where the label is written now: to the right, or to the left when reversed.
        if (a.labelAngle === undefined) {
          const q = labelPartPositions(this.mol, a, this.style)[0];
          a.labelAngle = q && q.x < a.x ? 180 : 0;
        }
        a.labelMode = k === 'line' ? 'line' : undefined;
      }
      this.commit();
      this.atomMenu(id);
    }),
  );
  this.menu.querySelector('[data-expand]')?.addEventListener('click', () => {
    this.closeMenu();
    void this.expandGroup(id);
  });
  this.menu.querySelector('[data-collapse]')?.addEventListener('click', () => {
    this.closeMenu();
    void this.collapseSelection();
  });
  this.menu.querySelector('[data-parts-auto]')?.addEventListener('click', () => {
    [a.chargeAngle, a.isoAngle] = [undefined, undefined];
    this.commit();
    this.atomMenu(id);
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-hpos]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.hAngle = btn.dataset.hpos ? Number(btn.dataset.hpos) : undefined;
      this.commit();
      this.atomMenu(id);
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-form]').forEach((btn) =>
    btn.addEventListener('click', () => {
      setForm(this.mol, this.chargeFormBonds(id), btn.dataset.form as ChargeForm);
      this.commit();
      this.atomMenu(id);
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-rad]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const n = Number(btn.dataset.rad);
      a.radical = n === 1 || n === 2 ? n : undefined;
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-lp]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.lonePairs = btn.dataset.lp === 'auto' ? undefined : btn.dataset.lp === 'show';
      this.commit();
      this.closeMenu();
    }),
  );
  const own = this.menu.querySelector<HTMLInputElement>('[data-own-color]');
  own?.addEventListener('input', () => {
    this.setOwnColor(a, own.value);
    this.render();
  });
  own?.addEventListener('change', () => {
    this.setOwnColor(a, own.value);
    this.commit();
  });
  this.menu.querySelector('[data-own-color-off]')?.addEventListener('click', () => {
    this.setOwnColor(a, undefined);
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelector('[data-hl-toggle]')?.addEventListener('click', () => {
    a.highlight = a.highlight ? undefined : defaultHighlight(a.el);
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-hl-part]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.highlightPart = btn.dataset.hlPart === 'head' ? 'head' : undefined;
      this.commit();
      this.atomMenu(a.id);
    }),
  );
  const pick = this.menu.querySelector<HTMLInputElement>('[data-hl-pick]');
  pick?.addEventListener('input', () => {
    a.highlight = pick.value; // live preview while choosing
    this.render();
  });
  pick?.addEventListener('change', () => {
    a.highlight = pick.value;
    this.commit();
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-hl]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.highlight = btn.dataset.hl;
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelector('[data-p-auto]')?.addEventListener('click', () => {
    a.partialAngle = undefined;
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelector('[data-colh]')?.addEventListener('click', () => {
    a.colorH = a.colorH ? undefined : true;
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-col]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const v = btn.dataset.col as BondColoring;
      a.colorBonds = v === (this.settings.bondColoring ?? 'no') ? undefined : v;
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelectorAll<HTMLInputElement>('input[data-f]').forEach((inp) => {
    inp.addEventListener('change', apply);
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        apply();
        this.closeMenu();
      }
    });
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.charge += Number(btn.dataset.c);
      this.commit();
      this.atomMenu(id);
    }),
  );
  this.menu.querySelector('[data-ion-bracket]')?.addEventListener('click', () => {
    const rect = this.enclosing(this.connected(id));
    if (rect) this.mol.addBracket('square', ...rect);
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-ck]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.chargeKind = (btn.dataset.ck || undefined) as Atom['chargeKind'];
      this.commit();
      this.atomMenu(id);
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((btn) =>
    btn.addEventListener('click', () => {
      a.partial = (btn.dataset.p || undefined) as Atom['partial'];
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.deleteItem({ type: 'atom', id });
    this.closeMenu();
  });
}

export function bondMenu(this: Editor, id: number): void {
  const bd = this.mol.bonds.get(id)!;
  const bondRing =
    aromaticRings(this.mol)
      .filter((r) => r.some((x, i) => (x === bd.a && r[(i + 1) % r.length] === bd.b) || (x === bd.b && r[(i + 1) % r.length] === bd.a)))
      .sort((x, y) => x.length - y.length)[0] ?? null;
  const items: [string, string][] = [
    ['single', 'Single'],
    ['double', 'Double'],
    ['triple', 'Triple'],
    ['wedge', 'Wedge'],
    ['hash', 'Hashed wedge'],
    ['wavy', 'Wavy (unknown configuration)'],
    ['bold', 'Bold'],
    ['dative', 'Dative (donor → acceptor)'],
    ['dashed', 'Dashed'],
    ['dotted', 'Dotted'],
  ];
  // The same pictograms as the bond buttons of the tool bar; the current type is marked.
  const current: BondTool =
    bd.kind !== 'covalent' ? (bd.kind as BondTool) : bd.stereo === 'wedge' || bd.stereo === 'hash' || bd.stereo === 'wavy' || bd.stereo === 'bold' ? bd.stereo : bd.order === 3 ? 'triple' : bd.order === 2 ? 'double' : 'single';
  const icon = (k: string, l: string) => BOND_ICONS[k as BondTool] ?? esc(l);
  const own = this.bondOwnColorControls(bd);
  this.menu.innerHTML =
    `<div class="bond-menu"><div class="bond-menu-main">` +
    `<div class="grid bond-menu-grid">${items.map(([k, l]) => `<button data-b="${k}" title="${esc(l)}" aria-label="${esc(l)}" class="${k === current ? 'active' : ''}">${icon(k, l)}</button>`).join('')}</div>` +
    `<div class="row"><button data-flip class="icon-only" title="Flip direction" aria-label="Flip direction">${FLIP_ICON}</button><button data-del class="icon-only" title="Delete bond" aria-label="Delete bond">${DELETE_BOND_ICON}</button>${own.button}</div>${own.submenu}</div>` +
    // Colours to the right of the bond buttons. Both ends black (e.g. C–C): every colour option
    // would look the same, so no colour column (the menu is narrower then), unless the bond has
    // a colour of its own (the column then resets it).
    ((bd.color || (this.settings.colors === 'jmol' && !(isBlack(elementColor(this.mol.atom(bd.a).el, 'jmol')) && isBlack(elementColor(this.mol.atom(bd.b).el, 'jmol')))))
      ? `<div class="bond-menu-colours"><span>Colours</span><div class="grid">${this.bondColorButtons(bd)}</div></div>`
      : '') +
    `</div>` +
    this.bondHighlightRow(bd) +
    // Where bonds cross: which one lies on top (the other gets a gap); 'behind' is a hidden edge, dashed.
    `<div class="row bond-depth"><span>Crossing</span>${(
      [
        ['front', 'in front', 'Lies on top where bonds cross; the other bond gets a gap'],
        ['', 'auto', 'The bond drawn later lies on top'],
        ['back', 'behind', 'Hidden edge: lies below where bonds cross and is drawn dashed'],
      ] as const
    )
      .map(([k, l, t]) => `<button data-depth="${k}" class="${(bd.depth ?? '') === k ? 'active' : ''}" title="${t}">${l}</button>`)
      .join('')}</div>` +
    (bondRing ? this.ringCircleRow(bondRing) : '');
  if (bondRing) this.bindRingCircle(bondRing);
  this.menu.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const b = this.mol.bonds.get(id)!;
      const t = btn.dataset.b as BondTool;
      // Wedge/hash on a dative bond (or dative on a wedge): wedge-shaped dative bond.
      if (!combineDativeWedge(b, t)) applyBondTool(b, t);
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelector('[data-bhl-toggle]')?.addEventListener('click', () => {
    bd.highlight = bd.highlight ? undefined : BOND_HIGHLIGHT;
    this.commit();
    this.closeMenu();
  });
  const hlPick = this.menu.querySelector<HTMLInputElement>('[data-bhl-pick]');
  hlPick?.addEventListener('input', () => {
    bd.highlight = hlPick.value; // live preview while choosing
    this.render();
  });
  hlPick?.addEventListener('change', () => {
    bd.highlight = hlPick.value;
    this.commit();
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-bhl]').forEach((btn) =>
    btn.addEventListener('click', () => {
      bd.highlight = btn.dataset.bhl;
      this.commit();
      this.closeMenu();
    }),
  );
  // Colour of its own: colour wheel (picker), colours already used for bonds, reset.
  const sub = this.menu.querySelector<HTMLElement>('.bond-color-sub');
  const subBtn = this.menu.querySelector<HTMLButtonElement>('[data-bond-color-menu]');
  subBtn?.addEventListener('click', () => {
    sub!.hidden = !sub!.hidden;
    subBtn.setAttribute('aria-expanded', String(!sub!.hidden));
  });
  const picker = this.menu.querySelector<HTMLInputElement>('[data-bond-color]');
  picker?.addEventListener('input', () => {
    this.mol.bonds.get(id)!.color = picker.value; // live preview while choosing
    this.render();
  });
  picker?.addEventListener('change', () => {
    this.mol.bonds.get(id)!.color = picker.value;
    this.commit();
  });
  this.menu.querySelectorAll<HTMLButtonElement>('[data-bond-swatch]').forEach((btn) =>
    btn.addEventListener('click', () => {
      this.mol.bonds.get(id)!.color = btn.dataset.bondSwatch;
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-col]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const b = this.mol.bonds.get(id)!;
      b.color = undefined; // a colour setting replaces a colour of its own
      b.colored = btn.dataset.col === 'auto' ? undefined : (btn.dataset.col as BondColoring);
      b.colorFrom = btn.dataset.from ? Number(btn.dataset.from) : undefined;
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-depth]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const b = this.mol.bonds.get(id)!;
      b.depth = (btn.dataset.depth || undefined) as 'front' | 'back' | undefined;
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelector('[data-flip]')!.addEventListener('click', () => {
    const b = this.mol.bonds.get(id)!;
    [b.a, b.b] = [b.b, b.a];
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.deleteItem({ type: 'bond', id });
    this.closeMenu();
  });
}
