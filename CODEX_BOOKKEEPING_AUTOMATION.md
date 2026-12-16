# Dacha Craft bookkeeping automation

Extend the existing Bookkeeping workspace so one month of Chase activity can be imported, matched, reviewed, and reconciled. Reuse the current transaction register, supplier documents, job payments, review queue, backup, and persistence flow. Preserve existing IDs, balances, evidence, and reviewed records.

## 1. Import Chase activity

- Support Chase checking and credit card CSV exports. Verify the parser against sanitized examples from each account type. Normalize dates, amounts, and signs while retaining source descriptions, account, file, and row provenance. Preview additions, duplicates, and rejected rows before saving.
- Deduplicate per account using a source transaction ID when available. For exports without IDs, detect overlapping imports conservatively. Preserve legitimate transactions with identical dates, descriptions, and amounts. Send ambiguous duplicates to review.
- Keep account activity separate from purchase and payment records. Link a statement line to an existing record or create a categorized transaction through review. Use the existing conflict-safe save path so retries and concurrent tabs cannot create duplicate postings.

## 2. Match and categorize

- Suggest matches using account, amount, date window, direction, and reference. Show the evidence and alternatives. Allow bulk approval for unambiguous matches. Support undo and keep a history of match corrections.
- Match supplier invoices to card charges and recorded job deposits or partial payments to bank entries. A match should preserve the original purchase, job payment, and supporting documents without creating a second expense or payment. Receiving materials continues to update inventory independently.
- Pair checking and credit card sides of a card payment as a transfer. Support refunds, split categories, and transactions paid personally. Track personally paid business expenses without adding them to business bank activity.
- Let users save vendor category rules such as Pirate Ship to Postage. Show which rule suggested a category. Send mixed-category vendors and ambiguous transactions to review.
- Add a quick receipt upload for PDFs and photos. Allow manual entry or suggested vendor, date, and amount when extraction is available. Keep the original file and require a review when extracted details are uncertain.

## 3. Review, reconcile, and export

- Add an Inbox with a reason and next action per item, such as missing receipt, possible invoice match, or multiple matching jobs.
- Let users filter the register by account, month, category, vendor, job, and reconciliation status. Show evidence and links to the source job or purchase.
- Add line-by-line reconciliation by account and statement period. Show unmatched items and the remaining difference. Support checking and credit card opening and closing balances with account-appropriate signs.
- Show payments received, expenses by category, outstanding customer balances, and unresolved entries. Export the register, category totals, and linked supporting documents. Keep equipment and inventory purchases identifiable for preparer review.
- Include imported activity, matches, rules, and supporting files in backups. Verify that a clean restore preserves links and opens attachments.

## 4. Marketplace payouts

Once marketplace sales warrant it, import payout exports and reconcile a net bank deposit against its component sales, fees, refunds, and tracked sales tax. Support payouts covering several orders. Assess a live bank feed after validating the CSV workflow.

## Acceptance checks

- Import one month of sanitized Chase checking and card exports. Reimport identical and overlapping files. Verify that totals stay stable and legitimate repeated transactions survive.
- Match a $45 supplier invoice to its card charge. Verify one expense and access to both sources. Match the card payment as a transfer and confirm it adds no expense.
- Match a $75 deposit against an existing $225 job. Confirm the balance stays $150 and the deposit appears once. Verify an ambiguous match stays pending.
- Verify a split expense, refund, personal-card expense, and vendor rule. Undo a match and confirm the statement line returns to the inbox.
- Reconcile a complete month to a zero difference. Show unresolved lines when a transaction is missing. Restore into a clean test workspace and verify balances, links, and attachment contents.
- Run the existing automated suite and add focused regressions for CSV overlap, transfer pairing, and duplicate posting. Use disposable data for browser verification.
