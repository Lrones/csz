import { ARROW_KINDS, HEAD_STYLES, partsOf, setParts, type Arrow, type ArrowKind, type ArrowParts, type HeadStyle } from '../model/molecule';
import { ARROW_NAMES, arrowIconSvg } from '../render/arrows';

/**
 * The arrow chooser used by the tool bar (style of new arrows) and the arrow menu (one arrow):
 * the common arrows on top, below them the parts every arrow is built from (head at each end,
 * line, one or two lines, a mark, three steps).
 */

const HEAD_NAMES: Record<HeadStyle, string> = { none: 'No head', filled: 'Filled head', open: 'Open head', half: 'Half head (harpoon)', halfOpen: 'Open half head (single barb)' };

/** A style that new arrows (or one arrow) get: its kind and its own parts. */
export type ArrowStyle = Pick<Arrow, 'kind'> & Partial<ArrowParts>;

/** Pictogram of an arrow built from parts (fixed: it shows the feature, not the current state). */
function icon(parts: Partial<ArrowParts>): string {
  const base: ArrowParts = { head: 'filled', tail: 'none', line: 'solid', lines: 1, mark: 'none', stack: 1 };
  const a = { id: 0, kind: 'forward' as ArrowKind, x1: 0, y1: 0, x2: 1, y2: 0 } as Arrow;
  setParts(a, { ...base, ...parts });
  const { kind, ...own } = styleOf(a);
  return arrowIconSvg(kind, own);
}

const btn = (attr: string, active: boolean, title: string, body: string) => `<button ${attr} class="${active ? 'active' : ''}" title="${title}">${body}</button>`;
const hasOwn = (style: ArrowStyle) => (['head', 'tail', 'line', 'lines', 'mark', 'stack'] as const).some((k) => style[k] !== undefined);

/** The common arrows as a grid of pictograms, five per row (tool bar pop-up). */
export function arrowKindsHtml(style: ArrowStyle): string {
  const own = hasOwn(style);
  return `<div class="kind-grid five">${ARROW_KINDS.map((k) => btn(`data-kind="${k}"`, !own && style.kind === k, ARROW_NAMES[k][1], arrowIconSvg(k))).join('')}</div>`;
}

/**
 * The arrow menu's chooser: the common arrows, then the parts every arrow is built from.
 * The part buttons always show the feature they switch (a pictogram of just that part);
 * the highlighted button is the arrow's current state.
 */
export function arrowPanelHtml(style: ArrowStyle): string {
  const p = partsOf(style);
  const own = hasOwn(style);
  const heads = (which: 'head' | 'tail') =>
    HEAD_STYLES.map((h) =>
      btn(
        `data-part="${which}" data-v="${h}"`,
        p[which] === h,
        `${HEAD_NAMES[h]} at the ${which === 'head' ? 'head' : 'tail'} end`,
        which === 'head' ? icon({ head: h }) : icon({ head: 'none', tail: h }),
      ),
    ).join('');
  return `
    <div class="row arrow-kinds"><span>Common</span>${ARROW_KINDS.map((k) => btn(`data-kind="${k}"`, !own && style.kind === k, ARROW_NAMES[k][1], arrowIconSvg(k))).join('')}</div>
    <div class="row arrow-kinds"><span>Head end</span>${heads('head')}</div>
    <div class="row arrow-kinds"><span>Tail end</span>${heads('tail')}</div>
    <div class="row arrow-kinds"><span>Line</span>${btn('data-part="line" data-v="solid"', p.line === 'solid', 'Solid line', icon({ head: 'none' }))}${btn('data-part="line" data-v="dashed"', p.line === 'dashed', 'Dashed line', icon({ head: 'none', line: 'dashed' }))}
      ${btn('data-part="lines" data-v="1"', p.lines === 1, 'One line', icon({ head: 'none' }))}${btn('data-part="lines" data-v="2"', p.lines === 2, 'Two lines: two opposite arrows when both ends have a head (equilibrium), else a double shaft (retrosynthesis)', icon({ head: 'none', lines: 2 }))}</div>
    <div class="row arrow-kinds"><span>Mark</span>${btn('data-part="mark" data-v="none"', p.mark === 'none', 'No mark', icon({}))}${btn('data-part="mark" data-v="x"', p.mark === 'x', 'Crossed out (x): no reaction', icon({ mark: 'x' }))}${btn('data-part="mark" data-v="//"', p.mark === '//', 'Struck through (//): no reaction', icon({ mark: '//' }))}
      ${btn('data-part="stack" data-v="3"', p.stack === 3, 'Several steps: three arrows under one another (one line only)', arrowIconSvg('steps'))}</div>`;
}

/**
 * Wires the buttons made by arrowPanelHtml. `change` gets the new style; the caller redraws
 * (and may rebuild the panel to show the new state).
 */
export function bindArrowPanel(root: HTMLElement, get: () => ArrowStyle, change: (s: ArrowStyle) => void): void {
  root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => change({ kind: b.dataset.kind as ArrowKind })),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-part]').forEach((b) =>
    b.addEventListener('click', () => {
      const cur = get();
      const p = { ...partsOf(cur) };
      const key = b.dataset.part as keyof ArrowParts;
      const raw = b.dataset.v!;
      const v = key === 'lines' || key === 'stack' ? Number(raw) : raw;
      // The step stack is a toggle; it and two lines exclude each other.
      if (key === 'stack') p.stack = p.stack === 3 ? 1 : 3;
      else (p as Record<string, unknown>)[key] = v;
      if (key === 'stack' && p.stack === 3) p.lines = 1;
      if (key === 'lines' && p.lines === 2) p.stack = 1;
      const a = { id: 0, kind: cur.kind, x1: 0, y1: 0, x2: 1, y2: 0 } as Arrow;
      setParts(a, p);
      const out: ArrowStyle = { kind: a.kind };
      for (const k of ['head', 'tail', 'line', 'lines', 'mark', 'stack'] as const) if (a[k] !== undefined) (out as Record<string, unknown>)[k] = a[k];
      change(out);
    }),
  );
}

/** Copies a style onto an arrow (its kind and own parts; others cleared). */
export function applyArrowStyle(a: Arrow, s: ArrowStyle): void {
  setParts(a, partsOf(s));
}

/** The style of an arrow (kind and own parts). */
export function styleOf(a: Arrow): ArrowStyle {
  const out: ArrowStyle = { kind: a.kind };
  for (const k of ['head', 'tail', 'line', 'lines', 'mark', 'stack'] as const) if (a[k] !== undefined) (out as Record<string, unknown>)[k] = a[k];
  return out;
}
