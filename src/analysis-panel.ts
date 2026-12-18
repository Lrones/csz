import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
import { formula } from './model/chemistry';
import {
  allowedDifference,
  analysisSentence,
  COMBUSTION,
  defaultTolerance,
  elementalAnalysis,
  formatValue,
  fromUnit,
  toUnit,
  withinTolerance,
  type AnalysisRow,
  type Tolerance,
  type Unit,
} from './chem/elemental-analysis';
import { findRelations, RELATION_TEXT, type Item } from './chem/duplicates';
import { descriptors, structureKeys, type Descriptors, type StructureKeys } from './chem/rdkit';
import { irBands, type BandHit } from './chem/ir-bands';
import { templateMolecule, userTemplates } from './io/user-templates';

/**
 * Floating window "Analysis": elemental analysis of the selected structure (or the whole
 * drawing) with measured values and tolerances, molecular properties from RDKit, and duplicates,
 * stereoisomers and tautomers among the structures of the drawing and the user's templates.
 * Everything is computed in the browser. Measured values stay in this window (they are not
 * stored); units and tolerances per element are remembered in this browser.
 */

const PREF_KEY = 'csz.analysis.v1';

interface Prefs {
  units: Record<string, Unit>;
  tolerances: Record<string, Tolerance>;
}

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<Prefs>;
    const units: Record<string, Unit> = {};
    for (const [k, v] of Object.entries(p.units ?? {})) if (v === '%' || v === 'ppm') units[k] = v;
    const tolerances: Record<string, Tolerance> = {};
    for (const [k, v] of Object.entries(p.tolerances ?? {}))
      if (v && (v.mode === 'abs' || v.mode === 'rel') && Number.isFinite(v.value) && v.value >= 0) tolerances[k] = { mode: v.mode, value: v.value };
    return { units, tolerances };
  } catch {
    return { units: {}, tolerances: {} };
  }
}

function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* storage may be blocked */
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** C9H8O4 (parts) → HTML with subscripts; isotopes as superscripts. */
function formulaHtml(parts: readonly (readonly [string, number])[], charge: number): string {
  const body = parts.map(([k, n]) => esc(k).replace(/^\^(\d+)/, '<sup>$1</sup>') + (n > 1 ? `<sub>${n}</sub>` : '')).join('');
  const q = charge ? `<sup>${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '−'}</sup>` : '';
  return body + q;
}

/** Parses a typed number ("4,48" or "4.48"); null when empty or not a number. */
function parseNumber(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

export function initAnalysisPanel(editor: Editor, host: HTMLElement): { toggle: () => void; refresh: () => void } {
  const prefs = loadPrefs();
  const el = document.createElement('div');
  el.className = 'ms-panel analysis-panel';
  el.id = 'analysis-panel';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Analysis');
  makeDraggable(el, { gripOnly: true, window: true });
  el.innerHTML = `
    <div class="ms-head">
      <b>Analysis</b>
      <span class="ms-scope"></span>
      <button type="button" class="ms-close" title="Close" aria-label="Close">×</button>
    </div>
    <section class="an-section">
      <h4>Elemental analysis <span class="an-formula" data-no-i18n></span></h4>
      <div class="an-table-wrap"><table class="ms-table an-table">
        <thead><tr>
          <th title="Element">El.</th>
          <th title="Calculated from the formula with the IUPAC standard atomic weights">Calcd</th>
          <th title="Measured value (in the unit of the row)">Found</th>
          <th title="Found − calculated">Δ</th>
          <th title="Allowed difference: absolute (in the unit of the row) or relative (% of the calculated value)">Tolerance</th>
          <th title="Unit of this element: mass percent or ppm (mg/kg)">Unit</th>
          <th title="State this element in the text below">Text</th>
        </tr></thead>
        <tbody></tbody>
      </table></div>
      <div class="an-sentence-row">
        <p class="an-sentence" data-no-i18n></p>
        <button type="button" class="an-copy" title="Copy the analysis as a sentence in journal style">Copy</button>
      </div>
    </section>
    <section class="an-section">
      <h4>Properties <span class="note">(RDKit)</span></h4>
      <dl class="an-props"></dl>
    </section>
    <section class="an-section">
      <h4>IR bands <span class="note">(typical ranges of the groups found; no calculation)</span></h4>
      <div class="ms-table-wrap an-ir-wrap"><table class="ms-table an-ir"><thead><tr><th>Group</th><th>ν̃ / cm⁻¹</th><th title="s strong, m medium, w weak, var variable">Int.</th></tr></thead><tbody></tbody></table></div>
    </section>
    <section class="an-section">
      <h4>Duplicates and tautomers <span class="note">(whole drawing and your templates)</span></h4>
      <ul class="an-dups"></ul>
    </section>
    <p class="ms-note note an-note"></p>`;
  host.appendChild(el);

  const q = <T extends Element>(s: string) => el.querySelector(s) as T;
  const tbody = q<HTMLTableSectionElement>('.an-table tbody');
  const sentenceEl = q<HTMLParagraphElement>('.an-sentence');
  const propsEl = q<HTMLDListElement>('.an-props');
  const dupsEl = q<HTMLUListElement>('.an-dups');
  const irBody = q<HTMLTableSectionElement>('.an-ir tbody');
  let irHits: BandHit[] = [];
  let irSeq = 0;

  async function fillIr(target: ReturnType<Editor['massSpectrumTarget']>): Promise<void> {
    const seq = ++irSeq;
    let hits: BandHit[] | null = null;
    try {
      hits = target ? await irBands(target.mol) : [];
    } catch {
      hits = null;
    }
    if (seq !== irSeq) return;
    irHits = hits ?? [];
    irBody.innerHTML = !hits
      ? '<tr><td colspan="3" class="note">Not available for structures with η bonds or placeholders.</td></tr>'
      : !hits.length
        ? '<tr><td colspan="3" class="note">No functional groups from the table.</td></tr>'
        : hits.map((h, i) => `<tr data-i="${i}"${h.band.note ? ` title="${esc(h.band.note)}"` : ''}><td>${esc(h.band.name)}${h.band.note ? ' <span class="note">*</span>' : ''}</td><td class="mono">${h.band.range}</td><td>${h.band.strength}</td></tr>`).join('');
  }
  irBody.addEventListener('pointerover', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    const h = tr?.dataset.i !== undefined ? irHits[Number(tr.dataset.i)] : undefined;
    editor.setPanelMarks(h ? { atoms: h.matches.flat() } : null);
  });
  irBody.addEventListener('pointerleave', () => editor.setPanelMarks(null));
  const noteEl = q<HTMLParagraphElement>('.an-note');

  /** Measured values (mass fractions) by formula and element, for this session only. */
  const found = new Map<string, Map<string, number>>();
  /** Elements stated in the sentence, by formula (default: C, H, N, S and every measured one). */
  const reportedByFormula = new Map<string, Set<string>>();

  let parts: [string, number][] = [];
  let charge = 0;
  let rows: AnalysisRow[] = [];
  let formulaKey = '';

  const unitOf = (s: string): Unit => prefs.units[s] ?? '%';
  const tolOf = (s: string): Tolerance => prefs.tolerances[s] ?? defaultTolerance(s);
  const foundHere = () => found.get(formulaKey) ?? new Map<string, number>();
  const reported = (): Set<string> => {
    let r = reportedByFormula.get(formulaKey);
    if (!r) {
      r = new Set(rows.filter((x) => COMBUSTION.has(x.symbol)).map((x) => x.symbol));
      reportedByFormula.set(formulaKey, r);
    }
    return r;
  };

  /** Tolerance as shown: absolute in the unit of the row, relative in % of the calculated value. */
  const tolShown = (s: string): string => {
    const t = tolOf(s);
    if (t.mode === 'rel') return String(t.value);
    const v = toUnit(t.value, unitOf(s));
    return unitOf(s) === '%' ? v.toFixed(2) : String(Math.round(v * 1000) / 1000);
  };

  /** Δ and the ✓/✗ mark of a row. */
  function deltaHtml(r: AnalysisRow): string {
    const unit = unitOf(r.symbol);
    const f = foundHere().get(r.symbol);
    const tol = tolOf(r.symbol);
    const ok = withinTolerance(r.fraction, f ?? null, tol);
    if (f === undefined || ok === null) return '';
    const delta = (f - r.fraction >= 0 ? '+' : '−') + formatValue(Math.abs(f - r.fraction), unit);
    const mark = ok
      ? '<span class="an-ok" title="Within the tolerance">✓</span>'
      : `<span class="an-bad" title="Outside the tolerance (±${formatValue(allowedDifference(r.fraction, tol), unit)} ${unit})">✗</span>`;
    return `${delta} ${mark}`;
  }

  function rowHtml(r: AnalysisRow): string {
    const s = r.symbol;
    const unit = unitOf(s);
    const f = foundHere().get(s);
    const tol = tolOf(s);
    const foundText = f === undefined ? '' : formatValue(f, unit);
    return `<tr data-el="${esc(s)}">
      <td><b>${esc(s)}</b><span class="note">${r.count > 1 ? ` ×${r.count}` : ''}</span></td>
      <td class="mono">${formatValue(r.fraction, unit)}</td>
      <td><input class="an-found" type="text" inputmode="decimal" size="7" value="${foundText}" aria-label="Found ${esc(s)}" placeholder="–" /></td>
      <td class="mono an-delta">${deltaHtml(r)}</td>
      <td class="an-tol"><span>±</span><input class="an-tol-value" type="text" inputmode="decimal" size="4" value="${tolShown(s)}" aria-label="Tolerance ${esc(s)}" /><select class="an-tol-mode" aria-label="Tolerance kind ${esc(s)}">
        <option value="abs"${tol.mode === 'abs' ? ' selected' : ''}>${unit === '%' ? 'abs. %' : 'ppm'}</option>
        <option value="rel"${tol.mode === 'rel' ? ' selected' : ''}>rel. %</option></select></td>
      <td><select class="an-unit" aria-label="Unit ${esc(s)}"><option${unit === '%' ? ' selected' : ''}>%</option><option${unit === 'ppm' ? ' selected' : ''}>ppm</option></select></td>
      <td><input class="an-report" type="checkbox"${reported().has(s) ? ' checked' : ''} aria-label="State ${esc(s)} in the text" /></td>
    </tr>`;
  }

  function fillTable(): void {
    tbody.innerHTML = rows.map(rowHtml).join('');
    updateSentence();
  }

  /**
   * After an edit: the whole row when `full` (unit or tolerance kind changed), otherwise only Δ,
   * the mark and the report box, so the field being typed in is left alone.
   */
  function updateRow(symbol: string, full = false): void {
    const tr = tbody.querySelector<HTMLTableRowElement>(`tr[data-el="${CSS.escape(symbol)}"]`);
    const r = rows.find((x) => x.symbol === symbol);
    if (!tr || !r) return;
    if (full) tr.outerHTML = rowHtml(r);
    else {
      tr.querySelector('.an-delta')!.innerHTML = deltaHtml(r);
      tr.querySelector<HTMLInputElement>('.an-report')!.checked = reported().has(symbol);
    }
    updateSentence();
  }

  function updateSentence(): void {
    const units = new Map(rows.map((r) => [r.symbol, unitOf(r.symbol)] as const));
    sentenceEl.textContent = rows.length ? analysisSentence(parts, rows, reported(), foundHere(), units, charge) : '';
  }

  // Edits in the table (delegated: rows are redrawn).
  tbody.addEventListener('input', (e) => {
    const t = e.target as HTMLElement;
    const symbol = t.closest('tr')?.dataset.el;
    if (!symbol) return;
    if (t.classList.contains('an-found')) {
      const v = parseNumber((t as HTMLInputElement).value);
      const map = found.get(formulaKey) ?? new Map<string, number>();
      found.set(formulaKey, map);
      if (v === null) map.delete(symbol);
      else {
        map.set(symbol, fromUnit(v, unitOf(symbol)));
        reported().add(symbol);
      }
      updateRow(symbol);
    } else if (t.classList.contains('an-tol-value')) {
      const v = parseNumber((t as HTMLInputElement).value);
      if (v === null || v < 0) return;
      const tol = tolOf(symbol);
      prefs.tolerances[symbol] = { mode: tol.mode, value: tol.mode === 'abs' ? fromUnit(v, unitOf(symbol)) : v };
      savePrefs(prefs);
      updateRow(symbol);
    }
  });
  tbody.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    const symbol = t.closest('tr')?.dataset.el;
    if (!symbol) return;
    // Leaving a value field shows it as reported (two decimals, or ppm digits).
    if (t.classList.contains('an-found') || t.classList.contains('an-tol-value')) updateRow(symbol, true);
    else if (t.classList.contains('an-unit')) {
      prefs.units[symbol] = (t as HTMLSelectElement).value as Unit;
      savePrefs(prefs);
      updateRow(symbol, true);
    } else if (t.classList.contains('an-tol-mode')) {
      const mode = (t as HTMLSelectElement).value as Tolerance['mode'];
      prefs.tolerances[symbol] = mode === tolOf(symbol).mode ? tolOf(symbol) : mode === 'rel' ? { mode, value: 2 } : { mode, value: COMBUSTION.has(symbol) ? 0.004 : 0.0001 };
      savePrefs(prefs);
      updateRow(symbol, true);
    } else if (t.classList.contains('an-report')) {
      if ((t as HTMLInputElement).checked) reported().add(symbol);
      else reported().delete(symbol);
      updateSentence();
    }
  });

  q<HTMLButtonElement>('.an-copy').addEventListener('click', () => {
    const text = sentenceEl.textContent ?? '';
    if (!text) return;
    const btn = q<HTMLButtonElement>('.an-copy');
    void navigator.clipboard?.writeText(text).then(
      () => {
        btn.textContent = 'Copied';
        window.setTimeout(() => (btn.textContent = 'Copy'), 1200);
      },
      () => undefined,
    );
  });

  // ---------------------------------------------------------------- properties (RDKit)

  let propSeq = 0;
  async function fillProperties(target: ReturnType<Editor['massSpectrumTarget']>): Promise<void> {
    const seq = ++propSeq;
    if (!target) {
      propsEl.innerHTML = '';
      return;
    }
    let d: Descriptors | null = null;
    try {
      d = await descriptors(target.mol);
    } catch {
      d = null;
    }
    if (seq !== propSeq) return;
    if (!d) {
      propsEl.innerHTML = '<dt class="note">–</dt><dd class="note">Not available for structures with η bonds or placeholders.</dd>';
      return;
    }
    const f = formula(target.mol);
    const violations = [f.mw > 500, d.logP > 5, d.lipinskiHbd > 5, d.lipinskiHba > 10].filter(Boolean).length;
    const item = (dt: string, dd: string, title = '') => `<dt${title ? ` title="${esc(title)}"` : ''}>${dt}</dt><dd class="mono copyable" title="Click to copy">${dd}</dd>`;
    propsEl.innerHTML = [
      item('logP', d.logP.toFixed(2), 'Octanol/water partition coefficient, Crippen method (Wildman & Crippen 1999)'),
      item('TPSA', `${d.tpsa.toFixed(1)} Å²`, 'Topological polar surface area (Ertl 2000), N and O only'),
      item('Molar refractivity', d.mr.toFixed(2), 'Crippen molar refractivity'),
      item('H-bond donors', `${d.hbd} (Lipinski ${d.lipinskiHbd})`, 'Donors: RDKit definition; Lipinski: number of NH and OH'),
      item('H-bond acceptors', `${d.hba} (Lipinski ${d.lipinskiHba})`, 'Acceptors: RDKit definition; Lipinski: number of N and O'),
      item('Rotatable bonds', String(d.rotatable)),
      item('Heavy atoms', String(d.heavyAtoms)),
      item('Fraction sp³ C', d.fsp3.toFixed(2)),
      item('Rings', `${d.rings} (${d.aromaticRings} aromatic)`),
      item('Stereocentres', `${d.stereocentres}${d.unspecifiedStereocentres ? ` (${d.unspecifiedStereocentres} unspecified)` : ''}`),
      item('Rule of five', violations ? `${violations} violation${violations > 1 ? 's' : ''}` : 'fulfilled', 'Lipinski: M ≤ 500, logP ≤ 5, ≤ 5 donors, ≤ 10 acceptors'),
    ].join('');
  }

  propsEl.addEventListener('click', (e) => {
    const dd = (e.target as HTMLElement).closest('dd');
    if (dd?.textContent) void navigator.clipboard?.writeText(dd.textContent);
  });

  // ---------------------------------------------------------------- duplicates and tautomers

  let dupSeq = 0;
  let dupKey = '';
  /** Keys of templates, computed once per template text. */
  const templateKeys = new Map<string, { keys: StructureKeys; formula: string } | null>();

  async function fillDuplicates(): Promise<void> {
    const pieces = editor.structurePieces();
    const templates = userTemplates().slice(0, 300);
    const key = pieces.map((p) => formula(p.mol).formula + ':' + p.atoms.join(',')).join('|') + '#' + templates.map((t) => t.name).join('|') + '#' + editor.serialize().length;
    if (key === dupKey) return;
    dupKey = key;
    const seq = ++dupSeq;
    if (pieces.length + templates.length < 2) {
      dupsEl.innerHTML = '<li class="note">Nothing to compare: draw two or more structures.</li>';
      return;
    }
    dupsEl.innerHTML = '<li class="note">Comparing…</li>';
    const items: (Item & { label: string; atoms?: number[]; bonds?: number[] })[] = [];
    let skipped = 0;
    for (const [i, p] of pieces.entries()) {
      const keys = await structureKeys(p.mol).catch(() => null);
      if (seq !== dupSeq) return;
      if (!keys) {
        skipped++;
        continue;
      }
      items.push({ keys, formula: formula(p.mol).formula, label: `Structure ${i + 1} (${formula(p.mol).formula})`, atoms: p.atoms, bonds: p.bonds });
    }
    for (const t of templates) {
      if (!templateKeys.has(t.csz)) {
        try {
          const m = templateMolecule(t);
          const keys = await structureKeys(m);
          templateKeys.set(t.csz, keys ? { keys, formula: formula(m).formula } : null);
        } catch {
          templateKeys.set(t.csz, null);
        }
        if (seq !== dupSeq) return;
      }
      const k = templateKeys.get(t.csz);
      if (k) items.push({ keys: k.keys, formula: k.formula, label: `Template “${t.name}”` });
    }
    // Only groups with at least one structure of the drawing (templates among themselves do not count).
    const groups = findRelations(items).filter((g) => g.members.some((i) => items[i].atoms));
    const html = groups.map((g, gi) => {
      const names = g.members.map((i) => esc(items[i].label)).join(', ');
      return `<li data-group="${gi}"><b>${RELATION_TEXT[g.relation]}:</b> ${names}</li>`;
    });
    if (!html.length) html.push(`<li class="note">No duplicates, stereoisomers or tautomers among ${pieces.length} structure${pieces.length === 1 ? '' : 's'}${templates.length ? ` and ${templates.length} template${templates.length === 1 ? '' : 's'}` : ''}.</li>`);
    if (skipped) html.push(`<li class="note">${skipped} structure${skipped === 1 ? '' : 's'} with η bonds or placeholders not compared.</li>`);
    dupsEl.innerHTML = html.join('');
    dupsEl.querySelectorAll<HTMLLIElement>('li[data-group]').forEach((li) => {
      const g = groups[Number(li.dataset.group)];
      const atoms = g.members.flatMap((i) => items[i].atoms ?? []);
      const bonds = g.members.flatMap((i) => items[i].bonds ?? []);
      li.addEventListener('pointerenter', () => editor.setPanelMarks({ atoms, bonds }));
      li.addEventListener('pointerleave', () => editor.setPanelMarks(null));
    });
  }

  // ---------------------------------------------------------------- refresh

  let timer: number | undefined;
  function refresh(): void {
    if (el.hidden) return;
    const target = editor.massSpectrumTarget();
    const scope = q<HTMLSpanElement>('.ms-scope');
    if (!target) {
      parts = [];
      rows = [];
      formulaKey = '';
      scope.textContent = '';
      q<HTMLSpanElement>('.an-formula').innerHTML = '';
      tbody.innerHTML = '';
      sentenceEl.textContent = '';
      propsEl.innerHTML = '';
      irBody.innerHTML = '';
      dupsEl.innerHTML = '<li class="note">Draw or select a structure.</li>';
      noteEl.textContent = '';
      return;
    }
    const f = formula(target.mol);
    scope.textContent = `· ${{ fragment: 'selected fragment', selection: 'selection', drawing: 'whole drawing' }[target.scope]}`;
    const key = `${f.formula}`;
    if (key !== formulaKey) {
      formulaKey = key;
      parts = f.parts;
      charge = f.charge;
      rows = elementalAnalysis(f.parts).rows;
      q<HTMLSpanElement>('.an-formula').innerHTML = `· ${formulaHtml(f.parts, f.charge)}`;
      fillTable();
    }
    const notes: string[] = [];
    if (target.structures > 1) notes.push(`${target.structures} separate structures are analysed as one sample (salt, solvate, mixture): select one to analyse it alone.`);
    if (target.scope === 'fragment') notes.push('Fragment as selected: its atoms keep the hydrogens they have in the whole structure.');
    notes.push('Standard atomic weights: IUPAC CIAAW 2021 (2024 revisions). Labelled isotopes count with their own mass. Computed locally; measured values are not stored.');
    noteEl.textContent = notes.join(' ');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      void fillProperties(target);
      void fillIr(target);
      void fillDuplicates();
    }, 300);
  }

  q<HTMLButtonElement>('.ms-close').addEventListener('click', () => toggle(false));

  function toggle(force?: boolean): void {
    const show = force ?? el.hidden === true;
    el.hidden = !show;
    document.querySelectorAll('[data-cmd="analysis"]').forEach((b) => b.classList.toggle('active', show));
    if (show) {
      formulaKey = '';
      dupKey = '';
      refresh();
    } else editor.setPanelMarks(null);
  }

  return { toggle: () => toggle(), refresh };
}
