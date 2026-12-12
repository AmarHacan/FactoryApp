import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { buildReportXlsx, factoryTime, processDays, rangeState, reportFileName, reportSheets, REPORT_PROCESSES, stripsText } from './report-logic.ts';

const T = (hhmm) => `2026-12-05T${hhmm}:00+05:00`;
const report = {
  day: '2026-12-05',
  receiving: [{ at: T('08:40'), code: 'HR-1218', width_mm: 1219, thickness_mm: 1.6, kg: 10100, by: 'Worker A' }],
  big_slitting: [
    { at: T('09:05'), parent: 'HR-1210', parent_kg: 9900, child: 'BS-A', type: 'coil', width_mm: 400, kg: 3240, by: 'Imran' },
    { at: T('09:05'), parent: 'HR-1210', parent_kg: 9900, child: 'BS-B', type: 'coil', width_mm: 400, kg: 3240, by: 'Imran' },
    { at: T('09:06'), parent: 'HR-1210', parent_kg: 9900, child: 'BS-W', type: 'waste', width_mm: 19, kg: 70, by: 'Imran' },
  ],
  washing: [{ start: T('08:10'), end: T('09:30'), code: 'BS-1207-A', kg_in: 3010, kg_out: 2955, by: 'Sami' }],
  rolling: [{ start: T('10:00'), end: T('12:20'), code: 'BS-1205-B', thickness_in_mm: 1.6, thickness_out_mm: 1.12, kg_in: 2530, kg_out: 2515, waste_kg: 15, by: null }],
  small_slitting: [
    { at: T('13:10'), operation: 'o1', coil: 'BS-1205-B', type: 'strip', width_mm: 97, kg: 124, by: 'Faisal' },
    { at: T('13:10'), operation: 'o1', coil: 'BS-1205-B', type: 'strip', width_mm: 97, kg: 124, by: 'Faisal' },
    { at: T('13:10'), operation: 'o1', coil: 'BS-1205-B', type: 'strip', width_mm: 117, kg: 150, by: 'Faisal' },
    { at: T('13:11'), operation: 'o1', coil: 'BS-1205-B', type: 'waste', width_mm: null, kg: 38, by: 'Faisal' },
  ],
  pipe_bundles: [
    { at: T('11:00'), machine_id: 'm4', machine: '04', size: '2x2', gauge: '16 G', pipes: 336, kg: 4353, min_kg: 12.8, max_kg: 13.05, by: 'Usman' },
    { at: T('15:00'), machine_id: 'm4', machine: '04', size: '2x2', gauge: '16 G', pipes: 336, kg: 4353, min_kg: 12.8, max_kg: 13.05, by: 'Usman' },
    { at: T('16:00'), machine_id: 'm4', machine: '04', size: '2x2', gauge: '18 G', pipes: 500, kg: 5003, min_kg: 9.6, max_kg: 9.85, by: 'Usman' },
  ],
  pipe_machines: [{ machine_id: 'm4', machine: '04', scrap_kg: 229, operators: 'Usman' }],
};

const open = (bytes) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, data]) => [name, strFromU8(data)]));

describe('daily production report (FR-ANL-014, 017)', () => {
  it('names the file and shows factory times', () => {
    assert.equal(reportFileName('2026-12-05'), 'Production_2026-12-05.xlsx');
    assert.equal(factoryTime('2026-12-05T03:40:00Z'), '08:40');
  });

  it('sums each process for the Summary; waste only where it is recorded', () => {
    const days = Object.fromEntries(processDays(report).map((day) => [day.process, day]));
    assert.deepEqual([days.receiving.outCount, days.receiving.kgOut, days.receiving.waste], [1, 10100, null]);
    assert.deepEqual([days.big_slitting.entries, days.big_slitting.kgIn, days.big_slitting.kgOut, days.big_slitting.waste], [1, 6550, 6480, 70]);
    assert.equal(days.washing.waste, null);
    assert.deepEqual([days.rolling.kgIn - days.rolling.kgOut, days.rolling.waste], [15, 15]);
    assert.deepEqual([days.small_slitting.outCount, days.small_slitting.kgOut, days.small_slitting.waste], [3, 398, 38]);
    assert.deepEqual([days.pipe_making.outCount, days.pipe_making.kgOut, days.pipe_making.kgIn, days.pipe_making.waste], [1172, 13709, 13938, 229]);
  });

  it('marks the average against the standard range', () => {
    assert.equal(rangeState(12.96, 12.8, 13.05), 'OK');
    assert.equal(rangeState(10.01, 9.6, 9.85), 'above');
    assert.equal(rangeState(9.5, '9.60', '9.85'), 'below');
    assert.equal(rangeState(9.5, null, null), null);
  });

  it('lays out Pipe making like the paper report: a block per machine, a row per size × gauge, Total with scrap', () => {
    const pipe = reportSheets(report, ['pipe_making'])[1];
    assert.equal(pipe.rows[0][0].v, 'Machine 04 · Operator: Usman · 05-12-2026');
    assert.deepEqual(pipe.rows[2].map((cell) => cell?.v ?? null), [1, '2x2', '16 G', 672, 12.96, '12.80–13.05', 8706, 'OK']);
    assert.deepEqual(pipe.rows[3].map((cell) => cell?.v ?? null), [2, '2x2', '18 G', 500, 10.01, '9.60–9.85', 5003, 'above']);
    assert.deepEqual(pipe.rows[4].map((cell) => cell?.v ?? null), [null, 'Total', null, 1172, null, null, 13709, 'Scrap 229 kg']);
    assert.deepEqual(pipe.merges, ['A1:H1']);
  });

  it('small slitting has one row per parent coil, widths ascending, in time order (ANL-005)', () => {
    const two = { ...report, small_slitting: [
      ...report.small_slitting.map((row) => ({ ...row, parent_kg: 450 })),
      { at: T('15:40'), operation: 'o2', coil: 'BS-1206-A', parent_kg: 1000, type: 'strip', width_mm: 117, kg: 480, by: 'Faisal' },
      { at: T('15:40'), operation: 'o2', coil: 'BS-1206-A', parent_kg: 1000, type: 'strip', width_mm: 117, kg: 480, by: 'Faisal' },
    ] };
    const small = reportSheets(two, ['small_slitting'])[1];
    assert.deepEqual(small.rows[0].map((cell) => cell?.v), ['Time', 'Parent coil', 'Parent kg', 'Strips', 'Strip count', 'Strip kg', 'Waste kg', 'By']);
    assert.deepEqual(small.rows.slice(1).map((row) => row.map((cell) => cell?.v ?? null)), [
      ['13:10', 'BS-1205-B', 450, '97 × 2, 117 × 1', 3, 398, 38, 'Faisal'],
      ['15:40', 'BS-1206-A', 1000, '117 × 2', 2, 960, 0, 'Faisal'],
      ['Total', '2 coils', 1450, null, 5, 1358, 38, null],
    ]);
    assert.equal(typeof small.rows[1][2]?.v, 'number', 'Parent kg is a number; only Strips is text');
    assert.equal(processDays(two).find((day) => day.process === 'small_slitting')?.kgIn, 1450, 'Summary kg in is the parent kg');
  });

  it('before PROP-041 is applied: Parent kg is blank and kg in stays strips + waste', () => {
    const small = reportSheets(report, ['small_slitting'])[1];
    assert.deepEqual(small.rows[1].map((cell) => cell?.v ?? null), ['13:10', 'BS-1205-B', null, '97 × 2, 117 × 1', 3, 398, 38, 'Faisal']);
    assert.equal(processDays(report).find((day) => day.process === 'small_slitting')?.kgIn, 436);
    assert.equal(stripsText([{ width_mm: 117 }, { width_mm: '97' }, { width_mm: 97 }]), '97 × 2, 117 × 1');
  });

  it('builds a Summary plus the picked sheets, numbers as numbers, header frozen', () => {
    const files = open(buildReportXlsx(report, REPORT_PROCESSES));
    assert.match(files['xl/workbook.xml'], /<sheet name="Summary" sheetId="1" r:id="rId1"\/>.*<sheet name="Pipe making" sheetId="7" r:id="rId7"\/>/);
    assert.equal(Object.keys(files).filter((name) => name.startsWith('xl/worksheets/')).length, 7);
    assert.match(files['xl/worksheets/sheet1.xml'], /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(files['xl/worksheets/sheet2.xml'], /<c r="E2" s="2"><v>10100<\/v><\/c>/, 'kg is a number with the #,##0 style');
    assert.doesNotMatch(files['xl/worksheets/sheet7.xml'], /<pane /, 'the machine blocks are not frozen');
    const xfs = files['xl/styles.xml'].split('<cellXfs')[1].split('</cellXfs>')[0];
    assert.equal(xfs.split('<alignment horizontal="center"/>').length - 1, xfs.split('<xf ').length - 1, 'every cell style is centred');
    assert.match(files['xl/sharedStrings.xml'], /Worker A/);
    const only = open(buildReportXlsx(report, ['washing']));
    assert.equal(Object.keys(only).filter((name) => name.startsWith('xl/worksheets/')).length, 2);
  });
});
