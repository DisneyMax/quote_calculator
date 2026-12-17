# Dacha Craft Business Calculator

New quotes start with item quantity and price. Add materials in **Material library** and select them from **Library material** when building a quote. You can also enter a custom cost for machine time, labor, packaging, or a one-off material. Use **Batch settings** if you run production in batches or expect rejects. **Load sample quote** opens the Buttero luggage-tag example.

From the repository, run this in PowerShell and open `http://localhost:8765/`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ./serve.ps1
```

Use Ctrl+C to stop the server. Customer PDF downloads, printing and .eml attachments use the local PowerShell server, Node.js 24, Playwright and Chrome. On a fresh Windows checkout install Node.js, run `npm install` and install Chrome or run `npx playwright install chromium`. Restart serve.ps1 after updating. The server accepts the public document from its own localhost origin and renders it in an isolated offline browser. No external PDF service or permanent server copy is used. To run the sample calculation directly with Node.js:

```text
node examples/luggage-tag.mjs
```

## Bookkeeping

See the [bookkeeping guide](docs/BOOKKEEPING.md) for statement imports, matching, receipts, transfers, period close and evidence exports.

## Requirements and verification

See [functionality and requirements](docs/REQUIREMENTS.md) for each user flow and its test ID. The [testing guide](docs/TESTING.md) covers local setup, focused runs, the coverage calculation and manual checks. Playwright is only needed for testing.

Run `npm run test:all` after installing development dependencies. Open `test-results/index.html` after a complete run. The browser suite uses a disposable workspace and a temporary loopback port.

## Quote rules

- Rates express a purchase cost in cents and the usable quantity it buys. Match usage and rate units within each row. For hourly rates, enter the cents per hour as the cost and 60 minutes as the rate quantity.
- Order costs charge once. Run costs charge for each run, including the final partial run. Sellable-unit costs charge by the quoted quantity. Started-unit costs charge by the units started, honoring the optional partial-run override.
- Each recipe line and the percentage fee are rounded half-up to cents. Production cost sums booked lines. The percentage fee applies to the customer subtotal after the discount, including setup and shipping charged to the customer. The fixed fee applies once.
- Use **Preview customer quote** for a printable copy with order details, customer charges, and the same total as the internal quote. Use **Download PDF**, **Print PDF** or **Email draft with PDF** for the same customer layout. Saved drafts and final snapshots can be previewed from **Saved work**. **Duplicate as new quote** keeps the recipe and price assumptions and clears the customer name, quote reference, and expiration.
- Use **Save or update recipe** to reuse the current product. Recipes are keyed by product name and retain cut dimensions, costs, scopes, and price assumptions. **Start quote** copies the recipe, refreshes matched library rates, and clears customer details. The suggested price requires an explicit click.
- **Saved work** tracks quotes from **Draft** through **Ready to send**, **Accepted**, and **Completed**. Finalizing updates the saved draft in place. Sending or printing the customer copy does not advance its status.
- **Material availability** groups linked recipe quantities per material and compares them with stock. Use **Check materials** on an accepted quote before starting work. On a completed job, use **Record job actuals** to confirm material quantities, hands-on time, and machine runtime. The comparison uses the quote’s copied rates. Saving can also deduct linked stock once, and the original customer quote stays as issued.
- **Use actual quantities in recipe** updates matching lines in the saved recipe for future orders. It divides the recorded job totals by the number of times the cost applied in the original quote. Price and rate assumptions are retained, and changing calculated area removes the old cut dimensions from that line.
- The example uses synthetic rates. The price solver supports the quote's percentage fee on net order revenue and its fixed fee. It verifies the target after fee and currency rounding.
- Quotes retain copied material rates. **Refresh library rates** updates the open draft when the usage units still match. Final snapshots preserve their original inputs.
- For leather priced by area, **Calculate leather area** converts rectangular dimensions and piece count to the material’s unit. Use pieces per item, order, or batch to match the cost scope. The calculation uses the full rectangle, including any cutting allowance you enter.
- **Shop rates** stores the owner hourly rate, the shop electricity tariff, and machine profiles. The included xTool S1 and Bambu Lab A1 profiles start at estimated averages of 300 W and 100 W. Machine profiles can include hourly maintenance and a replacement cost spread over lifetime hours.
- Add a rate from the recipe picker and enter the hands-on or machine minutes. **Rate details** shows the copied hourly rate and allows per-order or per-batch costing. Starting from a saved product uses current rates. Use **Refresh saved rates** to update an open quote deliberately. Finalized quotes retain their copied rates.
- Add filament separately from the Material library. Enter a 1 kg spool as 1,000 grams in the library, then enter grams used in the quote.
- Use **Dashboard → Action center** for daily production, shipping, collections, inventory and bookkeeping. Priority cards filter this list. Old `/today` links redirect to the Action center. Use **Planning → Production calendar** for scheduling.
- Use **Planning → Financial forecast** to combine saved quotes by order count and channel. Shared selling costs are entered as a monthly amount. Owner labor marked unpaid is included in profit and added back for planned cash.
- The library stores purchase cost, usable quantity, units, quantity on hand, and an optional supplier link. Stock is manually maintained. Estimating or saving a quote never consumes inventory.
- Material types prefill an editable unit. Leather defaults to square feet and supports an optional weight in ounces and cut size. Enter an exact area or a range such as 3–4+ sq ft for both purchased area and stock on hand. Quotes divide purchase cost by the lower purchase estimate. Changing the unit leaves the entered quantity numbers as-is.
- Attach a JPEG, PNG, or WebP photo up to 15 MB per material. The editor resizes photos to fit within 480 pixels before saving them with the material record. JSON backups include saved photos.
- Use **Duplicate material** to start a separate weight or color record from an existing material. The form copies its purchase details and photo, and starts stock on hand at zero.
- Under **Material library → Import materials**, select one or more text-based Rocky Mountain Leather Supply or BuckleGuy order-confirmation PDFs, CSV files, or JSON material lists. The PDF parser runs locally using the vendored PDF.js 5.6.205 build (Apache-2.0). Imported PDF line totals exclude order tax, shipping, and package protection. Order confirmations initialize stock to zero until receipt is confirmed. Missing leather areas must be entered in review or skipped.
- Review supplier PDFs in **Review supplier purchases**. Set the batch account, override individual accounts or dates, and choose **Confirm purchases** to update Bookkeeping. **Cancel purchase import** leaves the material drafts available. Use the status on each material to open the current purchase, and **Order history** for earlier documents. See [Bookkeeping](docs/BOOKKEEPING.md) for review rules.
- Preview the rows, use **Review or edit** and **Keep draft changes**, then save the selected materials together. The same supplier order line is skipped if it already exists. Review drafts remain on the current page until saved or discarded.
- BuckleGuy invoices include order dates and numbers, SKU, and item pricing. Matching materials can be updated or saved separately. An update keeps the existing inventory record and adds the entered receipt quantity. A second document for the same order can add invoice details without receiving its stock twice. Expand **Order history** on a material to see the source documents.
- The downloadable CSV template documents the bulk columns. JSON uses the same fields, as an array of rows or an object with a `materials` array. `purchase_cost` is a dollar amount. `purchase` and `stock` use the stated `unit`. Exact quantities and the lower estimates for ranges go in those columns. Additional formats can be registered in `material-import.mjs` and mapped to the same review drafts.
- Saves use browser storage for the local URL. Export a JSON backup to move records between browsers or ports. Import merges by record ID and preserves existing records. Quote and monthly CSV exports use integer cents and identify their units.
- Use **Record stock** to receive an order, record usage, or set a corrected stock count. Each movement records the previous and resulting quantity. Order-linked receipts can be recorded once per material and order. Purchased quantities prefill for newly imported orders when their unit still matches. Check existing stock before recording a receipt for orders imported before movement tracking was added.
- The low-stock filter includes out-of-stock materials by default. Set a per-material threshold to flag items sooner. For a range, the filter uses the lower estimate. Search also includes supplier and SKU. Quotes remain estimates. Automatic stock deductions, external notifications, and event forecasting are future features.

## Customer documents

- Customer quotes, payment requests and receipts use the same local print renderer. Internal estimates retain separate browser printing.

## Record complimentary items and other unquoted production

In **Quotes and jobs**, choose **Add unquoted production** on an accepted or completed order. For example, select **Complimentary item**, choose a saved keychain recipe and enter 2. Review the totals for both keychains, including any labor and machine minutes. Changing quantity resets the suggested amounts. For a single material, enter the total consumed in the material's own unit.

**Record production** immediately deducts library stock. A warning requires confirmation if a reservation would be affected. Usage cannot exceed the lower stock estimate. Enter only the original order's consumption when recording job actuals. Linked extras count toward actual cost and profit without changing the customer's bill, receipts or the original recipe.

For samples, waste or personal use, open **Material library → Record unquoted production** and leave the order set to **Standalone**. Review both standalone and linked runs under **Unquoted production history**. Recording a run does not create a cash transaction. To reverse an entire run, expand the run in **Unquoted production history** or in the job’s actuals. Choose **Undo production**, review the stock and cost changes, then select **Confirm undo**. The calculator adds back the original deduction in the material’s current unit, removes linked costs and time from actuals, and marks the run **Undone**. Later stock movements stay in place. If you already adjusted stock manually for the mistake, review the preview carefully to avoid adding it back twice. Undo requires the original materials and stock movement records.

## Use one recipe for several leather colors

1. Keep each color and weight as its own Material library record with its own stock and price.
2. Choose **Products → Edit recipe**. On a library material line, check **Allow material choices for this recipe**. For leather, optionally set minimum and maximum weights (1–16 oz in half-ounce steps). The first material must meet the limits. Leave hardware, labor and other fixed lines unchanged.
3. Select a default and click **Update recipe** (or **Save as recipe** for a new product). A saved product keeps the first material and the rules. Splits are specific to the order or production run.
4. Start a quote from the product or choose the recipe in **Record unquoted production**. Pick a matching material, or choose **Split materials** to assign additional colors. For five keychains with three red and two olive, select red first and enter 2 for olive. The first color gets the remaining 3. To use only olive, remove the split and select olive first.

Compatible choices share the material type and inventory unit. Weight limits exclude leather with unknown weight. Each color appears once per configurable line. Add a separate configurable line for a second layer or strap. Batch waste is allocated by finished item count. Each material is priced at its own rate. Other costs follow their original recipe rules.

Accepting a quote reserves the selected materials. At completion, use **Record actuals** to change colors before deducting inventory. Enter total actual usage for that line across all colors. The calculator divides it by item count. Quoted colors retain saved rates, and new colors use current library rates. Posting stock locks those selections. The agreed customer total and original quote stay unchanged. For unquoted runs you can edit individual material amounts before saving and undo the whole run from history.

## Edit recorded production

Open **Material library → Unquoted production history** or the linked job’s actuals. Expand an active run and choose **Edit production**. You can correct the number made, switch materials, add or remove lines, edit total usage and minutes, or change the reason and note. The original order link, product and production date stay in place.

Changing the quantity scales the recorded totals proportionally. Previously saved runs may lack the original recipe rules. Review batch costs, setup time and color totals before saving. New records preserve known once-per-order amounts. Existing rates are retained for unchanged materials. Substitutes use current library rates and must use the same unit as the original linked line. For another unit, remove that line, add the material and enter the new total in its own unit.

Review **Production cost** and stock changes, then choose **Save changes**. The calculator posts only the difference and recalculates linked job costs without changing the customer’s quote or payments. Undo reverses the corrected run. Runs that have already been undone cannot be edited.

## Check recipe prices

The Production recipe section checks linked materials and shop rates automatically when you load a saved recipe or quote and when you change the library or shop rates. **Check for price changes** is disabled for empty recipes and custom costs without links.

- Green means the linked rates match.
- Amber shows price or unit changes available for review.
- Red identifies missing links or incompatible selections. Missing rates retain their saved values. Replace missing items or resolve incompatible units in the recipe.

Open **Check for price changes** to compare rates, production cost and estimated profit. **Apply rates** updates the open quote without changing the selling price. Save your quote or update the recipe separately to keep the change. Cancel leaves the original costs in place. Starting a new quote from a catalog entry you already reviewed uses those reviewed rates.
