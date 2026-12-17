# Testing the calculator

Read [Functional requirements](REQUIREMENTS.md) for the workflow, expected result and matching test ID. The scenarios exercise the local calculator. No business account, real orders, SMTP service or running development server is required.

## Run locally

Use Node 24 with npm. From the project root install the pinned Playwright dependency once. Windows uses installed Google Chrome. On Linux or macOS install Chromium as shown below. An optional CHROME_PATH environment variable can point to another compatible executable.

```sh
npm install --ignore-scripts
# Linux or macOS
npx playwright install chromium
# All platforms
npm run test:all
```

The Codex Windows runtime can also load its bundled Playwright when npm is absent. Direct commands work there.

| Goal | Command |
| --- | --- |
| Unit and domain tests | `node --test *.test.mjs` |
| Node coverage by itself | `node --experimental-test-coverage --test *.test.mjs` |
| Complete browser suite plus combined coverage | `node qa/run.mjs` |
| One case | `node qa/run.mjs '^BALANCE$'` |
| Selected cases | `node qa/run.mjs 'LIFE\|ALLOC\|DOCUMENT'` |

A filtered run leaves the last complete report unchanged. A failed assertion, uncaught page exception, unknown test selection or invalid case mapping returns a nonzero exit code. Every browser run checks that each uppercase case ID in the requirements table exists in the suite and each scenario has a corresponding row. This detects missing links, not whether every sentence has a complete assertion.

## Test design

- [Runner](../qa/run.mjs) starts a loopback-only server on a free port using the application's file list and page routes. It does not use port 8765. Each case gets a new context with its own local storage and IndexedDB. Closing it discards test data. Only explicit conflict and restore tests open additional tabs.
- [Browser cases](../qa/scenarios.mjs) use Playwright locators, file uploads, downloads, form submissions and reloads. The first seven scenarios drive the DOM in the page for longer sequences and draft capture. They complement pointer-driven cases. Some checks open disclosure panels directly, accept a confirmation automatically or inspect stored records. These checks alone do not establish that every action is discoverable by keyboard.
- The LIFE fixture uses two materials with different purchase rates, one product, one variant, two shipments, a half payment, consumption and rebranding. BALANCE separately closes a deposit order with additional shipping, and REFUND reopens a paid order. Verify totals at each step, not just the final stage.
- PDF creates a synthetic text invoice in Chromium. No customer invoices are committed. DOCUMENT decodes an actual downloaded email attachment. The PDF envelope and repeated attachment bytes are checked. A human still reviews visual pagination and client rendering.
- FOLDER uses the browser's origin-private filesystem in place of the operating system folder chooser. Native permissions and persistence across browser restarts require a manual check.
- GitHub Actions runs on pull requests, main pushes and manual dispatch. The [workflow](../.github/workflows/calculator-tests.yml) installs Chromium and uploads the report and failure screenshots for 14 days. Local changes must reach GitHub before the workflow can execute.

## Domain test inventory

| Suite | Rules to preserve |
| --- | --- |
| [Banking](../banking.test.mjs) | Synthetic checking and card formats, duplicate detection, transfer pairing, conflicts, deposit linking, correction history, rules, allocations and period reconciliation. |
| [Books](../books.test.mjs) | Payment and refund accounting, supplier evidence, deliveries, duplicate reconciliation and supporting files. |
| [Business](../business.test.mjs) | Legacy identity, private contacts, immutable issued documents, date and deposit defaults, currency safety, conflict handling and logo storage. |
| [Calendar](../calendar.test.mjs) | Working days, delivery offsets, overrides, blockers, capacity and stale schedule protection. |
| [Catalog](../catalog.test.mjs) | Variant inheritance, SKU validation, rate changes, saved product overrides and variant actuals. |
| [Dashboard](../dashboard.test.mjs) | Current-month totals, overdue balances, production and shipping priorities, review tasks and split destinations. |
| [Forecast](../forecast.test.mjs) | Shared spending, channel and product allocation, capacity, owner time and shipping reconciliation. |
| [Imports and mail](../imports.test.mjs) | Supplier formats, CSV escaping, JSON ranges, file and row bounds, duplicate prevention, Unicode and email injection guards. |
| [Multi-product orders](../multi-order.test.mjs) | Independent batches, shared stock and per-product destination totals. |
| [Production](../production.test.mjs) | Checklists, timer overlap, pause and resume, manual corrections and Today visibility. |
| [Profitability](../profitability.test.mjs) | Actual cost, shipping and fees, weighted margins, hourly earnings and applying future recipe changes. |
| [Purchasing](../purchasing.test.mjs) | Conservative restocking, open orders, partial receipts, compatible units and legacy data. |
| [Reservations](../reservations.test.mjs) | Automatic holds, cancellations, adjustments, unit conversions and release without double counting. |
| [Workspace](../workspace-store.test.mjs) | Legacy migration, conflicting writes, quota safety, merges, recovery retention, restore safety and folder verification. |

### Bookkeeping checks

Run `node --test banking.test.mjs books.test.mjs` and `node qa/run.mjs 'BANK|MATCH|EXPENSE|CLOSE'`. These cases use synthetic data. Compare real sanitized CSV headers, posting dates, signs, repeated charges and statement balances before marking Chase compatibility verified. The CLOSE test uses a disposable browser and compares recovered attachment bytes with the original file.

## Reading the report

Open `test-results/index.html` after a full run. It lists per-case outcomes, source totals and expandable unreached lines. The runner also writes `test-results/results.json`. A screenshot with the failing ID is saved when possible. Remove stale screenshots before archiving a rerun. Generated files are ignored by Git.

[Coverage calculation](../qa/report.mjs) runs the unit tests with Node LCOV output and combines those line hits with Chromium V8 ranges on each main test page. A browser line counts if its first non-whitespace character falls in a counted range. The denominator is all nonblank lines except standalone // comments in the root application modules. Vendor libraries, sample fixtures, CSS, HTML, tests and the server are excluded. Extra tabs and workers are not instrumented. This is an estimate of line reach. It includes structural lines and cannot measure assertion quality, visual correctness or branch coverage. Node's separate percentage uses only the modules loaded by the unit suite and a different line-counting method.

## Release checklist

1. Run all tests from a fresh checkout. Require green unit tests and all browser cases. Review changes in coverage and inspect missed financial paths individually. Treat 80% combined reach and 95% critical logic coverage as review targets.
2. Check keyboard-only navigation and visible focus through forms, disclosure controls and dialogs. Confirm meaningful screen-reader labels, error announcements, text zoom and a narrow touch device. Test widths beyond the automated samples.
3. Use disposable customer information to inspect long names, non-ASCII characters, long descriptions, high-resolution images, many items, multi-page print, PDF attachments and footer links. Confirm the customer copy excludes costs, stock, private contacts and internal addresses. Validate draft handling in the chosen mail client without contacting real customers.
4. Check native backup permissions, disconnect and reconnect, low disk space and recovery after a browser restart using scratch data. Check supplier layout changes with redacted examples. Do not use the live workspace for destructive tests.
5. For a failure, rerun its case, inspect the assertion and screenshot, compare stored quantities and totals with the requirement, fix the defect and run the full suite again. Record any unverified platform or external step in release notes.

## Adding a feature

Add a requirement row with a unique uppercase ID, user action and observable outcome. Add a matching scenario with deterministic fixtures and assertions for both success and rejection when relevant. Add domain tests for calculation boundaries and persistence. Verify reload, old records, private information and mobile behavior when applicable. Keep the project plan and this inventory current.

## Phase 28.5 verification

Run `node --test unquoted.test.mjs` for linked labor and stock costs, duplicate IDs, reservation overrides, insufficient stock, aggregation, backup consistency and multi-product allocation. Run `node qa/run.mjs EXTRA` for the browser path from a library import through a complimentary recipe, job actuals and standalone fractional waste. The scenario checks the original quote input after stock posting. Use the full suite for customer documents and general regression coverage.

The EXTRA browser scenario also checks cancellation, confirmed reversals from both history views, unchanged quote data and reversal persistence. The unit suite verifies restoration of profitability and owner minutes, rounded deductions, converted leather ranges, later receipts, payment preservation, duplicate undo prevention and missing stock records.

## Phase 28.6 verification

Run `node --test configurable.test.mjs` for compatibility, split counts, batch waste, rounding, reservations, actual costs, multi-product orders and variants. Run `node qa/run.mjs SLOTS` to import three leather weights, configure a recipe, check the picker at 375 px, price a mixed order, inspect reservations, change actual stock usage, reload, and post and undo a mixed standalone run.

The browser fixture uses 0.1 sq ft per keychain. Three red at $10/sq ft plus two olive at $20/sq ft cost $7. Switching production to five olive consumes 0.5 sq ft of olive. The original quoted split remains saved. A later standalone run and reversal must return both stocks to their post-order balances.

### Editing production

Run `node --test unquoted.test.mjs` and `node qa/run.mjs "EXTRA|SLOTS"`. Verify that repeated edits apply net changes, maintain job payments and actuals, reject stale or undone runs, and still permit reversal after backup restore. Browser coverage includes standalone and job history, cancellation, replacing lines, changing quantities, changing material, blocking excessive usage and undo after reload.

### Automatic price checks

Run `node --test catalog.test.mjs` and `node qa/run.mjs "PRICECHECK|CUT|REPRICE|RATES"`. Verify empty and custom-only recipes, missing materials, shop rate changes, saved costs, explicit review and cancellation, and unit conversions. The price checker also covers linked rates on additional products and split colors.

### Supplier receipt preview and purchase status

Run `node --test books.test.mjs workspace-store.test.mjs` and `node qa/run.mjs "RECEIPTS|RECEIPTCONFLICT|POSTING|MANUALCOST|PDF|BULK|MATERIALALIGN"`. The browser scenarios generate BuckleGuy PDFs in disposable profiles. Check the payment-account override, payment dates, unpaid and conflicting evidence, cancellation before attachment storage, double submission, failed writes, cross-tab conflicts and independent stock. Compare the downloaded PDFs byte for byte before and after a portable restore. Verify a manually recorded expense can be reopened and updated without duplication.

### Phase 28.7C through E

Run `node qa/run.mjs "POSTING|MANUALCOST|QUEUE|SHIP|MATCH|GUIDE"` in a disposable Chrome profile. Verify focus on return to the filtered library, failed-save recovery, the final review announcement, partial and full payment, Back navigation, shipment changes, attachment removal from Missing receipts, and Inbox matching. GUIDE checks the heading targets and opens new tabs with Enter on job, calendar, quote and transaction screens. The 2026-12-17 full run passed 102 Node tests and 54 Chrome scenarios. MATCH and QUEUE also passed separately after adding payment and storage-failure assertions.

### Customer document photos

Run `node qa/run.mjs "ITEMPHOTOS|DOCUMENT|PRICING|PHOTOS|MAIL"`. Check the single-item card under screen and print media, customer email width, independent prototype and finished photos, multi-item thumbnail placement after reload, mobile overflow and PDF draft downloads.

### Customer PDF export

Run `node qa/run.mjs "LIFE|MAIL|PHOTOS|DOCUMENT"`. The test server uses the same offline renderer as serve.ps1. Compare downloaded PDFs byte for byte with decoded MIME attachments. Extract text and links using PDF.js for each customer document type. Verify the saved footer, product names, social link and absence of internal costs and browser addresses. Also test the PowerShell route on localhost with a disposable browser profile, since the test harness bypasses its process and origin checks.

### Phase 28.8 collections

Run `node --test dashboard.test.mjs` and `node qa/run.mjs "COLLECTIONS|DAILY|FIXED|MAIL|METRICS|PHOTOS"`. The mobile COLLECTIONS scenario sets seven-day terms, backdates a deposit request, checks the attached PDF, records partial payment, follows up on the remaining deposit and clears the final balance. Check that private controls are absent from the PDF, that the workflow stage is unchanged by sending, and that duplicate attempts are blocked. Unit cases cover added shipping, refunds, cancellation, invalid history and deadline boundaries. External mail delivery is manual.

### Phase 28.9 Dashboard and Planning

Run `node qa/run.mjs "ACTIONCENTER|ROUTES|SHIP|TIMER|COLLECTIONS|DAILY|BOOKALIGN|PLAN|SCHEDULE"`. Check all ten card counts at 1280 and 375 pixels, inventory deduplication, group toggles, stock access, returning from a payment preview and clearing filters. ROUTES checks the legacy bookmark, keyboard focus, Planning and browser Back. Shipment, timer and collection scenarios exercise the same actions through Dashboard.
