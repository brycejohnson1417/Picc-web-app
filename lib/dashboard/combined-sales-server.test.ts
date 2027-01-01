import { expect, it, vi } from 'vitest';

const { canceledBracketingOnly } = vi.hoisted(() => ({ canceledBracketingOnly: { value: false } }));

vi.mock('@/lib/db/prisma', () => ({ prisma: {
  nabisOrder: {
    findMany: async () => canceledBracketingOnly.value ? [{
      id: 'n-before', externalOrderId: 'n-before', orderNumber: 'N-BEFORE', licensedLocationId: 'loc1',
      licensedLocationName: 'One Store', orderCreatedDate: new Date('2026-11-30T15:00:00Z'),
      deliveryDate: null, status: 'CANCELED', isInternalTransfer: false, orderTotal: 500, salesRep: 'Bryce Johnson', account: null,
    }] : [{
      id: 'n1', externalOrderId: 'n1', orderNumber: 'N1', licensedLocationId: 'loc1',
      licensedLocationName: 'One Store', orderCreatedDate: new Date('2026-12-10T15:00:00Z'),
      deliveryDate: new Date('2026-12-11T00:00:00Z'), status: 'DELIVERED', isInternalTransfer: false,
      orderTotal: 150, salesRep: 'Bryce Johnson', account: null,
    }, {
      id: 'n2', externalOrderId: 'n2', orderNumber: 'N2', licensedLocationId: 'loc1',
      licensedLocationName: 'One Store', orderCreatedDate: new Date('2026-12-17T15:00:00Z'),
      deliveryDate: null, status: 'CANCELED', isInternalTransfer: false, orderTotal: 600, salesRep: 'Bryce Johnson', account: null,
    }],
    count: async () => 2,
    aggregate: async () => ({
      _min: { orderCreatedDate: new Date('2026-11-30T15:00:00Z') },
      _max: { orderCreatedDate: new Date('2027-01-01T15:00:00Z') },
    }),
  },
  nabisOrderLine: { count: async () => 0 },
} }));
vi.mock('@/lib/server/nabis-sync', () => ({ getNabisSyncFreshness: async () => ({
  lastOrderSyncAt: new Date().toISOString(), lastRetailerSyncAt: null, lastReconciliationAt: null, activeSync: null,
}) }));
vi.mock('@/lib/server/notion-cache-store', () => ({
  readNotionCacheSnapshot: async () => ({ payload: [
    { id: 'store1', name: 'One Store', statusKey: 'customer', repNames: ['Bryce Johnson'], licensedLocationId: 'loc1', distruCompanyId: '00000000-0000-0000-0000-000000101a28' },
  ], syncedAt: '2026-12-17T12:00:00Z', recordsRead: 1 }),
}));
vi.mock('@/lib/order-samples/distru', () => ({ readDistruDashboardOrderReport: async () => [] }));

import { getDashboardPayload } from './nabis-server';

it('the existing dashboard combines both providers without counting canceled or unapproved orders as delivered', async () => {
  const source = { orderDate: '2026-12-27 12:00:00', deliveryDate: null, recordOnly: false, customer: 'Renamed Store', customerId: 'com_1055272', owner: 'Bryce Johnson' };
  const report = [
    { ...source, salesOrderId: 'so_1', orderNumber: 'SO-1', status: 'DELIVERED', total: '220.00' },
    { ...source, salesOrderId: 'so_2', orderNumber: 'SO-2', status: 'PROCESSING', total: '330.00', owner: 'PICC DO NOT PACK - RESERVATION' },
  ];
  const readReport = async () => report;
  const result = await getDashboardPayload({ orgId: 'picc', start: '2026-12-01', end: '2026-12-31', includeDistru: true }, { readDistruReport: readReport });
  expect(result.analytics.totalRevenue).toBe(370);
  expect(result.analytics.totalOrders).toBe(2);
  expect(result.metadata.providers).toMatchObject({ nabis: { delivered: { orders: 1, total: 150 } }, distru: { delivered: { orders: 1, total: 220 }, held: { orders: 1, total: 330 } } });
  expect(result.analytics.repMonthlyMetrics.find(row => row.repName === 'Bryce J')?.newStoreCount).toBe(1);
  expect(result.orders.map(order => order.source)).toEqual(['Nabis', 'EMCANN Distru', 'EMCANN Distru']);
});

it('does not present a failed provider as a zero or a complete combined result', async () => {
  const readReport = async () => { throw new Error('truncated'); };
  const result = await getDashboardPayload({ orgId: 'picc', start: '2026-12-01', end: '2026-12-31', includeDistru: true }, { readDistruReport: readReport });
  expect(result.analytics.totalRevenue).toBe(150);
  expect(result.metadata.providers?.distru).toBeNull();
  expect(result.metadata.partialScan).toBe(true);
  expect(result.metadata.providers?.distruWarning).toMatch(/not treat them as combined/);
  expect(result.metadata.dataSource).toBe('local-postgres');
});

it('falls back to labeled Nabis-only results if the Distru transport throws synchronously', async () => {
  const readReport = () => { throw new Error('transport failed'); };
  const result = await getDashboardPayload({ orgId: 'picc', start: '2026-12-01', end: '2026-12-31', includeDistru: true }, { readDistruReport: readReport });
  expect(result.analytics.totalRevenue).toBe(150);
  expect(result.metadata.providers?.distru).toBeNull();
  expect(result.metadata.partialScan).toBe(true);
  expect(result.metadata.providers?.distruWarning).toMatch(/not treat them as combined/);
  expect(result.metadata.dataSource).toBe('local-postgres');
});

it('does not use a duplicated provider report as a complete result', async () => {
  const row = { orderDate: '2026-12-27 12:00:00', deliveryDate: null, recordOnly: false, customer: 'Renamed Store', customerId: 'com_1055272', owner: 'Bryce Johnson', salesOrderId: 'so_1', orderNumber: 'SO-1', status: 'DELIVERED', total: '220.00' };
  const result = await getDashboardPayload({ orgId: 'picc', start: '2026-12-01', end: '2026-12-31', includeDistru: true }, { readDistruReport: async () => [row, row] });
  expect(result.analytics.totalRevenue).toBe(150);
  expect(result.metadata.providers?.distru).toBeNull();
  expect(result.metadata.partialScan).toBe(true);
  expect(result.metadata.providers?.distruWarning).toMatch(/not treat them as combined/);
});

it('does not infer source completeness or genuine zero from cached canceled rows bracketing the range and a fresh job timestamp', async () => {
  canceledBracketingOnly.value = true;
  try {
    const result = await getDashboardPayload({ orgId: 'picc', start: '2026-12-01', end: '2026-12-31', includeDistru: true }, { readDistruReport: async () => [] });
    expect(result.metadata.cacheCoverage).toMatchObject({ status: 'unverified-source', fullyCovered: false, earliestOrderCreatedAt: '2026-11-30', latestOrderCreatedAt: '2027-01-01' });
    expect(result.metadata.cacheCoverage.message).toMatch(/zero cached sales may omit orders/);
    expect(result.metadata.syncLagSeconds).toBeLessThan(60);
    expect(result.metadata.partialScan).toBe(true);
    expect(result.metadata.providers?.nabis.delivered.total).toBe(0);
    expect(result.metadata.providers?.distru).not.toBeNull();
  } finally {
    canceledBracketingOnly.value = false;
  }
});
