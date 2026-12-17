# Local bookkeeping workflow

Use **Bookkeeping** in the same browser profile and origin as your saved orders. Start with a JSON backup from **Settings → Data & backup**. Imports, receipts and backups may contain private financial and customer information. Keep exported copies private.

## Review supplier documents

1. Open **Material library → Import materials** and select supported supplier PDFs. File selection only prepares a preview. Download the PDF from its row if you need to verify a value.
2. Check each order, total, transaction date and payment evidence. Set a default account for the batch. An individual account overrides it. The calculator suggests the transaction date for a positive total explicitly marked paid. Edit it to the actual payment date.
3. **Confirm purchases** saves the reviewed batch. Missing identifiers, incomplete payment details and conflicting evidence require review. Matching supplier and order numbers share a purchase. Repeated copies of the same file add nothing. A new attachment on an existing posting preserves the prior payment until reviewed. An order without a number is identified only by the exact PDF, so check for a related purchase before confirming.
4. **Cancel purchase import** discards the pending bookkeeping preview. Material drafts have separate save and discard actions. Neither confirming purchases nor cancelling them receives stock. Use the purchase order for tracked deliveries.
5. Check the material row for **Purchase recorded**, **Needs review** or **No expense recorded**. The first status means a record exists and can include an unpaid invoice. Open that record directly or use **Order history** to inspect a previous supplier order.

## Import one month

1. In **Accounts & import**, add a unique nickname per physical account. Choose checking or credit card. Use this same nickname for the transaction account or payment method when possible.
2. Choose the account and load its Chase CSV. For checking, the required headings include Posting Date, Description and Amount. For cards they include Transaction Date, Post Date, Description and Amount. Use signed amounts in workspace currency. Negative amounts represent outflows or card purchases. Positive amounts represent deposits, credits or card payments. No currency conversion takes place.
3. Check dates and signs in the preview. It shows accepted, rejected, duplicate and potentially overlapping rows. Import preserves account, file name and digest, CSV record number, source description, dates and available reference fields. Keep original bank files separately.
4. Open **Inbox**. For repeated transactions across different files without stable IDs, compare the earlier imports before choosing Keep as separate or Exclude duplicate. Same-file repeats are preserved on initial import. Matching IDs and normalized file hashes are checked per account. Files with changed IDs or descriptions require attention.

## Review and classify

- **Match record** connects evidence to an existing register entry. Check the direction, amount, account and dates. A job deposit already recorded in the calculator must be linked to the existing payment. Record any missing customer payments in Quotes and jobs before matching them. For unconfirmed supplier invoices, review the actual purchase and paid date first.
- The candidate window is seven days from the transaction or posting date. Bulk approval requires one candidate in both directions, with additional account, reference and date checks. Review unmatched or ambiguous lines manually. Pair card payments as transfers to avoid counting the same purchase twice.
- **Create transaction** posts a new entry. Use it only when no matching payment or purchase exists. **Undo match** removes the connection, retains the posted entry and records the correction. Relink the original instead of posting it again.
- Use **Rules** to suggest categories from description text. A mixed-vendor rule or overlapping rules require manual category selection. Enter splits on separate lines such as `Materials = 70` and `Equipment = 30`. The sum must equal the full amount.
- Use **Quick receipt** for new expenses. Text PDFs may suggest the first line, a recognizable date and a single labeled total. Check every field. Photos and scanned PDFs need manual entry. For an existing purchase, attach evidence through its register details. Mark purchases made with personal funds as paid personally. They remain in category reporting and stay out of business-account cash activity.

## Close the period

1. In **Reconciliation** select the account and inclusive posting dates. Enter opening and closing statement balances. For a credit card, enter amounts owed as positive numbers. A purchase increases the balance owed and a repayment reduces it.
2. Compare the imported activity difference with the linked difference. Resolve pending activity, outstanding register entries assigned to that account and unverified links. Review the actual source statement even when the net difference is zero. The tool cannot identify offsetting omissions from balance totals alone.
3. Save the balanced period. Prior reconciliations can be reopened. Changes to linked lines can flag a prior snapshot for review. A saved reconciliation does not prevent later edits.
4. Use **Transactions** to filter by account, month, dates, category, vendor, customer, job or match status. Export register and category CSVs. In **Overview**, select the reporting month to inspect totals. The evidence package uses the Transactions filters independently of the overview month. Set the register dates to a full year for annual evidence. The JSON file includes entry details, source references and base64-encoded original supporting files.
5. Export a full workspace backup separately. Restore into a clean browser for testing. Distinct bank histories cannot be automatically merged. This prevents orphaned matches and duplicate records.

## Current limits

The test data is synthetic. Verify a sanitized real export for each Chase account type before relying on the parser. A single import is limited to 3 MB and 5,000 rows. Browser storage quotas still apply. This release has no live bank connection, marketplace payout importer or image OCR.

## Payment requests and collections

A sent request records an amount, prior net payments, request type, recipient and dates on the order. Reminders retain its deadline and reduce the requested amount by intervening payments. The latest confirmed request sets the active target. History stays available on the job. Only recorded payments or refunds affect the cash register. Overdue totals use unpaid requested amounts, while outstanding balances include the whole accepted or completed order balance. No sent dates are inferred for older jobs.
