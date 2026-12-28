# Territory microbusiness pins

Issue #235. Apply only to Territory on mobile and desktop. Recognize the `OCM-MICR-` prefix from the existing CRM license number. Hide these records by default in Territory; an opt-in in Filters includes them with an M badge that preserves existing pin colors and glyphs. Leave all other account types, CRM/sync, schema, and routing APIs unchanged.

Verification: classification and rendering regressions, filter interaction at desktop and mobile widths, project verify and Playwright. Open PRs checked: #234, #232, #225, #223, #219, #217, #215, #211, #189, #135, #82. #215 overlaps Territory UI but is an explicitly non-mergeable draft design review; recheck before merge and rebase if shared files land first.
