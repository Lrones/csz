import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
import {
  deleteUserStyle,
  FONTS,
  fromUnit,
  loadUserStyles,
  normalizeStyle,
  saveUserStyle,
  STYLES,
  styleById,
  toUnit,
  userStylesList,
  type DrawingStyle,
  type LengthUnit,
} from './render/style';

/**
 * Style sheet dialog: every drawing setting of the current style, changed live. Changes make
 * the drawing's own style ("Custom", saved with the drawing); "Save as style" keeps it in this
 * browser under a name, next to the journal presets in the Style list.
 */

const UNIT_KEY = 'csz.unit';
const LENGTHS: [keyof DrawingStyle, string, string][] = [
  ['bondLength', 'Bond length', 'Standard bond length'],
  ['lineWidth', 'Line width', 'Width of bond lines'],
  ['boldWidth', 'Bold / wedge width', 'Width of bold bonds and of the wide end of wedges'],
  ['hashSpacing', 'Hash spacing', 'Distance between the lines of hashed wedges'],
  ['margin', 'Label margin', 'Free space between a bond end and an atom label'],
];

const HIGHLIGHTS: [keyof DrawingStyle, string, string][] = [
  ['bondHighlight', 'Bond highlight width', 'Width of the highlight band along a bond'],
  ['atomHighlight', 'Label highlight margin', 'Free space between an atom label and the edge of its highlight'],
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function readUnit(): LengthUnit {
  try {
    const u = localStorage.getItem(UNIT_KEY);
    return u === 'mm' || u === 'px' ? u : 'pt';
  } catch {
    return 'pt';
  }
}

export function initStyleDialog(editor: Editor, styleSelect: HTMLSelectElement, onChange: () => void): { fillSelect: () => void } {
  loadUserStyles();
  const dlg = document.getElementById('style-dialog') as HTMLDialogElement;
  // Movable like every other floating window, so it can be put beside the part being styled.
  makeDraggable(dlg, { window: true });
  let unit = readUnit();

  /** The style list: journal presets, the user's styles, and the drawing's own style. */
  function fillSelect(): void {
    styleSelect.innerHTML = '';
    const presets = document.createElement('optgroup');
    presets.label = 'Journals';
    for (const s of STYLES) presets.append(new Option(s.name, s.id));
    styleSelect.append(presets);
    const mine = userStylesList();
    if (mine.length) {
      const g = document.createElement('optgroup');
      g.label = 'My styles';
      for (const s of mine) g.append(new Option(s.name, s.id));
      styleSelect.append(g);
    }
    const c = editor.settings.customStyle;
    if (c && c.id === editor.settings.style && !mine.some((s) => s.id === c.id)) styleSelect.append(new Option(c.name, c.id));
    styleSelect.value = editor.settings.style;
  }

  styleSelect.addEventListener('change', () => {
    const id = styleSelect.value;
    const user = userStylesList().find((s) => s.id === id);
    // A user style travels with the drawing, so the file looks the same on another device.
    editor.updateSettings({ style: id, customStyle: user ? { ...user } : undefined });
    fillSelect();
    if (dlg.open) render();
    onChange();
  });

  /** Applies an edited value: the drawing gets its own style, based on the current one. */
  function apply(patch: Partial<DrawingStyle>): void {
    const curStyle = editor.style;
    const baseName = curStyle.id === 'custom' ? curStyle.name : `Custom (${curStyle.name.replace(/^Custom \((.*)\)$/, '$1')})`;
    const next = normalizeStyle({ ...curStyle, ...patch, id: 'custom', name: baseName }, curStyle);
    editor.updateSettings({ style: 'custom', customStyle: next });
    fillSelect();
    onChange();
  }

  function render(): void {
    const s = editor.style;
    const f = (v: number) => String(Math.round(toUnit(v, unit) * 100) / 100);
    // Arrow-key steps: 0.1 pt for widths, coarser for the bond length.
    const stepOf = (k: keyof DrawingStyle) => {
      const pt = k === 'bondLength' ? 0.5 : 0.1;
      return unit === 'pt' ? String(pt) : unit === 'mm' ? (k === 'bondLength' ? '0.1' : '0.01') : String(pt);
    };
    const isUser = s.id.startsWith('user:');
    dlg.innerHTML = `
      <form method="dialog" class="style-form" novalidate>
        <header><h2>Style: ${esc(s.name)}</h2>
          <label title="Unit of the lengths below">Unit <select data-unit>${(['pt', 'mm', 'px'] as const).map((u) => `<option ${u === unit ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
        </header>
        <fieldset><legend>Bonds</legend>
          ${LENGTHS.map(([k, l, t]) => `<label title="${t}">${l} <span><input type="number" min="0" step="${stepOf(k)}" data-len="${k}" value="${f(s[k] as number)}"/> ${unit}</span></label>`).join('')}
          <label title="Distance between the two lines of a double bond, in % of the bond length">Double bond spacing <span><input type="number" min="5" max="50" step="1" data-k="bondSpacing" data-scale="100" value="${Math.round(s.bondSpacing * 100)}"/> %</span></label>
          <label>Line ends <select data-k="lineCap"><option value="round" ${s.lineCap === 'round' ? 'selected' : ''}>round</option><option value="butt" ${s.lineCap === 'butt' ? 'selected' : ''}>square</option></select></label>
        </fieldset>
        <fieldset><legend>Highlights</legend>
          ${HIGHLIGHTS.map(([k, l, tt]) => `<label title="${tt}">${l} <span><input type="number" min="0" step="${stepOf(k)}" data-len="${k}" value="${f(s[k] as number)}"/> ${unit}</span></label>`).join('')}
        </fieldset>
        <fieldset><legend>Text</legend>
          <label title="Fonts built into CSZ: drawings look the same everywhere, exported SVGs carry the letters as outlines">Font <select data-font>${FONTS.map(([n, css]) => `<option value="${esc(css)}" ${css === s.fontFamily ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
          <label>Font size <span><input type="number" min="2" max="72" step="0.5" data-k="fontSize" value="${s.fontSize}"/> pt</span></label>
          <label title="Size of sub- and superscripts (H₂, charges, isotopes) in % of the font size">Sub-/superscripts <span><input type="number" min="40" max="100" step="5" data-k="subScale" data-scale="100" value="${Math.round(s.subScale * 100)}"/> %</span></label>
        </fieldset>
        <fieldset><legend>Display</legend>
          <label title="Carbon atoms with their label (C, CH, CH₂, CH₃) or as bare vertices">Carbon labels <select data-k="carbons"><option value="none" ${s.carbons === 'none' ? 'selected' : ''}>none (skeletal)</option><option value="terminal" ${s.carbons === 'terminal' ? 'selected' : ''}>terminal CH₃</option><option value="all" ${s.carbons === 'all' ? 'selected' : ''}>all carbons</option></select></label>
          <label title="Write the hydrogens of heteroatoms (OH, NH₂); an H count set on an atom is always written"><span>H on heteroatoms</span><input type="checkbox" data-k="hetH" ${s.hetH ? 'checked' : ''}/></label>
        </fieldset>
        <fieldset><legend>Angles</legend>
          <label title="Bond angle of new chains">Chain angle <span><input type="number" min="90" max="180" step="1" data-k="chainAngle" value="${s.chainAngle}"/> °</span></label>
          <label title="Drawn bonds snap to multiples of this angle">Angle grid <select data-k="snapAngle">${[5, 10, 15, 30, 45].map((a) => `<option value="${a}" ${a === s.snapAngle ? 'selected' : ''}>${a}°</option>`).join('')}</select></label>
        </fieldset>
        <fieldset><legend>Export</legend>
          <label title="Size of exported SVG files; 100 % = the sizes above">Export scale <span><input type="number" min="10" max="1000" step="5" data-export-scale value="${editor.settings.exportScale ?? 100}"/> %</span></label>
        </fieldset>
        <div class="style-actions">
          <input type="text" data-save-name placeholder="Name for this style" value="${isUser ? esc(s.name) : ''}" maxlength="60"/>
          <button type="button" data-save>Save as style</button>
          ${isUser ? '<button type="button" data-delete>Delete style</button>' : ''}
          <button type="button" data-reset title="Back to the journal preset this style is based on">Reset</button>
          <button value="close" class="primary">Close</button>
        </div>
        <p class="style-note">Changes apply to the drawing right away and are saved with it. Saved styles stay in this browser only.</p>
      </form>`;
    const q = <T extends Element>(sel: string) => dlg.querySelector(sel) as T;
    q<HTMLSelectElement>('[data-unit]').addEventListener('change', (e) => {
      unit = (e.target as HTMLSelectElement).value as LengthUnit;
      try {
        localStorage.setItem(UNIT_KEY, unit);
      } catch {
        // ignore
      }
      render();
    });
    dlg.querySelectorAll<HTMLInputElement>('[data-len]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const v = Number(inp.value);
        if (Number.isFinite(v) && v >= 0) apply({ [inp.dataset.len!]: fromUnit(v, unit) });
      }),
    );
    dlg.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.k as keyof DrawingStyle;
        let v: unknown = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
        if (el instanceof HTMLInputElement && el.type === 'number') v = Number(el.value) / Number(el.dataset.scale ?? 1);
        if (k === 'snapAngle' || k === 'chainAngle') v = Number(v);
        apply({ [k]: v } as Partial<DrawingStyle>);
      }),
    );
    q<HTMLSelectElement>('[data-font]').addEventListener('change', (e) => {
      apply({ fontFamily: (e.target as HTMLSelectElement).value });
    });
    q<HTMLInputElement>('[data-export-scale]').addEventListener('change', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v) && v > 0) editor.updateSettings({ exportScale: Math.min(1000, Math.max(10, v)) });
    });
    q<HTMLButtonElement>('[data-save]').addEventListener('click', () => {
      const name = q<HTMLInputElement>('[data-save-name]').value.trim();
      if (!name) {
        q<HTMLInputElement>('[data-save-name]').focus();
        return;
      }
      const saved = saveUserStyle(editor.style, name);
      editor.updateSettings({ style: saved.id, customStyle: { ...saved } });
      fillSelect();
      render();
      onChange();
    });
    dlg.querySelector('[data-delete]')?.addEventListener('click', () => {
      const s = editor.style;
      deleteUserStyle(s.id);
      // The drawing keeps the look as its own style.
      editor.updateSettings({ style: 'custom', customStyle: { ...s, id: 'custom', name: `Custom (${s.name})` } });
      fillSelect();
      render();
      onChange();
    });
    q<HTMLButtonElement>('[data-reset]').addEventListener('click', () => {
      const m = /^Custom \((.*)\)$/.exec(editor.style.name);
      const preset = STYLES.find((p) => p.name === (m ? m[1] : editor.style.name)) ?? styleById('acs');
      editor.updateSettings({ style: preset.id, customStyle: undefined });
      fillSelect();
      render();
      onChange();
    });
  }

  document.getElementById('style-edit')!.addEventListener('click', () => {
    if (dlg.open) return dlg.close();
    render();
    // Not modal: the drawing stays visible and shows every change right away.
    dlg.show();
  });
  fillSelect();
  return { fillSelect };
}
