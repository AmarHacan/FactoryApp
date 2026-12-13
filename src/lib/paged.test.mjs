import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allPages, PAGE_ROWS } from './paged.ts';

// P-46 (ANL-010): a fake table that answers like PostgREST, at most 1000 rows per call.
const fakeTable = (n) => {
  const rows = Array.from({ length: n }, (_, i) => ({ id: `B${n - i}` })); // newest first
  const calls = [];
  const page = async (from, to) => {
    calls.push([from, to]);
    return { data: rows.slice(from, Math.min(to + 1, from + PAGE_ROWS)), error: null };
  };
  return { rows, calls, page };
};

describe('allPages (P-46)', () => {
  it('reads every row past 1000, oldest included, in order', async () => {
    const table = fakeTable(2345);
    const { data, error } = await allPages(table.page);
    assert.equal(error, null);
    assert.equal(data.length, 2345);
    assert.deepEqual(data, table.rows);
    assert.equal(data.at(-1).id, 'B1', 'the oldest bundle is not dropped');
    assert.deepEqual(table.calls, [[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('an exact multiple of the page reads one more, empty, page', async () => {
    const table = fakeTable(2000);
    assert.equal((await allPages(table.page)).data.length, 2000);
    assert.equal(table.calls.length, 3);
  });

  it('a small list is one call; an error stops and is returned', async () => {
    const table = fakeTable(5);
    assert.equal((await allPages(table.page)).data.length, 5);
    assert.equal(table.calls.length, 1);
    let n = 0;
    const failing = async (from, to) => (n++ === 0 ? { data: new Array(to - from + 1).fill({}), error: null } : { data: null, error: { code: 'X' } });
    assert.deepEqual((await allPages(failing)).error, { code: 'X' });
  });
});
