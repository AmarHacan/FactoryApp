import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { refetchesFailed } from './auth-rules.ts';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
const SERVICE = 'src/features/auth/auth-service.ts';

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

describe('one auth module (BUG-001)', () => {
  it('only auth-service.ts calls supabase.auth', () => {
    const outside = ['app', 'src'].flatMap((dir) => sourceFiles(join(root, dir)))
      .map((path) => relative(root, path).replace(/\\/g, '/'))
      .filter((path) => path !== SERVICE && /\bsupabase\s*\.\s*auth\b/.test(readFileSync(join(root, path), 'utf8')));
    assert.deepEqual(outside, [], 'move these auth calls into src/features/auth/auth-service.ts');
  });

  it('failed queries load again after a refreshed token or a sign-in, not on other events', () => {
    assert.equal(refetchesFailed('TOKEN_REFRESHED'), true);
    assert.equal(refetchesFailed('SIGNED_IN'), true);
    assert.equal(refetchesFailed('SIGNED_OUT'), false);
    assert.equal(refetchesFailed('INITIAL_SESSION'), false);
  });
});
