import { describe, expect, it } from 'vitest';
import { detectQueryKind, normalizeCas, resolveHit, searchStructures } from '../src/io/structure-search';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ASPIRIN = 'CC(=O)OC1=CC=CC=C1C(=O)O';
const pubchemHit = (extra: Record<string, unknown> = {}) => json(200, { PropertyTable: { Properties: [{ CID: 2244, SMILES: ASPIRIN, Title: 'Aspirin', ...extra }] } });

type Call = { url: string; init?: RequestInit };
function recorder(answer: (url: string, init?: RequestInit) => Response) {
  const calls: Call[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return answer(url, init);
  };
  return { calls, fetchFn };
}

describe('normalizeCas', () => {
  it('checks the format and the check digit', () => {
    expect(normalizeCas('50-78-2')).toBe('50-78-2'); // aspirin
    expect(normalizeCas(' 7732–18–5 ')).toBe('7732-18-5'); // water, en dashes
    expect(normalizeCas('0050-78-2')).toBe('50-78-2');
    expect(normalizeCas('50-78-3')).toBeNull();
    expect(normalizeCas('aspirin')).toBeNull();
  });
});

describe('detectQueryKind', () => {
  it.each([
    ['50-78-2', 'cas'],
    ['BSYNRYMUTXBXSQ-UHFFFAOYSA-N', 'inchikey'],
    ['InChI=1S/CH4/h1H4', 'inchi'],
    ['CCO', 'smiles'],
    ['c1ccccc1', 'smiles'],
    ['CC(=O)Oc1ccccc1C(=O)O', 'smiles'],
    ['[Na+].[Cl-]', 'smiles'],
    ['C/C=C/C', 'smiles'],
    ['aspirin', 'name'],
    ['Cocaine', 'name'],
    ['acetylsalicylic acid', 'name'],
    ['2-methylpropan-1-ol', 'name'],
    ['Co', 'name'],
  ])('%s → %s', (q, kind) => expect(detectQueryKind(q)).toBe(kind));
});

describe('searchStructures', () => {
  it('uses only PubChem without a token, and sends only the typed text', async () => {
    const { calls, fetchFn } = recorder(() => pubchemHit());
    const r = await searchStructures('50-78-2', { fetchFn });
    expect(r).toMatchObject({ kind: 'cas', source: 'PubChem' });
    expect(r.hits[0]).toMatchObject({ name: 'Aspirin', smiles: ASPIRIN, cid: 2244, cas: '50-78-2' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/50-78-2/property/IsomericSMILES,Title/JSON');
    expect(calls[0].init?.body).toBeUndefined();
    expect(calls[0].init?.credentials).toBe('omit');
  });

  it('picks the PubChem namespace from the query kind', async () => {
    const { calls, fetchFn } = recorder(() => pubchemHit());
    await searchStructures('acetylsalicylic acid', { fetchFn });
    await searchStructures('CC(=O)Oc1ccccc1C(=O)O', { fetchFn });
    await searchStructures('BSYNRYMUTXBXSQ-UHFFFAOYSA-N', { fetchFn });
    await searchStructures('InChI=1S/C9H8O4/c1-6(10)13-8-5-3-2-4-7(8)9(11)12/h2-5H,1H3,(H,11,12)', { fetchFn });
    expect(calls[0].url).toContain('/compound/name/acetylsalicylic%20acid/');
    expect(calls[1].url).toContain('/compound/smiles/property/IsomericSMILES,Title/JSON?smiles=CC(%3DO)Oc1ccccc1C(%3DO)O');
    expect(calls[2].url).toContain('/compound/inchikey/BSYNRYMUTXBXSQ-UHFFFAOYSA-N/');
    expect(calls[3].url).toContain('/compound/inchi/property/');
    expect(calls[3].init?.method).toBe('POST');
    expect(String(calls[3].init?.body)).toMatch(/^inchi=InChI%3D1S%2FC9H8O4/);
  });

  it('returns several hits for a choice list', async () => {
    const { fetchFn } = recorder(() =>
      json(200, { PropertyTable: { Properties: [1, 2, 3].map((i) => ({ CID: i, SMILES: 'C'.repeat(i), Title: `Hit ${i}` })) } }),
    );
    const r = await searchStructures('something', { fetchFn });
    expect(r.hits.map((h) => h.name)).toEqual(['Hit 1', 'Hit 2', 'Hit 3']);
  });

  it('asks CAS first with a token, with the token only in CAS requests', async () => {
    const { calls, fetchFn } = recorder((url) =>
      url.includes('/api/search')
        ? json(200, { count: 2, results: [{ rn: '50-78-2', name: 'Aspirin' }, { rn: '69-72-7', name: 'Salicylic <i>acid</i>' }] })
        : json(200, { rn: '50-78-2', name: 'Aspirin', smile: 'CC(=O)Oc1ccccc1C(=O)O' }),
    );
    const r = await searchStructures('aspirin', { token: 'secret', fetchFn });
    expect(r.source).toBe('CAS Common Chemistry');
    expect(r.hits.map((h) => h.name)).toEqual(['Aspirin', 'Salicylic acid']);
    expect(calls[0].url).toBe('https://commonchemistry.cas.org/api/search?q=aspirin&size=8');
    expect((calls[0].init?.headers as Record<string, string>)['X-API-KEY']).toBe('secret');
    const hit = await resolveHit(r.hits[0], { token: 'secret', fetchFn });
    expect(hit.smiles).toBe('CC(=O)Oc1ccccc1C(=O)O');
    expect(calls[1].url).toBe('https://commonchemistry.cas.org/api/detail?cas_rn=50-78-2');
  });

  it('uses the CAS detail endpoint directly for a CAS number', async () => {
    const { calls, fetchFn } = recorder(() => json(200, { rn: '50-78-2', name: 'Aspirin', smile: 'CC(=O)Oc1ccccc1C(=O)O' }));
    const r = await searchStructures('50-78-2', { token: 'secret', fetchFn });
    expect(r.hits[0].smiles).toBe('CC(=O)Oc1ccccc1C(=O)O');
    expect(calls).toHaveLength(1);
  });

  it('falls back to PubChem when CAS fails or finds nothing, without sending the token there', async () => {
    const forbidden = recorder((url) => (url.startsWith(CAS) ? json(403, {}) : pubchemHit()));
    const r = await searchStructures('aspirin', { token: 'secret', fetchFn: forbidden.fetchFn });
    expect(r.source).toBe('PubChem');
    expect(r.note).toMatch(/token/);
    expect(forbidden.calls[1].init?.headers).toBeUndefined();

    const empty = recorder((url) => (url.startsWith(CAS) ? json(200, { count: 0, results: [] }) : pubchemHit()));
    const r2 = await searchStructures('aspirin', { token: 'secret', fetchFn: empty.fetchFn });
    expect(r2.source).toBe('PubChem');
    expect(r2.note).toMatch(/Nothing found/);
  });

  it('reports no hits, and rejects a CAS number with a wrong check digit without any request', async () => {
    await expect(searchStructures('7732-18-5', { fetchFn: async () => json(404, {}) })).rejects.toThrow(/Nothing found/);
    let called = false;
    await expect(searchStructures('50-78-3', { fetchFn: async () => ((called = true), json(200, {})) })).rejects.toThrow(/check digit/);
    expect(called).toBe(false);
  });
});

const CAS = 'https://commonchemistry.cas.org';
