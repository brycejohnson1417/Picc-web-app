import { test, expect } from '@playwright/test';

test('existing sales dashboard shows both sources and keeps held orders separate', async ({ page }) => {
  const metadata = {
    fetchedAt: '2026-12-30T19:00:00Z', dataSource: 'local-postgres+distru',
    range: { startCreatedAt: '2026-12-01', endCreatedAt: '2026-12-31' },
    uniqueOrders: 2, canceledOrders: 1, internalTransferOrders: 0, lineItems: 0,
    totalCount: 3, totalPages: 1, pagesScanned: 1, partialScan: true, cacheHit: false,
    lastOrderSyncAt: '2026-12-30T19:00:00Z', lastRetailerSyncAt: null, lastReconciliationAt: null,
    syncLagSeconds: 0, staleWarning: null, activeSync: null,
    cacheCoverage: { status: 'unverified-source', fullyCovered: false, requestedStart: '2026-12-01', requestedEnd: '2026-12-31', earliestOrderCreatedAt: '2025-01-01', latestOrderCreatedAt: '2026-12-31', cachedOrderCount: 2, cachedLineItemCount: 0, message: 'Nabis v2 stopped updating December 5, 2026. Provider completeness unverified.' },
    territorySnapshot: { syncedAt: null, recordsRead: 0, available: false },
    providers: {
      basis: 'order-date',
      nabis: { delivered: { orders: 1, total: 150 }, open: { orders: 0, total: 0 }, held: { orders: 0, total: 0 } },
      distru: { delivered: { orders: 1, total: 220 }, open: { orders: 0, total: 0 }, held: { orders: 1, total: 330 } },
      distruReadAt: '2026-12-30T19:00:00Z', distruWarning: null,
    },
  };
  const common = { createdDate: '2026-12-27', monthKey: '2026-12', customerName: 'Test Store', salesRep: 'Bryce J', isCanceled: false, licensedLocationId: null, matchedAccountId: null, matchedAccountName: null };
  await page.route('**/api/dashboard?**', route => route.fulfill({ json: {
    metadata,
    orders: [
      { ...common, id: 'n1', orderNumber: 'N-1', source: 'Nabis', disposition: 'delivered', status: 'DELIVERED', total: 150 },
      { ...common, id: 'd1', orderNumber: 'SO-1', source: 'EMCANN Distru', disposition: 'delivered', status: 'DELIVERED', total: 220 },
      { ...common, id: 'd2', orderNumber: 'SO-HELD', source: 'EMCANN Distru', disposition: 'held', status: 'PROCESSING', total: 330 },
    ],
    analytics: { totalRevenue: 370, totalOrders: 2, activeSalesReps: 1, monthlyTrend: [{ monthKey: '2026-12', name: 'Dec 2026', revenue: 370, orderCount: 2 }], repStats: [], repMonthlyMetrics: [], dataNotes: [] },
  } }));
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Sales by Distributor' })).toBeVisible();
  await expect(page.locator('#kpi-section').getByText('$370.00')).toBeVisible();
  await expect(page.locator('#kpi-section').getByText('Observed Delivered Sales (Partial)')).toBeVisible();
  await expect(page.getByText('Cached only; live totals unknown, even if the recorded amount is $0.')).toBeVisible();
  await expect(page.locator('#provider-sales-section').getByText('$330.00')).toBeVisible();
  await expect(page.getByText('#SO-HELD')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Include open and held orders' }).check();
  await expect(page.getByText('#SO-HELD')).toBeVisible();
  await expect(page.locator('#kpi-section').getByText('$370.00')).toBeVisible();
});
