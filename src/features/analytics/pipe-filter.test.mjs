import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  filterPipeBundles, gaugeLine, NO_PIPE_FILTER, onlyParam, parseOnly, pipeFilterOn, pipeView, sizeChipText, sizeOnly,
} from './pipe-filter.ts';

// PIP-040 (pipe-inventory-frd FR-PIP-043–047, FR-ANL-036). Sample bundles only (P-41).
const bundle = (id, moldId, moldCode, gaugeId, gaugeName, pipes, weightKg, extra = {}) => ({
  id, code: id, createdAt: '2026-12-03T08:00:00.000Z', createdBy: 'u', pipes, pipesLeft: pipes, weightKg, perPipeKg: '1', tolerance: 'within',
  corrected: false, isOpening: false, runId: 'r', runStatus: 'finished', machine: 'M1', moldId, moldCode, moldWidthMm: '50', moldLengthMm: '50',
  gaugeId, gaugeName, standard: { stdKg: '5.2', minKg: '5', maxKg: '5.4' }, ...extra,
});

// Size A (mold a): 16 G 3 bundles 200 pipes 1,000 kg (one below, one part-dispatched); 18 G 1 opening bundle 50 pipes.
// Size B (mold b): 20 G 2 bundles 100 pipes 2,000 kg (one above), all locked. One bundle sent out in full.
const bundles = [
  bundle('A1', 'a', 'SQ-A', 'g16', '16 G', 100, '500'),
  bundle('A2', 'a', 'SQ-A', 'g16', '16 G', 60, '300', { tolerance: 'below', perPipeKg: '4.9' }),
  bundle('A3', 'a', 'SQ-A', 'g16', '16 G', 80, '400', { pipesLeft: 40, perPipeKg: '5' }),
  bundle('A4', 'a', 'SQ-A', 'g18', '18 G', 50, '250', { isOpening: true, runId: null }),
  bundle('B1', 'b', 'SQ-B', 'g20', '20 G', 50, '1000'),
  bundle('B2', 'b', 'SQ-B', 'g20', '20 G', 50, '1000', { tolerance: 'above', perPipeKg: '20' }),
  bundle('B3', 'b', 'SQ-B', 'g20', '20 G', 30, '600', { pipesLeft: 0 }),
];
const locks = new Map([['a:g16', 50], ['b:g20', 100]]);
const ids = (list) => list.map((item) => item.id);

describe('Pipe inventory grouped view (FR-PIP-043)', () => {
  it('groups by size, largest kg first, counting the yard part', () => {
    const view = pipeView(bundles, NO_PIPE_FILTER, locks);
    assert.deepEqual(view.sizes.map((size) => [size.code, size.bundles, size.pipes, size.kgMilli]),
      [['SQ-B', 2, 100, 2000000], ['SQ-A', 4, 250, 1250000]]);
    assert.deepEqual(view.total, { bundles: 6, pipes: 350, kgMilli: 3250000 });
    assert.equal(view.line, null);
    assert.equal(view.yard.length, 6, 'a bundle sent out in full leaves stock');
    assert.deepEqual(view.sizes[1].gauges.map((gauge) => gauge.size.latest.gaugeName), ['16 G', '18 G']);
  });

  it('gauge lines: below / above, bundles, opening and the locks on the whole gauge', () => {
    const view = pipeView(bundles, NO_PIPE_FILTER, locks);
    const [g16, g18] = view.sizes[1].gauges;
    assert.deepEqual(gaugeLine(g16, view.full, locks, false),
      { name: '16 G', below: '1 below', above: null, lead: '3 bdl', lock: { text: '50 locked · 150 free', gap: false } });
    assert.deepEqual(gaugeLine(g18, view.full, locks, false),
      { name: '18 G', below: null, above: null, lead: '1 bdl · 1 opening', lock: { text: 'all free', gap: false } });
    assert.equal(gaugeLine(g16, view.full, null, false).lock, null, 'no lock text while the locks are not known');
  });
});

describe('Pipe inventory filters (FR-PIP-044, 045)', () => {
  it('Size shows one mold; the line counts sizes; the yard stays whole', () => {
    const view = pipeView(bundles, { ...NO_PIPE_FILTER, mold: 'a' }, locks);
    assert.deepEqual(view.sizes.map((size) => size.code), ['SQ-A']);
    assert.deepEqual(view.total, { bundles: 4, pipes: 250, kgMilli: 1250000 });
    assert.equal(view.line, 'Showing 1 of 2 sizes');
    assert.equal(view.yard.length, 6);
    assert.equal(sizeChipText(view, 'a'), 'SQ-A');
    assert.equal(sizeChipText(view, null), 'All sizes');
  });

  it('Free to sell hides gauges with no free pipes and sums the free pipes shown', () => {
    const view = pipeView(bundles, { ...NO_PIPE_FILTER, free: true }, locks);
    assert.deepEqual(ids(view.shown), ['A1', 'A2', 'A3', 'A4']);
    assert.equal(view.line, '200 of 250 pipes free');
    assert.deepEqual(ids(filterPipeBundles(bundles, { ...NO_PIPE_FILTER, free: true }, null)), ['A1', 'A2', 'A3', 'A4', 'B1', 'B2'],
      'no locks known: every gauge is free');
  });

  it('Off weight keeps bundles outside the tolerance; the gauge names the limit', () => {
    const filter = { ...NO_PIPE_FILTER, off: true };
    const view = pipeView(bundles, filter, locks);
    assert.deepEqual(ids(view.shown), ['A2', 'B2']);
    assert.equal(view.line, '2 of 6 bundles are off weight');
    assert.equal(gaugeLine(view.sizes[0].gauges[0], view.full, locks, true).lead, '1 bdl · above 5.4 kg per pipe');
    assert.equal(gaugeLine(view.sizes[0].gauges[0], view.full, locks, true).lock, null);
  });

  it('Opening keeps opening bundles only', () => {
    const view = pipeView(bundles, { ...NO_PIPE_FILTER, opening: true }, locks);
    assert.deepEqual(ids(view.shown), ['A4']);
    assert.equal(view.line, '1 of 6 bundles are opening stock');
  });

  it('chips combine (AND) and the lines join', () => {
    const view = pipeView(bundles, { mold: 'a', free: true, off: true, opening: false }, locks);
    assert.deepEqual(ids(view.shown), ['A2']);
    assert.equal(view.line, 'Showing 1 of 2 sizes · 60 of 60 pipes free · 1 of 6 bundles are off weight');
    const none = pipeView(bundles, { ...NO_PIPE_FILTER, off: true, opening: true }, locks);
    assert.deepEqual(none.shown, []);
    assert.equal(none.line, 'Showing 0 of 6 bundles');
    assert.equal(pipeFilterOn(NO_PIPE_FILTER), false);
  });

  it('free pipes never exceed what is shown of a gauge', () => {
    const view = pipeView(bundles, { ...NO_PIPE_FILTER, free: true, off: true }, locks);
    assert.equal(view.line, '60 of 60 pipes free · 1 of 6 bundles are off weight');
  });
});

describe('Size screen carries the filter (FR-PIP-046)', () => {
  it('only matching bundles, with the line', () => {
    const size = bundles.slice(0, 3);
    assert.deepEqual(sizeOnly(size, { off: true, opening: false }).line, 'Off weight only · 1 of 3 bundles');
    assert.deepEqual(ids(sizeOnly(size, { off: true, opening: false }).bundles), ['A2']);
    assert.deepEqual(sizeOnly(size, { off: false, opening: false }), { bundles: size, line: null });
  });

  it('route param round trip', () => {
    assert.equal(onlyParam({ off: true, opening: true }), 'off,opening');
    assert.equal(onlyParam({ off: false, opening: false }), null);
    assert.deepEqual(parseOnly('off,opening'), { off: true, opening: true });
    assert.deepEqual(parseOnly(undefined), { off: false, opening: false });
  });
});
