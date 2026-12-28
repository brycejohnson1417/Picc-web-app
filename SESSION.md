# Issue #231: First-order samples policy alignment + canonical skills home

Branch: fix/231-first-order-samples-policy from main.
Scope: (1) establish skills/ as the canonical home for team skills (skills/README.md rules + the First-Order Samples & Displays skill as one readable .md); (2) align the first-order samples planner/adapter with that skill: split first orders grouped instead of blocked, Net 30 order as the default target, no same-brand strain substitution, Champs displays included, Chopsticks twin 0.5g pack classified as the brand's 1G unit. Price stays $0.01 (confirmed requirement, not in scope to change).
Out of scope: invoicing behavior, per-rep MCP access, the Rep Copilot MCP (#225), new skills beyond the samples skill.
Owned paths: skills/, lib/order-samples/, SESSION.md.
Overlap: builds on merged #230 (issue #229). No overlap with open #225, #223, #219, #217, #215, #211 beyond the shared app shell.
Validation: updated vitest coverage for the planner (split purchase, no substitution, excluded-brand display) and the catalog classification (Chopsticks). npm run verify must pass in CI before merge; it was not run in the authoring environment.

## Integration review

Retain existing scope and tests. Resolve session log overlap only. Checked #240, #239, #234, #225, #223, #219, #217, #215, #211, #189, #135 and #82. Dependent skill updates follow this branch. Other overlapping session logs stay separate. Validate with npm run verify and required preview checks.

# Issue #229: First-order sample review

Branch: codex/229-first-order-samples from main.
Scope: territory store AI action, explicit preview and confirmation, server-side distributor connection, verification and audit.
Out of scope: central MCP release, connection provisioning, fulfillment, invoicing, other order changes.
Owned paths: first-order-samples UI, API and domain modules, the territory detail mount point and their tests.
Overlap: reviewed #225, #223, #219, #217, #215, #211, #189, #135 and #82. Reuse the current main app auth and record scoping.
Validation: RED domain tests, then lint, typecheck, tests, build and browser. Live verification depends on approved vendor access.

## Issue #235: Microbusiness pins
Scope: identify microbusinesses from the existing CRM license and add an opt-in Territory filter and pin badge. No CRM, schema, API, or production data changes. PR #236 owns the filter sheet, Territory presentation, and focused tests. #215 is an older draft design review that explicitly must not merge; recheck overlap before delivery. Validate red/green, package verify, and Playwright.

Review follow-up for #231 on fix/231-first-order-samples-policy. Own lib/order-samples/{plan,distru}{,.test}.ts. Share target selection and constrain the twin pack exception. No changes to mutation APIs, approval controls or pricing. Run RED examples first, then verify.
