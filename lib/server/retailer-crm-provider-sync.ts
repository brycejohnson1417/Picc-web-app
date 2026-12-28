import 'server-only';

import {
  reconcileRetailerPages,
  sharesRetailerEvidence,
  type RetailerIdentity,
  type RetailerIssue,
  type RetailerPage,
  type RetailerTarget,
} from '@/lib/server/retailer-crm-reconciliation';

type NotionProperty = {
  type: string;
  title?: Array<{ plain_text?: string }>;
  rich_text?: Array<{ plain_text?: string }>;
  relation?: Array<{ id: string }> | { data_source_id?: string; type?: string; dual_property?: { synced_property_name?: string } };
};
type NotionPage = { id: string; properties: Record<string, NotionProperty> };
type Company = {
  id: string;
  name?: string;
  category?: string;
  deleted_at?: string | null;
  licenses?: Array<{ id: string; license_number: string; active?: boolean; expiry_datetime?: string | null }>;
  locations?: Array<{ license_id?: string | null; address?: string }>;
};
type DistruPage<T> = { data: T[]; next_page: string | null };

const NOTION_VERSION = '2025-09-03';
const DISTRU_ORIGIN = 'https://app.distru.com';
const DISTRU_USER_AGENT = 'PICC-Retailer-CRM/1.0';
const NOTION_ORIGIN = 'https://api.notion.com/v1';
const fields = {
  crm: {
    name: 'Dispensary Name', address: 'Full Address', license: 'License Number', city: 'City',
    nabisLocationId: 'Licensed Location ID', nabisRetailerId: 'Nabis Retailer ID',
    distruCompanyId: 'Distru Company ID', links: 'SYNC',
  },
  sync: {
    name: 'Dispensary Name', address: 'Address', license: 'License Number',
    nabisLocationId: 'Nabis ID', distruCompanyId: 'Distru Company ID', links: 'relation',
  },
} as const;
type MappedField = keyof typeof fields.crm;

export type RetailerCrmSummary = {
  mode: 'preview' | 'write';
  checkedAt: string;
  nabisRead: number;
  distruRead: number;
  distruCheckedAt?: string;
  verified: number;
  updated: number;
  issueCount: number;
  issues: RetailerIssue[];
  error?: string;
};

async function jsonRequest<T>(url: URL | string, init: RequestInit, provider: string, retry = true): Promise<T> {
  const response = await fetch(url, { ...init, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000) });
  if (response.status === 429 && retry) {
    const delay = Number(response.headers.get('retry-after') ?? '1');
    if (Number.isFinite(delay) && delay >= 0 && delay <= 5) {
      await new Promise((resolve) => setTimeout(resolve, delay * 1000));
      return jsonRequest(url, init, provider, false);
    }
  }
  if (!response.ok) throw new Error(`${provider} returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required for retailer CRM reconciliation`);
  return value;
}

export async function readDistruRetailers() {
  const headers = {
    Authorization: `Bearer ${required('DISTRU_EMCANN_API_KEY')}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': DISTRU_USER_AGENT,
  };
  const expectedWorkspace = required('DISTRU_EMCANN_SCOPE_COMPANY_ID');
  if (required('DISTRU_WORKSPACE_NAME').toUpperCase() !== 'EMCANN') throw new Error('Expected the EMCANN Distru workspace');
  const { data: locations } = await jsonRequest<DistruPage<{ company?: { id: string; name: string } }>>(
    `${DISTRU_ORIGIN}/public/v1/locations`, { headers }, 'Distru workspace verification',
  );
  if (!locations.some(({ company }) => company?.id === expectedWorkspace && company?.name.toUpperCase() === 'EMCANN')) {
    throw new Error('Distru workspace identity could not be verified');
  }

  const retailers: RetailerIdentity[] = [];
  const issues: RetailerIssue[] = [];
  const seen = new Set<string>();
  let nextPage: string | null = '/public/v1/companies';
  while (nextPage) {
    const url: URL = new URL(nextPage, DISTRU_ORIGIN);
    if (url.origin !== DISTRU_ORIGIN || url.pathname !== '/public/v1/companies' || seen.has(url.href) || seen.size >= 200) {
      throw new Error('Distru company pagination could not be completed');
    }
    seen.add(url.href);
    const page: DistruPage<Company> = await jsonRequest(url, { headers }, 'Distru companies');
    for (const company of page.data) {
      if (company.deleted_at || !['dispensary', 'retailer'].includes(company.category?.toLowerCase() ?? '')) continue;
      const active = new Map((company.licenses ?? [])
        .filter((license) => license.active && /^OCM-(?:CAURD|RETL|MICR)-/i.test(license.license_number)
          && (!license.expiry_datetime || Date.parse(license.expiry_datetime) > Date.now()))
        .map((license) => [license.id, license.license_number]));
      const sites = (company.locations ?? []).filter((site) => site.license_id && active.has(site.license_id)
        && /\bNY\s+\d{5}\b/i.test(site.address ?? ''));
      if (sites.length === 1 && company.name && company.id) {
        const [site] = sites;
        retailers.push({
          name: company.name,
          address: site.address,
          city: site.address?.match(/, ([^,]+), NY \d{5}\b/i)?.[1],
          license: active.get(site.license_id!),
          distruCompanyId: company.id,
        });
      } else if (active.size > 0) {
        issues.push({
          distruCompanyId: company.id,
          reason: sites.length > 1 ? 'provider_site_ambiguous' : 'insufficient_identity',
        });
      }
    }
    nextPage = page.next_page;
  }
  return { retailers, issues, checkedAt: new Date().toISOString() };
}

function decodePage(target: RetailerTarget, page: NotionPage): RetailerPage {
  const decoded: RetailerPage = { id: page.id, links: [] };
  for (const [field, propertyName] of Object.entries(fields[target]) as [MappedField, string][]) {
    const property = page.properties[propertyName];
    if (field === 'links') {
      if (Array.isArray(property?.relation)) decoded.links = property.relation.map(({ id }) => id);
    } else {
      const value = (property?.title ?? property?.rich_text)?.map((text) => text.plain_text ?? '').join('');
      if (value) decoded[field] = value;
    }
  }
  return decoded;
}

function encodeChanges(target: RetailerTarget, changes: Partial<RetailerPage>) {
  const properties: Record<string, unknown> = {};
  for (const [field, propertyName] of Object.entries(fields[target]) as [MappedField, string][]) {
    const value = changes[field];
    if (!value) continue;
    if (field === 'links' && Array.isArray(value)) {
      properties[propertyName] = { relation: value.map((id) => ({ id })) };
    } else if (typeof value === 'string') {
      properties[propertyName] = { [field === 'name' ? 'title' : 'rich_text']: [{ type: 'text', text: { content: value } }] };
    }
  }
  if (target === 'crm' && changes.hasOrders) properties['Account Status'] = { status: { name: 'Customer' } };
  return properties;
}

async function notionStore() {
  const headers = {
    Authorization: `Bearer ${required('NOTION_API_KEY')}`,
    'Content-Type': 'application/json',
    'Notion-Version': NOTION_VERSION,
  };
  const request = <T>(path: string, method = 'GET', body?: unknown) => jsonRequest<T>(
    NOTION_ORIGIN + path, { headers, method, body: body === undefined ? undefined : JSON.stringify(body) },
    'Notion retailer reconciliation',
  );
  const databaseId = required('NOTION_MASTER_LIST_DATABASE_ID');
  const database = await request<{ data_sources: Array<{ id: string }> }>(`/databases/${databaseId}`);
  if (database.data_sources.length !== 1) throw new Error('CRM database does not have exactly one data source');
  const ids = { crm: database.data_sources[0].id, sync: required('NOTION_RETAILER_SYNC_DATA_SOURCE_ID') };
  const targets: RetailerTarget[] = ['crm', 'sync'];

  for (const target of targets) {
    const { properties } = await request<{ properties: Record<string, NotionProperty> }>(`/data_sources/${ids[target]}`);
    const opposite = target === 'crm' ? 'sync' : 'crm';
    for (const [field, name] of Object.entries(fields[target])) {
      const type = field === 'name' ? 'title' : field === 'links' ? 'relation' : 'rich_text';
      if (properties[name]?.type !== type) throw new Error(`Missing or unsupported Notion property: ${name}`);
    }
    if (target === 'crm' && properties['Account Status']?.type !== 'status') {
      throw new Error('Missing or unsupported Notion property: Account Status');
    }
    const relation = properties[fields[target].links].relation;
    if (!relation || Array.isArray(relation) || relation.type !== 'dual_property'
      || relation.data_source_id?.replaceAll('-', '') !== ids[opposite].replaceAll('-', '')
      || relation.dual_property?.synced_property_name !== fields[opposite].links) {
      throw new Error('Notion retailer relation is not reciprocal');
    }
  }

  const read = async (target: RetailerTarget, id: string) => decodePage(target, await request<NotionPage>(`/pages/${id}`));
  return {
    async list(target: RetailerTarget) {
      const pages: RetailerPage[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        type Page = { results: NotionPage[]; has_more: boolean; next_cursor: string | null };
        const page: Page = await request(`/data_sources/${ids[target]}/query`, 'POST', {
          page_size: 100, ...(cursor ? { start_cursor: cursor } : {}),
        });
        pages.push(...page.results.map((row) => decodePage(target, row)));
        cursor = page.has_more ? page.next_cursor : null;
        if (page.has_more && (!cursor || seen.has(cursor) || seen.size >= 100)) {
          throw new Error('Notion retailer pagination could not be completed');
        }
        if (cursor) seen.add(cursor);
      } while (cursor);
      return pages;
    },
    async save(target: RetailerTarget, page: RetailerPage | undefined, changes: Partial<RetailerPage>) {
      if (page) {
        const current = await read(target, page.id);
        for (const field of Object.keys(fields[target]) as MappedField[]) {
          if (JSON.stringify(current[field]) !== JSON.stringify(page[field])
            && JSON.stringify(current[field]) !== JSON.stringify(changes[field])) {
            throw new Error('Notion retailer changed during reconciliation');
          }
        }
        const saved = await request<NotionPage>(`/pages/${page.id}`, 'PATCH', { properties: encodeChanges(target, changes) });
        return decodePage(target, saved);
      }
      const propertyNames: Partial<Record<MappedField, string>> = fields[target];
      const filters: Array<Record<string, unknown>> = [];
      for (const field of ['nabisLocationId', 'nabisRetailerId', 'distruCompanyId', 'address'] as const) {
        if (propertyNames[field] && changes[field]) {
          filters.push({ property: propertyNames[field], rich_text: { equals: changes[field] } });
        }
      }
      if (changes.name) filters.push({ property: propertyNames.name, title: { equals: changes.name } });
      if (changes.license) {
        filters.push({ property: propertyNames.license, rich_text: { starts_with: changes.license.replace(/-D\d+$/i, '') } });
      }
      const latest = await request<{ results: NotionPage[]; has_more: boolean }>(
        `/data_sources/${ids[target]}/query`, 'POST', { page_size: 100, filter: { or: filters } },
      );
      if (latest.has_more || latest.results.some((row) => sharesRetailerEvidence(changes, decodePage(target, row)))) {
        throw new Error('A candidate Notion retailer appeared during reconciliation');
      }
      const saved = await request<NotionPage>('/pages', 'POST', {
        parent: { type: 'data_source_id', data_source_id: ids[target] },
        properties: encodeChanges(target, changes),
      });
      return decodePage(target, saved);
    },
    read,
  };
}

export async function runRetailerCrmProviderSync(nabis: RetailerIdentity[], mode: 'preview' | 'write') {
  const summary: RetailerCrmSummary = {
    mode, checkedAt: new Date().toISOString(), nabisRead: nabis.length, distruRead: 0,
    verified: 0, updated: 0, issueCount: 0, issues: [],
  };
  try {
    const [distru, store] = await Promise.all([readDistruRetailers(), notionStore()]);
    summary.distruRead = distru.retailers.length;
    summary.distruCheckedAt = distru.checkedAt;
    const [crm, sync] = await Promise.all([store.list('crm'), store.list('sync')]);
    const result = await reconcileRetailerPages({
      ...store, crm, sync, retailers: [...nabis, ...distru.retailers], maxChanges: mode === 'write' ? 20 : 0,
    });
    const nabisIds = new Set(nabis.map((row) => row.nabisLocationId));
    const distruIds = new Set(distru.retailers.map((row) => row.distruCompanyId));
    const stale: RetailerIssue[] = [];
    for (const row of crm) {
      if (row.nabisLocationId && !nabisIds.has(row.nabisLocationId)) {
        stale.push({ reason: 'missing_from_provider', nabisLocationId: row.nabisLocationId });
      }
      if (row.distruCompanyId && !distruIds.has(row.distruCompanyId)) {
        stale.push({ reason: 'missing_from_provider', distruCompanyId: row.distruCompanyId });
      }
    }
    const issues = [...distru.issues, ...result.issues, ...stale];
    Object.assign(summary, { verified: result.verified, updated: result.updated, issueCount: issues.length, issues });
    return { summary, crmIds: result.crmIds };
  } catch (error) {
    summary.error = error instanceof Error ? error.message : 'Retailer CRM reconciliation failed';
    return { summary, crmIds: new Map<string, string>() };
  }
}
