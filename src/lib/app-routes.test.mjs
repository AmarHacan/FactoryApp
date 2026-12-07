import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// Every screen file in app/(app) must be registered in its _layout.tsx; an unregistered one shows up as its own
// bottom tab (the 0.1.5 "disp…" tabs).
const dir = new URL('../../app/(app)/', import.meta.url);

describe('app/(app) routes', () => {
  it('registers every screen file as a Tabs.Screen', () => {
    const layout = readFileSync(new URL('_layout.tsx', dir), 'utf8');
    const registered = new Set([...layout.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]));
    const routes = readdirSync(dir).filter((f) => f.endsWith('.tsx') && !f.startsWith('_')).map((f) => f.slice(0, -4));
    assert.ok(routes.length > 0);
    assert.deepEqual(routes.filter((r) => !registered.has(r)), []);
  });
});
