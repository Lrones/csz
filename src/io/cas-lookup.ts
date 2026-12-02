/**
 * Structure lookup by CAS Registry Number.
 *
 * This is the only feature that talks to the network, and only when the user clicks
 * "Look up": the request carries the CAS number and nothing else (never the drawing).
 * Sources: PubChem PUG REST (no key), or CAS Common Chemistry when the user has entered
 * an API token (then PubChem is the fallback). The token stays in this browser.
 */

export const PUBCHEM_ORIGIN = 'https://pubchem.ncbi.nlm.nih.gov';
export const CAS_ORIGIN = 'https://commonchemistry.cas.org';

export type CasSource = 'CAS Common Chemistry' | 'PubChem';

export interface CasResult {
  cas: string;
  smiles: string;
  name?: string;
  source: CasSource;
  /** Set when the primary source failed and the fallback answered. */
  note?: string;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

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

const REQUEST: RequestInit = { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };

export class CasLookupError extends Error {}

async function fromPubChem(cas: string, fetchFn: FetchFn): Promise<CasResult> {
  const url = `${PUBCHEM_ORIGIN}/rest/pug/compound/name/${encodeURIComponent(cas)}/property/IsomericSMILES,Title/JSON`;
  const res = await fetchFn(url, REQUEST);
  if (res.status === 404) throw new CasLookupError(`PubChem has no structure for CAS ${cas}.`);
  if (!res.ok) throw new CasLookupError(`PubChem answered ${res.status}.`);
  const data = (await res.json()) as { PropertyTable?: { Properties?: Record<string, unknown>[] } };
  const p = data.PropertyTable?.Properties?.[0];
  // PubChem renamed IsomericSMILES to SMILES in 2025; accept both.
  const smiles = (p?.SMILES ?? p?.IsomericSMILES) as string | undefined;
  if (!smiles) throw new CasLookupError(`PubChem has no structure for CAS ${cas}.`);
  return { cas, smiles, name: (p?.Title as string) || undefined, source: 'PubChem' };
}

async function fromCas(cas: string, token: string, fetchFn: FetchFn): Promise<CasResult> {
  const url = `${CAS_ORIGIN}/api/detail?cas_rn=${encodeURIComponent(cas)}`;
  const res = await fetchFn(url, { ...REQUEST, headers: { 'X-API-KEY': token, Accept: 'application/json' } });
  if (res.status === 401 || res.status === 403) throw new CasLookupError('CAS rejected the API token.');
  if (res.status === 404) throw new CasLookupError(`CAS Common Chemistry has no entry for ${cas}.`);
  if (!res.ok) throw new CasLookupError(`CAS answered ${res.status}.`);
  const d = (await res.json()) as { name?: string; smile?: string; canonicalSmile?: string };
  const smiles = d.smile || d.canonicalSmile;
  if (!smiles) throw new CasLookupError(`CAS Common Chemistry has no structure for ${cas}.`);
  return { cas, smiles, name: d.name ? stripTags(d.name) : undefined, source: 'CAS Common Chemistry' };
}

/** CAS names may carry HTML markup such as <sub>. */
function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, '');
}

function message(err: unknown): string {
  if (err instanceof CasLookupError) return err.message;
  return 'network error (offline, or the request was blocked)';
}

/**
 * Looks up a structure. With a token, CAS is asked first and PubChem is the fallback;
 * without one, only PubChem is asked.
 */
export async function lookupCas(input: string, opts: { token?: string; fetchFn?: FetchFn } = {}): Promise<CasResult> {
  const cas = normalizeCas(input);
  if (!cas) throw new CasLookupError('Not a valid CAS number (format 1234-56-7, check digit is verified).');
  const fetchFn = opts.fetchFn ?? ((u, i) => fetch(u, i));
  const token = opts.token?.trim();
  if (!token) {
    try {
      return await fromPubChem(cas, fetchFn);
    } catch (err) {
      throw new CasLookupError(message(err));
    }
  }
  let first: string;
  try {
    return await fromCas(cas, token, fetchFn);
  } catch (err) {
    first = message(err);
  }
  try {
    return { ...(await fromPubChem(cas, fetchFn)), note: `CAS: ${first}` };
  } catch (err) {
    throw new CasLookupError(`CAS: ${first} PubChem: ${message(err)}`);
  }
}
