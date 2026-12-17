# Dacha Craft UI/UX implementation status

This tracker follows the six phases from the December 15 UI/UX audit and incorporates the subsequent UI/UX best-practices review.

## Phase status

| Phase | Focus | Status |
| --- | --- | --- |
| 1 | Saved work and order payments | Verified |
| 2 | Workspace navigation and core quote flow | Verified |
| 3 | Recipe inputs and quote previews | Verified |
| 4 | Job actuals and Material library | Verified |
| 5 | Shop rates and Customers | Verified |
| 6 | Monthly plan and backups | Verified |

Update this file after each phase. Use **In progress**, **Verified**, or **Blocked** as work progresses. Check off delivered items and record the verification date, checks run, unresolved issues, and commit if applicable. Mark a phase **Verified** after its acceptance checks pass. Carry any deferred work forward explicitly.

## Phase 1 · Saved work and order payments

- [x] Rename the checklist **Quotes and jobs**. Show production stage, payment status, and actuals independently. Always show the outstanding balance on finalized jobs, including jobs with zero recorded payments.
- [x] Make job titles open their details. Keep the customer, date, quote total, balance, and actions easy to scan with long titles. Add search and filters for quote stage, unpaid balances, and pending actuals.
- [x] Give each job one primary next action. Keep payment requests and receipts easy to reach.
- [x] Clarify the **More** actions for viewing, editing, and making a copy. Give each action an accessible name. Keep deletion last and explain its effect.
- [x] Show balance due, amount received, and remaining balance in **Record payment**. Add **Use full balance**, common payment methods, and an optional reference.
- [x] Label payment requests as previews and show the revised balance before saving a shipping adjustment.

- [x] Keep each overflow menu anchored to its job row. Support keyboard opening and dismissal, and return focus to the trigger if closing the menu would leave focus hidden.
- [x] After a successful payment save, update the affected job and confirm the amount and remaining balance near the job. Announce the same confirmation to assistive technology.

**Acceptance:** Check a completed unpaid order, a partially paid order, and a paid order with pending actuals. Using the audited $225 job as a test case, verify that a $75 payment leaves $150 due and is reflected in the row. Verify that adding shipping updates the outstanding balance and preserves earlier receipts. Exercise the job menu and payment dialog using only the keyboard.

## Phase 2 · Workspace navigation and core quote flow

- [x] Tighten workspace header spacing. Preserve the cream palette, dark green actions, and serif headings. Place **Quote** and **Saved work** next to each other and identify the active view accessibly.
- [x] Standardize primary, secondary, and overflow actions. Place save feedback near its action, clear stale messages when switching views, and surface field errors where they can be corrected.
- [x] Make **New quote** primary and move the sample under secondary actions. Protect unsaved edits when changing the quote.
- [x] Lead with product and quantity. Keep actual price, suggested price, and margin together. Offer reusable channel presets and a **Custom** option with visible fee assumptions.
- [x] Suppress the blank quote’s price suggestion until there is a cost basis or a deliberate zero-cost choice.
- [x] Verify desktop sticky behavior. Prioritize customer total, estimated profit, and margin versus target. Keep the detailed breakdown below and use **item** consistently.
- [x] Distinguish saving a draft, updating a ready-to-send quote, and finalizing for the customer. Flag missing names or unintended zero totals. Put internal estimates and CSV under secondary actions.

**Acceptance:** Start from a saved luggage-tag recipe, set quantity, review the proposed price, and preview the customer quote. Verify keyboard navigation and that applying a price requires an explicit action.

### Phase 2 follow-ups from the best-practices review

The follow-ups below were implemented and verified in Edge.

- [x] Gate suggestions on a production cost basis or an explicit zero-production-cost choice. Give users an actionable hint beside the suggestion. Verify that shipping, setup, discounts, and selling fees alone do not enable it, and that changing the suggestion never changes the quoted price until applied.
- [x] Make customer total, estimated profit, and margin versus target reachable from the mobile editor without scrolling past the entire recipe. Verify the shortcut or summary leaves inputs and actions visible at narrow widths.
- [x] Place actionable validation messages beside the affected inputs, associate them programmatically, and keep them visible until corrected. Check that draft-save confirmation stays near the action and is announced after a successful save.

## Phase 3 · Recipe inputs and quote previews

- [x] Make starting from a recipe optional. Show the recipe name and distinguish **Save as recipe** from **Update recipe**.
- [x] Add searchable pickers for customers and grouped material, labor, and machine rates. Make leather color, weight, and costing unit easy to scan. Standardize add-action wording.
- [x] Show cost item, usage, unit, scope, rate, and line total in recipe rows. Put scope and yield help beside the relevant inputs and summarize batch settings.
- [x] Preview old and new rates and their draft impact before refreshing.
- [x] Separate customer charges from shop costs. Explain the percentage fee base and summarize multiple-address shipping.
- [x] Put customer save controls beside contact details, mark optional fields, and show the reference consistently. Verify local dates for new quotes and date retention for reopened drafts.
- [x] Preview generated description and inclusion text before replacing it. Clarify lead-time start, show deposit amounts, and keep photo preview, replace, and remove controls.
- [x] Clarify preview return navigation. Mark internal estimates as containing costs and margins and give them a distinct print title or filename where supported. Prioritize the customer total, validity, lead time, and deposit on the customer copy.

**Acceptance:** Explain a rivet line, leather-area line, and labor line directly from the editor. Verify keyboard search and selection, draft rate impact before applying changes, and both printable previews. Confirm the customer printout shows total, validity, lead time, and deposit when provided, and excludes internal costs and margins. Check distinct document titles or filenames where supported and predictable focus when returning to the editor.

## Phase 4 · Job actuals and Material library

- [x] Use quoted, actual, and difference columns for job actuals. Show units once, round only for display, and keep production-cost and profit changes visible.
- [x] Preview material deductions and resulting stock. Explain how to correct recorded actuals without deducting stock twice.
- [x] Put material search and stock filters above the list and surface **Add material**. Separate the material name, variant, stock, and rate used in quotes. Show both the recorded range and the quantity used for costing.
- [x] Group material details and cost/stock inputs. Offer standard units plus **Custom**, preview unit cost, and handle the legacy `meteres` spelling without breaking links.
- [x] List supported import formats beside the picker and put the CSV template next to its instructions. Identify new, matched, and incomplete import rows.
- [x] Keep **Record stock** visible with received, used, and correction actions and a resulting-quantity preview. Move secondary actions into details. Warn before deleting a material linked to a saved recipe.

- [x] Keep the import results area stable while processing. Show an announced loading state and a clear error when an import fails. Replace the loading state with the review rows when processing completes.

**Acceptance:** Test a supplier import with new and matched rows, ranged leather, and multi-material job deductions. Check a slow import and a failed import. Compare projected quantities with saved stock after a successful deduction. If one deduction fails, no stock changes are saved.

## Phase 5 · Shop rates and Customers

- [x] Keep owner labor and electricity together with their units and inline save feedback. Explain how rate changes apply to new quotes, drafts, and finalized quotes.
- [x] Give **Add machine** a dedicated action. Distinguish electrical input from output power and show electricity, maintenance, and replacement cost separately.
- [x] Put customer search and **Add customer** first. Show required fields and flag matching emails before creating a duplicate. Make **New quote** the primary customer action.
- [x] Show dates, amounts, statuses, and receipt links in customer history. Verify that repeat quotes carry the customer forward while clearing old order references and destinations.
- [x] Keep marketing opt-in separate and off by default. Move the opted-in CSV export away from adding customers and show the eligible count.

**Acceptance:** Update an owner rate and confirm a new quote uses it while an issued quote retains its original rate. Repeat a customer order and verify the marketing CSV excludes customers without recorded opt-in.

## Phase 6 · Monthly plan and backups

- [x] Start the plan with **Add an order type** and an actionable empty state. Show items per order × orders per month, monthly items, and the unit price or quote total.
- [x] Group monthly costs and reserves. Show admin hours, rate, and calculated cost together. Keep savings and reserve bases visible.
- [x] Lead with revenue, operating profit, cash remaining, and owner hours. Keep the detailed statement and compact hours breakdown below. Make **Save plan** primary and add **Create a monthly plan** to the empty Saved work section.
- [x] Move JSON backup controls to **Settings → Data & backup**. Keep the browser-storage notice and show what the import will add, merge, or skip before applying it.

**Acceptance:** Build a plan from one saved quote and verify item counts and cash totals. Restore a backup in a separate browser profile and confirm the preview matches the applied changes.

## Cross-phase verification

- Use one prominent action per view or workflow step and labeled overflow for occasional actions. Use tables for comparable records and grouped layouts for related inputs. Keep brand colors and typography, with status conveyed in text as well as visually.
- Use brief motion only when it helps explain a change. Honor reduced-motion preferences, keep calculation results readable immediately, and provide the same information through visible text and announced status.
- Check visible keyboard focus, menu and dialog dismissal, focus return, associated field errors, and save or import announcements. Check narrow layouts and print previews for the same essential information.

- Use a simple luggage-tag quote, a batch quote, a repeat order, a deposit with final payment, and a ranged leather material.
- Check older browser backups and preserve issued documents, payment history, inventory movements, and saved recipe links.
- Test mobile layout, keyboard navigation, import processing, payment requests, and finalization during the relevant phases. These flows were outside the original audit’s verified coverage.
- Confirm that totals reconcile and that changing a draft leaves stock and previously issued documents intact.

## Progress log

| Date | Phase | Status | Verification and follow-up |
| --- | --- | --- | --- |
| 2026-12-15 | Planning | Tracker created | All six phases are queued. Phase 1 is next. |
| 2026-12-15 | Phase 1 | Implemented, verification pending | Passed JavaScript syntax and diff checks. Verified unpaid, partial, paid, and shipping-adjusted balances and retained legacy receipt data in Node. Browser checks for layout, keyboard, and complete payment and shipping flows remain. |
| 2026-12-15 | Phase 2 | Verified | In an isolated Edge profile, started from a saved luggage-tag recipe, changed quantity, applied the suggested price, previewed the customer quote, and verified ready-to-send updates in place. Also checked blank-quote pricing, fee presets, discard cancellation, Tab navigation from product to quantity, desktop sticky summary, and the 390 px layout. JavaScript syntax and diff checks passed. |
| 2026-12-15 | Plan review | Updated | Added payment and menu checks to Phase 1, queued pricing and mobile editor follow-ups for Phase 3, strengthened print and import acceptance, and added shared accessibility and motion checks. |
| 2026-12-15 | Phase 1 follow-ups | Verified | In isolated Edge, recorded $75 on a completed $225 job and checked the $150 balance, receipt, and live confirmation. Added $15 shipping, verified the prior receipt still showed $150, and settled the $165 balance by keyboard. Verified that the paid row still showed pending actuals and that Enter, Tab, and Escape worked in the job menu. |
| 2026-12-15 | Phase 2 follow-ups | Verified | Checked that shipping, setup, discounts, and selling fees alone did not enable a price suggestion. Verified zero-cost opt-in, explicit price application, inline error association and recovery, draft-save confirmation, and sticky totals at 390 px. JavaScript syntax and diff checks passed. |
| 2026-12-15 | Phase 3 | Verified | Verified saved recipe identity, grouped rate search, generation review, draft date, distinct previews, customer privacy, and old/new rate review and application in isolated Edge. |
| 2026-12-15 | Phase 4 | Verified | Verified ranged leather, unit-cost and stock previews, CSV review states, invalid-import recovery, atomic two-material stock deduction, and correcting job actuals without another deduction in Edge. Phase 3 browser checks also passed again. |
| 2026-12-15 | Phase 5 | Verified | Verified machine cost breakdown, shop rate feedback, issued rate preservation, current rates on a repeat quote, duplicate email warning, customer receipt history, cleared repeat-order details, and consent-only CSV export in isolated Edge. |
| 2026-12-15 | Phase 6 | Verified | Verified monthly item counts and revenue, profit, cash, and admin totals. Checked export, cancel, invalid backup handling, duplicate-ID preservation, and preview-to-restore counts in a separate empty Edge profile. Final regression passed payment, mobile pricing, recipe review, customer and internal PDF generation, inventory deductions, shop rates, and customer workflows. |

## Phase 28.7 completion · December 17, 2026

A through E passed local regression. Material expense editing preserves library context. Bookkeeping supports sequential review, and four shortcuts filter jobs and financial records. Sixteen Help links open local instructions in a separate tab. See the implementation plan for verification scope.
