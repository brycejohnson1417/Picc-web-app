# Issue #229: First-order sample review

Branch: codex/229-first-order-samples from main.
Scope: territory store AI action, explicit preview and confirmation, server-side distributor connection, verification and audit.
Out of scope: central MCP release, connection provisioning, fulfillment, invoicing, other order changes.
Owned paths: first-order-samples UI, API and domain modules, the territory detail mount point and their tests.
Overlap: reviewed #225, #223, #219, #217, #215, #211, #189, #135 and #82. Reuse the current main app auth and record scoping.
Validation: RED domain tests, then lint, typecheck, tests, build and browser. Live verification depends on approved vendor access.

## Issue #235: Microbusiness pins
Scope: identify microbusinesses from the existing CRM license and add an opt-in Territory filter and pin badge. No CRM, schema, API, or production data changes. PR #236 owns the filter sheet, Territory presentation, and focused tests. #215 is an older draft design review that explicitly must not merge; recheck overlap before delivery. Validate red/green, package verify, and Playwright.
