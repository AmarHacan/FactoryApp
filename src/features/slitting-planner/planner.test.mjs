import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  candidates, cutBlocks, emptyForm, fittingGauge, formProblem, gaugeFit, gaugeRows, leftOutLine, lineText, noGaugeLine, notUsedLines,
  otherFit, planCoil, resultsHeader, scrapLine, sizeLabel, stripWeight, toleranceHint, usedLine,
} from './planner-logic.ts';

// The owner's chart (DOC-20261010-WA0092.pdf, SPL-001 handoff §2b): size, strip mm, gauge, thickness from–to, weight min–max.
const CHART = `
20x20|77|1.60|1.437|1.492|5.3|5.5
20x20|77|1.20|1.085|1.139|4|4.2
20x20|77|1.00|0.895|0.949|3.3|3.5
20x20|77|0.90|0.759|0.814|2.8|3
20x20|77|0.80|0.692|0.746|2.55|2.75
20x20|77|0.70|0.624|0.678|2.3|2.5
20x20|77|0.60|0.502|0.556|1.85|2.05
25x25|97|1.60|1.464|1.507|6.8|7
25x25|97|1.20|1.098|1.141|5.1|5.3
25x25|97|1.00|0.926|0.969|4.3|4.5
25x25|97|0.90|0.818|0.861|3.8|4
25x25|97|0.80|0.710|0.754|3.3|3.5
25x25|97|0.70|0.614|0.657|2.85|3.05
25x25|97|0.60|0.538|0.581|2.5|2.7
Strip 113 mm|113|1.60|1.552|1.589|8.4|8.6
Strip 113 mm|113|1.20|1.155|1.192|6.25|6.45
Strip 113 mm|113|1.00|0.961|0.998|5.2|5.4
Strip 113 mm|113|0.90|0.850|0.887|4.6|4.8
Strip 113 mm|113|0.80|0.758|0.795|4.1|4.3
Strip 113 mm|113|0.70|0.665|0.702|3.6|3.8
Strip 113 mm|113|0.60|0.536|0.573|2.9|3.1
Strip 123 mm|123|1.60|1.554|1.587|9.15|9.35
Strip 123 mm|123|1.20|1.155|1.188|6.8|7
Strip 123 mm|123|1.00|0.951|0.985|5.6|5.8
Strip 123 mm|123|0.90|0.866|0.900|5.1|5.3
Strip 123 mm|123|0.80|0.756|0.789|4.45|4.65
Strip 123 mm|123|0.70|0.645|0.679|3.8|4
Strip 123 mm|123|0.60|0.543|0.577|3.2|3.4
Strip 149 mm|149|1.60|1.479|1.514|10.55|10.8
Strip 149 mm|149|1.20|1.107|1.142|7.9|8.15
Strip 149 mm|149|1.00|0.925|0.960|6.6|6.85
Strip 149 mm|149|0.90|0.827|0.862|5.9|6.15
Strip 149 mm|149|0.80|0.729|0.764|5.2|5.45
Strip 149 mm|149|0.70|0.645|0.680|4.6|4.85
Strip 149 mm|149|0.60|0.533|0.568|3.8|4.05
Strip 173 mm|173|1.60|1.545|1.575|12.8|13.05
Strip 173 mm|173|1.20|1.159|1.189|9.6|9.85
Strip 173 mm|173|1.00|0.972|1.002|8.05|8.3
Strip 173 mm|173|0.90|0.869|0.899|7.2|7.45
Strip 173 mm|173|0.80|0.760|0.791|6.3|6.55
Strip 173 mm|173|0.70|0.640|0.670|5.3|5.55
Strip 173 mm|173|0.60|0.549|0.579|4.55|4.8
Strip 177 mm|177|1.60|1.510|1.540|12.8|13.05
Strip 177 mm|177|1.20|1.133|1.162|9.6|9.85
Strip 177 mm|177|1.00|0.950|0.979|8.05|8.3
Strip 177 mm|177|0.90|0.849|0.879|7.2|7.45
Strip 177 mm|177|0.80|0.743|0.773|6.3|6.55
Strip 177 mm|177|0.70|0.625|0.655|5.3|5.55
Strip 177 mm|177|0.60|0.537|0.566|4.55|4.8
Strip 189 mm|189|1.60|1.414|1.442|12.8|13.05
Strip 189 mm|189|1.20|1.061|1.088|9.6|9.85
Strip 189 mm|189|1.00|0.889|0.917|8.05|8.3
Strip 189 mm|189|0.90|0.796|0.823|7.2|7.45
Strip 189 mm|189|0.80|0.696|0.724|6.3|6.55
Strip 189 mm|189|0.70|0.586|0.613|5.3|5.55
Strip 189 mm|189|0.60|0.503|0.530|4.55|4.8
Strip 225 mm|225|1.60|1.536|1.564|16.55|16.85
Strip 225 mm|225|1.20|1.151|1.179|12.4|12.7
Strip 225 mm|225|1.00|0.956|0.984|10.3|10.6
Strip 225 mm|225|0.90|0.854|0.882|9.2|9.5
Strip 225 mm|225|0.80|0.743|0.770|8|8.3
Strip 225 mm|225|0.70|0.650|0.678|7|7.3
Strip 225 mm|225|0.60|0.557|0.585|6|6.3`;
const rows = CHART.trim().split('\n').map((line) => line.split('|'));
const sizes = [...new Map(rows.map(([code, width]) => [code, { id: code, code, stripWidthMm: width }])).values()];
const gauges = rows.map(([code, , name, fromMm, toMm, minKg, maxKg]) => ({ id: `${code}/${name}`, moldId: code, name, fromMm, toMm, minKg, maxKg }));
const size = (code) => sizes.find((s) => s.code === code);
const gauge = (code, name) => gauges.find((g) => g.moldId === code && g.name === name);
const plan = (width, neededCode, percent = 0, thickness = '1.12') => planCoil({
  width, thickness, neededSize: size(neededCode), neededGauge: gauge(neededCode, '1.20'), sizes, gauges, scrapMin: 5, scrapMax: 15, percent,
});
const shape = (p) => `${p.lines.map((line) => `${line.count}×${line.size.stripWidthMm}`).join(' + ')} = ${p.scrap / 100}`;

describe('weights and fits (FR-SPL-005)', () => {
  it('weight per 20 ft = width × thickness × 7.85 × 6.1 ÷ 1000, 2 decimals', () => {
    assert.equal(stripWeight('97', '1.12'), 5200);
    assert.equal(stripWeight('77', '1.12'), 4130);
    assert.equal(stripWeight('149', '1.12'), 7990);
    assert.equal(stripWeight('177', '1.12'), 9490);
  });
  it('acceptance 1: at 1.12 mm the fitting sizes are 77, 97 and 149 (gauge 1.20)', () => {
    const fit = sizes.filter((s) => gauges.some((g) => g.moldId === s.id && gaugeFit(s.stripWidthMm, g, '1.12') === 'fits'));
    assert.deepEqual(fit.map((s) => s.stripWidthMm), ['77', '97', '149']);
    assert.deepEqual(candidates(sizes, gauges, '25x25', '1.12', 0).map((c) => `${c.size.stripWidthMm}/${c.gauge.name}`), ['77/1.20', '149/1.20']);
  });
  it('acceptance 5: the Gauge list of 97 mm at 1.12 selects 1.20; 1.60 too thin, 1.00 and below too thick', () => {
    const list = gaugeRows(size('25x25'), gauges.filter((g) => g.moldId === '25x25'), '1.12');
    assert.deepEqual(list.map((row) => [row.gauge.name, row.status]), [['1.60', 'too thin'], ['1.20', '5.20 kg ✓'], ['1.00', 'too thick'],
      ['0.90', 'too thick'], ['0.80', 'too thick'], ['0.70', 'too thick'], ['0.60', 'too thick']]);
    assert.equal(list[1].limits, '1.098–1.141 mm · 5.1–5.3 kg');
    assert.equal(fittingGauge(size('25x25'), gauges.filter((g) => g.moldId === '25x25'), '1.12')?.name, '1.20');
    assert.equal(noGaugeLine(size('25x25'), '1.70'), 'No gauge of 97 mm takes 1.7 mm.');
  });
  it('a gauge with no weight range is not used', () => {
    assert.equal(gaugeFit('97', { ...gauge('25x25', '1.20'), minKg: null }, '1.12'), 'no weight range set');
  });
});

describe('plans (FR-SPL-006–008; acceptance 2–4, 6)', () => {
  it('acceptance 2: best 7 × 97 + 5 × 77 + 1 × 149 (6 mm, least scrap), then 4 × 97 … (9), 3 × 97 … (9)', () => {
    const result = plan('1219', '25x25');
    assert.deepEqual(result.plans.map(shape), ['7×97 + 5×77 + 1×149 = 6', '4×97 + 1×77 + 5×149 = 9', '3×97 + 10×77 + 1×149 = 9']);
    assert.deepEqual(result.plans.map((p) => p.leastScrap), [true, false, false]);
    assert.equal(scrapLine(result.plans[0], '1219'), 'Scrap 6 mm · 0.5%');
    assert.equal(usedLine(result.plans[0], '1219'), 'Used 1,213 of 1,219 mm · 13 strips');
    assert.equal(cutBlocks(result.plans[0], '1219').length, 14);
  });
  it('acceptance 3: 12 × 97 (55 mm) and 10 × 97 + 3 × 77 (18 mm) are left out', () => {
    assert.equal(leftOutLine(plan('1219', '25x25'), size('25x25')),
      '12 × 97 leaves 55 mm · 10 × 97 + 3 × 77 leaves 18 mm · other counts leave 21–75 mm.');
  });
  it('acceptance 4: not used: 113, 123, 173, 177, 225 too thin; 189 too thick', () => {
    const lines = notUsedLines(plan('1219', '25x25'), '1.12');
    assert.equal(lines[0].title, 'Too thin: 113, 123, 173, 177, 225 mm');
    assert.equal(lines[1].title, 'Too thick: 189 mm');
  });
  it('acceptance 6: coil 610 × 1.12 has one plan, 3 × 97 + 4 × 77 with 11 mm scrap', () => {
    assert.deepEqual(plan('610', '25x25').plans.map(shape), ['3×97 + 4×77 = 11']);
  });
  it('lines with their working (FR-SPL-007)', () => {
    const [needed, other, wide] = plan('1219', '25x25').plans[0].lines;
    assert.deepEqual(lineText(needed, '1.12', 0), { title: '7 × 97 mm strip · 25x25 · 1.20', weight: '5.20 kg / 20 ft ✓ 5.10–5.30',
      working: ['Actual 97×1.12×6.1×7.85÷1000 = 5.20', 'Min 97×1.098×6.1×7.85÷1000 = 5.10', 'Max 97×1.141×6.1×7.85÷1000 = 5.30'] });
    assert.equal(lineText(wide, '1.12', 0).title, '1 × 149 mm strip · 1.20');
    assert.equal(lineText(other, '1.12', 0).weight, '4.13 kg / 20 ft ✓ 4.00–4.20');
    assert.equal(resultsHeader(size('25x25'), gauge('25x25', '1.20'), 5, 15, 0), 'Needed: 25x25 · 97 mm · 1.20 · scrap 5–15 mm');
    assert.equal(sizeLabel(size('Strip 149 mm')), '149 mm');
  });
});

describe('gauge weight tolerance (FR-SPL-014; reading (a), owner 1 Dec)', () => {
  it('acceptance 8: at 2% 177 mm fits in tolerance; 9 × 97 + 2 × 77 + 1 × 177 (15), 8 × 97 … (12), 7 × 97 … (6, least scrap)', () => {
    const result = plan('1219', '25x25', 2);
    assert.deepEqual(result.plans.map(shape), ['9×97 + 2×77 + 1×177 = 15', '8×97 + 1×77 + 2×177 = 12', '7×97 + 5×77 + 1×149 = 6']);
    assert.deepEqual(result.plans.map((p) => p.leastScrap), [false, false, true]);
    const line177 = result.plans[0].lines.find((line) => line.size.stripWidthMm === '177');
    assert.equal(line177.inTolerance, true);
    assert.deepEqual(lineText(line177, '1.12', 2), { title: '1 × 177 mm strip · 1.20',
      weight: '9.49 kg / 20 ft ✓ standard 9.60–9.85 · with ±2% 9.41–10.05',
      working: ['Weight 177×1.12×6.1×7.85÷1000 = 9.49 kg', 'Min 9.60 −2% = 9.41 kg', 'Max 9.85 +2% = 10.05 kg'] });
    assert.equal(lineText(result.plans[0].lines[0], '1.12', 2).weight, '5.20 kg / 20 ft ✓ 5.10–5.30 · no tolerance');
    assert.equal(resultsHeader(size('25x25'), gauge('25x25', '1.20'), 5, 15, 2), 'Needed: 25x25 · 97 mm · 1.20 · others ±2% · scrap 5–15 mm');
    assert.equal(toleranceHint(2, size('25x25'), { size: size('Strip 177 mm'), gauge: gauge('Strip 177 mm', '1.20') }),
      'Widens the 20 ft weight range of the other sizes by ±2%, e.g. 177 mm · 1.20: 9.60–9.85 → 9.41–10.05 kg. 25x25 keeps its own range. 0 = range as set.');
  });
  it('reading (a): above 0% only the widened weight counts; the thickness limits are not checked (negative case for (b))', () => {
    // 177 · 1.20 takes 1.133–1.162 mm, so at 1.12 it is "too thin" on thickness, yet fits on weight at 2%.
    assert.equal(gaugeFit('177', gauge('Strip 177 mm', '1.20'), '1.12'), 'too thin');
    assert.deepEqual(otherFit('177', gauge('Strip 177 mm', '1.20'), '1.12', 2), { inTolerance: true });
    // At 0% both checks stay.
    assert.equal(otherFit('177', gauge('Strip 177 mm', '1.20'), '1.12', 0), null);
  });
  it('the needed pipe never takes the tolerance', () => {
    assert.ok(!candidates(sizes, gauges, '25x25', '1.12', 2).some((c) => c.size.id === '25x25'));
  });
});

describe('form (FR-SPL-004)', () => {
  const needed = { size: size('25x25'), gauge: gauge('25x25', '1.20') };
  const form = (over) => ({ ...emptyForm(), width: '1219', thickness: '1.12', sizeId: '25x25', gaugeId: '25x25/1.20', ...over });
  it('starts at scrap 5–15 and 0%, and names the first missing field', () => {
    assert.deepEqual([emptyForm().scrapMin, emptyForm().scrapMax, emptyForm().tolerance], ['5', '15', '0']);
    assert.equal(formProblem(emptyForm(), null), 'Enter the coil width');
    assert.equal(formProblem(form({ thickness: '1.1234' }), needed), 'Thickness: above 0, up to 3 decimals');
    assert.equal(formProblem(form({ scrapMin: '15', scrapMax: '15' }), needed), 'Scrap max must be more than scrap min.');
    assert.equal(formProblem(form({ tolerance: '11' }), needed), 'Tolerance: 0 to 10, one decimal');
    assert.equal(formProblem(form({ thickness: '1.30' }), needed), 'Gauge 1.20 doesn’t take 1.3 mm');
    assert.equal(formProblem(form({}), needed), null);
  });
});
