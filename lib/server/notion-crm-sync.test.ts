import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureDispensaryCrmPageFromRetailer } from '@/lib/server/notion-crm-sync';

const originalEnv = process.env;

function jsonResponse(payload: unknown) {
  return Promise.resolve(new Response(JSON.stringify(payload), { status: 200 }));
}

function retailerInput() {
  return {
    licensedLocationId: 'nabis-licensed-location-1',
    nabisRetailerId: 'retailer-1',
    licenseNumber: 'OCM-CAURD-24-000001-D1',
    name: 'Nabis Store',
    doingBusinessAs: 'Nabis DBA',
    address1: '1 Main St',
    city: 'Brooklyn',
    state: 'NY',
    zipcode: '11201',
    hasOrders: true,
  };
}

describe('Notion CRM retailer mirroring', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = {
      ...originalEnv,
      NOTION_API_KEY: 'test-notion-key',
      NOTION_MASTER_LIST_DATABASE_ID: 'master-list-db',
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.env = originalEnv;
  });

  it('does not update an existing CRM page matched by Licensed Location ID', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/databases/master-list-db/query')) {
        return jsonResponse({ results: [{ id: 'existing-page-id' }] });
      }
      throw new Error(`Unexpected Notion request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await ensureDispensaryCrmPageFromRetailer(retailerInput());

    expect(result).toEqual({
      pageId: 'existing-page-id',
      created: false,
      updated: false,
      skippedExisting: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      filter: {
        property: 'Licensed Location ID',
        rich_text: {
          equals: 'nabis-licensed-location-1',
        },
      },
    });
  });

  it('creates a CRM page against the current schema with optional columns absent', async () => {
    const propertyTypes: Record<string, string> = {
      'Dispensary Name': 'title',
      'Licensed Location ID': 'rich_text',
      'Nabis Retailer ID': 'rich_text',
      'License Number': 'rich_text',
      City: 'rich_text',
      'Full Address': 'rich_text',
      'Account Status': 'status',
    };
    const databaseUrl = 'https://api.notion.com/v1/databases/master-list-db';
    const fetchMock = vi.fn().mockImplementation((url: string, init: RequestInit) => {
      if (url === databaseUrl) {
        return jsonResponse({
          properties: Object.fromEntries(Object.entries(propertyTypes).map(([name, type]) => [name, { type }])),
        });
      }
      const body = JSON.parse(String(init.body));
      if (url === databaseUrl + '/query') {
        const filters = body.filter.and ?? [body.filter];
        const unsupported = filters.find((filter: { property: string }) => !propertyTypes[filter.property]);
        if (unsupported) {
          return Promise.resolve(new Response(JSON.stringify({
            message: 'Could not find property with name or id: ' + unsupported.property,
          }), { status: 400 }));
        }
        if (body.filter.and) {
          expect(filters).toEqual([
            { property: 'Dispensary Name', title: { equals: 'Nabis Store' } },
            { property: 'City', rich_text: { equals: 'Brooklyn' } },
          ]);
        }
        return jsonResponse({ results: [] });
      }

      expect(url).toBe('https://api.notion.com/v1/pages');
      expect(init.method).toBe('POST');
      expect(Object.keys(body.properties).sort()).toEqual(Object.keys(propertyTypes).sort());
      expect(body.properties['Full Address']).toMatchObject({
        rich_text: [{ text: { content: '1 Main St, Brooklyn, NY, 11201' } }],
      });
      expect(body.properties['Account Status']).toEqual({ status: { name: 'Customer' } });
      return jsonResponse({ id: 'created-page-id' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await ensureDispensaryCrmPageFromRetailer(retailerInput());

    expect(result).toEqual({
      pageId: 'created-page-id',
      created: true,
      updated: false,
      skippedExisting: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it.each([
    {
      city: 'Brooklyn',
      locationFilters: [{ property: 'City', rich_text: { equals: 'Brooklyn' } }],
    },
    {
      city: null,
      locationFilters: [{ property: 'Full Address', rich_text: { ends_with: '11201' } }],
    },
  ])('keeps duplicate review active when City is $city and Zipcode is absent', async ({ city, locationFilters }) => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => jsonResponse({ results: [] }))
      .mockImplementationOnce(() => jsonResponse({ results: [] }))
      .mockImplementationOnce(() => jsonResponse({ results: [] }))
      .mockImplementationOnce(() => jsonResponse({
        properties: { City: { type: 'rich_text' }, 'Full Address': { type: 'rich_text' } },
      }))
      .mockImplementationOnce((url: string, init: RequestInit) => {
        expect(url).toBe('https://api.notion.com/v1/databases/master-list-db/query');
        expect(JSON.parse(String(init.body)).filter).toEqual({
          and: [
            { property: 'Dispensary Name', title: { equals: 'Nabis Store' } },
            ...locationFilters,
          ],
        });
        return jsonResponse({ results: [{ id: 'name-location-conflict-page-id' }] });
      });
    vi.stubGlobal('fetch', fetchMock);

    const result = await ensureDispensaryCrmPageFromRetailer({ ...retailerInput(), city });

    expect(result).toMatchObject({
      pageId: 'name-location-conflict-page-id',
      created: false,
      reviewRequired: true,
      reviewReason: 'name_location_conflict',
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('blocks creation when a matching license already exists under a different retailer id', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => jsonResponse({ results: [] }))
      .mockImplementationOnce(() => jsonResponse({ results: [{ id: 'license-conflict-page-id' }] }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await ensureDispensaryCrmPageFromRetailer({
      ...retailerInput(),
      nabisRetailerId: null,
    });

    expect(result).toEqual({
      pageId: 'license-conflict-page-id',
      created: false,
      updated: false,
      skippedExisting: false,
      reviewRequired: true,
      reviewReason: 'license_conflict',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      filter: {
        property: 'License Number',
        rich_text: {
          equals: 'OCM-CAURD-24-000001-D1',
        },
      },
    });
  });
});
