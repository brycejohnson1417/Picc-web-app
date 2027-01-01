# Nabis source verification gate

Nabis [v3 migration guide](https://developers.nabis.com/v3/docs/overview/migrating-from-v2/) states v2 data stopped updating on December 5, 2026. The existing cache refresh still calls `/v2/ny/order`. A completed refresh job or earliest/latest cached creation dates (including canceled rows) cannot prove provider freshness or coverage.

This dashboard deliberately presents Nabis as cached/unverified and marks aggregate metrics and exports as partial, even when the local range spans the requested dates. An independently complete EMCANN Distru report remains identifiable. Zero recorded Nabis sales is not confirmed zero provider sales.

The official v3 API retains API-key header authentication and stable IDs, but scopes records to the organization represented by that key. Orders, line items and invoices are separate resources; a URL-only replacement would not reproduce financial totals. The read-only v3 credential and organization scope are not yet verified in the deployment. The Nabis Master Sheet also does not establish v3 provenance; workbook modification time and a few canceled order updates after December 5 do not establish a complete authoritative feed.

Before enabling verified Nabis reporting:
- Establish authorized read-only access to the correct organization; confirm identity against a known store/order without exposing the key.
- Validate a genuinely post-December-5 provider order and update, and reconcile the complete requested date range with pagination and stable IDs. Confirm invoice/credit/return amount basis separately.
- Record source query completion and coverage evidence distinct from cache job timing. Test canceled/held/sample and omitted/failed-report cases.
- Keep order creation and actual delivery dates separate. Validate on the authorized preview before production release.

Do not force a legacy refresh or overwrite cached financial records as part of this presentation correction.
