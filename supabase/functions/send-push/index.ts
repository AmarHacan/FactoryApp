// Edge Function send-push (PROP-034; docs/43 FR-NTF-009; NTF-003). The database queues a POST { id } here (pg_net)
// for each new message of a person with a phone registered. This claims the message once (push_claim), builds its
// title and line in each phone's language with the app's own code and words (notice-text.ts and text.ts, copied by
// `npm run push:text`) and sends them through Expo's push service. Tokens Expo reports as no longer registered are
// removed. No money is ever in a message (FR-NTF-003).
//
// Deployed with --no-verify-jwt: the database calls it without a user. A call can only send a message that exists and
// was not sent yet, to the person it was written for, so a repeated or stray call sends nothing.
//
// POST { id }          -> { sent, dropped }
// POST { setup: true } -> { ok: true }   saves this function's address in the database (the apply workflow, once)
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { NOTICE_KINDS, noticeText, type NoticeKind } from './notice-text.ts';
import { TEXT } from './text.ts';

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** The app's text lookup over the copied lines: the phone's language, else English. */
const lookup = (lang: string) => (key: string, params?: Record<string, string | number>) => {
  const template = (lang === 'zh' ? TEXT.zh[key] : undefined) ?? TEXT.en[key] ?? key;
  return params ? template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole)) : template;
};

interface Claim {
  id: string; kind: string; params: Record<string, unknown>; order_id: string | null; dispatch_id: string | null;
  tokens: { token: string; lang: string }[];
}
interface Ticket { status: 'ok' | 'error'; details?: { error?: string } }

Deno.serve(async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' });
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return reply(500, { error: 'The server is not configured.' });
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return reply(400, { error: 'Send JSON.' }); }

  if (body.setup === true) {
    const { error } = await db.rpc('push_set_url', { p_url: `${url.replace(/\/$/, '')}/functions/v1/send-push` });
    return error ? reply(500, { error: error.message }) : reply(200, { ok: true });
  }

  const id = typeof body.id === 'string' ? body.id : '';
  if (!UUID.test(id)) return reply(400, { error: 'Send the message id.' });
  const { data, error } = await db.rpc('push_claim', { p_id: id });
  if (error) return reply(500, { error: error.message });
  const claim = data as Claim | null;
  if (!claim || claim.tokens.length === 0 || !(NOTICE_KINDS as readonly string[]).includes(claim.kind)) return reply(200, { sent: 0, dropped: 0 });

  const messages = claim.tokens.map(({ token, lang }) => {
    const text = noticeText({ kind: claim.kind as NoticeKind, params: claim.params ?? {} }, lookup(lang));
    return {
      to: token, title: text.title, ...(text.line ? { body: text.line } : {}), sound: 'default', priority: 'high', channelId: 'default',
      // FR-NTF-006: what the tap opens.
      data: { id: claim.id, kind: claim.kind, order_id: claim.order_id, dispatch_id: claim.dispatch_id, to: claim.params?.to ?? null },
    };
  });
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
  const response = await fetch(EXPO_PUSH, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: JSON.stringify(messages),
  });
  if (!response.ok) return reply(502, { error: `Expo push answered ${response.status}` });
  const tickets = ((await response.json()) as { data?: Ticket[] }).data ?? [];
  const dead = tickets.flatMap((ticket, index) => (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered' ? [messages[index].to] : []));
  if (dead.length > 0) await db.rpc('push_drop_tokens', { p_tokens: dead });
  return reply(200, { sent: tickets.filter((ticket) => ticket.status === 'ok').length, dropped: dead.length });
});
