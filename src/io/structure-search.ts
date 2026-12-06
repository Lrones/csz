/**
 * Online structure search by name, CAS Registry Number, SMILES, InChI or InChIKey.
 *
 * This is the only feature that talks to the network, and only when the user clicks
 * "Search": the request carries exactly the text the user typed (never the drawing).
 * Sources: PubChem PUG REST (no key), or CAS Common Chemistry when the user has entered
 * an API token (then PubChem is the fallback). The token stays in this browser.
 */

export const PUBCHEM_ORIGIN = 'https://pubchem.ncbi.nlm.nih.gov';
export const CAS_ORIGIN = 'https://commonchemistry.cas.org';
const PUG = `${PUBCHEM_ORIGIN}/rest/pug/compound`;
const PROPS = 'IsomericSMILES,Title';
/** At most this many hits are offered in the choice list. */
export const MAX_HITS = 8;

export type SearchSource = 'CAS Common Chemistry' | 'PubChem';
export type QueryKind = 'cas' | 'inchikey' | 'inchi' | 'smiles' | 'name';

export interface SearchHit {
  source: SearchSource;
  name?: string;
  cas?: string;
  cid?: number;
  /** Known right away (PubChem); CAS hits get it from resolveHit. */
  smiles?: string;
}

export interface SearchResult {
  kind: QueryKind;
  query: string;
  source: SearchSource;
  hits: SearchHit[];
  /** Set when the primary source failed or found nothing and the fallback answered. */
  note?: string;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
export interface SearchOptions {
  token?: string;
  fetchFn?: FetchFn;
}

export class SearchError extends Error {}

const REQUEST: RequestInit = { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };

/** Normalises a CAS number (trims, accepts en dashes) and checks its format and check digit. */
export function normalizeCas(input: string): string | null {
  const s = input.trim().replace(/[‐-―−]/g, '-');
  const m = /^(\d{2,7})-(\d{2})-(\d)$/.exec(s);
  if (!m) return null;
  const digits = (m[1] + m[2]).split('').reverse();
  const sum = digits.reduce((acc, d, i) => acc + Number(d) * (i + 1), 0);
  if (sum % 10 !== Number(m[3])) return null;
  return `${Number(m[1])}-${m[2]}-${m[3]}`;
}

/** Organic-subset atoms as written outside brackets in SMILES. */
const ORGANIC = /^(?:Cl|Br|[BCNOPSFI]|[bcnops]|\d|%\d\d)+$/;

/** Guesses what the user typed. */
export function detectQueryKind(input: string): QueryKind {
  const s = input.trim();
  if (/^\d+[‐-―−-]\d\d[‐-―−-]\d$/.test(s)) return 'cas';
  if (/^(InChIKey=)?[A-Z]{14}-[A-Z]{10}-[A-Z]$/.test(s)) return 'inchikey';
  if (/^InChI=/.test(s)) return 'inchi';
  if (!/\s/.test(s) && /^[A-Za-z0-9@+\-[\]()\\/=#$%.*:~]+$/.test(s)) {
    // Brackets, bonds, ring closures and stereo marks only occur in SMILES; plain words do too
    // when they are spelled from organic-subset atoms only (CCO, c1ccccc1).
    const plain = s.replace(/[()+\-.]/g, '');
    // Aromatic (lowercase) atoms only make sense in rings, so they need a ring-closure digit ("Co" is cobalt).
    const organic = ORGANIC.test(plain) && (!/[bcnops]/.test(plain) || /\d/.test(plain));
    if (/[[\]=#@\\/]/.test(s) || /[A-Za-z]\d/.test(s) || organic) return 'smiles';
  }
  return 'name';
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, '');
}

function message(err: unknown): string {
  if (err instanceof SearchError) return err.message;
  return 'network error (offline, or the request was blocked)';
}

// ---------------------------------------------------------------- PubChem

async function pubchem(kind: QueryKind, q: string, fetchFn: FetchFn): Promise<SearchHit[]> {
  let res: Response;
  if (kind === 'inchi') {
    // InChI contains '/' and must go in a form body.
    res = await fetchFn(`${PUG}/inchi/property/${PROPS}/JSON`, {
      ...REQUEST,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `inchi=${encodeURIComponent(q)}`,
    });
  } else if (kind === 'smiles') {
    res = await fetchFn(`${PUG}/smiles/property/${PROPS}/JSON?smiles=${encodeURIComponent(q)}`, REQUEST);
  } else if (kind === 'inchikey') {
    res = await fetchFn(`${PUG}/inchikey/${encodeURIComponent(q.replace(/^InChIKey=/, ''))}/property/${PROPS}/JSON`, REQUEST);
  } else {
    // CAS numbers are PubChem synonyms, so they go through the name search.
    res = await fetchFn(`${PUG}/name/${encodeURIComponent(q)}/property/${PROPS}/JSON`, REQUEST);
  }
  if (res.status === 404) return [];
  if (res.status === 400) throw new SearchError(`PubChem could not read this ${kindLabel(kind)}.`);
  if (!res.ok) throw new SearchError(`PubChem answered ${res.status}.`);
  const data = (await res.json()) as { PropertyTable?: { Properties?: Record<string, unknown>[] } };
  const hits: SearchHit[] = [];
  for (const p of data.PropertyTable?.Properties ?? []) {
    // PubChem renamed IsomericSMILES to SMILES in 2025; accept both.
    const smiles = (p.SMILES ?? p.IsomericSMILES) as string | undefined;
    if (!smiles || (p.CID && hits.some((h) => h.cid === p.CID))) continue;
    hits.push({ source: 'PubChem', smiles, name: (p.Title as string) || undefined, cid: p.CID as number | undefined, cas: kind === 'cas' ? q : undefined });
    if (hits.length >= MAX_HITS) break;
  }
  return hits;
}

// ---------------------------------------------------------------- CAS Common Chemistry

function casHeaders(token: string): RequestInit {
  return { ...REQUEST, headers: { 'X-API-KEY': token, Accept: 'application/json' } };
}

function casStatus(res: Response): void {
  if (res.status === 401 || res.status === 403) throw new SearchError('CAS rejected the API token.');
  if (!res.ok && res.status !== 404) throw new SearchError(`CAS answered ${res.status}.`);
}

async function casDetail(rn: string, token: string, fetchFn: FetchFn): Promise<SearchHit | null> {
  const res = await fetchFn(`${CAS_ORIGIN}/api/detail?cas_rn=${encodeURIComponent(rn)}`, casHeaders(token));
  casStatus(res);
  if (res.status === 404) return null;
  const d = (await res.json()) as { rn?: string; name?: string; smile?: string; canonicalSmile?: string };
  return { source: 'CAS Common Chemistry', cas: d.rn ?? rn, name: d.name ? stripTags(d.name) : undefined, smiles: d.smile || d.canonicalSmile || undefined };
}

async function casSearch(kind: QueryKind, q: string, token: string, fetchFn: FetchFn): Promise<SearchHit[]> {
  if (kind === 'cas') {
    const hit = await casDetail(q, token, fetchFn);
    return hit ? [hit] : [];
  }
  const ask = async (term: string) => {
    const res = await fetchFn(`${CAS_ORIGIN}/api/search?q=${encodeURIComponent(term)}&size=${MAX_HITS}`, casHeaders(token));
    casStatus(res);
    if (res.status === 404) return [];
    const d = (await res.json()) as { results?: { rn: string; name?: string }[] };
    return (d.results ?? []).slice(0, MAX_HITS).map((r): SearchHit => ({ source: 'CAS Common Chemistry', cas: r.rn, name: r.name ? stripTags(r.name) : undefined }));
  };
  let hits = await ask(q);
  if (!hits.length && kind === 'inchikey' && !q.startsWith('InChIKey=')) hits = await ask(`InChIKey=${q}`);
  return hits;
}

// ---------------------------------------------------------------- public API

function kindLabel(kind: QueryKind): string {
  return { cas: 'CAS number', inchikey: 'InChIKey', inchi: 'InChI', smiles: 'SMILES', name: 'name' }[kind];
}

/**
 * Searches for structures. With a token, CAS is asked first and PubChem is the fallback
 * (also when CAS finds nothing); without one, only PubChem is asked.
 */
export async function searchStructures(input: string, opts: SearchOptions = {}): Promise<SearchResult> {
  const raw = input.trim();
  if (!raw) throw new SearchError('Enter a name, CAS number, SMILES, InChI or InChIKey.');
  const kind = detectQueryKind(raw);
  let query = raw;
  if (kind === 'cas') {
    const cas = normalizeCas(raw);
    if (!cas) throw new SearchError('Not a valid CAS number (the check digit does not match).');
    query = cas;
  }
  const fetchFn = opts.fetchFn ?? ((u, i) => fetch(u, i));
  const token = opts.token?.trim();
  const none = `Nothing found for this ${kindLabel(kind)}.`;
  if (!token) {
    let hits: SearchHit[];
    try {
      hits = await pubchem(kind, query, fetchFn);
    } catch (err) {
      throw new SearchError(`PubChem: ${message(err)}`);
    }
    if (!hits.length) throw new SearchError(`PubChem: ${none}`);
    return { kind, query, source: 'PubChem', hits };
  }
  let first: string;
  try {
    const hits = await casSearch(kind, query, token, fetchFn);
    if (hits.length) return { kind, query, source: 'CAS Common Chemistry', hits };
    first = none;
  } catch (err) {
    first = message(err);
  }
  let hits: SearchHit[];
  try {
    hits = await pubchem(kind, query, fetchFn);
  } catch (err) {
    throw new SearchError(`CAS: ${first} PubChem: ${message(err)}`);
  }
  if (!hits.length) throw new SearchError(`CAS: ${first} PubChem: ${none}`);
  return { kind, query, source: 'PubChem', hits, note: `CAS: ${first}` };
}

/** Fills in the SMILES of a hit (CAS search hits need a detail request for it). */
export async function resolveHit(hit: SearchHit, opts: SearchOptions = {}): Promise<SearchHit> {
  if (hit.smiles) return hit;
  const token = opts.token?.trim();
  if (hit.source !== 'CAS Common Chemistry' || !hit.cas || !token) throw new SearchError('This hit has no structure.');
  const fetchFn = opts.fetchFn ?? ((u, i) => fetch(u, i));
  let d: SearchHit | null;
  try {
    d = await casDetail(hit.cas, token, fetchFn);
  } catch (err) {
    throw new SearchError(`CAS: ${message(err)}`);
  }
  if (!d?.smiles) throw new SearchError(`CAS Common Chemistry has no structure for ${hit.cas}.`);
  return { ...hit, ...d, name: hit.name ?? d.name };
}

/** One line for the choice list. */
export function hitLabel(hit: SearchHit): string {
  const id = hit.cas ? `CAS ${hit.cas}` : hit.cid ? `CID ${hit.cid}` : '';
  return [hit.name ?? hit.smiles ?? '?', id].filter(Boolean).join(' · ');
}
