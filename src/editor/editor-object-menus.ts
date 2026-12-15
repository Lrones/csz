/** Editor: context menus of text boxes, brackets, shapes, compound numbers, curved and straight arrows, and their colour rows. */
import { implicitHydrogens } from '../model/chemistry';
import { defaultHighlight, elementColor } from '../model/elements';
import { isPair, partsOf, type CurvedArrow, type Atom, type BondColoring, type BracketKind, type TextBox } from '../model/molecule';
import { fitArrowToText } from '../render/arrows';
import { cornerRadius } from '../render/shapes';
import { applyArrowStyle, arrowPanelHtml, bindArrowPanel, styleOf } from './arrow-panel';
import { curveGeometry, curveIconSvg } from '../render/curves';
import { esc, BOND_HIGHLIGHT, TEXT_PAD, isBlack, colorBondIcon, ORDER_ROW, COLOR_WHEEL_ICON } from './editor-shared';
import type { Editor } from './editor';

/**
 * Highlight row of the atom menu: on/off (first switched on in the complementary colour of
 * the element), a colour picker, and the custom colours already used in this drawing.
 */
/** Highlight row of the bond menu: on/off, colour picker, colours already used for highlights. */
export function bondHighlightRow(this: Editor, bd: { highlight?: string }): string {
  const used = [...new Set([...this.mol.atoms.values(), ...this.mol.bonds.values()].map((x) => x.highlight).filter((c): c is string => !!c))];
  const cur = bd.highlight ?? BOND_HIGHLIGHT;
  return `<div class="row bond-hl"><span>Highlight</span><button data-bhl-toggle class="${bd.highlight ? 'active' : ''}" title="Highlight this bond">${bd.highlight ? 'on' : 'off'}</button><input type="color" data-bhl-pick value="${cur}" title="Choose the highlight colour"/>${used
    .map((c) => `<button data-bhl="${c}" class="swatch${bd.highlight === c ? ' active' : ''}" style="background:${c}" title="Highlight colour used in this drawing">&nbsp;</button>`)
    .join('')}</div>`;
}

/**
 * Colour of its own for the label; on a selected atom it colours the whole selection (labels
 * and the bonds between selected atoms), e.g. to mark the part of a scheme that reacts.
 */
export function colorRow(this: Editor, a: Atom): string {
  const sel = this.selection.has(a.id) && this.selection.size > 1;
  return `<div class="row"><span>${sel ? 'Colour (selection)' : 'Colour'}</span><input type="color" data-own-color value="${a.color ?? '#00838f'}" title="${sel ? 'Colour of the selected atoms and the bonds between them' : 'Colour of this label, instead of the element colour'}"/><button data-own-color-off class="${a.color ? '' : 'active'}" title="Back to the element colours">none</button></div>`;
}

/** Sets (or clears) the own colour of an atom, or of the whole selection when the atom is selected. */
export function setOwnColor(this: Editor, a: Atom, color: string | undefined): void {
  const ids = this.selection.has(a.id) && this.selection.size > 1 ? [...this.selection].filter((id) => this.mol.atoms.has(id)) : [a.id];
  for (const id of ids) this.mol.atom(id).color = color;
  if (ids.length > 1) for (const b of this.mol.bonds.values()) if (this.selection.has(b.a) && this.selection.has(b.b)) b.color = color;
}

export function highlightRow(this: Editor, a: Atom): string {
  const custom = [...new Set([...this.mol.atoms.values()].filter((x) => x.highlight && x.highlight !== defaultHighlight(x.el)).map((x) => x.highlight!))];
  const cur = a.highlight ?? defaultHighlight(a.el);
  return `<div class="row"><span>Highlight</span><button data-hl-toggle class="${a.highlight ? 'active' : ''}" title="Highlight this label">${a.highlight ? 'on' : 'off'}</button><input type="color" data-hl-pick value="${cur}" title="Choose the highlight colour"/>${custom
    .map((c) => `<button data-hl="${c}" class="swatch${a.highlight === c ? ' active' : ''}" style="background:${c}" title="Colour used in this drawing">&nbsp;</button>`)
    .join('')}</div>${a.highlight && (a.abbr || implicitHydrogens(this.mol, a) > 0) ? `<div class="row"><span>Covers</span><button data-hl-part="head" class="${a.highlightPart === 'head' ? 'active' : ''}" title="Only the head atom, the one the bonds go to">head atom</button><button data-hl-part="" class="${a.highlightPart === 'head' ? '' : 'active'}" title="The whole label, with H and groups">whole label</button></div>` : ''}`;
}

/**
 * Colour buttons of the bond menu: "as atoms" (follow the atoms' settings), black, half, and
 * the whole bond in the colour of one end (one button per coloured end when the elements
 * differ). Options that would look the same are offered only once.
 */
export function bondColorButtons(this: Editor, bd: { a: number; b: number; colored?: BondColoring; colorFrom?: number; color?: string }): string {
  const a = this.mol.atom(bd.a);
  const b = this.mol.atom(bd.b);
  // A colour of its own overrides these settings, so none of them is marked then.
  const cur = bd.color ? 'own' : (bd.colored ?? 'auto');
  const btn = (col: string, icon: string, title: string, active: boolean, from?: number) =>
    `<button data-col="${col}"${from !== undefined ? ` data-from="${from}"` : ''} class="icon-only${active ? ' active' : ''}" title="${title}" aria-label="${title}">${icon}</button>`;
  const ca = elementColor(a.el, 'jmol');
  const cb = elementColor(b.el, 'jmol');
  // Which end a plain 'full' (no colorFrom) paints: heteroatom over carbon, else the first atom.
  const dflt = a.el === 'C' && b.el !== 'C' ? b.id : a.id;
  const fullFrom = bd.colorFrom === a.id || bd.colorFrom === b.id ? bd.colorFrom : dflt;
  // "Whole bond in the colour of a black atom" looks exactly like "Black", so it is offered
  // only once, as "Black", which is then also marked for such a setting.
  // What "As atoms" looks like now (as the renderer decides it): the two end colours.
  const mode = (x: Atom) => x.colorBonds ?? this.settings.bondColoring ?? 'no';
  const mono = this.settings.colors !== 'jmol';
  const endColor = (x: Atom, y: Atom, cx: string, cy: string) => {
    if (mono) return '#000000';
    if (mode(y) === 'full' && (mode(x) !== 'full' || (x.el === 'C' && y.el !== 'C'))) return cy;
    return mode(x) !== 'no' ? cx : '#000000';
  };
  const norm = (c: string) => (isBlack(c) ? '#000000' : c.toLowerCase());
  const look = (p: string, q: string) => `${norm(p)}|${norm(q)}`;
  type Opt = { col: string; icon: string; title: string; active: boolean; from?: number; look: string };
  const opts: Opt[] = [
    { col: 'auto', icon: colorBondIcon(ca, cb, true), title: 'As atoms: follow the colour settings of the two atoms (atom menu, or the Bonds setting at the top)', active: cur === 'auto', look: look(endColor(a, b, ca, cb), endColor(b, a, cb, ca)) },
    { col: 'no', icon: colorBondIcon('#000', '#000'), title: 'Black', active: cur === 'no', look: look('#000000', '#000000') },
  ];
  if (ca.toLowerCase() === cb.toLowerCase()) {
    // Same colour at both ends: half and "all A / all B" would look alike, so one "coloured" button.
    opts.push({ col: 'full', icon: colorBondIcon(ca, ca), title: "Coloured: whole bond in the atoms' colour", active: cur === 'full' || cur === 'half', look: look(ca, ca) });
  } else {
    opts.push({ col: 'half', icon: colorBondIcon(ca, cb), title: 'Half: each half in the colour of its atom', active: cur === 'half', look: look(ca, cb) });
    for (const x of [a, b]) {
      const c = elementColor(x.el, 'jmol');
      opts.push({ col: 'full', icon: colorBondIcon(c, c), title: `Whole bond in the colour of ${esc(x.el)}`, active: cur === 'full' && fullFrom === x.id, from: x.id, look: look(c, c) });
    }
  }
  // Options that look the same are offered once: the first one stays (As atoms before Black
  // before the colours) and is marked when any of its look-alikes is the current setting.
  const kept: Opt[] = [];
  for (const o of opts) {
    const twin = kept.find((k) => k.look === o.look);
    if (twin) twin.active ||= o.active;
    else kept.push(o);
  }
  const out = kept.map((o) => btn(o.col, o.icon, o.title, o.active, o.from));
  return out.join('');
}

/**
 * The 12th pictogram: a colour wheel for a colour of the bond's own. Without custom bond
 * colours in the drawing it opens the colour picker directly; otherwise it opens a colour
 * submenu with the colours already used for bonds and the colour picker.
 */
export function bondOwnColorControls(this: Editor, bd: { color?: string }): { button: string; submenu: string } {
  const used = [...new Set([...this.mol.bonds.values()].map((b) => b.color).filter((c): c is string => !!c))];
  const picker = `<input type="color" data-bond-color value="${bd.color ?? '#2563eb'}"/>`;
  const active = bd.color ? ' active' : '';
  if (!used.some((c) => c !== bd.color)) {
    return {
      button: `<label class="icon-only color-wheel${active}" title="Colour of its own for this bond" aria-label="Bond colour">${COLOR_WHEEL_ICON}${picker}</label>`,
      submenu: '',
    };
  }
  const swatches = used
    .map((c) => `<button data-bond-swatch="${c}" class="swatch${c === bd.color ? ' active' : ''}" style="background:${c}" title="Colour used in this drawing">&nbsp;</button>`)
    .join('');
  return {
    button: `<button data-bond-color-menu class="icon-only color-wheel${active}" title="Colour of its own for this bond" aria-label="Bond colour" aria-expanded="false">${COLOR_WHEEL_ICON}</button>`,
    submenu: `<div class="row bond-color-sub" hidden><span>Colour</span>${swatches}<label class="icon-only color-wheel" title="Other colour…" aria-label="Other colour">${COLOR_WHEEL_ICON}${picker}</label></div>`,
  };
}

/** Brackets around a fully selected part (they move with the selection). */
export function bracketsOfSelection(this: Editor): number[] {
  return [...this.mol.brackets.values()]
    .filter((br) => {
      const inside = this.mol.atomsInBracket(br);
      return inside.length > 0 && inside.every((id) => this.selection.has(id));
    })
    .map((br) => br.id);
}

/** Opens the text editor of a text box at a screen position. */
export function openTextMenu(this: Editor, id: number, clientX: number, clientY: number, isNew = false): void {
  const wrap = this.svg.parentElement!.getBoundingClientRect();
  this.menu.style.left = `${Math.min(clientX - wrap.left + 4, wrap.width - 260)}px`;
  this.menu.style.top = `${clientY - wrap.top + 16}px`;
  this.menu.hidden = false;
  this.textMenu(id, isNew);
}

/**
 * Text box editor: a text area (Enter = new line, Ctrl+Enter or Esc = done), changes show
 * live and are committed when the menu closes; an empty text box is removed.
 */
export function textMenu(this: Editor, id: number, isNew = false): void {
  const t = this.mol.texts.get(id)!;
  if (t.kind === 'number') return this.numberMenu(t);
  const before = t.text;
  this.menu.innerHTML = `
    <div class="row"><span>Text</span></div>
    <div class="row text-format"><button data-wrap="_" title="Subscript (selection or next character): _{..}">x<sub>2</sub></button><button data-wrap="^" title="Superscript: ^{..}">x<sup>2</sup></button><button data-wrap="*" title="Italic: *..*"><i>I</i></button><button data-wrap="**" title="Bold: **..**"><b>B</b></button></div>
    <div class="greek-pad">${TEXT_PAD.map((c) => `<button data-ins="${c}" title="Insert ${c}">${c}</button>`).join('')}</div>
    <textarea data-f="text" rows="3" cols="28" placeholder="Text · _2 subscript, ^+ superscript, *italic*, \\alpha → α" title="Free text. Markup: _x or _{..} subscript, ^x or ^{..} superscript, *..* italic, \\alpha \\Delta \\deg … for Greek letters and signs. Ctrl+Enter or Esc: done">${esc(t.text)}</textarea>
    ${isNew ? '' : ORDER_ROW}
    <div class="row"><button data-done>Done</button>${isNew ? '' : '<button data-del>Delete text</button>'}</div>`;
  const area = this.menu.querySelector('textarea')!;
  // Insert a character or wrap the selection in markup, keeping the caret in the text.
  const edit = (before: string, after: string) => {
    const [s0, s1] = [area.selectionStart, area.selectionEnd];
    const sel = area.value.slice(s0, s1);
    area.value = area.value.slice(0, s0) + before + sel + after + area.value.slice(s1);
    const caret = s0 + before.length + sel.length + (sel ? after.length : 0);
    area.focus();
    area.setSelectionRange(caret, caret);
    t.text = area.value;
    this.render();
  };
  this.menu.querySelectorAll<HTMLButtonElement>('[data-ins]').forEach((btn) => btn.addEventListener('click', () => edit(btn.dataset.ins!, '')));
  this.menu.querySelectorAll<HTMLButtonElement>('[data-wrap]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const w = btn.dataset.wrap!;
      if (w === '*' || w === '**') edit(w, w);
      else edit(`${w}{`, '}');
    }),
  );
  area.addEventListener('input', () => {
    t.text = area.value;
    this.render();
  });
  area.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) {
      ev.preventDefault();
      ev.stopPropagation();
      this.closeMenu();
    }
  });
  this.menu.querySelector('[data-done]')!.addEventListener('click', () => this.closeMenu());
  this.bindOrderRow('text', id);
  this.menu.querySelector('[data-del]')?.addEventListener('click', () => {
    t.text = '';
    this.closeMenu();
  });
  this.onMenuClose = () => {
    if (!this.mol.texts.has(id)) return;
    if (!t.text.trim()) {
      this.mol.texts.delete(id);
      this.hover = null;
      this.commit();
    } else if (t.text !== before || isNew) {
      if (t.kind === 'number') t.auto = false; // a typed number (3a) is kept as it is
      this.commit();
    }
    else this.render();
  };
  const focus = () => {
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  };
  focus();
  window.setTimeout(focus, 0); // the press on the canvas may still move the focus
}

/** Menu of a bracket pair: kind, superscript (charge) and subscript (n), delete. */
export function bracketMenu(this: Editor, id: number): void {
  const br = this.mol.brackets.get(id)!;
  const kindBtn = (k: BracketKind, label: string, title: string) =>
    `<button data-kind="${k}" class="${br.kind === k ? 'active' : ''}" title="${title}">${label}</button>`;
  this.menu.innerHTML = `
    <div class="row"><span>Brackets</span>${kindBtn('square', '[ ]', 'Ions, complexes')}${kindBtn('round', '( )', 'Repeating unit')}${kindBtn('curly', '{ }', 'Grouping')}</div>
    <div class="row"><span>Superscript</span><input data-f="sup" value="${esc(br.sup ?? '')}" maxlength="20" placeholder="e.g. 2+, 3−, ‡" title="Charge or other text at the top right; markup _x and ^x allowed"/></div>
    <div class="row"><span>Subscript</span><input data-f="sub" value="${esc(br.sub ?? '')}" maxlength="20" placeholder="e.g. n, 2" title="Number of repeating units or other text at the bottom right"/></div>
    <div class="row"><button data-del>Delete brackets</button></div>`;
  const apply = () => {
    const sup = (this.menu.querySelector('[data-f=sup]') as HTMLInputElement).value.trim();
    const sub = (this.menu.querySelector('[data-f=sub]') as HTMLInputElement).value.trim();
    br.sup = sup ? sup.replace(/-/g, '−') : undefined;
    br.sub = sub || undefined;
    this.commit();
  };
  this.menu.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((btn) =>
    btn.addEventListener('click', () => {
      br.kind = btn.dataset.kind as BracketKind;
      this.bracketKind = br.kind; // new brackets use the last kind picked
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.deleteItem({ type: 'bracket', id });
    this.closeMenu();
  });
  this.menu.querySelectorAll<HTMLInputElement>('input').forEach((inp) => {
    inp.addEventListener('change', apply);
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        apply();
        this.closeMenu();
      }
    });
  });
  (this.menu.querySelector('[data-f=sup]') as HTMLInputElement).focus();
}

/** Menu of a shape: kind, dashed outline, fill colour, delete. */
/**
 * A colour row for menus (shapes, arrows): black and a few colours, the colours already used in
 * the drawing, and the colour picker. `set` stores the colour (undefined = black).
 */
export function lineColorRow(this: Editor, current: string | undefined, used: (string | undefined)[], set: (c: string | undefined) => void): { html: string; bind: () => void } {
  const COLORS: [string | undefined, string][] = [[undefined, 'Black'], ['#7f7f7f', 'Grey'], ['#2563eb', 'Blue'], ['#d62728', 'Red'], ['#2ca02c', 'Green'], ['#ff7f0e', 'Orange']];
  const extra = [...new Set(used.filter((c): c is string => !!c && !COLORS.some(([k]) => k === c)))];
  const html = `<div class="row"><span>Colour</span>${[...COLORS, ...extra.map((c): [string, string] => [c, 'Colour used in this drawing'])]
    .map(([c, n]) => `<button data-color="${c ?? ''}" class="swatch${(current ?? '') === (c ?? '') ? ' active' : ''}" title="${n}" style="background:${c ?? '#000'}">&nbsp;</button>`)
    .join('')}<label class="icon-only color-wheel" title="Other colour…" aria-label="Other colour">${COLOR_WHEEL_ICON}<input type="color" data-color-pick value="${current ?? '#2563eb'}"/></label></div>`;
  const bind = () => {
    this.menu.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) =>
      b.addEventListener('click', () => {
        set(b.dataset.color || undefined);
        this.commit();
        this.closeMenu();
      }),
    );
    const pick = this.menu.querySelector<HTMLInputElement>('[data-color-pick]');
    pick?.addEventListener('input', () => {
      set(pick.value.toLowerCase());
      this.render();
    });
    pick?.addEventListener('change', () => this.commit());
  };
  return { html, bind };
}

/** Colours used by shapes and arrows in the drawing (offered in their colour rows). */
export function usedLineColors(this: Editor): (string | undefined)[] {
  return [...this.mol.shapes.values(), ...this.mol.arrows.values(), ...this.mol.curves.values()].map((x) => x.color);
}

export function shapeMenu(this: Editor, id: number): void {
  const sh = this.mol.shapes.get(id)!;
  const FILLS: [string | undefined, string][] = [[undefined, 'None'], ['#f1f1f1', 'Grey'], ['#fff6c2', 'Yellow'], ['#e3efff', 'Blue'], ['#e5f6e5', 'Green'], ['#fde7e7', 'Red']];
  const colors = this.lineColorRow(sh.color, this.usedLineColors(), (c) => (sh.color = c));
  const lineStyle = sh.dotted ? 'dotted' : sh.dashed ? 'dashed' : 'solid';
  const lineIcon = (dash: string, w = 1.4) => `<svg viewBox="0 0 28 10" width="28" height="10" aria-hidden="true"><line x1="2" y1="5" x2="26" y2="5" stroke="currentColor" stroke-width="${w}" ${dash}/></svg>`;
  const LINES: [string, string, string][] = [
    ['solid', 'Solid outline', lineIcon('')],
    ['dashed', 'Dashed outline', lineIcon('stroke-dasharray="4 3"')],
    ['dotted', 'Dotted outline', lineIcon('stroke-dasharray="0 3.2" stroke-linecap="round"', 1.6)],
  ];
  this.menu.innerHTML = `
    ${sh.kind === 'rect' || sh.kind === 'roundrect' ? `<div class="row"><span>Corners</span><button data-radius="0" class="${cornerRadius(sh) ? '' : 'active'}" title="Square corners">Square</button><button data-radius="${this.rectRadius || 0.3}" class="${cornerRadius(sh) ? 'active' : ''}" title="Rounded corners (the last radius set). Fine-tune with the small handle inside the top left corner">Rounded</button></div>` : ''}
    <div class="row arrow-kinds"><span>Line</span>${LINES.map(([k, t, ic]) => `<button data-line="${k}" class="${lineStyle === k ? 'active' : ''}" title="${t}">${ic}</button>`).join('')}<button data-bold class="${sh.bold ? 'active' : ''}" title="Wide line (bold width of the style)">${lineIcon('', 3.2)}</button></div>
    ${colors.html}
    ${sh.kind === 'line' ? '' : `<div class="row"><span>Fill</span>${FILLS.map(([c, n]) => `<button data-fill="${c ?? ''}" class="swatch${(sh.fill ?? '') === (c ?? '') ? ' active' : ''}" title="${n}" style="background:${c ?? '#fff'}">${c ? '&nbsp;' : '∅'}</button>`).join('')}</div>`}
    ${ORDER_ROW}
    <div class="row"><button data-del>Delete shape</button></div>`;
  const done = () => {
    this.commit();
    this.closeMenu();
  };
  this.menu.querySelectorAll<HTMLButtonElement>('[data-radius]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = Number(b.dataset.radius);
      if (sh.kind === 'roundrect') sh.kind = 'rect';
      if (r > 0) sh.radius = r;
      else delete sh.radius;
      this.rectRadius = r;
      done();
    }),
  );
  this.menu.querySelectorAll<HTMLButtonElement>('[data-line]').forEach((b) =>
    b.addEventListener('click', () => {
      delete sh.dashed;
      delete sh.dotted;
      if (b.dataset.line === 'dashed') sh.dashed = true;
      if (b.dataset.line === 'dotted') sh.dotted = true;
      done();
    }),
  );
  this.menu.querySelector('[data-bold]')!.addEventListener('click', () => {
    sh.bold = !sh.bold || undefined;
    done();
  });
  colors.bind();
  this.menu.querySelectorAll<HTMLButtonElement>('[data-fill]').forEach((b) =>
    b.addEventListener('click', () => {
      sh.fill = b.dataset.fill || undefined;
      done();
    }),
  );
  this.bindOrderRow('shape', id);
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.closeMenu();
    this.deleteItem({ type: 'shape', id, part: 'body' });
  });
}

/** Menu of a compound number: its text (typed numbers such as 3a are kept), automatic numbering, delete. */
export function numberMenu(this: Editor, t: TextBox): void {
  this.menu.innerHTML = `
    <div class="row"><span>Number</span><input data-f="num" value="${esc(t.text)}" maxlength="12" title="Compound number. Type your own (3a, 12′) to keep it; Automatic numbers the structures 1, 2, 3… in reading order"/></div>
    <div class="row"><span></span><button data-auto class="${t.auto ? 'active' : ''}" title="Number automatically, consecutive in reading order">Automatic</button><button data-del>Delete number</button></div>`;
  const inp = this.menu.querySelector<HTMLInputElement>('[data-f=num]')!;
  const apply = () => {
    const v = inp.value.trim();
    if (!v || v === t.text) return;
    t.text = v;
    t.auto = false;
    this.commit();
  };
  inp.addEventListener('change', apply);
  inp.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      apply();
      this.closeMenu();
    }
  });
  this.menu.querySelector('[data-auto]')!.addEventListener('click', () => {
    t.auto = true;
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.closeMenu();
    this.deleteItem({ type: 'text', id: t.id });
  });
  inp.focus();
  inp.select();
}

/** Menu of a curved arrow: electron pair or single electron, bulge side, delete. */
export function curveMenu(this: Editor, id: number): void {
  const c = this.mol.curves.get(id)!;
  const colors = this.lineColorRow(c.color, this.usedLineColors(), (col) => (c.color = col));
  const btn = (k: CurvedArrow['kind'], label: string, title: string) => `<button data-kind="${k}" class="${c.kind === k ? 'active' : ''}" title="${title}">${label}</button>`;
  this.menu.innerHTML = `
    <div class="row"><span>Curved arrow</span>${btn('pair', curveIconSvg('pair') + ' Pair', 'Full head: an electron pair moves')}${btn('single', curveIconSvg('single') + ' One e⁻', 'Half head (fishhook): one electron moves')}</div>
    <div class="row"><span>Curve</span><button data-flip title="Bulge to the other side">Other side</button><button data-auto class="${c.bend === undefined ? 'active' : ''}" title="Bulge automatically to the side with more room">Automatic</button></div>
    ${colors.html}
    ${ORDER_ROW}
    <div class="row"><button data-del>Delete arrow</button></div>`;
  colors.bind();
  this.menu.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      c.kind = b.dataset.kind as CurvedArrow['kind'];
      this.curveKind = c.kind;
      this.cb.onCurveKind?.(c.kind);
      this.commit();
      this.closeMenu();
    }),
  );
  this.menu.querySelector('[data-flip]')!.addEventListener('click', () => {
    c.bend = -(c.bend ?? curveGeometry(this.mol, c)?.bend ?? 0.45);
    this.commit();
    this.closeMenu();
  });
  this.menu.querySelector('[data-auto]')!.addEventListener('click', () => {
    c.bend = undefined;
    this.commit();
    this.closeMenu();
  });
  this.bindOrderRow('curve', id);
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.closeMenu();
    this.deleteItem({ type: 'curve', id, part: 'body' });
  });
}

export function openArrowMenu(this: Editor, id: number, clientX: number, clientY: number): void {
  if (!this.mol.arrows.has(id)) return;
  const wrap = this.svg.parentElement!.getBoundingClientRect();
  this.menu.style.left = `${Math.min(clientX - wrap.left + 4, wrap.width - 300)}px`;
  this.menu.style.top = `${clientY - wrap.top + 16}px`;
  this.menu.hidden = false;
  this.arrowMenu(id);
}

/**
 * Menu of a scheme arrow: its kind, the conditions above and below (reagents, solvent,
 * temperature, time, yield...; markup as in text boxes), delete. Text shows live; the arrow
 * grows to fit its conditions when the menu closes.
 */
export function arrowMenu(this: Editor, id: number): void {
  const ar = this.mol.arrows.get(id)!;
  const before = JSON.stringify(ar);
  const colors = this.lineColorRow(ar.color, this.usedLineColors(), (c) => (ar.color = c));
  const vertical = Math.abs(ar.x2 - ar.x1) < Math.abs(ar.y2 - ar.y1) * 0.6;
  const [upper, lower] = vertical ? ['Right', 'Left'] : ['Above', 'Below'];
  this.menu.innerHTML = `
    <div class="arrow-panel"></div>
    ${ar.via?.length ? '<div class="row"><span>Path</span><button data-straight title="Remove all through points">Straighten</button></div>' : ''}
    <div class="row text-format"><button data-wrap="_" title="Subscript (selection or next character): _{..}">x<sub>2</sub></button><button data-wrap="^" title="Superscript: ^{..}">x<sup>2</sup></button><button data-wrap="*" title="Italic: *..*"><i>I</i></button><button data-wrap="**" title="Bold: **..**"><b>B</b></button></div>
    <div class="greek-pad">${TEXT_PAD.map((c) => `<button data-ins="${c}" title="Insert ${c}">${c}</button>`).join('')}</div>
    <div class="row"><span>${upper}</span></div>
    <textarea data-f="above" rows="2" cols="30" placeholder="Reagents, catalyst · e.g. Pd(PPh_3)_4, K_2CO_3" title="Conditions ${upper.toLowerCase()} the arrow. Enter: new line. Markup: _x subscript, ^x superscript, *italic*, \\alpha. Ctrl+Enter or Esc: done">${esc(ar.above ?? '')}</textarea>
    <div class="row"><span>${lower}</span></div>
    <textarea data-f="below" rows="2" cols="30" placeholder="Solvent, temperature, time, yield · e.g. THF, 60 \\deg C, 12 h" title="Conditions ${lower.toLowerCase()} the arrow">${esc(ar.below ?? '')}</textarea>
    ${colors.html}
    ${ORDER_ROW}
    <div class="row"><button data-done>Done</button><button data-del>Delete arrow</button></div>`;
  colors.bind();
  const areas = [...this.menu.querySelectorAll<HTMLTextAreaElement>('textarea')];
  let active = areas[0];
  const sync = () => {
    for (const area of areas) {
      const f = area.dataset.f as 'above' | 'below';
      ar[f] = area.value.trim() ? area.value.replace(/\s+$/, '') : undefined;
    }
    this.render();
  };
  const edit = (pre: string, post: string) => {
    const area = active;
    const [s0, s1] = [area.selectionStart, area.selectionEnd];
    const sel = area.value.slice(s0, s1);
    area.value = area.value.slice(0, s0) + pre + sel + post + area.value.slice(s1);
    const caret = s0 + pre.length + sel.length + (sel ? post.length : 0);
    area.focus();
    area.setSelectionRange(caret, caret);
    sync();
  };
  this.menu.querySelectorAll<HTMLButtonElement>('[data-ins]').forEach((btn) => btn.addEventListener('click', () => edit(btn.dataset.ins!, '')));
  this.menu.querySelectorAll<HTMLButtonElement>('[data-wrap]').forEach((btn) =>
    btn.addEventListener('click', () => (btn.dataset.wrap!.startsWith('*') ? edit(btn.dataset.wrap!, btn.dataset.wrap!) : edit(`${btn.dataset.wrap}{`, '}'))),
  );
  for (const area of areas) {
    area.addEventListener('focus', () => (active = area));
    area.addEventListener('input', sync);
    area.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) {
        ev.preventDefault();
        ev.stopPropagation();
        this.closeMenu();
      }
    });
  }
  // Kind, parts and (equilibria only) position: rebuilt after each change to highlight the state.
  const panel = this.menu.querySelector<HTMLElement>('.arrow-panel')!;
  const showPanel = () => {
    const p = partsOf(ar);
    const pair = isPair(p);
    // Which way the head points on screen: the arrow's main direction.
    const horiz = Math.abs(ar.x2 - ar.x1) >= Math.abs(ar.y2 - ar.y1);
    const [neg, pos] = horiz ? ['Left', 'Right'] : ['Up', 'Down'];
    const posRow = pair
      ? `<div class="row eq-bias"><span title="Position of the equilibrium: the arrow towards the favoured side is drawn longer">Position</span><small>${neg.toLowerCase()}</small><input type="range" data-bias min="-0.8" max="0.8" step="0.02" value="${ar.bias ?? 0}" title="Equilibrium position: snaps to the middle (balanced); towards the head end = forward arrow longer"/><small>${pos.toLowerCase()}</small></div>`
      : '';
    panel.innerHTML = arrowPanelHtml(styleOf(ar)) + posRow;
    bindArrowPanel(
      panel,
      () => styleOf(ar),
      (st) => {
        applyArrowStyle(ar, st);
        if (!isPair(partsOf(ar))) delete ar.bias;
        // New arrows use the style picked last.
        this.arrowStyle = styleOf(ar);
        this.cb.onArrowKind?.(ar.kind);
        this.render();
        showPanel();
      },
    );
    const biasInput = panel.querySelector<HTMLInputElement>('[data-bias]');
    if (biasInput) {
      // The slider runs left → right on screen; bias is towards the head end.
      const toScreen = Math.sign(horiz ? ar.x2 - ar.x1 : ar.y2 - ar.y1) || 1;
      biasInput.value = String((ar.bias ?? 0) * toScreen);
      biasInput.addEventListener('input', () => {
        let v = Number(biasInput.value);
        if (Math.abs(v) < 0.1) v = 0; // snaps to the middle
        biasInput.value = String(v);
        const b = Math.round(v * toScreen * 100) / 100;
        ar.bias = b === 0 ? undefined : b;
        this.render();
      });
    }
  };
  showPanel();
  this.menu.querySelector('[data-straight]')?.addEventListener('click', () => {
    delete ar.via;
    delete ar.t1;
    delete ar.t2;
    this.render();
    this.menu.querySelector('[data-straight]')!.parentElement!.remove();
  });
  this.menu.querySelector('[data-done]')!.addEventListener('click', () => this.closeMenu());
  this.bindOrderRow('arrow', id);
  this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
    this.onMenuClose = null;
    this.closeMenu();
    this.deleteItem({ type: 'arrow', id, part: 'body' });
  });
  this.onMenuClose = () => {
    if (!this.mol.arrows.has(id)) return;
    fitArrowToText(ar, this.style);
    if (JSON.stringify(ar) !== before) this.commit();
    else this.render();
  };
  const focus = () => {
    areas[0].focus();
    areas[0].setSelectionRange(areas[0].value.length, areas[0].value.length);
  };
  focus();
  window.setTimeout(focus, 0);
}

// ---------------------------------------------------------------- two-finger pan and zoom
