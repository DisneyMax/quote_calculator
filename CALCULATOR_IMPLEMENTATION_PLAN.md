# Dacha Craft calculator implementation plan

The December 15 implementation brief adds storage safety, scheduling, bookkeeping, and a richer forecast. The existing UI/UX tracker records the completed baseline. This plan covers the remaining work in dependency order.

| Phase | Status | Deliverable and acceptance check |
| --- | --- | --- |
| 1. Storage and material units | Verified | Serialized workspace writes, legacy migration, conflict review and reapply, backup review, and compatible unit conversion. |
| 2. Production calendar | Verified | Add a Calendar view under Monthly plan. Link accepted jobs and shipments to Quotes and jobs. Calculate local ship and start dates from delivery, transit, pickup and shop days. Add overrides, blockers, overdue work and weekly capacity warnings. Verify Friday delivery yields Tuesday shipping, Saturday and Monday sessions yield a Saturday start, and a Monday material arrival flags risk. |
| 3. Bookkeeping and supplier imports | Verified | Add a review inbox, transaction register, event-date payment and refund links, supplier-order reconciliation, and durable attachment storage. Keep inventory consumption and quote estimates outside the cash register. Verify payment reconciliation, duplicate order and invoice handling, export, and attachment restore in an empty browser profile. |
| 4. Monthly sales forecast | Verified | Extract and regression-test the existing forecast. Add named channel and product costs, allocation reconciliation, acquisition assumptions, and event capacity. Verify legacy totals and that expenses appear once in the monthly statement. |
| 5. UI and accessibility | Verified | Review the gaps against the completed UI/UX baseline. Adopt the Quotes and jobs workspace name and verify the new calendar and bookkeeping views alongside quote, inventory, payment, and print workflows. Test keyboard focus, announced feedback, narrow layouts, and reduced motion. |

## Phase 1 sequence

1. **Implemented.** Workspace versioning, validation of record collections, and persistence live in a testable module. All calculator writes use the existing browser storage key, a revision, and an exclusive Web Lock around read, compare, and write.
2. **Implemented.** Backup previews distinguish additions, identical records, and conflicts. Reviewed replacements are available for recipes, plans, and customers. Quotes and materials preserve existing payment and stock history. The conflict dialog can reapply edits to records that did not change. For overlapping edits it keeps the current form open and offers to open the latest workspace in another tab for manual re-entry.
3. **Implemented.** Compatible unit changes preview purchase quantities, stock ranges, and low-stock thresholds before saving. Purchase cost, historical movement units, and finalized quote snapshots are preserved. Linked drafts and recipes can preview and apply unit conversions through Check for price changes.

On December 15, six automated tests passed. Isolated Edge checks verified a stale payment cannot overwrite a new one, a stale draft can reapply after an unrelated payment, and clean Saved work refreshes. A legacy restore preserved the order ID and its $150 balance, while a reviewed customer update preserved the conflicting payment record. Converting 4 sq ft to 576 sq in preserved purchase cost, stock history, and the finalized quote snapshot. A linked draft converted only after explicit review. Phase 2 adds a regression for conflicting schedule writes.

## Phase 2 verification

On December 15, the combined calendar and workspace suite passed 10 tests. Isolated Edge checks covered an accepted job awaiting dates, estimated start and shipping deadlines, late supplies, marking production started, schedule persistence, weekly capacity warnings, and navigation to Saved work. Automated cases covered weekends, overrides, multiple destinations, incomplete estimates, overlapping workloads, and stale schedule writes.

The calendar uses local date labels, Monday–Friday transit days and configurable pickup and shop days. It estimates one session per shop day, adds active labor and machine hours sequentially, and distributes capacity evenly across the planned sessions. Passive time is entered in calendar days. Carrier holidays require manual overrides.

## Phase 3 verification

December 15 · 12 tests passed, including cash reconciliation, duplicate supplier orders and stock movements. Disposable Edge checks recorded $100 against $225, refunded $25, and confirmed $150 outstanding. An expense document exported with its SHA-256 digest was restored through backup review in a fresh profile and read back byte for byte. A second tab refreshed after a transaction. Supplier parsing is best effort. Confirm invoice totals, missing fields and payment dates in Needs review. Generic tables affect inventory only. Reconcile statements manually against the filtered net change.

## Phase 4 verification

December 15 · 15 automated tests passed. Verified the legacy $300 revenue example before and after extraction, including $265 operating profit and $255 planned cash. Tested cent allocation, channel-only advertising, missing acquisition counts and event capacity. Edge saved a $10 channel expense with two acquired orders and displayed $5 per acquisition. Costs split by order count within the selected group. Event capacity uses manually entered hours and sequential labor plus machine time.

## Phase 5 verification

December 15 · All 17 automated tests passed, including split stock receipts and exclusion of selling costs already covered by quotes. The browser checks used disposable Edge profiles on localhost. At 375 CSS pixels with reduced motion enabled, all seven workspaces fit the viewport. Checked keyboard tab selection, job menu focus and Escape, blank-quote price guard, CSV leather import and picker weight, $225 unpaid completion, partial payment, refund, and customer versus internal previews. Both print flows produced PDFs. Register and category CSV checks passed. Repeated import of the supplied BuckleGuy confirmation and invoice produced one purchase with two documents and six material drafts. A combined check covered invoice review, saving a forecast and reconciling a refund.

Remaining manual checks include listening with a screen reader, physical print layout, and real statement reconciliation. Filter by statement dates before comparing cash. Only reviewed, paid entries count in cash. Legacy payments remain in Needs review until confirmed. Source files live in browser storage and travel with JSON backups, not CSV exports.

## Verification and rollout

- Use disposable browser data. Run focused regressions for quote totals, stock, payments, backup merges, schedule calculations, duplicate supplier imports, and forecast allocations as each phase lands.
- Close older calculator tabs before testing the new storage code. Tabs still running the previous version do not participate in the new lock.
- Record verification alongside each phase before moving to the next dependency.

## Exploratory follow-up · December 15, 2026

The five phases above cover the original release. The follow-up below tracks additional work identified in CODEX_EXPLORATORY_FOLLOW_UP.md. The original 17 tests and four new regression tests passed. Browser verification used isolated Chrome profiles. Live data and real bank statements were excluded.

| Order | Work | Status | Acceptance check |
| --- | --- | --- | --- |
| 6 | Bookkeeping review | Verified | A confirmed purchase affects cash once across both document orders and retries. |
| 7 | Calendar triage | Verified | Active work, date risks and outstanding shipments are discoverable without completed-job clutter. |
| 8 | Stale-save recovery | Verified | Two Chrome tabs preserve concurrent edits and prevent duplicate payments and receipts. |
| 9 | Backup restore with supplier files | Verified | A fresh profile opens the restored PDFs and reconciles the original records. |
| 10 | Forecast selling costs | Verified | Legacy totals survive save and reopen, and new allocations reconcile to the cent. |

Use disposable browser profiles throughout. Record the browser, fixture, expected and observed results, automated test count, and unresolved issues after each phase. Keep the original verification history intact. Before relying on Bookkeeping for month-end close, require the cash checks in Phase 6 and both browser checks in Phases 8 and 9 to pass.

### Phase 6 · Make review actionable

**Verified December 15.** 18 tests passed. Chrome imported a BuckleGuy confirmation, confirmed payment, then imported the invoice. One matched purchase retained its cash effect through review and reconfirmation.

**Before implementation.** The register already filters Needs review. Its count is plain text. Supplier reports retain extracted totals and evidence, but a second distinct document resets review and statement matching. The cash calculation excludes rows awaiting review, so a confirmed payment can disappear from the register totals.

- In books.mjs, separate pending supplier evidence from the confirmed payment. Preserve the confirmed amount, payment date and matching state when new evidence arrives. A financial correction must be explicitly confirmed and require a new statement match. Keep both original files and the previous values available for comparison.
- In app.mjs and index.html, turn the count into a keyboard-accessible control that preserves other filters. Show the reason, source, evidence and next action for purchases, legacy payments and completed jobs lacking history. Make undated purchases discoverable even when dates are missing. Show conflicting fields side by side and distinguish confirming an unpaid invoice from confirming payment details.
- Test both import orders, identical reimports, conflicting totals, missing payment dates, a late invoice after payment, and repeat confirmation. Assert one purchase, no duplicate stock, zero cash before payment confirmation, and exactly one cash effect afterward. Verify the register and CSV agree.

### Phase 7 · Prioritize active production

**Verified December 15.** 19 tests passed. Chrome verified active undated jobs, navigation to the job and completed history. Automated tests covered Monday and Sunday boundaries, shipment status, blockers and started jobs.

**Before implementation.** The calendar already calculates deadlines, readiness, workload and a rolling seven-day agenda. Job schedules lists accepted and completed jobs together.

- Extract a date-driven summary in calendar.mjs. Use local Monday through Sunday, consistent with weekly capacity. Keep the rolling agenda separate. Show Start this week, Ship this week and Blocked with job links, shipment labels and plain-language reasons. Explain risks with both dates when available.
- Default the schedule list to active jobs, including accepted jobs awaiting dates. Add completed history. Keep outstanding scheduled shipments visible after production ends, without adding completed production back to workload. Distinguish missing estimates from confirmed blockers.
- Test Sunday and Monday boundaries, already-started jobs, late supplies, multiple destinations, shipped and delivered items, and an undated completed job visible only in history. Verify keyboard navigation to each job and back.

### Phase 8 · Recover stale edits safely

**Verified December 15.** 19 tests passed. Two isolated Chrome tabs preserved concurrent payment and schedule writes in both orders. Tested competing schedules, keeping inputs, overpayment correction, explicit retry and an unrelated stock receipt. A background-tab dialog delay was fixed and retested.

**Before implementation.** Web Locks and revision checks protect saves. Unrelated edits can be reapplied. Concurrent changes to the same job currently require manual re-entry, even when one tab edits a schedule and the other records a payment.

- In workspace-store.mjs and app.mjs, compare the original, latest and proposed values. Show the job, payment changes, updated balance, schedule differences and affected stock. Preserve entered values on cancellation, failed validation or another intervening save.
- Reapply disjoint changes to the latest record only after review. Revalidate the new balance, stock and schedule inside the existing save flow. For overlapping edits, require an explicit choice or correction. Keep event identifiers stable on retries and never replay an already recorded movement.
- In two Chrome tabs on one disposable profile, test payment versus schedule in both save orders, competing schedule edits, two payments exceeding the balance together, an unrelated stock receipt, and a repeat retry. Reload both tabs and compare event IDs, balances, stock history and dates. Confirm the losing form retains its values.

### Phase 9 · Prove full backup recovery

**Verified December 15.** 20 tests passed. Two disposable Chrome profiles verified actual BuckleGuy PDF import, stock receipt, schedule, $75 partial payment and in-memory transfer of the UI backup. Restored one job, one payment, one movement and two hash-verified PDFs. Both opened with PDF.js. Verified links, dates, $150 balance after reload, duplicate backup and supplier imports, and rejection of missing and damaged attachments.

**Before implementation.** JSON backups include IndexedDB file bytes and SHA-256 verification. Earlier checks covered a small attachment and supplier parsing separately. They did not establish that a complete supplier order can be recovered and opened after a browser restore.

- In books.mjs and the backup UI, validate referenced files before applying records. Name any missing, corrupt or unreadable document and its purchase. On failure leave the existing workspace usable. Report actual restored and skipped jobs, payments, stock movements and unique files separately from existing totals.
- In profile A import the BuckleGuy confirmation and invoice, receive material, schedule a job and record a partial payment. Capture IDs, dates, quantities, balance, purchase links and file hashes. Export from the UI. In empty profile B restore the JSON, open both PDFs, compare their bytes and verify the saved records after reload.
- Import the backup and supplier documents again. Expect no extra transactions, payments, stock movements or files. Repeat with a missing file and a damaged file. Confirm a clear error and unchanged existing records. Keep customer data, supplier PDFs and test backups out of Git.

### Phase 10 · Consolidate forecast selling costs

**Verified December 15.** 21 tests passed. Chrome imported an older plan with $5 shared selling costs, saved it and reopened it with $445 operating profit intact. A $10.01 channel expense reduced profit to $434.99. The exported CSV showed the expense once and $15.01 in total additional costs.

**Before implementation.** The shared amount is stored as plan.marketing and already participates in allocation. The editor separates it from named selling costs. Copying it into the named array would charge it twice.

- Move the shared amount into the same editor as named lines while retaining its existing storage field. Label the allocation basis and display the combined additional selling cost, excluding fees and shipping already covered by quotes. Keep channel and product contributions visible.
- In forecast.test.mjs and the browser, compare a legacy plan before editing, after saving and after reopening. Preserve revenue, contribution, operating profit and cash. Add a channel-only expense, verify a single statement deduction, reconcile allocations including rounding, and compare CSV totals. Check zero orders and excluded expenses.

## Phase 11 · Business dashboard

**Verified December 15, 2026.** Dashboard is the default workspace. The financial cards open the source register or job filters. Today's priorities link to due production, pending shipments, overdue payments, low stock and bookkeeping review. Quick actions reuse the quote editor, payment flow, expense form and material library.

- Month-to-date figures use reviewed cash events through today in local time. Revenue excludes collected sales tax and nets customer refunds. Expenses include processing fees and deduct supplier refunds. Net cash includes tax collected.
- Outstanding balances include accepted and completed jobs across all dates. Phase 28.8 uses the due date on the recorded request for overdue calculations. Only amounts outstanding after their due day are overdue. Unscheduled work remains in the calendar. Shipping counts jobs with at least one pending shipment due through today.
- 24 automated tests passed. Isolated Chrome verified the landing page, all nine links, quick actions, draft preservation, single and multiple outstanding jobs, and desktop and narrow layouts. A $225 order with a $100 payment, $25 refund and $13 expenses produced $75 revenue, $62 net cash and $150 outstanding. No live data was edited.

## Phase 12 · Automatic inventory reservations

**Verified December 15, 2026.** Accepted orders reserve linked materials using full recipe quantities including repeated rows, setup and batch yields. Holds are calculated from saved orders, so reloading or restoring the same order cannot duplicate them. Existing accepted jobs are included. Historical completed jobs are unchanged.

- The material library shows on hand, reserved, available and links to the jobs. Available quantities and lower range estimates drive new quote checks, calendar readiness, dashboard low-stock counts and library filters. A job excludes its own hold when checking requirements. Shortages are flagged without reducing physical inventory below zero.
- Newly completed jobs keep reservations until actuals are saved. Actuals release the hold and optionally deduct actual usage in the same workspace save. Subsequent corrections leave prior stock movements intact. To adjust a previously recorded deduction, use the stock correction workflow.
- 28 automated tests passed. Disposable Chrome verified reserving 3 sq ft, using 2.5 sq ft, leaving 0.5 sq ft and preventing a second deduction. Two jobs requesting 4 sq ft against 3 sq ft showed a 1 sq ft shortage after reload. Saving without deduction released only that job’s reservation and preserved physical stock. Narrow layout checked at 375 pixels.

## Phase 13 · Purchase orders and restocking

**Verified December 15, 2026.** Open Dashboard → Restocking or Material library → Purchase orders & restocking. Suggestions use the lower on-hand quantity plus remaining ordered quantities, less reservations. At or below the low-stock threshold, suggest the minimum whole number of purchase packs that brings projected stock above it. The library purchase quantity and cost provide editable defaults. Check pack sizes when the last purchase represented several packs.

- Review suggestions individually or together by supplier. Drafts do not count as incoming. Mark orders placed externally, track the expected date, export CSV, receive deliveries in batches and cancel outstanding quantities. Incoming stock becomes available only on receipt. Library rates remain unchanged.
- Use the same supplier and order number as the invoice. Matching PDFs are retained for bookkeeping review. Receive the order’s stock through Purchase orders. An order or stock receipt alone creates no payment.
- All 32 tests passed. Chrome verified that reserving 3 sq ft triggered a 3 sq ft suggestion. Ordering left 3 on hand. Two deliveries increased stock to 4 then 6, with one movement per receipt. Checked cancellation, CSV export, duplicate confirmation and invoice imports, and a clean-profile restore of a partial order with two documents followed by receipt of the remainder. No live supplier orders were placed.

## Phase 14 · Actual profitability and pricing insights

**Verified December 15, 2026.** Dashboard → Profitability & pricing ranks products by total profit for completed jobs with recorded actuals. Filter by completion month, channel or product and export matching jobs to CSV. Jobs missing actuals are listed separately.

- Profit deducts owner labor and reflects the full order less recorded sales tax, production, shipping and fees. Outstanding balances are shown separately. Enter actual shipping and fees in job actuals, including zero. Blank amounts use quoted shipping and estimated fees unless a fully paid job has recorded positive payment fees.
- Owner earnings per hour add owner labor back to profit for jobs with owner time. Expand a job to compare usage, change the target margin and start an unsaved repeat quote using recorded usage and the original selling rates. CSV uses the original target.
- All 36 tests passed. Chrome at 375 px verified a $675 unpaid order with $40 production, $5 shipping and $2 fees showed $628 profit. Verified month filtering, numeric negative CSV changes, and a 50% target opening a new $30 per item quote using the original zero fee rate without changing saved jobs.

## Job workflow roadmap after Phase 14

Based on CODEX_PAGE_ROUTES.md and CODEX_JOB_WORKFLOW_IMPROVEMENTS.md. Keep one localhost origin, existing storage keys and immutable issued quotes. Verify each phase with disposable records and the automated suite before continuing.

### Phase 15 · Page routes and direct jobs — verified December 15, 2026
Serve the editor at / and /quote, plus /dashboard, /quotes, /materials, /shop-rates, /customers, /bookkeeping, /plan and /plan/calendar. Use native links, history and current-page markers. Add /quotes/<id> with balance, schedule, stage actions and a missing-job fallback. Connect calendar, customer history, books and job lists. Check nested reloads, unknown paths, same-name jobs, keyboard, modified clicks, cross-tab storage and canceled edits.

Chrome verified direct loads of all ten page paths, nested assets, 404 handling, browser history, keyboard navigation, modified clicks, two same-name quotes, a missing job, calendar-to-job navigation and a second tab receiving draft changes. Switching pages retains the editor. Canceling a replacement preserved both the URL and draft. All 36 automated tests passed.

### Phase 16 · Today — verified December 15, 2026
Extend the Phase 11 dashboard with a local-date queue of upcoming starts and shipments, known overdue balances and bookkeeping reviews. Reuse schedule, payment and review rules. Route entries to jobs or review actions. Verify rescheduling, payment, completion and review remove stale tasks. Never infer a deadline from an unpaid balance.

Open /today from navigation or the dashboard. The queue covers overdue items, today and six more local dates, with a separate bookkeeping review group. Filter by production, shipment, payment or review. Payment actions suggest only the overdue amount. A stock recording timestamp never substitutes for a completion deadline.

All 38 tests passed. Disposable Chrome records verified direct opening in a second tab, a 375 px layout, filtering, moving a start beyond the window, a completed job retaining its pending shipment, and a simulated next day. Confirming unpaid cleared only the review. Recording $225 cleared the overdue payment. Marking the shipment shipped cleared the final task.

### Phase 17 · Reservation lifecycle — verified December 15, 2026
Audit Phase 12 against competing jobs, requirements changes, cancellation and closure. Preserve unit conversion and incoming purchase tracking. Add missing release paths and shared shortage warnings. Reconcile holds with actual stock in one save. Verify retry, cancellation, partial availability and historical stock integrity.

Accepted jobs use Check materials to edit the total reserved per material or restore quoted amounts. Zero releases a material. Shared shortages identify the gap against confirmed stock. More → Cancel job keeps quotes and payment history, removes active work and releases reservations without issuing refunds. Completed jobs awaiting actuals retain holds until actuals are saved or Release reservations is selected. Actual usage remains based on the original lines and is saved with the stock movement.

All 40 automated tests passed. In a disposable Chrome workspace two orders competed for 3 sq ft. Both flagged the shortage. Editing and cancelling released only the intended amounts, retained a $50 payment and left the issued input unchanged. Verified explicit release and automatic release separately. Saving actuals again after using 1.5 sq ft left 1.5 sq ft on hand with one movement.

### Phase 18 · Shipment tracking — verified December 15, 2026
Extend existing schedule destinations with independent pending, packed and shipped states, carrier, tracking number and shipped date. Preserve deadlines and issued addresses. Show progress on jobs, calendar and Today. Verify a split order with one shipment outstanding, reload and backup recovery, independent of payment and production.

Open Schedule on an accepted or completed job. Each destination retains its own carrier, tracking number, shipped date and deadlines. Newly shipped destinations default to today, with an editable date. Packed work remains active.

All 41 tests passed, including a split shipment backup merge. Chrome verified that shipping East and packing West left only West in Today’s shipment queue. Both tracking numbers and dates appeared after reopening the job. The accepted quote and balance were unchanged.

### Phase 19 · Quote-to-actual review — verified December 15, 2026
Extend Phase 14 with side-by-side estimates, actuals and differences for materials, labor, machine time and profit. Reuse recipe updates with an explicit before/after preview and confirmation. Test 35 extra finishing minutes, cancel and apply. Only future recipes change. Compare issued snapshots and recorded actuals before and after.

Open View job costs on a completed job with recorded actuals. Compare quoted and actual material and packaging costs, labor and machine time and costs, production cost, seller shipping, selling fees and profit. Preview recipe changes appears when an associated saved recipe has matching lines with changed amounts. Cancel leaves the recipe intact. Apply to future quotes updates only the saved recipe.

All 43 automated tests passed. Chrome verified 30 quoted and 65 actual finishing minutes at $25 per hour. The extra 35 minutes increased cost and reduced profit by $14.58. Cancelling retained 30 minutes. Applying loaded 65 minutes into a new quote while the entire saved job, including recorded actuals, remained unchanged.

## Phase 20 · Product catalog and variants

**Verified December 15, 2026.** Open /products. Existing saved recipes are base products. New product opens the quote editor. Enter the name and production costs, then choose Save as recipe. Product details manages SKU, category, default selling price, margin, photo and description. Search by product, variant or SKU and filter by category.

- Add variant stores overrides on the same product. Blank fields inherit the base values. Material substitutions require the same unit. Quantities, labor minutes, price, target, description and photo can vary. Clear affected overrides before removing or changing the basis of a base line.
- Select a customer and quantity and choose Start quote. Quote snapshots carry the product and variant IDs. Completed jobs contribute order value and recorded actuals contribute profit. Applying actual usage from a variant updates only that variant.
- Estimates show current order costs, materials available after holds, labor and machine time, and theoretical weekly output from configured hours before bookings. Review changed line costs and margin. Confirm a suggested price for future orders or keep the current price. A base price change also affects variants inheriting it.
- All 48 automated tests passed, including backup merge, SKU validation, inherited quantities, stock, pricing and variant actuals. Disposable Chrome checks covered a two-color wallet, photo inheritance, SKU search, mobile width, reload, customer selection, separate material deductions and an actuals update from 45 to 65 minutes. Keeping a price suppressed repeat prompts across quantities and another rate change reopened review. Suggested price acceptance affected only the selected variant.

## Phase 21 · Production checklists and time tracking

**Verified December 15, 2026.** Open Quotes and jobs → an accepted job → Production. Labor and machine steps use whole-order estimates from the issued recipe. Add reusable checks in Products → Product details before acceptance, or use Add step on one job. Jobs without timed lines or a template start with a basic checklist.

- Start, pause, resume or check off a step. One labor or custom timer and one machine timer may run together across the workspace. Timers run until paused, including while the browser is closed. Use Time entries to correct or delete sessions before completing a job. The timer bar and Today link back to active production.
- Recording actuals prefills matching cost lines with logged minutes. Untimed recipe lines retain their estimates for review. Extra checklist steps track time separately and never create costs. Saved actuals take precedence over timers. Production progress does not mark orders paid or shipped or deduct inventory.
- All 53 automated tests passed. Disposable Chrome checks at 375 px verified reusable steps, a running timer in a second tab, completion protection, pausing from Today, editing and adding time, and the production shortcut. Two sessions totaled 35 minutes against a 30-minute estimate at $25 per hour. Actual labor was $14.58. A correction to 32 minutes survived reopening with both original entries and the quote intact.

## Phase 22 · Multi-product quotes and orders

Verified December 15, 2026. Start a quote, select additional catalog products or variants under Saved products and choose Add to order. Edit line quantities, prices, descriptions and photos. The first product retains the full recipe editor. Additional products use catalog recipe snapshots. Shared charges and payment terms apply once. Product profits allocate shared amounts by sales value, falling back to quantities for zero sales. Split shipping requires every item to be assigned.

Chrome verified two wallet variants with per-destination allocations, a draft round trip, payment request description edits, a $100 payment against $485, a $385 balance, two receipt rows and stock deductions of two red and one blue. All 56 automated tests passed, including batch costing, split shipment validation, distinct timed steps and shared material reservations.

## Phase 23 · Automatic backups and data recovery

Verified December 15, 2026. Open Settings → Data & backup. Each successful save queues a browser recovery point with customer records, photos, timed work, stock, payments and supporting files. The latest 12 points and one per day for the latest seven backup days are retained. Clearing site data can remove every browser copy. Use Choose backup folder for an optional verified daily JSON file in a dedicated subfolder, or download a portable copy. Folder permission may need renewal. No external destination is selected automatically.

Review a browser point or a JSON file before replacing the workspace. Full recovery checks attachments, protects current records, checks for concurrent changes and reloads the app. Unsaved edits are lost on confirmed replacement. The separate merge workflow remains available.

All 60 tests passed. Chrome verified automatic saves, cancel and confirm recovery, recovery from malformed storage, preservation of previous raw records, supporting file export and rejection of altered file bytes. The multi-item workflow also verified a 50% deposit, itemized PDF draft, reload and recovery point creation. Folder permission and daily file writes used a simulated file handle. A real user folder was not connected.

## Roadmap after Phase 23

Phase 24 is verified. Phases 25–29 cover bookkeeping. The previous roadmap continues at Phase 30. Deliver each phase independently. Record the verification date, tests, remaining limitations and status here after each phase.

| Phase | Status | Outcome |
| --- | --- | --- |
| 24. Business settings | Verified | Configure one maker’s identity, branding and quoting defaults without editing code. |
| 24.5. Automated testing | Verified locally | Document current workflows, link requirements to executable cases, publish local coverage and prepare CI. |
| 25. Bank imports | Synthetic checks passed | Accounts, statement previews and overlap review. |
| 26. Matching | Local checks passed | Match payments and purchases, pair transfers and audit corrections. |
| 27. Expense automation | Local checks passed | Rules, receipts, splits and personal spending. |
| 28. Reconciliation | Local checks passed | Statement close, reporting and evidence exports. |
| 28.5. Unquoted production | Verified | Record complimentary items and standalone usage, deduct stock and include linked costs in actuals. |
| 28.6. Configurable recipes | Verified | Choose compatible materials, split runs and substitute before posting job actuals. |
| 28.7A. Supplier receipt preview | Verified locally | Confirm bookkeeping separately from material drafts and stock. |
| 28.7B. Material purchase status | Verified locally | Show the current order’s status and open the correct transaction. |
| 28.7C. Review navigation | Verified locally | Return to the originating material or advance through a filtered queue. |
| 28.7D. Quick filters | Verified locally | Find unpaid work, packed shipments, unmatched bank activity and missing receipts. |
| 28.7E. Contextual help | Verified locally | Open relevant guide sections without losing edits. |
| 28.8. Collections tracking | Verified locally | Sent requests, terms, follow-up queues and reminder history. |
| 28.9. Dashboard consolidation | Verified locally | One action center and two Planning views. |
| 29. Marketplace payouts | Planned | Batch settlements and integration assessment. |
| 30. Customer portal | Planned | Share a specific quote revision and collect a decision online. |
| 31. Analytics and forecasting | Planned | Use actual sales, costs and capacity to improve the monthly plan. |
| 32. Cross-device sync | Proposed | Keep one workspace consistent across devices while retaining local access and backups. |
| 33. Customer follow-up | Proposed | Manage repeat orders, reminders and consent-based outreach. |

## Phase 24 · Business profiles, branding and configurable settings

**Verified December 15, 2026.** Settings is available at `/settings`. Start with one business per workspace. Existing workspaces retain Dacha Craft’s current appearance and USD amounts. New makers can set up their own business without modifying the application. Keep multiple business accounts, currency conversion and tax automation outside this phase.

### 24.1 · Profile and storage

- Store a versioned business profile in the existing workspace. Include display name, legal name, contact email, phone, optional business address, website and social link. Separate private details from fields explicitly selected for customer documents.
- Provide a Dacha Craft starting profile for existing data with the current logo, Dacha Craft LLC and @dacha.craft. Offer a blank setup for new makers. Leave unknown contact details empty.
- Include settings and logo assets in automatic recovery, portable exports and full restores. During merge, keep current settings unless the user selects a reviewed replacement. Detect concurrent edits using existing workspace protections.
- Verify migration from a Phase 23 workspace and a clean setup. Compare record counts, order totals, payment balances and inventory before and after migration.

### 24.2 · Branding and document previews

- Add logo upload, replacement and removal, a readable accent color, footer text and selectable contact links. Provide a text fallback when no logo is set. Keep product photos separate from the business logo.
- Preview a sample multi-product quote, deposit request and receipt before saving. Support Save changes, Cancel and a confirmed reset of branding only. Mark unsaved changes and protect them when leaving Settings.
- Use shared business details for the app header, browser title, customer documents, print layout, email subjects and bodies, attached PDFs, filenames and exports. Cover the separate PDF renderer in receipt-mail.mjs. Keep internal costs, stock, owner notes and private contact fields out of customer documents.
- Capture the public profile and logo version when a quote is finalized. Preserve the profile for that order’s requests and receipts. Keep legacy issued documents on the original Dacha Craft identity. Retain prior logo assets while documents reference them. Allow a new quote or revision to use current settings.
- Verify a rebrand with two distinct profiles. Reopen an old paid job and compare the original quote, receipt and PDF. Confirm the new branding appears on a new order only.

### 24.3 · Quote defaults and shop preferences

- Configure target margin, default sales channel and fees, quote validity in days, lead time, payment instructions, and optional fixed or percentage deposits. Show calculated expiration and payment split on a sample order.
- Apply defaults to new quotes. Explicit product and variant settings take precedence over business defaults. Manual quote edits take precedence over both. Preserve saved drafts and accepted terms. Do not silently change product prices.
- Link to existing Shop rates and production calendar settings for owner labor, electricity, machine rates, workdays and capacity. Maintain one source for each setting.
- Separate display locale from accounting currency. Start with USD for existing workspaces. Allow supported two-decimal currencies such as USD, CAD and EUR during empty-workspace setup. Lock the currency once monetary records exist. Use the same currency code throughout screens, email, PDFs, CSV and forecasts. Changing display format must preserve numeric amounts. Do not relabel historical prices or mix currencies in reports.

### 24.4 · Release checks

- Validate names, contact links, logo size and format, color contrast, percentages, fee combinations, deposits and expiration dates. Check keyboard navigation, error messages, narrow screens at 375 px and printed pages.
- Test a custom maker profile with a two-product order, two destinations, a 50% deposit, partial receipt, final balance and a later branding change. Compare customer preview, print, email and attached PDF. Check that empty optional fields leave no gaps.
- Run the full automated suite. Use disposable browser records to test conflicting tabs, cancelled changes, backup merge and full recovery including historical logos. Mark Phase 24 verified only after these checks pass.

### Phase 24 verification record · December 15, 2026

- Passed all 67 automated tests, including seven business profile tests. Checked legacy order, payment and inventory preservation, private contacts, default precedence, validation, currency locking, concurrent changes and shared logo storage. Syntax and whitespace checks passed.
- Tested in a disposable Chrome profile at 375 px. Checked keyboard navigation, unsaved changes, cancellation, contrast feedback, the empty profile, EUR formatting and a USD order. Generated a print PDF. Physical printing and external email delivery were not tested.
- Tested two products and two shipping destinations totaling $485.00. Recorded a 50% payment and checked the $242.50 balance. Changed the name and removed the uploaded logo. The earlier quote and payment request retained the original brand, and the receipt preview and attached PDF matched the earlier versions. The next quote used the new business name.
- Checked backup merge with and without opting into replacement, conflicting settings edits in two tabs, and full recovery including historical branding. Repeated logos share local storage. Portable backups include the original images.
- One business per workspace. Existing records default to Dacha Craft and USD. Currency conversion, tax automation and online publishing remain outside this phase. Imported amounts must already be in the workspace currency.

## Phase 24.5 · Automated testing and workflow verification

**Verified locally on December 15, 2026.** See [functionality and acceptance requirements](docs/REQUIREMENTS.md) and [test execution and release checks](docs/TESTING.md).

- All 74 Node tests and 39 Playwright scenarios passed in the final Windows run with disposable browser data. The requirements registry and suite agree on 39 unique case IDs. The route check covered 375 px and 1366 px.
- Estimated combined line reach across all 13 root application modules was 7,315 of 8,123 lines (90.05%). The main UI module reached 87.22%, quote logic 98.01% and bookkeeping 95.92%. The generated HTML lists uncovered lines. Standalone Node coverage uses a different denominator.
- Fixed the dashboard expense dialog being hidden with the Bookkeeping page. Verified entry from both screens.
- Added a pull-request workflow and local report generation. Remote CI has not run. Native file permissions, physical printing, external email delivery, assistive technology and full visual review remain manual. These cases cover the documented workflows without certifying every individual control or combination.

## Bookkeeping automation · December 16, 2026

Extend the existing register, jobs, materials and backup flow. Keep imports local. Source lines are evidence, never automatic postings. Store amounts in integer cents. Keep supplier receipts, inventory movements and job payments independent. Each phase needs unit tests, disposable browser checks and updated requirements.

## Phase 25 · Accounts and Chase CSV imports

**Synthetic checks passed.** Add named checking and credit card accounts, import history, posting and transaction dates, signed amounts, source references and row provenance. Preview accepted, rejected and overlapping lines. Scope IDs to the account. Keep repeated purchases, quarantine ambiguous overlaps and test same-file retries, concurrent saves and restores. Validate against sanitized real checking and card exports when available.

## Phase 26 · Matching and review inbox

**Local checks passed.** Explain candidate amounts, account, direction, reference and date. Match supplier purchases and job payment events once. Pair card payments across accounts, approve only unique high-confidence proposals in bulk, retain correction history and support undo. Verify the $45 purchase, transfer and $75 deposit on a $225 job, including ambiguous alternatives.

## Phase 27 · Expense automation and evidence

**Local checks passed.** Add vendor rules, mixed-vendor review, category splits, refunds, personally paid expenses, owner contributions and withdrawals. Support quick receipt upload and manual review, suggest fields from readable evidence where possible. Flag missing receipts and recurring vendors. Verify exact allocations, no duplicate postings and unchanged physical inventory.

## Phase 28 · Reconciliation and financial reporting

**Local checks passed.** Add account and period filters, opening and closing balances with card-specific signs, unresolved lines and a close checklist. Separate cash movement, outstanding amounts and job profitability. Export the register, categories and linked documents for monthly and year-end preparation. Identify equipment and inventory. Test a full month, missing lines, clean restore and attachment contents.

### Verification · December 16, 2026

- Local Windows and Chrome run passed 80 Node tests and 43 browser scenarios. Estimated combined line reach was 90.35%. The banking module reached 97.83% and the new bank interface reached 91.36%.
- Phase 25 used synthetic Chase layouts. Verified repeat files, account-scoped IDs, overlap review, invalid dates, preserved repeated purchases and conflicts. Real sanitized checking and credit exports remain outstanding.
- Phase 26 paired a transfer without a second expense, linked a $75 deposit to a $225 order and retained the $150 balance after undo. Competing candidates were excluded from bulk approval.
- Phase 27 checked mixed vendor rules, receipt storage, incorrect split rejection, exact allocation and exclusion of personal purchases from business cash.
- Phase 28 checked both balance directions, an incorrect $5 difference and a balanced period. Restored linked records into a clean browser and compared attachment bytes. Distinct bank histories require separate full recovery. Remote CI was not run for these local changes.
- See the [bookkeeping workflow](docs/BOOKKEEPING.md), [acceptance checks](docs/REQUIREMENTS.md) and [testing guide](docs/TESTING.md).

## Phase 28.5 · Unquoted production and inventory consumption

Verified locally on December 16, 2026. All 84 Node tests and 44 browser scenarios passed, including EXTRA.

- Start from Material library, an accepted or completed job, or the job actuals dialog. Select a saved product, variant or individual material. Review editable run totals, reason and optional note.
- Deduct linked material quantities immediately, grouped by material. Block physical shortages and require confirmation for reservation conflicts. Keep run history with rates, costs and stock movement references in the workspace backup.
- Include linked runs in actual production cost, labor, machine use and profitability. Allocate supplemental cost by sales value for multi-item orders, using unit counts for zero-value orders. Keep customer documents and repeat recipes unchanged.
- Standalone runs have no job or automatic cash transaction. Undo production is available in the library history and job actuals. Confirming posts compensating stock movements and removes the run from job economics. History retains the original run and reversal timestamp. Missing materials or unverifiable movements block the entire reversal.
- Undo verification on December 16, 2026 covered cancellation, repeat attempts, later movements, unit changes, leather ranges, labor, payments and reload persistence.

## Phase 28.6 · Configurable recipes

Verified locally on December 16, 2026. All 91 Node tests and 45 browser scenarios passed, including SLOTS. Combined coverage was 90.35%.

- Enable choices per library line from the recipe editor. Save a default and restrict replacements by type and unit, with optional leather weight bounds. Existing recipes stay fixed until enabled.
- Use the same picker for quotes, additional order products, actuals and unquoted runs. Split counts across materials while retaining a single recipe, including fixed labor and hardware.
- Allocate material totals proportionally to finished quantities with cumulative rounding. Use individual rates for costs, inventory holds, deductions, internal details and CSV output.
- Keep job substitutions separate from quoted selections. Lock material changes after stock posting. Keep unquoted reversal history by material.
- Limitations include same-unit selection and proportional allocation of actual usage within a job line. Use separate lines for components with different dimensions.

### Production corrections

Verified locally on December 16, 2026 with 94 Node tests and 45 browser scenarios passing. Combined coverage was 87.75%.

Edit active standalone and job-linked runs in place. Preserve the original job, production date and customer terms. Preview cost and stock differences before saving. Track corrections in stock history, refresh job profitability and undo only the latest net consumption. Review scaled totals for older runs without fixed-cost metadata.

### Automatic recipe price checks

Verified locally on December 16, 2026 with 97 Node tests and 46 browser scenarios passing. The recipe editor checks linked materials and shop rates on load and after edits. It distinguishes current, changed and missing rates and previews the cost and profit impact before applying changes. The selling price remains unchanged.

## Phase 28.7 · Usability follow-up

**A through E verified locally December 17, 2026.** Based on CODEX_USABILITY_FOLLOW_UP.md, DACHA_CRAFT_CALCULATOR_USER_GUIDE.md and the current calculator. Deliver A through E in order before Phase 29. Keep the existing Phase 29–33 numbering. A and B form the first usable release. No changes to historical postings or inventory on upgrade.

### 28.7A · Preview supplier receipts before saving

**Verified December 17, 2026.** Selection stages PDFs in memory. Confirmation commits grouped purchases and attachments independently of stock. RECEIPTS and RECEIPTCONFLICT passed for batch overrides, cancellation, duplicate confirmation, an unpaid invoice, conflicting totals, a failed write and a cross-tab reimport. Missing order numbers use the file digest and require review. Different files without order numbers cannot be reliably combined.

1. Separate parsing from saving. Stage selected files, extracted evidence and material drafts in memory. Preserve CSV/JSON material-only imports. Display rejected files individually. Cancel drops staged data without writing transactions, attachments or stock.
2. Show one row per supplier document with supplier, order number, total, transaction date, editable payment date, account, payment evidence, warnings and proposed action. Distinguish create, attach to existing purchase, duplicate with no changes and Needs review. Show the original document for comparison.
3. Default a payment date from a valid transaction date only with clear payment evidence. Allow one batch account and per-document overrides. Changing the default must retain explicit overrides. An invoice alone does not establish payment. Flag missing or contradictory totals, evidence, dates and accounts.
4. Use books.mjs orderId and mergeOrder against both saved purchases and earlier rows in the batch. Resolve conflicting inputs for the same order together. Preserve confirmed amounts, payment details and matches. Route unresolved evidence to Needs review without silently replacing the prior posting. Do not merge documents with missing identifiers by supplier name alone.
5. Offer explicit purchase confirmation separate from Save ready materials and purchase-order receiving. Recheck the workspace revision before committing, recompute the preview if another tab changed it and prevent double submission. Reuse attachment storage, confirmPurchase, validateEntry and persist. On failure keep the review editable, clean up only newly staged unreferenced files and allow safe retry.

**Acceptance.** Test two accounts and dates, an unpaid invoice, conflicting totals, a missing order number, cancel, failed save, stale tab and double click. Import an order and its invoice together and again later. Expect one purchase per supplier/order, downloadable original PDFs, no duplicate posting and unchanged inventory until separately received. Extend PDF and BULK scenarios and unit tests for order merging.

### 28.7B · Show material purchase status

**Verified December 17, 2026.** POSTING and MANUALCOST passed for two orders on one material, direct and historical purchase access, manual expense updates, and byte-exact PDF downloads after portable restore. The full run passed 102 Node tests and 52 browser scenarios with 88.40% combined coverage. Ran both test scripts directly because npm was unavailable. Browser fixtures used generated BuckleGuy documents. No live supplier records were used.

- Prefer the current source’s supplier/order identity. Use materialSources for historical entries. Show the current order number when available. Avoid falling back to an unrelated older order or manual expense. For manual materials reuse the existing material-expense ID.
- Show **Purchase recorded**, **Needs review** (including pending evidence), or **No expense recorded**. Use descriptive text and a keyboard-accessible link to the exact record or prefilled expense form. Keep past purchases accessible from Order history. Recalculate on save, import and review.
- Verify a multi-order material, identical order numbers from different suppliers, pending evidence, a manual expense saved twice, missing links and long names at phone and desktop widths. Confirm each history link downloads the right receipt and no duplicate expense appears.

### 28.7C · Keep review context

**Verified locally.** MANUALCOST, POSTING and QUEUE cover library focus, historical purchases, invalid submissions, a failed write and completion. The transaction editor opens over the mounted material list. Capture the material ID, triggering control, filter values and scroll position. After save, cancel or Escape, restore focus after rendering. If the original row is unavailable, focus the nearest result or search field. Keep invalid and failed saves in the dialog with edits intact.

Add **Save and review next** in Bookkeeping’s Needs review queue. Preserve ordinary Save. Use the filtered register’s stable row IDs and sort order. Only advance after successful persistence, recompute eligibility, skip resolved rows and show an explicit completion message when the filtered queue empties. Keep unpaid-job actions separate from transaction editing.

**Acceptance.** Check filtered library return after save, cancel and Escape, validation and storage failures, a row resolved by another tab and the last filtered review item. Ensure keyboard focus and scroll survive rerendering.

### 28.7D · Quick filters

**Verified locally.** SHIP, MATCH and MANUALCOST cover packed shipment removal, partial and full payment, browser Back, matching and attaching evidence.

| Shortcut | Inclusion rule | Verify removal or refresh |
|---|---|---|
| Awaiting payment | Reuse Outstanding orders via jobPaymentsDue for accepted or completed jobs with an open balance. | A partial payment reduces the balance. Full payment or cancellation removes the job. |
| Ready to ship | A non-cancelled accepted or completed job with at least one packed destination. | Show remaining packed destinations. Remove the job after the last packed destination ships or is delivered. |
| Unmatched activity | Open imported bank lines in the Inbox. Exclude linked, ignored and possible duplicate lines per banking.mjs. | Match, undo and ignore refresh the list and counts. |
| Missing receipts | Expenses and purchases requiring evidence without a supporting file, including personally paid business expenses. Exclude transfers, customer payments and unpaid-job reminders. | Attaching evidence removes the entry without clearing unrelated review flags. |

Show active shortcuts with text and pressed state, combine with compatible search and filters, and provide a clear reset. Preserve the selection through detail views and Back. Test empty results, conflicting filters, partial payments, multi-address fulfillment and working from a narrow screen.

### 28.7E · Contextual help

**Verified locally.** GUIDE checks 16 targets, keyboard access, nested routes and unsaved edits. The local Help page renders DACHA_CRAFT_CALCULATOR_USER_GUIDE.md. Regression passed 102 Node tests and 54 Chrome scenarios with 88.08% combined line coverage. Dedicated tests for another tab resolving the active queue item and multiple packed destinations in the same filter remain outstanding.

- Serve the guide locally as readable HTML with stable heading IDs and an absolute local path. Explicitly allow the guide route and assets in serve.ps1 and qa/run.mjs. Keep the Markdown as the source, escape content when rendering and verify anchors during tests.
- Map every workspace, including Today, Dashboard, Calendar and Settings, to a relevant section. Add accessible, descriptive Help links beside the relevant Bookkeeping controls. Open in a new tab with an announced destination so unsaved forms and the original route remain intact.
- Verify every link and target from a fresh browser session, nested job and calendar routes, keyboard navigation, and unsaved quote and transaction forms. Check a clean checkout includes the guide and requires no external service.

### Verification and status after each phase

Add matching requirement IDs in docs/REQUIREMENTS.md and browser scenarios in qa/scenarios.mjs. Update docs/TESTING.md and the user guide. Run focused tests and npm run test:all using disposable browser profiles and synthetic documents. Check desktop and mobile layouts. For A–C also exercise backup/restore, attachment downloads and conflicting writes. Record the date, tests actually run, results, remaining gaps and roadmap status after each phase. Keep untested steps marked pending.

## Phase 28.8 · Payment requests and collections tracking

Verified locally December 17, 2026. All 104 Node tests and 56 Chrome scenarios passed with 87.91% combined line coverage. Collections run independently of production stages. One active request per order, with append-only sent and reminder records. A later confirmed request replaces the active collection target while retaining the original record. Payment events determine the outstanding amount, including partial payments and refunds. Unsent amounts never become overdue just because production has finished.

- Payment terms default to immediate with 7, 14 and 30 day options. Each request can override the deadline. Follow-up dates stay internal.
- Sent and reminder actions require manual confirmation. Drafts, downloads and previews have no delivery side effects. Existing records need no migration. No background email service is used.
- Job filters, dashboard shortcuts and Today share the same status calculations. Payment requests never post income or change inventory.
- Automated verification covers the deposit-to-completion workflow, reminder history, duplicate prevention, partial payments, refunds, new shipping charges and document privacy. See docs/TESTING.md.

## Phase 28.9 · Dashboard consolidation

Verified locally December 17, 2026. All 104 Node tests and 57 Chrome scenarios passed with 88.18% combined line coverage. Inspected the populated Dashboard at 1280 and 375 pixels.

The Action center replaces the standalone Today page. A single queue drives the ten priority cards and collapsible task groups. Each scheduled destination counts once. A task can match multiple filters but appears once in the unfiltered list. The seven-day production and shipping horizon supersedes the previous dashboard cutoff. Payment deadlines, order stages and inventory calculations are unchanged.

- /today opens /dashboard#action-center with keyboard focus. The primary navigation now has ten workspaces.
- Dashboard keeps financial totals, quick actions and pricing insights. Payment previews return to the selected queue. Stock and purchasing actions remain available from inventory tasks.
- Planning contains Financial forecast and Production calendar. Existing /plan and /plan/calendar links remain valid.

## Phase 29 · Marketplace payouts and future integrations

**Planned only.** Reconcile payout batches from Etsy, Shopify, Stripe and PayPal against orders, refunds, fees, tracked tax and net deposits. Verify multiple orders per payout, reversals and duplicate files. Evaluate live bank connections only after validating CSV reconciliation. Evaluate optional image OCR, subscription reminders and a dedicated equipment register.

## Phase 30 · Customer portal and online quote approval

**Planned.** The calculator currently runs on localhost. External customer links require a hosted service. Keep the calculator usable offline and make publishing an explicit action.

1. Define the hosting, account access, retention and cost model. Publish only a customer-facing snapshot of a selected revision. Keep the full maker workspace private.
2. Create revocable, expiring links with a mobile preview, downloadable document, item details, shipping, terms, deposit and balance. Allow Approve, Request changes and Decline. Record the decision, timestamp and exact revision.
3. Bring decisions into Quotes and jobs and Today. Acceptance must reserve inventory once. Revisions invalidate older approval links. Approval must never record a payment. Keep payment processing separate.
4. Verify expired and revoked links, access isolation, repeat submissions, conflicting revisions and offline reconciliation. Confirm no internal pricing or other customer records are exposed. Use a test deployment before publishing real data.

## Phase 31 · Business analytics and sales forecasting

**Planned.** Extend the existing dashboard and Monthly plan. Local analytics can proceed independently if hosting decisions delay Phase 30.

1. Compare periods by product, variant, customer and channel. Show sales, profit, margin, owner earnings per hour, quote conversion and repeat orders. Distinguish cash received, booked orders and completed jobs with actuals.
2. Compare forecast and actual results. Suggest future quantities using historical demand and accepted work. Flag insufficient history and avoid counting accepted work twice.
3. Model price, labor, materials, machine capacity and seasonal demand in editable scenarios. Show expected profit, cash needs, bottlenecks and restocking implications. Save scenarios separately from live prices and inventory.
4. Reconcile results against bookkeeping and job costs for refunds, partial payments, cancellations and multi-product orders. Test empty periods and export the underlying figures.

## Phase 32 · Cross-device sync

**Proposed.** Add optional authenticated workspace sync, offline editing, attachment transfer and conflict review. Keep automatic backups independent of sync. Verify simultaneous edits on two devices, interrupted connections and recovery without duplicate payments, stock movements or running timers.

## Phase 33 · Customer follow-up and repeat sales

**Proposed.** Add private follow-up reminders, reorder shortcuts, purchase-history filters and editable email drafts. Separate order correspondence from marketing. Honor customer opt-in and unsubscribe status. Preview recipients and require explicit confirmation before sending. Verify withdrawn consent, duplicate addresses and cancelled orders.
