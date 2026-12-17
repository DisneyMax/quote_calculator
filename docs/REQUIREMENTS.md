# Calculator functionality and acceptance requirements

Scope covers the local single-business calculator through Phase 24. Each row describes the user path and the observable result. The first column is also the executable browser case in [scenarios](../qa/scenarios.mjs). Read [the test guide](TESTING.md) for test-layer boundaries and release checks.

## Navigation and daily operations

| Case | How to use it | Required outcome |
| --- | --- | --- |
| ROUTES | Open each main navigation link directly, refresh Settings and use Back. | Exactly the requested workspace appears. At 375 and 1366 CSS pixels the document fits the viewport. |
| METRICS | On Dashboard choose revenue, expenses, net cash or outstanding balances. Open a job and reload its link. | Register or job filters match the selected metric. Job links survive reload. Unknown IDs show a recovery link to the list. |
| DAILY | Use Dashboard shortcuts for expenses, materials and quotes. Complete an unpaid order, check the Action center, record actuals and review Dashboard insights. | The expense dialog and material form are visible. The Action center surfaces work requiring attention. Insights show the completed job and export it. Clearing product filters restores all products. |
| SCHEDULE | Mark a quote sent and accepted. Open Planning → Production calendar. Enter delivery, shop days, work hours, artwork availability and capacity. | Friday delivery on Dec 18, 2026 gives Dec 15 shipping and Dec 12 production start for the test calendar. Late artwork and overloaded weeks are flagged. Reopening retains hours. |
| SHIP | Set a shipment due today, mark it packed and enter tracking. Use Dashboard → Shipments to mark it shipped. | Packed work stays actionable. Shipping clears the task and keeps tracking. Previous, next and today controls navigate months. |
| TIMER | Open an accepted job, add a step, start work, pause from another screen, log minutes and complete the step. | The running indicator disappears after pause. The completed step and 15 manual minutes persist after reload. |

## Inventory, purchasing and rates

| Case | How to use it | Required outcome |
| --- | --- | --- |
| STOCK | Add 4.5 oz leather, filter low stock, receive 0.5 units, search, duplicate into another weight and delete the duplicate. | Leather starts in square feet. Zero is low. Unmatched results disappear. Only the selected record is removed. |
| BULK | Import a JSON row matching a manual record. Skip, include, review and choose the destination. Try a CSV with duplicate headers. | Updates keep the original ID, apply the new cost and add received stock once. A bad file leaves inventory intact. The CSV template contains the cost column. |
| PDF | Upload a text invoice in Material library → Import, review and save. Upload the same invoice again. | Invoice BG123 retains the date, two 25-packs and $20 total. Duplicate order lines do not create a second material. |
| PO | Review restock suggestions, order three units, save as draft, place the order, receive one then the remaining two. | Drafts and orders stay separate from on-hand stock. A partial order remains open and final stock increases by exactly three. |
| HOLD | Accept an order with linked stock. Check materials, override a hold, restore the recipe values and cancel. | Reservations can change independently of on-hand stock. Restoring clears overrides. Cancelled jobs remain searchable. |
| RATES | Set hourly owner pay and electricity in Shop rates. Add a machine with power, maintenance, replacement and lifetime. | Reload retains the $25 hourly rate and 500 W machine profile. |
| MACHINE | Add a 1,000 g spool costing $20, owner time at $30 per hour and a printer rate. Enter 50 g, 30 minutes and 60 minutes respectively. | Material, owner time and machine time remain distinct. Cost includes $1 filament, $15 owner time and printer expense. |
| CUT | Choose leather in the recipe and calculate two 120 × 100 mm pieces. Change the library unit to square inches, review conversion and refresh draft rates. | Usage is approximately 0.2583 sq ft or 37.20 sq in. A 3 sq ft purchase becomes 432 sq in. Converting units preserves production cost. |

## Products, quoting and customers

| Case | How to use it | Required outcome |
| --- | --- | --- |
| LIFE | Import red and blue leather, save a wallet recipe and an Ocean variant with a different material. Quote two base units and one variant for two destinations. Accept, record a deposit, complete the job, post actual costs, change branding and reopen. | Two $150 units plus one $175 unit and two $5 shipping charges total $485. The $242.50 payment leaves $242.50. Red stock falls from 3 to 1, blue from 5 to 4. The old receipt and attached PDF retain their original identity. A fresh quote uses the new identity. |
| REPRICE | Save a product, increase its material cost, search Products, keep the current selling price and start another quote. | The proposed cost change is reviewable. The new quote uses the $54 purchase cost while the chosen price remains $60. |
| BATCH | Configure 13 sales, start 12 for every 10 good pieces, then start four for the last three. Add costs for each started piece, batch, order and sale. | Impossible yield is rejected. The four $1 costs total $32. Setup, discounts, shipping and fees produce $138 charged, $14.80 fees and $89.20 profit. Removing the sale-based line reduces production to $19. |
| PRICING | Load the sample, solve for target margin, export the cost CSV and open internal and customer previews with a prototype image. | A price is available. The CSV includes production costs. Internal detail is visible only on the internal estimate. The customer print layout hides controls and shows the prototype. |
| COPY | Generate and approve the material description and included work, edit the wording, save the customer and repeat from customer history. | Leather and finishing services populate the proposal. Edited wording and the selected customer carry forward without modifying the original order. |
| CONTACT | Add a customer, edit marketing consent, export opted-in contacts, search and start a quote. | Export is disabled without opt-in. The consenting email is exported. Search filters the list and the selected email fills the quote. |
| EDIT | Edit a ready quote, search by product, duplicate it as a draft and delete that draft. | The price updates in place to $150. The original ID survives deletion of the copy. |
| ALLOC | Distribute individual products between two addresses and then intentionally misallocate one. Correct it and request a 50% deposit. | Per-product counts must reconcile even when overall counts match. The corrected request and attached draft use the $242.50 deposit. |
| ACTUAL | Save a product using one clasp, record two used on the job and review recipe changes. Cancel once, then apply. | Cancel keeps the template untouched. Apply updates future usage to two and leaves the original quantity and $75 price unchanged. |

## Payments, documents and finances

| Case | How to use it | Required outcome |
| --- | --- | --- |
| FIXED | Request a fixed deposit before payment. Try the full $100 total and then $35. | A deposit equal to the whole order is blocked. The preview separates $35 upfront and $65 remaining without recording income. |
| BALANCE | Record $40 on a $100 order, complete it, add $12 shipping, request and collect the remainder. | The first receipt keeps its $60 balance. The updated request asks for $72. The second receipt has zero due and bookkeeping includes the job. |
| REFUND | From Dashboard attempt to overpay, settle the full amount, then link a $20 customer refund in Bookkeeping. | Overpayment stays blocked. The $100 payment remains, a negative $20 entry is added and the balance reopens. |
| MAIL | Preview a payment request, edit, clear and restore the item description, then generate an email draft after completion. | Preview and email follow the edit. The original quote remains unchanged and the draft includes a PDF. |
| PHOTOS | Store a leather photo and an open-ended area range, attach a finished photo to a payment request, then remove it. | Material photo and range persist independently of request photo removal. |
| DOCUMENT | Attach a finished-product photo to a receipt and reopen it. Download the email draft and inspect the attachment. | Receipt image persists independently of the prototype. The downloaded message contains a PDF with valid header and end markers. |
| LEDGER | Record a $15 paid packaging expense with evidence, match it, filter the register, export register and category totals and enter statement change. | The transaction is 1,500 cents, exports contain the expected vendor and category and reconciliation shows zero difference. |
| PLAN | Add a saved order to Planning → Financial forecast, set overhead and promotional spending, save, export and reopen from Quotes and jobs. | The exported statement is present and the saved name and $12 overhead persist. |

## Settings, backup and concurrent editing

| Case | How to use it | Required outcome |
| --- | --- | --- |
| BRAND | Start blank, expose email only, preview the three document types and reset branding. | Private phone stays out of previews. Reset restores the bundled logo and clears the footer while preserving identity and channel fees. |
| LOCALE | Use keyboard navigation to Settings, select EUR and German formatting, try an unreadable accent and decline to discard unsaved settings. | Contrast guidance appears. Navigation can be cancelled. A numeric input of 100 displays as 100,00 € with private email excluded. No exchange conversion occurs. |
| CONFLICT | Leave an edited quote open while a second tab adds stock. Reapply after review. | Both independent changes survive the write. |
| MERGE | Cancel profile edits, merge a backup with and without opting into profile replacement, then change the same profile from two tabs. | The local profile wins by default. Explicit replacement works. Conflicting changes cannot silently overwrite a newer profile. |
| PORTABLE | Export a JSON backup, create and download a recovery point and try malformed JSON. | Both copies contain the saved quote. Bad input leaves the workspace unchanged. |
| RESTORE | Rebrand after a paid order. Cancel a historical restore, then confirm it from a second tab. | Cancellation keeps the current business. Recovery restores historical order data, payment and logo. |
| RECOVER | Open a fresh browser context and recover from a portable JSON file. | After reload the restored quote matches the original tab. |
| FOLDER | Connect a disposable browser directory, verify a daily backup and disconnect. | The browser writes a readable copy. Disconnect leaves the file intact. The test substitutes a private directory for the OS picker. |

## Bookkeeping automation

| Case | How to use it | Required outcome |
| --- | --- | --- |
| BANK | Add checking and card nicknames. Preview CSVs, reimport and overlap. | Preserve legitimate repeats, skip identical files and hold ambiguous rows without posting. |
| MATCH | Link the two sides of a transfer and the deposit on a $225 job. Undo the deposit match. | A single $75 payment remains. The balance is $150 and the unlinked line returns to review. |
| EXPENSE | Save a rule, split a debit and add a personally paid receipt. | Reject incorrect totals and retain personal evidence without affecting business cash. |
| CLOSE | Link a card expense, compare a wrong and correct balance, export and restore. | A $5 gap blocks closing. A balanced statement and exact attachment bytes survive restore. |

### Phase 28.5 · Unquoted production

| Scenario | Steps | Required outcome |
|---|---|---|
| EXTRA | Add two complimentary keychains to an accepted job, post job usage, reload and record standalone waste. Replace a waste line, cancel undo, undo waste, cancel a job correction, edit two items to three and undo the job run. | Stock moves from 20 to 18 to 17 to 16.5. Cancel leaves stock unchanged. Undo restores 17, the edit deducts one to 16, then undo restores 19, retaining the original job deduction. Both runs show Undone after reload. Original quote stays unchanged and waste costs $0.50. |

### Phase 28.6 · Configurable recipes

| Scenario | Steps | Required outcome |
|---|---|---|
| SLOTS | Save a 3–4 oz recipe. Quote five units with two olive, use only olive at completion, then record a mixed run, change red to olive, reject excess usage, save, reload and undo. | Heavy leather is excluded, the mixed cost is $7, both colors appear in reservations, the correction returns 0.3 red and consumes 0.3 more olive, and undo preserves prior usage. |

### Automatic recipe price checks

| Scenario | Steps | Required outcome |
|---|---|---|
| PRICECHECK | Check empty and custom-only recipes, save a library recipe, raise the price, reload the recipe, cancel then apply and delete the material. | Only linked rows enable checking. The status identifies current, changed and missing rates. Only applying updates the open quote. The saved recipe and selling price stay unchanged. |

### Bookkeeping layout

| Scenario | Steps | Required outcome |
|---|---|---|
| BOOKALIGN | Compare short and long unpaid job names in the Dashboard action center and Bookkeeping at 1104, 860 and 375 pixels. | Buttons align in a dedicated column on desktop and below details on mobile without horizontal overflow. |
| MATERIALALIGN | Expand and collapse More on a long material name with a supplier link at desktop and phone widths. | Record stock and More stay aligned. Supplier and Edit material share a row and height, and no controls overflow. |

### Supplier receipt review and material purchase status

| Scenario | Steps | Required outcome |
|---|---|---|
| RECEIPTS | Preview and cancel supplier PDFs, assign accounts and dates, confirm, reimport and attach a conflicting invoice. | File selection writes nothing. Each order has one purchase. Only supported payments post. Stock stays separate. |
| POSTING | Save two orders against one material. Review the current purchase and open a historical PDF. | Both status links resolve by supplier and order. Original document bytes survive reload. |
| MANUALCOST | Save a material expense and open it again. | The material shows Purchase recorded and a second save updates the original entry. |
| RECEIPTCONFLICT | Fail a purchase write, retry in another tab and confirm the stale preview. | Failed save retains the draft, stale confirmation rechecks the order and only one copy is posted. |

| QUEUE | Review two open invoices with Save and review next. | Invalid dates prevent advance. The last save announces completion. |
| GUIDE | Follow Help from unsaved forms, a job and calendar. | All local targets resolve in a separate tab and edits remain intact. |
| ITEMPHOTOS | Print a single product and reopen multi-item payment documents. | Email fits, the card stays together and thumbnails follow their own product and document. |
| COLLECTIONS | Send a deposit request, record partial payment and a reminder, then request the final balance. | Deadlines and history persist, duplicates are blocked, partial balances update and paid jobs leave collection queues. |
| ACTIONCENTER | Use priority cards, collapse task groups and open stock and payment actions. | Counts match results, inventory rows stay unique, and returning from the preview restores the task filter. |
