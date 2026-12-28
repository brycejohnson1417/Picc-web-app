import { expect, test } from '@playwright/test';

test('shows provider reconciliation details and includes reconciliation in a manual retailer run', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/sync/status', (route) => route.fulfill({
    json: {
      integration: { name: 'Nabis', status: 'SUCCESS' },
      counts: { retailers: 2, orders: 0, orderLines: 0 },
      modules: [],
      recentRuns: [],
      controls: {
        recentOrders: { enabled: true, module: 'nabis-orders', label: 'Refresh Recent Orders' },
        retailers: { enabled: true, module: 'nabis-retailers', label: 'Run Retailer Sync' },
        historicalBackfill: { enabled: true, module: 'nabis-historical-backfill', label: 'Run Historical Backfill' },
      },
      crmReconciliationMode: 'preview',
      crmReconciliation: {
        mode: 'preview', checkedAt: '2026-12-02T05:00:00Z',
        nabisRead: 2, distruRead: 1, verified: 2, updated: 0, issueCount: 1,
        issues: [{ reason: 'identity_conflict', distruCompanyId: '00000000-0000-0000-0000-000000123456' }],
      },
    },
  }));
  await page.route('**/api/sync/run', (route) => route.fulfill({ json: { started: 1 } }));

  await page.goto('/settings');
  const heading = page.getByRole('heading', { name: 'Notion retailer reconciliation' });
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toBeVisible();
  await page.getByText('1 record needs attention').click();
  await expect(page.getByText('Conflicting location or provider IDs')).toBeVisible();
  await expect(page.getByText('Distru company 00000000-0000-0000-0000-000000123456')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('retailer-reconciliation-mobile.png') });

  await page.getByRole('checkbox', { name: /Reconcile both provider feeds/ }).check();
  const sent = page.waitForRequest((request) => request.url().endsWith('/api/sync/run'));
  await page.getByRole('button', { name: /Run Retailer Sync/ }).click();
  expect((await sent).postDataJSON()).toMatchObject({ module: 'nabis-retailers', syncCrm: true });
});
