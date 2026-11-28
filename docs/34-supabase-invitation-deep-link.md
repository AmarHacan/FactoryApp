# Supabase invitation deep linking

## Android callback

FactoryApp registers the `factoryapp` URL scheme in `app.json`. The invitation callback route is `/auth/callback`, intended to receive:

`factoryapp://auth/callback`

The callback supports Supabase PKCE authorization codes, token-hash OTP links (including `invite`), and access/refresh token pairs. Supabase session persistence continues to use the existing SecureStore-backed client storage.

## Supabase Dashboard configuration

In Authentication → URL Configuration:

1. Set the Site URL to `factoryapp://auth/callback` when using the Supabase Dashboard's built-in Invite User action, which uses the Site URL fallback. Do not enter a double slash before `callback`.
2. Add `factoryapp://auth/callback` to the allowed Redirect URLs list.
3. Save the settings.

If invitations are sent by a future trusted server/Edge Function using the Admin API, explicitly pass `redirectTo: 'factoryapp://auth/callback'` and keep the same redirect allowlist entry.

## Important limitations

- A new APK containing this route is required; an already-installed build does not contain the callback screen.
- The app must be installed when the invitation link is opened.
- Invitation links are single-use and expire according to Supabase Auth settings.
- The callback establishes an authenticated session; it does not create a FactoryApp user profile, assign a factory/site, or grant application roles.
- Never place the Supabase service-role key in the mobile app.
