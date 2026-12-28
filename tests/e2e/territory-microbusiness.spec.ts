import { expect, test } from '@playwright/test';

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`hides microbusinesses by default and reveals them with Filters at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    const store = {
      status: 'Lead - Cold', statusKey: 'lead-cold', statusColor: '#475569', pinKind: 'lead',
      lat: 40.713, lng: -74.005, repNames: [], repEmails: [], locationLabel: 'New York',
      locationPrecision: 'address', isApproximate: false,
    };
    await page.route('**/api/territory/stores**', (route) => route.fulfill({ json: {
      stores: [
        { ...store, id: 'retail', notionPageId: 'retail', name: 'Retail Fixture', licenseNumber: 'OCM-RETL-24-000150-D1' },
        { ...store, id: 'micro', notionPageId: 'micro', name: 'Micro Fixture', licenseNumber: 'OCM-MICR-24-000047-D1' },
      ],
      filters: {},
      meta: {},
    } }));
    await page.route('**/api/territory/boundaries', (route) => route.fulfill({ json: { boundaries: [] } }));
    await page.route('**/api/territory/markers', (route) => route.fulfill({ json: { markers: [] } }));
    await page.route('**/api/territory/saved-routes', (route) => route.fulfill({ json: { routes: [] } }));
    await page.goto('/territory');
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByText('Retail Fixture', { exact: true })).toBeVisible();
    const micro = page.getByText('Micro Fixture', { exact: true });
    await expect(micro).toHaveCount(0);

    const filters = page.getByRole('button', { name: /filters/i });
    await filters.click();
    const toggle = page.getByRole('checkbox', { name: 'Show microbusinesses' });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.screenshot({ path: testInfo.outputPath('microbusiness-filter.png') });
    await page.getByRole('button', { name: 'Apply (1)', exact: true }).click();
    await expect(micro).toBeVisible();
    await expect(page.getByText('Retail Fixture', { exact: true })).toBeVisible();

    await filters.click();
    await expect(toggle).toBeChecked();
    await page.getByRole('button', { name: 'Clear All', exact: true }).click();
    await expect(toggle).not.toBeChecked();
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(micro).toHaveCount(0);
  });
}
