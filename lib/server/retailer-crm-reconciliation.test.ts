import { describe, expect, it, vi } from 'vitest';
import { reconcileRetailerPages, type RetailerIdentity, type RetailerPage } from '@/lib/server/retailer-crm-reconciliation';

const nabis: RetailerIdentity = {
  name: 'Sample Store', address: '10 Main St, Unit 2, North City, NY 10001',
  nabisLocationId: 'location-1', nabisRetailerId: 'retailer-1',
};

const distru: RetailerIdentity = {
  name: 'Sample Store', address: '10 Main Street, Suite 2, South City, NY 10001, US',
  license: 'OCM-CAURD-26-000001-D1', distruCompanyId: 'company-1',
};

function storage() {
  const crm: RetailerPage[] = [];
  const sync: RetailerPage[] = [];
  const save = vi.fn(async (target: 'crm' | 'sync', page: RetailerPage | undefined, changes: Partial<RetailerPage>) => {
    const table = target === 'crm' ? crm : sync;
    const saved = { id: page?.id ?? target + '-' + (table.length + 1), links: [], ...page, ...changes };
    const index = table.findIndex((row) => row.id === saved.id);
    if (index >= 0) table[index] = saved;
    else table.push(saved);
    if (target === 'crm' && changes.links?.length === 1) {
      const counterpart = sync.find((row) => row.id === changes.links?.[0]);
      if (counterpart) counterpart.links = [saved.id];
    }
    return saved;
  });
  const read = vi.fn(async (target: 'crm' | 'sync', id: string) => {
    const page = (target === 'crm' ? crm : sync).find((row) => row.id === id);
    if (!page) throw new Error('Missing row');
    return page;
  });
  return { crm, sync, save, read };
}

describe('direct retailer CRM reconciliation', () => {
  it.each([[nabis, distru], [distru, nabis]])('converges across provider arrival orders and reruns', async (first, second) => {
    const store = storage();
    await reconcileRetailerPages({ ...store, retailers: [first] });
    await reconcileRetailerPages({ ...store, retailers: [second] });
    store.save.mockClear();
    const result = await reconcileRetailerPages({ ...store, retailers: [nabis, distru] });
    expect(result.issues).toEqual([]);
    expect(store.crm).toEqual([expect.objectContaining({
      nabisLocationId: 'location-1', nabisRetailerId: 'retailer-1',
      distruCompanyId: 'company-1', license: 'OCM-CAURD-26-000001', links: ['sync-1'],
    })]);
    expect(store.sync).toEqual([expect.objectContaining({
      nabisLocationId: 'location-1', distruCompanyId: 'company-1',
      license: 'OCM-CAURD-26-000001-D1', links: ['crm-1'],
    })]);
    expect(store.save).not.toHaveBeenCalled();
  });

  it('routes disagreeing unit or location suffix to review', async () => {
    const store = storage();
    await reconcileRetailerPages({ ...store, retailers: [distru] });
    store.save.mockClear();
    const result = await reconcileRetailerPages({
      ...store, retailers: [{ ...distru, address: '10 Main St, Unit 3, NY 10001', license: 'OCM-CAURD-26-000001-D2' }],
    });
    expect(result.issues).toContainEqual(expect.objectContaining({ reason: 'identity_conflict', distruCompanyId: 'company-1' }));
    expect(store.save).not.toHaveBeenCalled();
  });

  it('preserves an existing name and address when the provider identity agrees', async () => {
    const store = storage();
    await reconcileRetailerPages({ ...store, retailers: [nabis] });
    store.crm[0].name = 'Name chosen by the rep';
    store.save.mockClear();

    const result = await reconcileRetailerPages({ ...store, retailers: [nabis] });

    expect(result.verified).toBe(1);
    expect(store.crm[0].name).toBe('Name chosen by the rep');
    expect(store.save).not.toHaveBeenCalled();
  });

  it('reviews a differently named record at the same exact site without creating a duplicate', async () => {
    const store = storage();
    await reconcileRetailerPages({ ...store, retailers: [nabis] });
    store.save.mockClear();

    const result = await reconcileRetailerPages({ ...store, retailers: [{ ...distru, name: 'Different name' }] });

    expect(result.issues[0]?.reason).toBe('identity_conflict');
    expect(store.save).not.toHaveBeenCalled();
  });

  it('reports required work in preview without writing', async () => {
    const store = storage();

    const result = await reconcileRetailerPages({ ...store, retailers: [nabis], maxChanges: 0 });

    expect(result.issues).toContainEqual(expect.objectContaining({ reason: 'batch_cutoff', nabisLocationId: 'location-1' }));
    expect(store.save).not.toHaveBeenCalled();
  });

  it('resumes a partial write without creating another page', async () => {
    const store = storage();
    const save = store.save;
    save.mockImplementationOnce(save.getMockImplementation()!)
      .mockRejectedValueOnce(new Error('Request failed'));
    const first = await reconcileRetailerPages({ ...store, retailers: [nabis] });
    expect(first.issues).toContainEqual(expect.objectContaining({ reason: 'write_failed', nabisLocationId: 'location-1' }));
    const retry = await reconcileRetailerPages({ ...store, retailers: [nabis] });
    expect(retry.issues).toEqual([]);
    expect(store.crm).toHaveLength(1);
    expect(store.sync).toHaveLength(1);
    expect(store.crm[0].links).toEqual(['sync-1']);
  });
});
