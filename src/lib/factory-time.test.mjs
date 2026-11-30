import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { factoryDate, FACTORY_TIME_ZONE } from './factory-time.ts';

describe('factory day (Asia/Karachi, as public.pipe_factory_date)', () => {
  it('names the zone once', () => assert.equal(FACTORY_TIME_ZONE, 'Asia/Karachi'));
  it('turns at midnight PKT, not UTC', () => {
    assert.equal(factoryDate('2026-11-30T18:59:59Z'), '2026-11-30');
    assert.equal(factoryDate('2026-11-30T19:00:00Z'), '2026-12-01');
    assert.equal(factoryDate(new Date('2026-01-01T00:00:00Z')), '2026-01-01');
  });
});
