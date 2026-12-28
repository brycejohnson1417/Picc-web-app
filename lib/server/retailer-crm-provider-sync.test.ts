import { afterEach, expect, it, vi } from 'vitest';
import { runRetailerCrmProviderSync } from '@/lib/server/retailer-crm-provider-sync';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('rechecks the destination and stops when another writer creates a candidate after the snapshot', async () => {
  vi.stubEnv('NOTION_API_KEY', 'notion-test');
  vi.stubEnv('NOTION_MASTER_LIST_DATABASE_ID', 'crm-db');
  vi.stubEnv('NOTION_RETAILER_SYNC_DATA_SOURCE_ID', 'sync-ds');
  vi.stubEnv('DISTRU_EMCANN_API_KEY', 'distru-test');
  vi.stubEnv('DISTRU_EMCANN_SCOPE_COMPANY_ID', 'emcann-id');
  vi.stubEnv('DISTRU_WORKSPACE_NAME', 'EMCANN');

  function schema(target: 'crm' | 'sync') {
    const crm = target === 'crm';
    const text = ['License Number', 'Distru Company ID',
      ...(crm ? ['Full Address', 'City', 'Licensed Location ID', 'Nabis Retailer ID'] : ['Address', 'Nabis ID'])];
    return {
      properties: {
        'Dispensary Name': { type: 'title' },
        ...Object.fromEntries(text.map((name) => [name, { type: 'rich_text' }])),
        ...(crm ? { 'Account Status': { type: 'status' } } : {}),
        [crm ? 'SYNC' : 'relation']: {
          type: 'relation',
          relation: {
            type: 'dual_property',
            data_source_id: crm ? 'sync-ds' : 'crm-ds',
            dual_property: { synced_property_name: crm ? 'relation' : 'SYNC' },
          },
        },
      },
    };
  }

  const fetchMock = vi.fn(async (url: string | URL, init: RequestInit) => {
    const { pathname } = new URL(url);
    if (pathname === '/public/v1/locations') {
      return Response.json({ data: [{ company: { id: 'emcann-id', name: 'EMCANN' } }], next_page: null });
    }
    if (pathname === '/public/v1/companies') {
      return Response.json({ data: [], next_page: null });
    }
    if (pathname.endsWith('/databases/crm-db')) {
      return Response.json({ data_sources: [{ id: 'crm-ds' }] });
    }
    if (pathname.endsWith('/crm-ds') || pathname.endsWith('/sync-ds')) {
      return Response.json(schema(pathname.endsWith('/crm-ds') ? 'crm' : 'sync'));
    }
    if (pathname.endsWith('/query')) {
      const body = JSON.parse(String(init.body));
      return Response.json({
        has_more: false,
        results: body.filter ? [{
          id: 'concurrent-sync-page',
          properties: { 'Nabis ID': { rich_text: [{ plain_text: 'nabis-1' }] } },
        }] : [],
      });
    }
    throw new Error(`Unexpected request ${init.method} ${pathname}`);
  });
  vi.stubGlobal('fetch', fetchMock);

  const { summary } = await runRetailerCrmProviderSync([{
    name: 'Sample Store', address: '10 Main St, City, NY 10001', nabisLocationId: 'nabis-1',
  }], 'write');

  expect(summary.issues).toEqual([expect.objectContaining({ nabisLocationId: 'nabis-1', reason: 'write_failed' })]);
  expect(summary.updated).toBe(0);
  expect(fetchMock.mock.calls.some(([url]) => new URL(url).pathname === '/v1/pages')).toBe(false);
});
