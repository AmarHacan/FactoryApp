/**
 * USR-011 test helper (node only, not shipped): the public database functions that change data, read from the
 * migrations. A function is a write when it is not marked stable or immutable (in this codebase no stable function
 * writes; checked by view-as.test.mjs). Latest definition wins; a dropped function is gone; trigger functions are left
 * out. The app's VIEW_AS_WRITE_RPCS must equal this list minus VIEW_AS_ALLOWED.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFINE = /create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*returns([\s\S]*?)\bas\s+\$\$/gi;
const DROP = /drop\s+function\s+(?:if\s+exists\s+)?public\.([a-z0-9_]+)/gi;

/** Public functions marked stable or immutable whose body changes a table: must be none, or the rule above breaks. */
export function stableWriters(root) {
  const dir = join(root, 'supabase', 'migrations');
  const latest = new Map();
  const body = /create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)\s*\([\s\S]*?\)\s*returns([\s\S]*?)\bas\s+\$\$([\s\S]*?)\$\$/gi;
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
    for (const m of readFileSync(join(dir, file), 'utf8').matchAll(body)) latest.set(m[1], { head: m[2].toLowerCase(), body: m[3].toLowerCase() });
  }
  return [...latest].filter(([, f]) => /\bstable\b|\bimmutable\b/.test(f.head)
    && /\b(insert\s+into|update\s+(public|private)\.|delete\s+from)\b/.test(f.body)).map(([name]) => name);
}

export function writeFunctions(root) {
  const dir = join(root, 'supabase', 'migrations');
  const latest = new Map();
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, file), 'utf8');
    const events = [];
    for (const m of sql.matchAll(DEFINE)) events.push({ at: m.index, name: m[1], head: m[3].toLowerCase() });
    for (const m of sql.matchAll(DROP)) events.push({ at: m.index, name: m[1], drop: true });
    for (const event of events.sort((a, b) => a.at - b.at)) {
      if (event.drop) latest.delete(event.name);
      else latest.set(event.name, event.head);
    }
  }
  return [...latest].filter(([, head]) => !/\bstable\b|\bimmutable\b/.test(head) && !/^\s*trigger\b/.test(head))
    .map(([name]) => name).sort();
}
