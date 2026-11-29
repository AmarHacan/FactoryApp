// npm run access:sql (FR-USR-015 step 5): when src/features/access/catalog.ts changed, write a NEW migration that
// upserts the catalog (removed keys become inactive) and refresh the snapshot supabase/tests/access_catalog.expected.sql.
// Already-applied migrations are never edited.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { catalogMigrationSql, catalogSnapshotSql } from '../src/features/access/catalog-sql.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const snapshotPath = join(root, 'supabase', 'tests', 'access_catalog.expected.sql');
const snapshot = catalogSnapshotSql();
const current = existsSync(snapshotPath) ? readFileSync(snapshotPath, 'utf8').replace(/\r\n/g, '\n') : '';

if (current === snapshot) {
  console.log('Access catalog unchanged: no migration written.');
} else {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const migrationPath = join(root, 'supabase', 'migrations', `${stamp}_access_catalog.sql`);
  writeFileSync(migrationPath, catalogMigrationSql());
  writeFileSync(snapshotPath, snapshot);
  console.log(`Wrote ${migrationPath}\nWrote ${snapshotPath}`);
}
