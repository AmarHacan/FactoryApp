# Sales, CEO approval, Short orders and Dispatch: Functional Requirements

**Status:** Approved by the owner, 6 Dec 2026 ("APPROVE AND ASSIGN TO DEVELOPERS"). Rev 15 design.
**Visual reference:** `sales-flow.html` (this folder), https://claude.ai/artifact/L9g8SAuoBR9qCRf9PnJSqL. Screen IDs below are the step IDs on that page.
**Source:** Danish's WhatsApp messages of 6 Dec 12:52–1:01 am, his 23 design comments and his answers to Q1–Q10 (section L of the design), and the owner's request "order choose from our pipe inventory stock … short order … access feature view".
**Replaces** the generic docs/03 §10 rows FR-SAL-001/002 and FR-DSP-001–005 with the detail below (those IDs stay as the headings they always were).
**Tasks (one PR each, P-14):** SAL-001 Customers and Prices · SAL-002 Orders, CEO approval, locking and Short orders · SAL-003 Dispatch.

## 1. Decisions (all settled 6 Dec 2026)

| # | Decision | Source |
|---|---|---|
| 1 | Quantities are **pipes**, with the weight shown beside them. | Danish comments |
| 2 | Base price per **size × gauge**, entered **per ft or per length (20 ft)**; the other is worked out (× or ÷ 20). | Danish comments |
| 3 | **One price %** for the whole order, −20% to +15% (whole numbers), asked once in a pop-up on Submit. | Danish comments |
| 4 | The CEO sees customer, salesperson, pipes, kg, the % once (big) and the **average Rs/kg** in bold. | Danish comments |
| 5 | **Locking is by pipe quantity per size × gauge, never by bundle.** No bundle numbers on any Sales, Short orders or Dispatch screen. | Danish comments |
| 6 | Not-in-stock sizes may be ordered; shown red; on approval the shortfall becomes a **short order**. New pipes fill short orders **oldest order first**, opening stock included. | Danish, Q1 |
| 7 | The CEO can **edit** an order, **send it back** with a note, **reject** it, or **approve** it. | Danish, Q2 |
| 8 | Tax: every order starts as **No tax**; it can be switched to Tax at the rate Admin sets (18% today). | Danish, Q3 |
| 9 | Locks older than **10 days** without dispatch are flagged to the CEO. CEO and Admin can **close an order short**. | Danish, Q4, Q5 |
| 10 | **Dispatch is its own module** and Home card for a **Dispatcher** role; **no money** on any dispatch screen; the challan has no prices. | Danish comments |
| 11 | Dispatch records the **actual loaded weight**; a difference over the app's weight tolerance **only warns**. | Danish, Q6 |
| 12 | Two **truck photos**, front and back of the loaded truck, camera only, both required to post. | Danish comments |
| 13 | The dispatcher may send pipes locked to **another order** when needed; that order goes back to the front of Short orders. | Danish, Q1 |
| 14 | **No payments** in the app. No order or credit limits. Only Sales, CEO and Admin see prices. | Danish, Q8–Q10 |

## 2. Requirements

### SAL-001 Customers and Prices

Built in SAL-001 (PR #100, PROP-028).

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SAL-003 | **Customers list** (Sales › Customers tab, SAL-CUSTOMERS): code, name, city, phone, Active/Inactive; search by name, city or phone; Add customer. The order picker shows active customers only. | P1 | UI |
| FR-SAL-004 | **Add / edit customer** (SAL-CUSTOMER-EDIT): code issued once (`CUST-0001`…); Name (1–60, required), City (required), Address, Phone number (required); Active switch. A customer used on any order can only be made inactive, never deleted. Orders copy the customer details (snapshot); editing a customer never changes an old order or challan. | P1 | UI / DB |
| FR-SAL-005 | **Prices list** (Settings › Admin › Prices, SAL-PRICES): one active base price per pipe size (mold) × gauge, showing Rs / length and Rs / ft, start date, Active / Old; chips Active / All; Add price. A **Grid** chip opens the price grid (FR-SAL-026, SAL-004). | P1 | UI |
| FR-SAL-006 | **Add / change price** (SAL-PRICE-EDIT): Pipe size (list from Molds), Gauge (list from Gauges), basis **Per ft / Per length (20 ft)** with the other worked out, Starts from (date), Active. Saving closes the previous active price for the same size × gauge from that date. Submitted orders keep their saved rates. | P1 | UI / DB |
| FR-SAL-007 | **Tax rate** set once by Admin on the Prices screen (18% today); saved on each order that uses Tax. | P2 | UI / DB |
| FR-SAL-008 | **Access entries** (SAL-ACCESS-ROLE, SAL-ACCESS-USER): three new groups in the Roles / Users access picker, after the processes. **Sales:** Sales orders (view Orders; ops Create / edit order, Submit to CEO), Approvals (views Pending, Approved; op Approve / reject), Customers (view list; op Add / edit), Prices (view list; op Add / edit). **Dispatch:** views Ready, Dispatched; ops Create dispatch, Post dispatch. **Short orders:** view Short orders. Cancelling an order or a posted dispatch is Admin only (not a tick). SAL-001 adds the Customers and Prices keys; SAL-002 and SAL-003 add theirs. | P1 | UI / DB |

### SAL-002 Orders, CEO approval, locking and Short orders

Built in SAL-002 (PROP-029): FR-SAL-008 (Sales orders, Approvals and Short orders keys) and FR-SAL-009 to FR-SAL-025, except the Dispatch card and the Partly / Closed statuses, which come with SAL-003.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SAL-009 | **Home cards** (SAL-HOME): **Sales** (pending count), **Dispatch** (ready count, SAL-003), **Short orders** (sizes to make, red). Each shows only to users with one of its view keys. | P1 | UI |
| FR-SAL-010 | **Sales screen** tabs Orders · Approvals · Customers, each by key. **Orders** (SAL-ORDERS): chips Open / Closed / All, search by customer or SO number; row = SO no, customer, sizes · pipes · kg, status, amount; a not-in-stock size in red. | P1 | UI |
| FR-SAL-011 | **New order** (SAL-ORDER): customer, Required date, Reference; lines of size × gauge and **pipes** (whole number > 0) with weight shown; Tax chips **No tax** (default) / Tax; + Add another line; Submit to CEO. No % on the lines. Draft saves. | P1 | UI / DB |
| FR-SAL-012 | **Size picker** (SAL-ORDER-SIZE): "In stock" = every size × gauge in Pipe making inventory with **free pipes in big bold** and free kg under it; "Not in stock" = every other active mold × gauge with an active price, in red. Search. Weight shown on a line = pipes × average kg per pipe of that size × gauge = avg(`pipe_bundles.per_pipe_kg`) over all bundles of that size × gauge (size and gauge come from the bundle's `pipe_runs` row), in stock or not. **No bundles ever made of that size × gauge:** the line shows "kg not known yet" (no number); the order's total kg and average Rs/kg count only lines with a known weight, and both show "(1 size without weight)" to the salesperson and the CEO. Once a bundle of that size exists, open orders show its weight from then on; submitted totals are not rewritten. | P1 | UI / DB |
| FR-SAL-013 | **Submit pop-up** (SAL-SUBMIT-PCT): one % for the whole order, typed or − / +, whole numbers −20 … +15 (outside: "Use −20% to +15%.", Submit off). Shows base total → total, tax (or No tax), grand total, and **average Rs / kg** in bold. Submit saves the base rate, rate per length (base × (1 + %), whole rupees), amounts, total kg and average Rs/kg, and sets **Pending**. Nothing is locked yet. Per size (FR-SAL-032, SAL-008): a % per line instead of one for the order. | P1 | UI / DB |
| FR-SAL-014 | **Order statuses:** Draft → Pending → Approved → Partly dispatched → Closed; Pending → Sent back (to sales) → Pending; Pending → Rejected; Approved/Partly → Closed short; Draft/Pending/Sent back → Cancelled. An approved order with nothing dispatched can be cancelled with `sales_orders.delete` (FR-DEL-008). | P1 | DB |
| FR-SAL-015 | **CEO Approvals** (SAL-APPROVALS): tabs Pending / Approved. Row: customer, salesperson, SO, **pipes** (big), kg, the **%** (big) and **average Rs / kg** (bold); "1 size not in stock" in red. On Approved, orders with pipes locked more than **10 days** without dispatch show amber. A per-size order shows its overall % with "per size" (FR-SAL-032). | P1 | UI |
| FR-SAL-016 | **Approve screen** (SAL-APPROVE): the order's % once, big, at the top; each size with pipes, kg, rate per length and amount (no % per line); Total weight (pipes · kg), Total price, **Average per kg** band. "If approved" names pipes free **now** that will lock and pipes that go to Short orders. Buttons: **Edit order**, **Send back to sales**, **Reject**, **Approve order**; Send back and Reject need a reason. A per-size order shows "per size · overall" and each line's % after its rate (FR-SAL-032). | P1 | UI / DB |
| FR-SAL-017 | **CEO edit:** the CEO opens the same order editor (sizes, pipes, %, tax) and then approves. Every CEO change is written to the order history and shown to the salesperson. The CEO can also change a line's % (FR-SAL-032). | P1 | UI / DB |
| FR-SAL-018 | **Sent back / Rejected** (SAL-REJECTED): the salesperson sees the reason in red; **Edit and resubmit** reopens the order and the Submit pop-up asks the % again; **Cancel order**. A Sales card count shows sent-back orders. | P1 | UI |
| FR-SAL-019 | **Locking by quantity:** for each size × gauge, **free pipes = pipes in inventory − pipes locked to approved orders**. Approval locks, per line, min(ordered, free at that moment); the rest of the line becomes a **short order**. A lock never names a bundle. Every screen that offers a size uses free pipes. | P0 | DB |
| FR-SAL-020 | **Order detail** (SAL-ORDER-DETAIL): status steps; each size with pipes ordered / sent / left; the %, amount, tax, total; dispatches so far with pipes, actual kg and challan (View challan). CEO and Admin see **Close order short** (reason required): releases the order's remaining locks and closes its short orders. | P1 | UI / DB |
| FR-SAL-021 | **Short orders** (SAL-SHORT, own Home card): every approved line not yet covered, by size × gauge, with order, customer, pipes needed / locked / left and a progress bar; oldest order first; read only. | P1 | UI |
| FR-SAL-022 | **Production fills short orders:** when `add_pipe_bundle` (and opening-stock entry of pipes) adds pipes of a size × gauge with open short orders, that many pipes lock to the oldest open short order (by approval time), up to what it still needs, then the next; the rest stay free. No bundle is tied to an order. | P0 | DB |
| FR-SAL-023 | **Pipe making inventory** shows, per size × gauge, **in stock / locked / free** pipes (a Pipe making screen change). Bundle corrections work as today; if a size falls below its locked pipes, the locks stay and the CEO sees the gap. | P1 | UI / DB |
| FR-SAL-024 | **Prices are visible only** to users with a Sales orders, Approvals or Prices key (Sales, CEO, Admin). Dispatch, Short orders and Pipe making screens and their read functions never return money. | P0 | DB |
| FR-SAL-025 | **Audit:** submit, CEO edit, send back, reject, approve, lock, short-order fill, close short and cancel are written to `sales_audit` (who, when, before → after). | P1 | DB |

### SAL-004 Price grid

Built in SAL-004 (PROP-031).

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SAL-026 | **Price grid** (Prices › Grid, SAL-PRICE-GRID), new in SAL-004. *Revised 6 Dec (owner: "make a price list from the data of mold size, minimum and max weight from gauge value and price … it's for admin setting the price"), laid out like the paper Forest Steel price list.* A grid: one row per active pipe size (Molds), ordered by strip width (sizes on the same strip in a light band); one column per gauge name across all molds, thinnest first (SWG 23 → 16). Each cell: the active base **Rs / ft** (or Rs / length with the Rs / ft ↔ Rs / length chip) over the gauge's `std_weight_min_kg`–`std_weight_max_kg` per length (read only, from Settings › Gauges). **+ Add** when that size × gauge has no price; **—** when the mold has no such gauge. The size column stays fixed while the grid scrolls sideways. **Add:** tap a **+ Add** cell, or the **+ Add price** button under the grid (then pick Pipe size and Gauge). **Edit:** tap any price. Both open SAL-PRICE-SET; needs Add / edit prices (`prices.edit`), Admin always. The tax rate shows as a chip. **Columns key on the gauge name** matched ignoring case and spaces ("18 G" = "18g"); columns are ordered by thickness (`thickness_from_mm`), thinnest first. A name spelled differently on one mold shows as its own column, so the admin can see it and fix it in Settings › Gauges. Built in SAL-004. | P1 | UI |
| FR-SAL-027 | **Set a price from the grid** (SAL-PRICE-SET), new in SAL-004, opened from a grid cell: size and gauge come from the cell (not picked); shows the gauge's weight range and the current price with its start date. Basis **Per ft / Per length (20 ft)** with the other worked out, Starts from (date). **Also for sizes on the same strip** (on by default, owner 6 Dec): lists the other active molds with the same `strip_width_mm` that have a gauge of the same name, and saves the same price for each in one save. Saving closes the previous active price for each size × gauge from that date. Submitted orders keep their saved rates. **Same-strip save rules (6 Dec):** one transaction. Inactive molds or gauges are not listed and not saved. If one of the other sizes already has a price starting **after** the chosen date, that size is skipped and the rest are saved; the toast names it ("Saved for 2 sizes. Not changed: 3/4 × 3/8 has a price from 10 Dec."). For the tapped size itself, a later price blocks the save with "This size has a price from {date}. Pick a date after it." Built in SAL-004 (migration). | P1 | UI / DB |

### SAL-005 Price list Excel

Built in SAL-005 (DEC-061). App only, no migration; ships as an OTA update to APK 0.1.4 (83) or later, which carries the file and share modules.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SAL-028 | **Price list Excel** (SAL-PRICE-EXCEL): a download icon in the Prices › Grid header builds `Price_list_YYYY-MM-DD.xlsx` from the grid on screen and opens the share menu (WhatsApp, Files, …); nothing is saved in the app or the database. Sheet **Price list**: row 1 the company name, "Price list" and the date (DD-MM-YYYY); row 2 the headers **Pipe size**, then one column per grid gauge column ("{gauge} Rate/ft" or "{gauge} Rate/length"); each pipe size is a rate row (numbers, 2 decimals) with a weight row under it ("min–max" kg per 20 ft length), and the size cell spans both rows; the last row is the note "Weight = kg per 20 ft length (min–max). Rates are base rates before the order %."; rows 1–2 are frozen. Rates follow the Rs / ft ↔ Rs / length chip. Only active prices; a size × gauge with no price (or no such gauge) is a blank cell. The sheet text is fixed English (it goes to customers); only the icon label and error message are translated. Access as the grid: `prices.list` or Admin. | P2 | UI |

### SAL-008 Price % per pipe size

Built in SAL-008 (PROP-042, DEC-068; owner 7 Dec 2026: "approve", sales flow rev 17, Decision 17). Ships as an OTA update.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-SAL-032 | **Price % per size** (SAL-SUBMIT-PCT, SAL-SUBMIT-PCT-SIZE, SAL-APPROVE-SIZE): the Submit pop-up (and the CEO's Edit order) has chips **Same for all** (default, as before) and **Per size**. Per size gives each line its own % stepper (whole numbers −20 … +15, starting at the value in the box), with its rate per length and amount; a line outside the range is red with "Use −20% to +15%." and Submit is off. Totals show base → total, the **overall %** (total ÷ base total − 1, one decimal, before tax) and the average Rs/kg; the line list scrolls and the totals and buttons stay put. Going back to Same for all asks "Use {n}% for every size?" before it overwrites the lines; Cancel keeps them. Rate per length = base × (100 + line %) / 100 in whole rupees. Approvals rows show the overall % with "per size" under it; the Approve screen, Order detail and Sent back show "per size · overall" and each line's % after its rate. A CEO change to a line % is in the order history. Single-% orders look as before. | P1 | UI / DB |

### SAL-003 Dispatch

Built in SAL-003 (PROP-030): FR-DSP-006 to FR-DSP-014, the Dispatch keys (Ready, Dispatched; Create dispatch, Post dispatch) and the Home Dispatch card; the Partly / Closed statuses and the order detail's dispatches (FR-SAL-020). As built: New dispatch shows the truck, pipes, weight and photos on one screen; the challan is shared as a PDF only (lead, 6 Dec; no image share); the weight tolerance is the app's one weight tolerance, Big Slitting's tolerance % (1% today), saved on each dispatch at post.

| ID | Requirement | Priority | Verify by |
|---|---|---|---|
| FR-DSP-006 | **Dispatch** (own Home card): tabs **Ready** (approved orders with locked pipes) and **Dispatched**. Row: SO, customer, size, **pipes** locked, kg. No money anywhere in Dispatch. | P1 | UI |
| FR-DSP-007 | **New dispatch** (SAL-NEW): from the order; customer snapshot; dispatch date; **challan no** (shown as the next number, issued at post); vehicle no; driver. No invoice. | P1 | UI / DB |
| FR-DSP-008 | **Pipes to send** (SAL-PICK): per size: ordered, locked, sent; **pipes on this vehicle** (filled with what is left, ≤ locked) and **weight (kg)**, typed, required, > 0, up to 3 decimals. **Total loaded weight** = sum of the lines, shown under them and saved as the dispatch's `actual_kg`; no separate weighbridge field. No worked-out weight is shown and there is no tolerance warning. *Revised 7 Dec (owner, via the lead): "no need to write actual bundle weight. Because when loading it's uncertain which bundle is being loaded. There may add weight cell to manually enter the weight." The worked-out `expected_kg` is still saved for stock but not shown; the stock moves keep the bundle kg.* | P1 | UI / DB |
| FR-DSP-009 | **Using another order's pipes:** when more pipes are needed than this order's lock, the dispatcher may take pipes locked to another order of the same size × gauge. A confirm names the order ("12 pipes from SO-0007"); after it, that order's lock drops, it goes to the **front** of Short orders, and the move is written to both orders' history. | P1 | UI / DB |
| FR-DSP-010 | **Truck photos** (SAL-REVIEW): two buttons with truck icons, **Front of truck** and **Back, loaded**; each opens the camera; both required before Post; stored privately and shown on the posted dispatch and the challan. | P1 | UI / DB |
| FR-DSP-011 | **Post:** takes the pipes off inventory by itself, **oldest bundles first**; a bundle can be partly taken (its pipes left go down; it leaves inventory at 0). Consumes the lock; issues the challan number; the order becomes Partly or Closed. One transaction; posting twice never takes stock twice (idempotency key). | P0 | DB |
| FR-DSP-012 | **Posted detail** (SAL-DETAIL): customer, order, challan, date, vehicle, driver, pipes and typed kg per size, total loaded weight, both photos; View challan; Cancel (Admin). | P1 | UI |
| FR-DSP-013 | **Challan** (SAL-CHALLAN): Forest Steel heading, "Delivery challan", number and date, customer, order, vehicle and driver, sizes with pipes and the typed kg, total loaded weight (sum), both photos, signature lines (Dispatcher, Received by). No prices. **Share** as PDF or image. | P1 | UI |
| FR-DSP-014 | **Cancel posted dispatch** (`dispatch.delete` or Admin, reason; FR-DEL-010, DEL-003): pipes return to inventory and lock again to the order; the challan number is void and never reused; the record stays; audit. | P1 | UI / DB |

## 3. Data (lead, 6 Dec: SAL-001 PROP-028 / 20261208100000 · SAL-002 PROP-029 / 20261208200000 · SAL-003 PROP-030 / 20261208300000; access groups are catalog seed rows in each Sales migration, no ACC-001 dependency)

- **SAL-001:** `customers`, `pipe_prices` (mold_id, gauge_id, rate_per_length, effective_from, is_active, audit), tax rate setting, `document_counters` (CUST, SO, DSP, CHL), catalog rows.
- **SAL-002:** `sales_orders` (customer snapshot, salesperson, required_on, status, price_pct, tax, subtotal, tax_amount, total, total_kg, avg_rate_per_kg, submitted / approved / sent back / rejected / closed by and at, reasons), `sales_order_lines` (mold, gauge, qty_pipes, weight_kg, base_rate_per_length, rate, amount, locked_pipes, sent_pipes, short_pipes), `stock_reservations` (by quantity: order_line, mold, gauge, pipes, state), `short_orders` (needed / locked / remaining pipes), `sales_audit`; functions `save_order`, `submit_order`, `ceo_edit_order`, `send_back_order`, `reject_order`, `approve_order`, `close_order_short`, `cancel_order`, `allocate_production_pipes` (called from `add_pipe_bundle` and opening stock). All `security definer`, `search_path=''`, access-checked.
- **SAL-002 as built (PROP-029, `20261208200000_sales_orders.sql`):** locked and short pipes are not stored on the line; they are read from `stock_reservations` (active locks per line) and `short_orders` (needed pipes and queue time), so each fact has one home. Production fills short orders through an AFTER trigger on `pipe_bundles` (insert, or more pipes on a correction or an opening edit) that calls `allocate_production_pipes`, so `add_pipe_bundle` and the opening-stock functions are not rewritten. Every lock, fill and release takes one advisory lock per size × gauge. An approval first fills older short orders of its sizes, then locks what is free. Cancel: a draft or sent-back order by Create / edit order (the salesperson's Cancel order on SAL-REJECTED); a pending order by Admin only. Reads: `sales_order_options`, `list_sales_orders`, `get_sales_order`, `list_short_orders`, `pipe_size_locks`, `sales_home_counts`.
- **SAL-008 (PROP-042, `20261209400000_order_price_per_size.sql`, DEC-068):** `sales_order_lines.price_pct` (−20 … 15; existing priced lines back-filled with their order's %) and `sales_orders.price_mode` ('order' default, or 'line'). On a 'line' order `sales_orders.price_pct` is null (`sales_orders_priced` allows it only then); the overall % is worked out when read (total ÷ base total − 1, one decimal) and never stored. `submit_order` and `ceo_edit_order` take one % or `p_line_pcts` ([{mold_id, gauge_id, pct}], one per line: sizes, not line ids, since a CEO edit rewrites the lines); `private.price_order` prices each line at its own %; the audit snapshot keeps the mode and each line's %.
- **SAL-003:** `dispatches` (order, customer snapshot, date, challan_no, vehicle, driver, expected_kg, actual_kg, front / back photo paths, posted / cancelled), `dispatch_lines` (pipes, expected_kg; no money), `dispatch_stock_moves` (bundle_id, pipes, kg; written by the app, oldest first), photo storage bucket (private); functions `save_dispatch`, `post_dispatch`, `cancel_dispatch`. `pipe_bundles.pipes_left` (default = pipes_qty, CHECK 0..pipes_qty), existing rows filled in the same migration (lead, DR-12).
- **SAL-003 as built (PROP-030, `20261208300000_dispatch.sql`):** the dispatch ID is made by the app so the photos can be stored under it (`dispatch-photos/{id}/{front|back}-{uuid}.jpg`, private bucket, insert with Create dispatch); one draft per order; DSP-0001… on the first save, CHL-0001… at post. `dispatch_stock_moves` is written by `post_dispatch`, not the app: opening bundles first, then the oldest made, a bundle taken in part. A dispatch consumes its order's locks (`stock_reservations.state` 'consumed', with `dispatch_id`); pipes beyond them come only from the orders the dispatcher confirmed (`p_take_from`; otherwise error DSP01): the giving order's lock is released, its short order reopens or grows at the front of the queue, the taking order gets a consumed 'transfer' lock, and both histories record `lock_given` / `lock_taken`. Stock is checked against `pipes_left`, so a lock larger than stock (a bundle corrected down; FR-SAL-023) never sends missing pipes. A bundle can't be corrected below its dispatched pipes or deleted once any are dispatched. Cancel (Admin) puts the pipes back on their bundles, locks them again to the order (released when the order was closed short) and leaves the challan void.

## 4. Acceptance

1. Admin adds a price per length; the per ft figure is length ÷ 20; a second price for the same size × gauge closes the first from its date.
2. Sales creates an order in pipes from the stock list; a not-in-stock size is red; Submit asks one % (−20 … +15) and shows the total and average Rs/kg; the order is Pending.
3. The CEO sees pipes, kg, the % once and average Rs/kg; can edit, send back (salesperson edits and resubmits), reject, or approve.
4. Approval locks free pipes by quantity; a second salesperson sees fewer free pipes; the rest becomes a short order.
5. Adding pipes in Pipe making fills the oldest short order first; inventory shows in stock / locked / free.
6. The dispatcher sees no money; types pipes and the actual loaded weight (warning only); takes both truck photos; posts; the challan (no prices) can be viewed and shared.
7. Taking pipes from another order asks to confirm and sends that order to the front of Short orders.
8. Admin cancels a posted dispatch: pipes return and re-lock; the challan is void.
9. Locks older than 10 days are amber for the CEO; close short releases them.
10. Users without the keys cannot see or call any of this; the database refuses it even through the API. English and Chinese words; lint, typecheck, unit tests and pgTAP pass; device check on Android.
