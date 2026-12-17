# Dacha Craft Quote Calculator User Guide

Open the calculator at http://localhost:8765/. Use this guide to take an order from estimate to shipment, record business spending and payments, and close the month.

## First-time setup

1. In **Settings**, enter your business name, public contact details, branding, and new quote defaults. Check the customer preview to see what appears on customer-facing documents. Set the currency before entering financial records.
2. In **Shop rates**, enter your hourly labor rate and electricity cost. Review machine profiles for the xTool S1 and Bambu Lab A1. Use estimated electrical draw, operating time, maintenance, and replacement allowance to calculate machine cost.
3. In **Material library**, enter the materials you use most often. Include total purchase cost, usable quantity, unit, and stock on hand. Set low-stock thresholds where useful.
4. In **Bookkeeping**, set up your business checking and card accounts before importing account activity.
5. In **Settings → Data & backup**, export a backup and keep a private copy outside the browser.

## Shop rates

Set labor and electricity costs in **Shop rates**. Check the unit and the quantity covered by each rate before adding it to a production recipe.

## Business dashboard

Use the dashboard to check outstanding balances, revenue and spending. Open a metric to inspect its underlying records.

## Today

Open **Dashboard → Action center** for daily work. Old /today bookmarks take you there automatically.

- Select a card under **Today’s priorities** to filter the task list. Choose **Show all tasks** to reset it. Select a group heading to collapse or expand it.
- Production starts and shipments include overdue work and the next seven days, counting each destination separately. Open the checklist, edit a schedule or use **Production calendar** to plan further ahead.
- Preview a payment request, prepare a reminder, record a payment or review bookkeeping entries from the task list.
- Use **Low stock** to record a stock movement and **Restocking** to create or resume a purchase order. One task can match multiple cards, so adding all card counts can overstate the total.

## Daily workflow

| When | Open | Do this |
| --- | --- | --- |
| Start the day | Dashboard → Action center | Check upcoming starts, shipments, open balances, and items needing review. |
| Price an order | Quote | Start from a recipe or build the costs, check margin, and preview the customer quote. |
| Customer accepts | Quotes and jobs | Mark the quote accepted, check material availability, and set the production schedule. |
| Money arrives | Quotes and jobs | Record the deposit or payment with its actual amount, date, and method. |
| Make and ship | Quotes and jobs | Record production and actual usage, review stock deductions, and update each shipment. |
| Buy supplies | Material library or Bookkeeping | Save the materials, record or link the purchase, and receive stock when it arrives. |
| Close the month | Bookkeeping | Match account activity, resolve exceptions, reconcile balances, and export records. |

## Quote editor

1. Choose **New quote** or start from a saved product recipe. Enter the product, quantity, and selling price. Add separate item sections when the order contains different products.
2. Add materials, labor, machine time, packaging, and custom costs. Choose whether each cost applies per order, batch, finished item, or started item. Use batch settings to account for rejects. For leather, use the area calculator and check the cutting allowance and piece count.
3. Enter customer-facing setup, discounts, and shipping separately from your actual shipping costs and selling fees. Review the fee basis. For split destinations, verify the customer shipping total.
4. Check **Customer total**, **Estimated profit**, and **Margin vs. target**. Add a production cost before requesting a suggested price, or explicitly enable zero-cost pricing for a genuine zero-cost item. Applying a suggested price changes the draft selling price.
5. Select or enter the customer. Review the reference, quote date, validity, lead time, deposit, item description, and optional photo.
6. **Save draft** to return later. **Preview customer quote** to check what the customer sees and print or save a PDF. Use the internal estimate to review costs and margin. **Finalize for customer** when the quote is ready, then update its stage as the order progresses.

Use **Check for price changes** to compare current library rates with copied rates. Review the impact before applying changes and save the draft or recipe afterward. Issued quotes retain their original assumptions.

## Products and reusable recipes

Use **Products** to add a product or edit its recipe. Save recurring materials, time, and cost scopes so the next quote starts with the correct assumptions. Keep leather colors and weights as separate inventory records. On an eligible recipe line, enable material choices and set any weight limits. In a quote, choose the color or use **Split materials** to assign quantities across colors. Confirm that the split adds up to the order quantity.

Use a job’s **Quote-to-actual** comparison to find costs worth updating. Review proposed recipe quantities or time before applying them to future orders.

## Quotes, jobs, production, and shipping

Choose **Awaiting payment** for accepted and completed orders with a balance. **Ready to ship** shows packed destinations only. Combine both with a customer search, then use **Clear filters** to see every job again.

- **Find work.** Search and filter by stage, payment status, and actuals. Open the job title for its details. The production stage and payment balance represent separate parts of the order.
- **Accept and schedule.** Record acceptance when the customer commits. Check **On hand**, **Reserved**, and **Available** before starting. Review competing reservations and low stock. Acceptance reserves estimated material. Recording actual usage deducts physical stock.
- **Record time and actuals.** Use **Time entry** to capture work and review the actuals before posting stock. Enter the original order’s material usage and time. Compare quoted, actual, and difference. Review the quantities and resulting stock before confirming.
- **Record extras.** Use **Add unquoted production** for complimentary pieces made for a job. Use **Record unquoted production** in the library for standalone samples, waste, or personal use. Review quantities before recording because the run deducts stock. Use **Edit production** or **Undo production** in history to correct it. Linked extras affect job costs while the customer total follows the issued quote and any explicit balance adjustments.
- **Customer PDFs.** Check the preview, then select **Download PDF** to save a copy or **Print PDF** to open the PDF viewer and use its Print command. **Email draft with PDF** downloads an .eml draft with the same document attached. Open it in a compatible mail app and review it before sending. For Gmail in a browser, attach the downloaded PDF manually. **Open email draft** opens a text-only draft.
- **Product photos.** Quotes use each product’s prototype. In a payment request or receipt, choose **Photo for** on multi-product orders, then upload a finished photo for that item. Repeat for other products. Use **Photo size for this document** to resize all photos on the current request or receipt. The size saves automatically and applies to print and emailed PDFs. Each request and each receipt keeps its own photos. A single photo on an older multi-product document appears beside the first item. Single-product orders show the photo alongside the description, while multi-product orders show thumbnails in the item table.
- **Collect payment.** Use **Record payment** for each deposit or partial payment. Check the remaining balance and use the receipt or payment-request preview as needed. Record refunds explicitly and review the resulting balance.
- **Ship.** Review each destination, mark packing and shipment progress, and enter tracking details where available. For split shipments, update each one separately. If the customer owes additional shipping, use **Add shipping to the customer balance** and check the preview before saving.

### Payment requests and reminders

1. Choose **Settings → Payment terms**. The default is due immediately. You can also choose 7, 14 or 30 calendar days. Changing this setting affects future requests.
2. In **Quotes and jobs**, choose **Preview payment request**. Before completion you can request a percentage or fixed deposit, or the outstanding balance. Completed jobs request the balance including added shipping.
3. Check the recipient, sent date and due date. The email address is optional for other delivery methods. The next follow-up date is private. For an existing request you already delivered manually, set the original sent date and deadline.
4. Send the document in your email app or deliver it another way. Return to the preview and click **Mark as sent**. This records your action. Downloads and drafts never mark requests as sent.
5. Check **Dashboard → Action center** for requests to send, awaiting payment, overdue payments and follow-ups due. A request is overdue the day after its due date. The outstanding orders filter includes accepted and completed jobs even before sending. Older jobs have no inferred sending history.
6. Select **Send reminder** to prepare a reminder for just the unpaid requested amount. After sending, select **Mark reminder as sent**. The original deadline stays in place. Reminders default to another follow-up in seven days. Only one contact for the same request may be recorded per day.
7. Choose **Record payment** after accepting the job. A partial payment reduces the request. When the deposit is covered, the balance waits for completion. If the amount changes, review the replacement prompt. Expand **Payment request history** to see past amounts, dates and recipients.

## Material library and purchasing

Open an expense beside a material or a purchase in **Order history**. Save, cancel or press Escape to return to the same filtered library.

- **Add or edit a material.** Enter a consistent inventory unit, usable quantity, purchase cost, and current stock. For ranged leather quantities, check which quantity drives the cost rate. Use **Duplicate material** when creating another color or weight, and enter its actual stock.
- **Import materials.** Use **Import materials** for supported text-based supplier PDFs or material CSV and JSON lists. Review incomplete or matched rows. Correct missing units or quantities before saving. For generic imports, record the expense separately when you have purchase details.
- **Record an expense.** Use **Save and record expense** on a new material or **Record expense** beside **No expense recorded** on an existing row. Verify the amount, supplier, order and actual payment details before saving.
- **Review supplier PDFs.** After selecting files, check each amount, transaction date and payment evidence. Set a default payment account or enter a different account on individual receipts. Correct suggested payment dates before choosing **Confirm purchases**. **Cancel purchase import** keeps material drafts separate. Receiving stock is a separate step.
- **Find the purchase.** Select **View purchase**, **View expense** or **Review purchase** on the material. Check the order number. Expand **Order history** to find earlier purchases and download their original documents. A recorded purchase may still be unpaid.
- **Receive or correct stock.** Use **Record stock** for received, used, or corrected quantities. Review the resulting balance and link to the supplier order where available. Receiving stock and recording its purchase are separate actions.
- **Plan restocking.** Open **Restock suggestions** or create a purchase order. Review quantities, vendor, expected arrival, and costs. Receive each delivery against its order, including partial deliveries. Check for an existing bookkeeping purchase before recording one separately.

## Customers

Create or update a customer with their name and contact details. Review the quote and payment history before starting a repeat order. Use the customer’s **New quote** action to reuse the contact information, then confirm the details for the new order. Record marketing consent separately and use the opted-in export only for contacts who granted consent.

## Bookkeeping

### Record income and spending

Use **Record transaction** for items without a linked workflow, such as software, postage, equipment, packaging, or other business expenses. Enter transaction date, payment date when paid, category, account, and supporting documents. Use a category split when one purchase covers several types of spending. Mark personally paid business expenses so you can track them separately from business bank activity.

Record quote payments from the job. The register pulls in those payments automatically. Keep the customer total, fees, refunds, and applicable sales tax visible when those details are available. Recording stock or job actuals changes inventory or job costs. Use the supplier purchase or card activity to track the money spent.

In **Transactions**, choose **Needs review** and open an entry. **Save and review next** advances within your filters. Review unpaid jobs separately. **Missing receipts** finds expenses and purchases without a supporting document, including personally paid expenses.

### Import

1. Select the correct account and import its supported statement CSV. Review the proposed additions, duplicates, and any rejected lines.

### Match

Choose **Unmatched activity** for open lines in **Inbox**. Clear filters to see matched, ignored and possible duplicate lines.

1. In **Inbox**, match an imported line to an existing supplier purchase, job payment, or refund. Check amount, direction, account, and date. Create a categorized transaction only when there is no corresponding record.
2. Match both sides of credit card payments or account transfers. For a $45 leather invoice, match the $45 card charge to the purchase, then pair the checking withdrawal and card payment as a transfer.
3. Save rules for recurring vendors such as Pirate Ship to Postage. Review suggestions before approval and use splits for mixed purchases. Undo incorrect matches and review the returned lines.
4. Open **Needs review** for unclear payment details, or invoices whose totals disagree. Review the evidence and confirm the actual account and amount before closing the item.

### Reconcile

Open **Reconciliation** and choose the account and statement period. Enter the statement balances requested by the screen. Resolve unmatched lines and compare the remaining difference with the statement. Review each account separately, including the card. Export the register and category totals, retain supporting documents, and keep inventory and equipment purchases identifiable for your bookkeeper or tax preparer. Export a fresh backup afterward.

## Planning

### Production calendar

 In **Planning → Production calendar**, set delivery, shipping, and start dates for accepted jobs. Enter transit days, buffer, pickup and shop days, production time, drying, and packing. Check the calculated dates and override them when needed. Review material, artwork, and deposit blockers and compare the work with weekly labor and machine capacity.
### Forecast

 In **Planning → Financial forecast**, add saved quotes as order types and enter expected orders per month. Review items, labor, machine time, selling costs, overhead, reserves, and projected cash. Assign named costs to the relevant channel or product, and check that fees already included in quotes appear once. Save the scenario or export CSV.

## Backups and recovery

Records are stored in the browser workspace for the calculator address. Export backups regularly and before major imports. Use the import preview to check proposed changes and conflicts. Test a backup in a clean workspace periodically and open several restored receipt files. If another tab saves first, review the conflict before retrying and check the latest balance or stock to avoid posting twice.

| Problem | What to check |
| --- | --- |
| Suggested price is disabled | Add a production cost or choose deliberate zero-cost pricing. |
| A completed job still has a balance | Check recorded payments, refunds, and any added shipping on the job. |
| An imported material has zero stock | Check whether its order has been received and record the actual receipt. |
| A receipt import still needs review | Compare invoice total, evidence, account, and payment date with the original document. |
| A bank charge looks duplicated | Check whether it matches an existing purchase or is part of a transfer before creating a transaction. |
| A new browser shows no records | Confirm the address and browser profile, then review and import the latest backup if needed. |
