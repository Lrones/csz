import { describe, expect, it } from 'vitest';
import { lookupCas, normalizeCas } from '../src/io/cas-lookup';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('normalizeCas', () => {
  it('checks the format and the check digit', () => {
    expect(normalizeCas('50-78-2')).toBe('50-78-2'); // aspirin
    expect(normalizeCas(' 7732–18–5 ')).toBe('7732-18-5'); // water, en dashes
    expect(normalizeCas('0050-78-2')).toBe('50-78-2');
    expect(normalizeCas('50-78-3')).toBeNull();
    expect(normalizeCas('aspirin')).toBeNull();
  });
});

describe('lookupCas', () => {
  it('uses only PubChem without a token, and sends nothing but the number', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const r = await lookupCas('50-78-2', {
      fetchFn: async (url, init) => {
        calls.push({ url, init });
        return json(200, { PropertyTable: { Properties: [{ CID: 2244, SMILES: 'CC(=O)OC1=CC=CC=C1C(=O)O', Title: 'Aspirin' }] } });
      },
    });
    expect(r).toMatchObject({ source: 'PubChem', name: 'Aspirin', smiles: 'CC(=O)OC1=CC=CC=C1C(=O)O' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/50-78-2/property/IsomericSMILES,Title/JSON');
    expect(calls[0].init?.body).toBeUndefined();
    expect(calls[0].init?.credentials).toBe('omit');
  });

  it('asks CAS first with a token, with the token only in the CAS request', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const r = await lookupCas('50-78-2', {
      token: 'secret',
      fetchFn: async (url, init) => {
        calls.push({ url, init });
        return json(200, { rn: '50-78-2', name: 'Aspirin', smile: 'CC(=O)Oc1ccccc1C(=O)O' });
      },
    });
    expect(r).toMatchObject({ source: 'CAS Common Chemistry', smiles: 'CC(=O)Oc1ccccc1C(=O)O' });
    expect(calls[0].url).toBe('https://commonchemistry.cas.org/api/detail?cas_rn=50-78-2');
    expect((calls[0].init?.headers as Record<string, string>)['X-API-KEY']).toBe('secret');
  });

  it('falls back to PubChem when CAS fails, without sending the token there', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const r = await lookupCas('50-78-2', {
      token: 'secret',
      fetchFn: async (url, init) => {
        calls.push({ url, init });
        if (url.startsWith('https://commonchemistry')) return json(403, {});
        return json(200, { PropertyTable: { Properties: [{ IsomericSMILES: 'CC(=O)OC1=CC=CC=C1C(=O)O', Title: 'Aspirin' }] } });
      },
    });
    expect(r.source).toBe('PubChem');
    expect(r.note).toMatch(/token/);
    expect(calls[1].init?.headers).toBeUndefined();
  });

  it('reports a missing structure and rejects invalid numbers without any request', async () => {
    await expect(lookupCas('7732-18-5', { fetchFn: async () => json(404, {}) })).rejects.toThrow(/no structure/);
    let called = false;
    await expect(lookupCas('50-78-3', { fetchFn: async () => ((called = true), json(200, {})) })).rejects.toThrow(/valid/);
    expect(called).toBe(false);
  });
});
