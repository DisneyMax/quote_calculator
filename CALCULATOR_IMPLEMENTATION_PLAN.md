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
3. **Implemented.** Compatible unit changes preview purchase quantities, stock ranges, and low-stock thresholds before saving. Purchase cost, historical movement units, and finalized quote snapshots are preserved. Linked drafts and recipes can preview and apply unit conversions through Review current rates.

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
- Outstanding balances include accepted and completed jobs across all dates. Deposits are considered due upon acceptance and remaining amounts upon completion. Only amounts outstanding after their due day are overdue. Unscheduled work remains in the calendar. Shipping counts jobs with at least one pending shipment due through today.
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
