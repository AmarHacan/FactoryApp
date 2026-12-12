// Edge Function admin-users (PROP-015; docs/03 §3a FR-USR-003, 007, 008, 009; users-frd §3).
// Auth accounts can only be created or changed with the service-role key, so these actions run here, never in
// the app. The key comes from the function's Supabase secrets (SUPABASE_SERVICE_ROLE_KEY), never from the request.
// Every database step runs as the calling user (their JWT), so the database still decides: the functions it calls
// refuse anyone but an active admin and enforce the safety rules (FR-USR-009).
//
// POST { action: 'create', first_name, last_name, username, password, role_ids, extra_keys, language } -> { user_id }
// POST { action: 'reset_password', user_id, password }                  -> { ok: true }
// POST { action: 'set_active', user_id, active }                        -> { ok: true }
// POST { action: 'delete', user_id, reason }                            -> { ok: true }   (USR-009, PROP-056)
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SIGN_IN_DOMAIN = 'users.forest-steel.invalid';
const USERNAME = /^[a-z0-9._]{3,20}$/;
const BAN_FOREVER = '876000h';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (message: string, status = 400) => reply(status, { error: message });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return fail('Use POST.', 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!url || !anonKey || !serviceKey) return fail('The server is not configured.', 500);
  if (!authorization) return fail('Sign in first.', 401);

  // As the caller: every check and row change goes through the database functions.
  const asCaller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: me, error: meError } = await asCaller.rpc('my_access').maybeSingle<{ is_admin: boolean }>();
  if (meError) return fail(meError.message, 401);
  if (!me?.is_admin) return fail('Only an admin can do this.', 403);
  // USR-011 (FR-USR-031): nothing changes while the Admin views the app as another user. Checked before any call with
  // the service role, because those (create login, new password, block sign-in) are outside the database's guard.
  // Before the migration is applied the function doesn't exist (PGRST202): no view can be on then.
  const { data: view, error: viewError } = await asCaller.rpc('view_as_state');
  if (viewError && viewError.code !== 'PGRST202') return fail(viewError.message, 500);
  if (view) return fail('Read only while viewing as another user.', 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return fail('Send JSON.'); }
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '');
  const password = text('password');
  const list = (key: string) => (Array.isArray(body[key]) ? (body[key] as unknown[]).filter((item) => typeof item === 'string') : []);

  if (body.action === 'create') {
    const username = text('username').trim();
    const firstName = text('first_name').trim();
    const lastName = text('last_name').trim();
    if (!USERNAME.test(username)) return fail('Use 3–20 lowercase letters, numbers, dot or underscore.');
    if (password.length < 8) return fail('Use at least 8 characters.');
    const { data: created, error } = await admin.auth.admin.createUser({
      email: `${username}@${SIGN_IN_DOMAIN}`, password, email_confirm: true,
      user_metadata: { full_name: `${firstName} ${lastName}`.trim() },  // display only
    });
    if (error || !created.user) {
      return fail(error?.message.toLowerCase().includes('already') ? `“${username}” is already used. Try another username.` : (error?.message ?? 'Couldn’t create the user.'));
    }
    // The app user, roles and extra access in one transaction (USR-006, R-61-1): a refusal changes and logs nothing.
    const { error: rowError } = await asCaller.rpc('create_app_user', {
      p_user_id: created.user.id, p_first_name: firstName, p_last_name: lastName, p_username: username,
      p_role_ids: list('role_ids'), p_extra_keys: list('extra_keys'),
      // LNG-001 (PROP-024): 'en' or 'zh'; the database refuses anything else. Missing: English.
      p_language: text('language') || 'en',
    });
    if (rowError) {
      // No half-made accounts: the login is removed too.
      await admin.auth.admin.deleteUser(created.user.id);
      return fail(rowError.message);
    }
    return reply(200, { user_id: created.user.id });
  }

  const userId = text('user_id');
  if (!userId) return fail('Choose a user.');

  if (body.action === 'reset_password') {
    if (password.length < 8) return fail('Use at least 8 characters.');
    // The database checks first (R-59-2): it refuses a non-admin or an unknown user before any password changes.
    const { error } = await asCaller.rpc('app_user_password_check', { p_user_id: userId });
    if (error) return fail(error.message);
    const { error: authError } = await admin.auth.admin.updateUserById(userId, { password });
    if (authError) return fail(authError.message, 500);
    // Only after the password changed (R-61-2): end their sessions and log the reset (never the password).
    const { error: logError } = await asCaller.rpc('app_user_password_reset', { p_user_id: userId });
    if (logError) return fail(`The password changed, but signing the user out failed: ${logError.message}`, 500);
    return reply(200, { ok: true });
  }

  if (body.action === 'set_active') {
    if (typeof body.active !== 'boolean') return fail('Say whether the user is active.');
    // The database first: it refuses self-disable and the last admin, then ends their sessions.
    const { error } = await asCaller.rpc('set_app_user_active', { p_user_id: userId, p_active: body.active });
    if (error) return fail(error.message);
    const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: body.active ? 'none' : BAN_FOREVER });
    if (banError) return fail(banError.message, 500);
    return reply(200, { ok: true });
  }

  if (body.action === 'delete') {
    // The database first (FR-USR-023): it refuses yourself, the last admin and a missing reason, then marks the user
    // deleted, ends their sessions and machine assignments, and logs the reason. The login is kept (the username stays
    // reserved, U4) but banned, as Disable does.
    const { error } = await asCaller.rpc('delete_app_user', { p_user_id: userId, p_reason: text('reason') });
    if (error) return fail(error.message);
    const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
    if (banError) return fail(`The user was deleted, but blocking the sign-in failed: ${banError.message}`, 500);
    return reply(200, { ok: true });
  }

  return fail('Unknown action.');
});
