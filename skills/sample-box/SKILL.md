# Sample Box (Distru Skill)

Create a standalone sample box order for a PICC lead or prospect store in Distru, built to the PICC Sample Box Policy. A rep or Bryce asks for a box for a store; this skill builds the order. The order is created in a held state on purpose: the sales rep claims it, reviews it, and releases it by hand (see the Sample Box SOP). This skill never releases an order.

Runs on the Distru MCP (`distru-*` tools). The canonical copy of this skill lives in the Picc-web-app repo under `skills/` (see `skills/README.md` there); the Rep Copilot Space mirrors it exactly. The companion documents are the Sample Box Policy (the company rules for what a box is) and the Sample Box SOP (the human procedure for releasing an order). This skill is the agent's execution playbook, not the policy.

## When this applies

- The store is a **lead or prospect** (typically has not ordered yet), or a store that has been sampled before and is eligible again.
- **Eligibility:** a store that received samples within the last **3 months** is not eligible. The clock runs from the last time the store received samples of any kind, whether a sample box or samples on an order. Check the store's sales orders (`distru-search-sales-orders` for the customer, then look for sample lines) before building. If the store was sampled inside 3 months, stop and report the date of the last samples.
- If a **Pending sample box order already exists** for the store, do not create a second one. Report the existing order number instead.

## What goes in the box

Every line is a sample line in Distru: `isSample: true`, `priceBase: 0.01`, `priceTierMode: "NONE"`. Never full price, never $0.

### 1. Brand pre-rolls — 5 units per brand

For each of these five brands, add **5 units total**:

- Chopsticks
- Sushi Hash
- Smack
- O-Yeah
- State of Mind

Rules:
- **1G singles only.** Draw from the brand's 1G single SKUs. **Chopsticks exception:** the Chopsticks unit is a .5g 2-Pack (1g total); it counts as the brand's 1G unit, the same as any other brand's 1G single.
- **Spread across strains.** Start with 1 unit each of up to 5 different in-stock strains. When fewer than 5 strains have stock, top up to 5 units by adding extra units of the available strains, highest `quantityAvailable` first. The brand total is 5 units whenever stock allows.
- **Cap by live stock.** Use live `quantityAvailable` from `distru-search-products`; never plan from a stale catalog copy. If a brand cannot reach 5 units, add what exists and name the shortfall in the report and in the order's internal notes.
- **No multipacks.** A 4-pack, 5-pack, or any other multi-unit pack is never added as a sample. The only exception is Bryce's explicit direction for one specific order; an exception applies to that order only and is noted on the order.
- **Never sampled:** Smack flour, Chopsticks flour, and Champs in any form. Champs is excluded from sample boxes entirely, joints included.

### 2. Nom Nom — on every box

- **1 unit of Nom Nom Hash Rosin Infused Gummies.** When more than one rosin flavor is in stock, default to the flavor with the largest `quantityAvailable`.
- **1 unit of a mood-based Nom Nom pack** (Energy, Balance, or Sleep). Default to the mood line with the largest `quantityAvailable`.
- Do **not** add the Nom Nom Uninfused Sample Packs SKU. It is a different program and not part of the box.

## Order defaults (Bryce, 2026-12-01)

Every sample box order this skill creates is built the same way:

- A **new, standalone sales order** containing only the sample lines. Never add sample box lines to an existing order.
- **Status: PENDING.** The skill creates the order in Pending and never moves it past Pending.
- **Owner: Laura (Do Not Pack) Mock Order Keep Pending** (`usr_31983`, laura+1@piccplatform.com). This is a holding owner: it keeps the order out of packing until a rep claims it. Resolve the exact user with `distru-search-users` at run time (search "Mock" or "Laura"); the skill never assigns the order to a rep. (Bryce, 2026-12-03: this replaces the former PICC DO NOT PACK - RESERVATION default.)
- **Customer:** the store's company record. Set the shipping and billing locations to the store's location on file (`distru-get-company` with `includeLocations`). If the store has no location or no active license on file, stop and report that instead of creating the order.
- **Inventory location:** the location that holds stock for the chosen SKUs (check `activeQuantitiesByLocation` on the product results). Set it as the order's `locationId` so every line has a stock source.
- **Internal notes:** state that the order is a sample box built to the Sample Box Policy, and name any brand that came up short and why (out of stock, fewer strains than slots).
- **No invoice.** This skill does not create an invoice for a sample box order.

## Workflow

1. **Find the store.** `distru-search-companies` for the store; confirm the exact company record. Read it with `distru-get-company` (`includeLocations`, `includeLicenses`) for its location and license.
2. **Check eligibility.** Pull the store's sales orders. Confirm no samples in the last 3 months and no Pending sample box order already open. If either check fails, stop and report.
3. **Pull live stock.** `distru-search-products` for each of the five brands and for Nom Nom. Keep only 1G single SKUs (plus the Chopsticks 2-Pack) with `quantityAvailable` of 1 or more, and the Nom Nom rosin and mood SKUs.
4. **Build the line plan.** Per brand: 1 unit each of up to 5 in-stock strains, topped up to 5 units across the available strains when there are fewer than 5. Add the 2 Nom Nom lines. Record any brand that cannot reach 5 units and why.
5. **Create the order.** `distru-mutate-sales-order` with `action: "CREATE"`, the customer, status PENDING, owner Laura (Do Not Pack) Mock Order Keep Pending, the store's shipping/billing location, the inventory location, the internal note, and one row per line (`productId`, `quantity`, `priceBase: 0.01`, `isSample: true`, `priceTierMode: "NONE"`).
6. **Verify and report.** Re-read the order with `distru-get-sales-order` (line items included) and confirm from the re-read, not the write response: status Pending, owner Laura (Do Not Pack) Mock Order Keep Pending, every planned line present with the right quantity, $0.01 price, and the sample flag set. Report the order number, the full contents by brand, any shortfall, and the order total to the person who asked. **Always include the Distru order link** (`https://app.distru.com/orders/<order-uuid-without-so_-prefix>`) so Bryce can open it, review it, and release it himself.
7. **Update the lead status.** Once the box is created, apply the lead-status rule in the next section and report what changed (or that nothing needed to change).

## After the box: lead status (Bryce, 2026-12-03)

Lead status definitions (typical usage):

- **Hot Lead:** the store has received samples within the last 3 months.
- **Warm Lead:** the store's last samples were more than 3 months ago, or it has never been sampled but contact exists.
- **Cold Lead:** no samples and no contact.

Rule: when a sample box is created for a store, check its status in the CRM. If the store is a **Cold Lead or a Warm Lead**, set it to **Hot Lead** in **both** the Notion CRM and the PICC Web App. If the store is **already a customer**, leave its status unchanged; customers are not moved to Hot Lead.

## Guardrails

- The skill creates the order and stops. Moving a sample box out of Pending, changing its owner, and releasing it for packing are the rep's steps in the Sample Box SOP, never the skill's.
- One box per store per eligibility window. Re-running the skill for a store with a Pending box reports the existing order instead of duplicating it.
- Stock and store facts are read live on every run. The skill carries no order numbers, stock snapshots, or store-specific facts.
- An out-of-stock brand is reported, never substituted: no multipacks, no flour, no Champs, and no strain from another brand to fill the slot, except on Bryce's explicit one-order direction.

## Canonical home

This file, in the Picc-web-app repo under `skills/`, is the single source of truth for this workflow. Changes are made there first, by pull request, and the Rep Copilot Space's copy is updated to match in the same piece of work.
