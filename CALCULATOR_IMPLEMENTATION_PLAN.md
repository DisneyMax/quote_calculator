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
