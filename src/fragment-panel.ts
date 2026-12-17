import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
import { fragmentsOf, MAX_CUTS, type Fragment, type FragmentResult } from './chem/fragments';
import { adductLabel, adductsFor, ionFormula, makeIon, monoisotopicMz, type Ion } from './chem/mass-spectrum';

/**
 * Floating window "MS fragments": the user marks bonds in the drawing as possible cleavage
 * sites; every combination of cuts gives fragments, listed once per formula with their m/z for
 * the chosen ion type. Hovering a row marks the fragment's atoms in the drawing. No intensities.
 * Computed locally; the marks are not saved with the drawing.
 */

const PREF_KEY = 'csz.fragments.v1';

interface Prefs {
  adduct: string;
  hShift: boolean;
}

function loadPrefs(): Prefs {
  const def: Prefs = { adduct: 'F+', hShift: false };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') };
  } catch {
    return def;
  }
}

function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* storage may be blocked */
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function formulaHtml(f: string): string {
  return esc(f)
    .replace(/\^(\d+)/g, '<sup>$1</sup>')
    .replace(/([A-Za-z])(\d+)/g, '$1<sub>$2</sub>')
    .replace(/(\d*[+−])$/, '<sup>$1</sup>');
}

interface Row {
  fragment: Fragment;
  ion: Ion | null;
  mz: number;
  error?: string;
}

export function initFragmentPanel(editor: Editor, host: HTMLElement): { toggle: () => void; refresh: () => void } {
  const prefs = loadPrefs();
  const el = document.createElement('div');
  el.className = 'ms-panel fragment-panel';
  el.id = 'fragment-panel';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'MS fragments');
  makeDraggable(el, { gripOnly: true, window: true });
  el.innerHTML = `
    <div class="ms-head">
      <b>MS fragments</b>
      <span class="ms-scope"></span>
      <button type="button" class="ms-close" title="Close" aria-label="Close">×</button>
    </div>
    <div class="ms-controls fr-controls">
      <button type="button" class="fr-mark" aria-pressed="false" title="Click bonds in the drawing to mark or unmark them as possible cleavage sites; click this button again (or Esc) to finish">Mark bonds</button>
      <button type="button" class="fr-clear" title="Remove all cleavage marks">Clear</button>
      <label>Ion <select class="fr-adduct" title="Ion type of neutral fragments; charged fragments are taken as drawn"></select></label>
      <label title="Also list each fragment with one hydrogen more and one less at a cleavage site (H transfer, e.g. McLafferty rearrangement)"><input type="checkbox" class="fr-hshift" /> ±H</label>
    </div>
    <div class="fr-summary note"></div>
    <div class="ms-table-wrap fr-table-wrap"><table class="ms-table fr-table"><thead><tr><th>m/z</th><th>Ion</th><th>Fragment</th><th title="Places in the structure that give this formula">Sites</th></tr></thead><tbody></tbody></table></div>
    <div class="ms-tools">
      <span class="ms-hint">Hover a row to see the fragment</span>
      <button type="button" class="fr-copy" title="Copy the fragment list as a table (tab separated)">Copy list</button>
    </div>
    <p class="ms-note note">Monoisotopic m/z, electron mass included. Fragments keep the hydrogens their atoms have in the structure. Computed locally; the marks are not saved with the drawing.</p>`;
  host.appendChild(el);

  const q = <T extends Element>(s: string) => el.querySelector(s) as T;
  const markBtn = q<HTMLButtonElement>('.fr-mark');
  const adductSel = q<HTMLSelectElement>('.fr-adduct');
  const hShiftBox = q<HTMLInputElement>('.fr-hshift');
  const tbody = q<HTMLTableSectionElement>('tbody');
  const summary = q<HTMLDivElement>('.fr-summary');
  hShiftBox.checked = prefs.hShift;
  const options = adductsFor(0, true);
  adductSel.innerHTML = options.map((a) => `<option value="${a.id}">${esc(adductLabel(a, 0))}${a.fragmentOnly ? ' (fragment ion)' : ''}</option>`).join('');
  adductSel.value = options.some((a) => a.id === prefs.adduct) ? prefs.adduct : 'F+';

  let rows: Row[] = [];
  let lastKey = '';

  function setMarking(on: boolean): void {
    editor.bondPicker = on
      ? (id) => {
          if (editor.cutMarks.has(id)) editor.cutMarks.delete(id);
          else if (editor.cutMarks.size >= MAX_CUTS) {
            summary.textContent = `At most ${MAX_CUTS} cleavage sites (${2 ** MAX_CUTS} combinations).`;
            return;
          } else editor.cutMarks.add(id);
          editor.renderView();
          refresh();
        }
      : null;
    markBtn.classList.toggle('active', on);
    markBtn.setAttribute('aria-pressed', String(on));
    markBtn.textContent = on ? 'Done marking' : 'Mark bonds';
  }

  function compute(): FragmentResult {
    for (const id of [...editor.cutMarks]) if (!editor.mol.bonds.has(id)) editor.cutMarks.delete(id);
    return fragmentsOf(editor.mol, editor.cutMarks, { hShift: hShiftBox.checked });
  }

  function refresh(): void {
    if (el.hidden) return;
    const key = `${[...editor.cutMarks].join()}|${hShiftBox.checked}|${adductSel.value}|${editor.serialize().length}|${editor.mol.atoms.size}|${editor.mol.bonds.size}`;
    if (key === lastKey) return;
    lastKey = key;
    const res = compute();
    const adduct = options.find((a) => a.id === adductSel.value)!;
    rows = res.fragments.map((f) => {
      // Charged pieces (a drawn cation, a carboxylate...) are ions as they are.
      const made = f.charge ? makeIon(f.composition, f.charge, adductsFor(f.charge).find((a) => a.id === 'M')!) : makeIon(f.composition, 0, adduct);
      return typeof made === 'string' ? { fragment: f, ion: null, mz: 0, error: made } : { fragment: f, ion: made, mz: monoisotopicMz(made) };
    });
    rows.sort((a, b) => b.mz - a.mz);
    if (!res.cuts.length) {
      summary.textContent = editor.mol.bonds.size ? 'Press “Mark bonds” and click the bonds that may break.' : 'Draw a structure first.';
    } else {
      const n = res.cuts.length;
      summary.textContent = `${n} cleavage site${n === 1 ? '' : 's'} · ${res.combinations} combinations · ${rows.filter((r) => !r.fragment.intact).length} fragment formulas`;
    }
    q<HTMLSpanElement>('.ms-scope').textContent = res.cuts.length ? '· marked structures' : '';
    tbody.innerHTML = rows
      .map((r, i) => {
        const f = r.fragment;
        const shift = f.hShift ? ` <span class="note">(${f.hShift > 0 ? '+H' : '−H'})</span>` : '';
        const what = f.intact ? '<span class="note">intact</span> ' : '';
        return `<tr data-i="${i}"><td class="mono">${r.ion ? r.mz.toFixed(4) : '–'}</td><td>${r.ion ? formulaHtml(ionFormula(r.ion.composition, r.ion.z)) : `<span class="note">${esc(r.error ?? '')}</span>`}</td><td>${what}${formulaHtml(f.formula)}${shift}</td><td>${f.places.length}</td></tr>`;
      })
      .join('');
  }

  tbody.addEventListener('pointerover', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    const r = tr ? rows[Number(tr.dataset.i)] : undefined;
    if (!r) return;
    editor.setPanelMarks({ atoms: r.fragment.places.flatMap((p) => p.atoms) });
  });
  tbody.addEventListener('pointerleave', () => editor.setPanelMarks(null));

  markBtn.addEventListener('click', () => setMarking(!editor.bondPicker));
  q<HTMLButtonElement>('.fr-clear').addEventListener('click', () => {
    editor.cutMarks.clear();
    editor.renderView();
    refresh();
  });
  adductSel.addEventListener('change', () => {
    prefs.adduct = adductSel.value;
    savePrefs(prefs);
    refresh();
  });
  hShiftBox.addEventListener('change', () => {
    prefs.hShift = hShiftBox.checked;
    savePrefs(prefs);
    refresh();
  });
  q<HTMLButtonElement>('.fr-copy').addEventListener('click', () => {
    const head = 'm/z\tIon\tFragment\tSites';
    const lines = rows.map((r) => `${r.ion ? r.mz.toFixed(4) : ''}\t${r.ion ? ionFormula(r.ion.composition, r.ion.z) : r.error}\t${r.fragment.formula}${r.fragment.hShift ? (r.fragment.hShift > 0 ? ' (+H)' : ' (−H)') : ''}${r.fragment.intact ? ' (intact)' : ''}\t${r.fragment.places.length}`);
    const btn = q<HTMLButtonElement>('.fr-copy');
    void navigator.clipboard?.writeText([head, ...lines].join('\n')).then(
      () => {
        btn.textContent = 'Copied';
        window.setTimeout(() => (btn.textContent = 'Copy list'), 1200);
      },
      () => undefined,
    );
  });
  q<HTMLButtonElement>('.ms-close').addEventListener('click', () => toggle(false));
  // Esc ends marking.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editor.bondPicker && !el.hidden) setMarking(false);
  });

  function toggle(force?: boolean): void {
    const show = force ?? el.hidden === true;
    el.hidden = !show;
    document.querySelectorAll('[data-cmd="fragments"]').forEach((b) => b.classList.toggle('active', show));
    if (show) {
      lastKey = '';
      setMarking(editor.cutMarks.size === 0);
      refresh();
    } else {
      setMarking(false);
      editor.cutMarks.clear();
      editor.setPanelMarks(null);
    }
  }

  return { toggle: () => toggle(), refresh };
}
