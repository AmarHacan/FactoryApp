# Notifications — Functional Requirements (approved)

**Status:** Approved by the owner 6 Dec 2026 ("yes prirority notification next"): design approved and notifications are the next priority. Also yes to "now" (skip APK 0.1.4, install 0.1.5 with the module) and to committing google-services.json.
**Source:** Owner 6 Dec: "what about notification ? for approvals dispatcher short orders etc"; "design notifications"; "Users with the Approve / reject tick (CEO) -> rename to Order Approve / Reject".
**Design:** `User Flow Design/notifications/notifications-flow.html` (NTF-PUSH, NTF-HOME-BELL, NTF-LIST, NTF-OPEN, NTF-ALLOW, NTF-ALLOW-SYS, NTF-SETTINGS; the "Who gets what" table N1–N11).
**Stage doc:** copy of `User Flow Design/notifications/notifications-frd.md` (created by NTF-002). Decisions DEC-062; migrations PROP-033 (NTF-002), PROP-034 (NTF-003), PROP-035 (NTF-004).
**Tasks (P-14):** NTF-001 APK prep (`expo-notifications`, `google-services.json`, version bump, APK 0.1.5). NTF-002 bell, list and saved messages (migration, OTA). NTF-003 phone notifications (Edge Function, prompt, Settings; OTA on 0.1.5). NTF-004 Admin gets every kind (migration only).

## Decisions (approved 6 Dec 2026)

| # | Decision |
|---|---|
| 1 | Recipients come from the access ticks each person has at the time of the event (Admin gets what the CEO gets). No new ticks. Owner 7 Dec 2026 (NTF-004): Admin gets every kind of notification. |
| 2 | No prices or amounts in any message (lock screen). |
| 3 | Both a Home bell list (30 days) and a phone notification. |
| 4 | One switch per kind; switches stop only the phone notification, the bell keeps everything. |
| 5 | Scope: sales, approvals, dispatch and short orders (N1–N11). Factory process messages later. |
| 6 | The person who did the action is not notified of it, unless they are an Admin (NTF-006, owner 13 Dec 2026: "Yes, alert me too"). |
| 7 | The Approvals operation `approvals.decide` is relabelled **Order Approve / Reject** (key unchanged; ships in ANL-001). |

## Requirements

| ID | Requirement | Pri | Layer |
|---|---|---|---|
| FR-NTF-001 | **Events and recipients** (table N1–N11 in the design): N1 submitted and N2 resubmitted → `approvals.decide`; N3 approved, N4 sent back (reason), N5 rejected (reason) → the order's creator; N6 approved with locked pipes → dispatch Ready view; N7 new short order → `short_orders.list`; N8 short order filled → dispatch Ready view and the creator; N9 dispatch posted → the creator; N10 pipes taken from another order → that order's creator and `short_orders.list`; N11 closed short → the creator and dispatch Ready view. Admin counts as holding every key, and N3, N4, N5 and N9 also go to every active Admin (NTF-004), so Admin gets every kind; `invoice_issued` too (NTF-006, DR-21). One message per person per event. A non-Admin actor is excluded; an Admin is told about their own action too (NTF-006). | P1 | DB |
| FR-NTF-002 | **Saved messages:** table `notifications` (user_id, kind, refs such as order / short order / dispatch IDs, params jsonb with the figures shown, created_at, read_at). Rows are inserted by the same functions that do the action (`submit_order`, `approve_order`, `send_back_order`, `reject_order`, `close_order_short`, `allocate_production_pipes`, the dispatch post and take-from-order functions) inside the same transaction. RLS: a user reads and marks only their own rows; no client insert. Rows older than 30 days are deleted nightly. | P1 | DB |
| FR-NTF-003 | **No money:** params never hold a price, rate, amount or tax. | P0 | DB |
| FR-NTF-004 | **Home bell** (NTF-HOME-BELL): top right of Home for every signed-in user; red unread count (hidden at 0, "9+" above 9); refreshes on Home focus and pull to refresh (Realtime optional, as a hint only). | P1 | UI |
| FR-NTF-005 | **Notifications list** (NTF-LIST): newest first, grouped Today / Yesterday / Earlier; unread tinted with a dot; icon by kind (red: sent back, rejected, pipes taken; amber: short orders); **Mark all read**; opening a row marks it read. Text is built on the device from kind + params in the app language (en.ts, zh.ts). | P1 | UI |
| FR-NTF-006 | **Tap opens** (NTF-OPEN): N1/N2 → Approve order; N3, N9, N11 → order detail; N4 → edit and resubmit; N5 → order read only; N6 → new dispatch for that order; N7 → Short orders; N8 → new dispatch (dispatcher) or order detail (salesperson); N10 → order detail (salesperson) or Short orders. If the order has moved on, the screen shows its current state read only; without access now, Home with "You no longer have access to this." | P1 | UI |
| FR-NTF-007 | **Allow prompt** (NTF-ALLOW, NTF-ALLOW-SYS): once per phone, on Home after the update: the app's own question, then Android's on **Allow**. **Not now** never asks again by itself. (NTF-003) | P1 | UI |
| FR-NTF-008 | **Push tokens:** table `push_tokens` (user_id, token, platform, lang, updated_at); registered after permission and on each app start; deleted on sign out; a token moves to the new user if another person signs in on that phone. (NTF-003) | P1 | DB / UI |
| FR-NTF-009 | **Sending:** an Edge Function, called by a database webhook on `notifications` insert, sends through Expo's push service to the person's tokens in the token's language, skipping kinds switched off; removes tokens Expo reports as invalid. Push data carries kind and refs for FR-NTF-006. (NTF-003) | P1 | Server |
| FR-NTF-010 | **Settings › Notifications** (NTF-SETTINGS): for everyone; a master switch for phone notifications showing the phone's permission state (with a button to the phone's app settings when blocked); one switch per kind the person can receive from their ticks. Table `notification_settings` (user_id, kind, push boolean). (NTF-003) | P2 | UI / DB |
| FR-NTF-011 | **Language:** every message title and line in en.ts and zh.ts; the PM sends the Chinese lines to the owner for a word check. | P1 | UI |
| FR-NTF-012 | **Tick rename:** `approvals.decide` label "Approve / reject" → "Order Approve / Reject" in catalog.ts, en.ts, zh.ts (zh "订单批准 / 拒绝"), the stored catalog label and the expected-catalog test. Key unchanged. **Moved to ANL-001** (lead, 6 Dec): its PROP-032 regenerates the catalog, so no extra migration. | P2 | UI / DB |
| FR-NTF-013 | **Who decided** (design v5, decision 8; owner 8 Dec 2026): N3 title "{code} approved by {name}", N4 "{code} sent back by {name}", N5 "{code} rejected by {name}", N6 line "{customer} · {locked} pipes locked · approved by {name}". `{name}` is the first name of the person who acted, saved with the message (`params.by`), so a later name change doesn't alter old messages. Push and the list show the same text in the reader's language. Messages saved before this have no name and keep their old text. Who gets a message and what a tap opens are unchanged. (NTF-005) | P2 | DB / UI |

## Build plan

- **NTF-001** (small PR, app config only; new APK 0.1.5): add `expo-notifications`, commit `google-services.json` (Firebase project foreststeel-b397a, package com.factoryapp.mobile; client config, no secret; owner OK 6 Dec), bump the app version so OTAs don't reach a build without the module, build the APK. No feature code. The owner skips 0.1.4 and installs 0.1.5. The FCM V1 key is already uploaded to Expo (account level); link it to com.factoryapp.mobile with `eas credentials` if it isn't yet.
- **NTF-002** (one PR: docs, migration, app; OTA): FR-NTF-001–006, 011 (FR-NTF-012 ships in ANL-001). Needs SAL-002 and SAL-003 (merged).
- **NTF-003** (one PR: docs, migration, Edge Function, app; OTA on 0.1.5): FR-NTF-007–010. Needs NTF-001 and NTF-002.
- **NTF-005** (one PR: docs, migration, app; OTA; send-push redeploys with the apply): FR-NTF-013 (PROP-045, DEC-071).

## Build notes (NTF-002, PROP-033)

Technical design, within FR-NTF-001–003:

- **Where rows are written.** Every N1–N11 action already writes a `sales_audit` row in its own transaction (`submitted`, `approved`, `sent_back`, `rejected`, `short_fill`, `dispatched`, `lock_given`, `closed_short`). An AFTER INSERT trigger on `sales_audit` writes the messages from that row, so they are saved in the same transaction as the action and the action functions are unchanged. A failed action writes no message.
- **N2 or N1.** A submit is "resubmitted" (N2) when the order was sent back before.
- **N8** is written when a short order is filled by production (its `short_fill` leaves 0 pipes to make).
- **One message per person per event.** Someone who is both the order's creator and in a view audience (N8, N10, N11) gets the creator's message. N7 is one message per short size.
- **Kinds:** `order_submitted` (N1), `order_resubmitted` (N2), `order_approved` (N3), `order_sent_back` (N4), `order_rejected` (N5), `dispatch_ready` (N6), `short_order_new` (N7), `short_order_filled` (N8), `order_dispatched` (N9), `pipes_taken` (N10), `order_closed_short` (N11). `params.to` says which audience a message was for (`owner`, `dispatch`, `short_orders`), which picks the tap target for N8 and N10.
- **A message never stops the action.** If writing a message fails, the trigger logs a warning and the action still saves.
- **30 days.** There is no nightly job in the project (no pg_cron). Rows older than 30 days are deleted whenever new messages are written, and the list shows only the last 30 days.
- **No money (FR-NTF-003)** is a CHECK on `params`: no price, rate, amount, tax or total keys.
- **Mark read** goes through `mark_notifications_read(ids)` (null for all); a user can only read their own rows (RLS) and can't insert or change them directly.

## Build notes (NTF-006, PROP-063)

- **Owner rule DR-21 (13 Dec 2026):** every notification kind of every feature also reaches every active Admin, and an Admin is told about their own action ("Yes, alert me too"); a non-Admin actor still is not.
- `private.notify` skips the actor only when they are not an Admin. `invoice_issued` adds `private.admins()`; `dispatch_ready` no longer skips an Admin who created the order. Where a kind has two audiences (short order filled, pipes taken, closed short, order dispatched for Sales and Accounts), an Admin still gets one copy.
- `supabase/tests/notify_admins_all.test.sql` reads every kind from `notifications_kind_check` and fails if one misses an Admin (P-47).

## Build notes (NTF-004, PROP-035)

- **Owner 7 Dec 2026: "admin should get all sort of notifications".** N3 approved, N4 sent back, N5 rejected and N9 dispatched went only to the order's creator; they now go to every active Admin too (`private.admins()`, users with the Admin role). The other kinds already reached Admin through the ticks.
- Still one message per person per event (an Admin who created the order gets it once) and never to the person who acted. N3 still comes with N6 and N7 for an Admin, as they are separate kinds.
- Only the trigger function changed (`20261208900000_notify_admins.sql`): no table, grant or app change, no OTA. Admin's Settings › Notifications already lists every kind.

## Build notes (NTF-003, PROP-034)

- **Tokens.** `push_tokens` keeps one row per phone (Expo push token, person, platform, app language). The phone registers after Allow, on each app start and when the language changes; a token moves to whoever signs in on that phone; sign out removes it. Switching Phone notifications off in Settings removes this phone's token and is remembered on the phone.
- **Switches.** `notification_settings` (person, kind, push) is saved per person, so it follows them to every phone; no row means on. Settings › Notifications shows one switch per kind the person can receive from their ticks now.
- **Sending.** A trigger on `notifications` inserts queues a POST of the message id to the `send-push` Edge Function through pg_net (sent after the action commits), only when the person has a phone and the kind is on. The function claims the message once (`notifications.pushed_at`), builds the title and line in each phone's language and sends through Expo's push service; tokens Expo reports as not registered are removed. A queued push never stops the action.
- **Same words as the app.** The function uses a copy of `src/features/notifications/notice-text.ts` and the `ntf.*` lines of en.ts / zh.ts, written by `npm run push:text`; a unit test fails when the copy is out of date.
- **No hand setup.** The function is deployed without JWT checks (the database calls it without a user; a call can only send a message that exists and wasn't sent yet). The apply workflow deploys it and calls it once with `{ setup: true }`, and it saves its own address in the database. Until then nothing is queued.
- **Tap.** The push carries the message id, kind, order and dispatch IDs and the audience, so a tap opens the same screen as the list (FR-NTF-006) and marks it read.
