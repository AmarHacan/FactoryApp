import assert from 'node:assert/strict';
import test from 'node:test';
import { textFor } from '../../i18n/text.ts';
import {
  blockedGroups, blockedReason, futureLine, futureSizes, futureSummary, lineSub, liveSizes, liveSummary, moldSize, parseFuture, stripSum,
} from './future-logic.ts';

// ANL-008 (docs/42 FR-ANL-025–030, 033–035): the server answer for the owner's example. Strips of 1.0 × 97 mm fit both
// 25x25 (20 G, 5.2 kg per pipe) and RD-32 (20 G, 5.1 kg); a strip on M2 counts only for its machine's 25x25 18 G.
const raw = {
  molds: [
    { id: 'm-25', code: '25x25', width_mm: 25, length_mm: 25, strip_width_mm: 97 },
    { id: 'm-rd', code: 'RD-32', width_mm: 32, length_mm: null, strip_width_mm: 97 },
    { id: 'm-40', code: 'SQ-40', width_mm: 40, length_mm: 40, strip_width_mm: 149 },
  ],
  gauges: [
    { id: 'g-25-20', mold_id: 'm-25', name: '20 G', from_mm: 0.95, to_mm: 1.05, std_kg: 5.2 },
    { id: 'g-25-18', mold_id: 'm-25', name: '18 G', from_mm: 1.15, to_mm: 1.3, std_kg: 6.2 },
    { id: 'g-rd-20', mold_id: 'm-rd', name: '20 G', from_mm: 0.95, to_mm: 1.05, std_kg: 5.1 },
  ],
  strips: [
    { id: 's1', code: 'BS-1205-B1', thickness_mm: 1, width_mm: 97, kg: 800, machine: null, reason: null, mold_id: null, gauge_id: null,
      fits: [{ mold_id: 'm-25', gauge_id: 'g-25-20', pipes: 153, left_kg: 4.4 }, { mold_id: 'm-rd', gauge_id: 'g-rd-20', pipes: 156, left_kg: 4.4 }] },
    { id: 's2', code: 'BS-1205-B2', thickness_mm: 1, width_mm: 97, kg: 1000, machine: null, reason: null, mold_id: null, gauge_id: null,
      fits: [{ mold_id: 'm-25', gauge_id: 'g-25-20', pipes: 192, left_kg: 1.6 }, { mold_id: 'm-rd', gauge_id: 'g-rd-20', pipes: 196, left_kg: 0.4 }] },
    { id: 's3', code: 'CC-7', thickness_mm: 1.2, width_mm: 97, kg: 500, machine: 'M2', reason: null, mold_id: null, gauge_id: null,
      fits: [{ mold_id: 'm-25', gauge_id: 'g-25-18', pipes: 80, left_kg: 4 }] },
    { id: 's4', code: 'W-1', thickness_mm: 2, width_mm: 250, kg: 2000, machine: null, reason: 'no_size', mold_id: null, gauge_id: null, fits: [] },
    { id: 's5', code: 'W-2', thickness_mm: 2, width_mm: 250, kg: 2000, machine: null, reason: 'no_size', mold_id: null, gauge_id: null, fits: [] },
    { id: 's6', code: 'T-1', thickness_mm: 1.4, width_mm: 149, kg: 300, machine: null, reason: 'no_gauge', mold_id: 'm-40', gauge_id: null, fits: [] },
  ],
};

test('sizes most pipes first, gauges most pipes first, strips counted per size they fit (FR-ANL-026, 027)', () => {
  const sizes = futureSizes(parseFuture(raw));
  assert.deepEqual(sizes.map((size) => size.mold.code), ['25x25', 'RD-32']);
  assert.deepEqual(sizes.map((size) => size.pipes), [425, 352]);
  assert.equal(sizes[0].lines.map((line) => line.gauge.name).join(','), '20 G,18 G');
  const [g20, g18] = sizes[0].lines;
  assert.deepEqual([g20.pipes, g20.kgMilli, g20.leftMilli, g20.strips.length], [345, 1800000, 6000, 2]);
  assert.deepEqual(g20.alsoFits.map((other) => other.mold.code), ['RD-32'], 'marked "or RD-32"');
  assert.deepEqual(g18.machines, ['M2']);
  assert.equal(lineSub(g18), 'on M2 · 1 strip');
  assert.deepEqual(g18.alsoFits, [], 'a strip on a machine fits only its machine');
});

test('summary counts each strip and its kg once, pipes at the size that makes the most (FR-ANL-025)', () => {
  const summary = futureSummary(parseFuture(raw));
  assert.deepEqual(summary, { strips: 6, kgMilli: 6600000, sizes: 2, pipes: 156 + 196 + 80 });
});

test('one size × gauge: the strips and the sum (FR-ANL-028)', () => {
  const future = parseFuture(raw);
  const line = futureLine(future, 'm-25', 'g-25-20');
  assert.ok(line);
  assert.equal(stripSum(line.strips[0], line.gauge), '800 kg ÷ 5.2 = 153 · 4.4 kg left');
  assert.equal(futureLine(future, 'm-40', 'nope'), null);
  assert.equal(moldSize(line.mold), '25×25');
  assert.equal(moldSize(future.molds.get('m-rd')), '32');
});

test('strips that can’t make a pipe, grouped with one reason (FR-ANL-029)', () => {
  const future = parseFuture(raw);
  const groups = blockedGroups(future);
  assert.deepEqual(groups.map((group) => [group.strips, group.kgMilli]), [[2, 4000000], [1, 300000]]);
  assert.equal(blockedReason(groups[0]), 'No pipe size for 250 mm');
  assert.equal(blockedReason(groups[1]), 'SQ-40: no gauge for 1.4 mm');
  assert.equal(blockedReason({ reason: 'no_weight', widthMm: '113', thicknessMm: '1', mold: 'SQ-30', gauge: '20 G' }),
    'SQ-30 · 20 G: no standard weight. Set it in Settings › Gauges');
  assert.equal(blockedReason(groups[0], textFor('zh')), '没有适合 250 mm 的管尺寸');
});

test('an empty or missing answer is no strips, not an error', () => {
  assert.deepEqual(futureSummary(parseFuture(null)), { strips: 0, kgMilli: 0, sizes: 0, pipes: 0 });
  assert.deepEqual(futureSizes(parseFuture({})), []);
});

test('Live: sizes and gauges most pipes first, with Free and bundles (FR-ANL-034)', () => {
  const sizes = liveSizes({ sizes: [
    { mold_id: 'm-40', mold_code: 'SQ-40', mold_width_mm: 40, mold_length_mm: 40, gauge_id: 'g1', gauge_name: '18 G', pipes: 250, free: 250, kg: 2500,
      bundles: [{ id: 'b1', code: 'B-1', day: '2026-12-10', pipes: 250, kg: 2500, is_opening: false }] },
    { mold_id: 'm-25', mold_code: '25x25', mold_width_mm: 25, mold_length_mm: 25, gauge_id: 'g2', gauge_name: '20 G', pipes: 480, free: 480, kg: 2400,
      bundles: [{ id: 'b2', code: 'B-2', day: null, pipes: 480, kg: 2400, is_opening: true }] },
    { mold_id: 'm-25', mold_code: '25x25', mold_width_mm: 25, mold_length_mm: 25, gauge_id: 'g3', gauge_name: '18 G', pipes: 960, free: 760, kg: 5900,
      bundles: [{ id: 'b3', code: 'B-3', day: '2026-12-11', pipes: 480, kg: 2950, is_opening: false },
        { id: 'b4', code: 'B-4', day: '2026-12-09', pipes: 480, kg: 2950, is_opening: false }] },
  ] });
  assert.deepEqual(sizes.map((size) => [size.code, size.pipes, size.free, size.bundles]), [['25x25', 1440, 1240, 3], ['SQ-40', 250, 250, 1]]);
  assert.deepEqual(sizes[0].gauges.map((gauge) => gauge.name), ['18 G', '20 G']);
  assert.equal(sizes[0].gauges[1].bundles[0].isOpening, true);
  assert.deepEqual(liveSummary(sizes), { pipes: 1690, free: 1490, bundles: 4 });
  assert.deepEqual(liveSizes(null), []);
});
