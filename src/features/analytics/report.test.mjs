import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import {
  buildReportXlsx, factoryTime, processDays, rangeState, reportDataTime, reportFileName, reportSheets, REPORT_PROCESSES, stripsText,
} from './report-logic.ts';

const T = (hhmm) => `2026-12-05T${hhmm}:00+05:00`;
const report = {
  day: '2026-12-05',
  receiving: [{ at: T('08:40'), code: 'HR-1218', width_mm: 1219, thickness_mm: 1.6, kg: 10100, by: 'worker.a' }],
  big_slitting: [
    { at: T('09:05'), parent: 'HR-1210', parent_kg: 9900, child: 'BS-A', type: 'coil', width_mm: 400, kg: 3240, by: 'worker.b' },
    { at: T('09:05'), parent: 'HR-1210', parent_kg: 9900, child: 'BS-B', type: 'coil', width_mm: 400, kg: 3240, by: 'worker.b' },
    { at: T('09:06'), parent: 'HR-1210', parent_kg: 9900, child: 'BS-W', type: 'waste', width_mm: 19, kg: 70, by: 'worker.b' },
  ],
  washing: [{ start: T('08:10'), end: T('09:30'), code: 'BS-1207-A', kg_in: 3010, kg_out: 2955, by: 'worker.c' }],
  rolling: [{ start: T('10:00'), end: T('12:20'), code: 'BS-1205-B', thickness_in_mm: 1.6, thickness_out_mm: 1.12, kg_in: 2530, kg_out: 2515, waste_kg: 15, by: null }],
  small_slitting: [
    { at: T('13:10'), operation: 'o1', coil: 'BS-1205-B', type: 'strip', width_mm: 97, kg: 124, by: 'worker.d' },
    { at: T('13:10'), operation: 'o1', coil: 'BS-1205-B', type: 'strip', width_mm: 97, kg: 124, by: 'worker.d' },
    { at: T('13:10'), operation: 'o1', coil: 'BS-1205-B', type: 'strip', width_mm: 117, kg: 150, by: 'worker.d' },
    { at: T('13:11'), operation: 'o1', coil: 'BS-1205-B', type: 'waste', width_mm: null, kg: 38, by: 'worker.d' },
  ],
  pipe_bundles: [
    { at: T('11:00'), machine_id: 'm4', machine: '04', size: '2x2', gauge: '16 G', pipes: 336, kg: 4353, min_kg: 12.8, max_kg: 13.05, by: 'worker.e' },
    { at: T('15:00'), machine_id: 'm4', machine: '04', size: '2x2', gauge: '16 G', pipes: 336, kg: 4353, min_kg: 12.8, max_kg: 13.05, by: 'worker.e' },
    { at: T('16:00'), machine_id: 'm4', machine: '04', size: '2x2', gauge: '18 G', pipes: 500, kg: 5003, min_kg: 9.6, max_kg: 9.85, by: 'worker.e' },
  ],
  pipe_machines: [{ machine_id: 'm4', machine: '04', scrap_kg: 229, operators: 'worker.e' }],
};

const at = new Date('2026-12-13T13:42:00Z'); // 18:42 factory time, a later day
const download = { at, by: 'Admin user' };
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
    const pipe = reportSheets(report, ['pipe_making'], at)[1];
    assert.equal(pipe.rows[0][0].v, 'Machine 04 · Operator: worker.e · 05-12-2026');
    assert.deepEqual(pipe.rows[2].map((cell) => cell?.v ?? null), [1, '2x2', '16 G', 672, 12.96, '12.80–13.05', 8706, 'Within range']);
    assert.deepEqual(pipe.rows[3].map((cell) => cell?.v ?? null), [2, '2x2', '18 G', 500, 10.01, '9.60–9.85', 5003, 'Above range']);
    assert.deepEqual(pipe.rows[4].map((cell) => cell?.v ?? null), [null, 'Total', null, 1172, null, null, 13709, 'Scrap 229 kg']);
    assert.deepEqual(pipe.merges, ['A1:H1']);
    assert.deepEqual(pipe.rows[1].map((cell) => cell?.v), ['Sr', 'Pipe size', 'Gauge', 'Pipes', 'Avg kg per pipe', 'Standard range (kg per pipe)',
      'Total weight (kg)', 'Weight check']);
    assert.equal(pipe.rows[3][7].s, 5, 'Above range is red');
    assert.deepEqual([pipe.freezeRows, pipe.filter], [3, false], 'machine blocks: rows 1–3 frozen, no filter');
  });

  it('small slitting has one row per parent coil, widths ascending, in time order (ANL-005)', () => {
    const two = { ...report, small_slitting: [
      ...report.small_slitting.map((row) => ({ ...row, parent_kg: 450 })),
      { at: T('15:40'), operation: 'o2', coil: 'BS-1206-A', parent_kg: 1000, type: 'strip', width_mm: 117, kg: 480, by: 'worker.d' },
      { at: T('15:40'), operation: 'o2', coil: 'BS-1206-A', parent_kg: 1000, type: 'strip', width_mm: 117, kg: 480, by: 'worker.d' },
    ] };
    const small = reportSheets(two, ['small_slitting'], at)[1];
    assert.deepEqual(small.rows[0].map((cell) => cell?.v), ['Date and time', 'Parent coil ID', 'Parent weight (kg)', 'Strip widths (mm)', 'Strip count', 'Strip weight (kg)', 'Waste (kg)',
      'Entered by']);
    assert.deepEqual(small.rows.slice(1).map((row) => row.map((cell) => cell?.v ?? null)), [
      ['05-12-2026 13:10', 'BS-1205-B', 450, '97 × 2, 117 × 1', 3, 398, 38, 'worker.d'],
      ['05-12-2026 15:40', 'BS-1206-A', 1000, '117 × 2', 2, 960, 0, 'worker.d'],
      ['Total', '2 coils', 1450, null, 5, 1358, 38, null],
    ]);
    assert.equal(typeof small.rows[1][2]?.v, 'number', 'Parent kg is a number; only Strips is text');
    assert.equal(processDays(two).find((day) => day.process === 'small_slitting')?.kgIn, 1450, 'Summary kg in is the parent kg');
  });

  it('before PROP-041 is applied: Parent kg is blank and kg in stays strips + waste', () => {
    const small = reportSheets(report, ['small_slitting'], at)[1];
    assert.deepEqual(small.rows[1].map((cell) => cell?.v ?? null), ['05-12-2026 13:10', 'BS-1205-B', null, '97 × 2, 117 × 1', 3, 398, 38, 'worker.d']);
    assert.equal(processDays(report).find((day) => day.process === 'small_slitting')?.kgIn, 436);
    assert.equal(stripsText([{ width_mm: 117 }, { width_mm: '97' }, { width_mm: 97 }]), '97 × 2, 117 × 1');
  });

  it('header block on every sheet (XLS-001): headline, whole day, downloaded by; column names in full', () => {
    const sheets = reportSheets(report, REPORT_PROCESSES, at);
    assert.deepEqual(sheets.map((sheet) => sheet.header?.title), ['Production report · Summary', 'Production report · HR coil receiving',
      'Production report · Big slitting', 'Production report · Acid washing', 'Production report · Cold rolling', 'Production report · Small slitting',
      'Production report · Pipe making']);
    for (const sheet of sheets) assert.equal(sheet.header?.dataTime, 'Data for: 05-12-2026, whole day (00:00–23:59, factory time)');
    const names = (index) => sheets[index].rows[0].map((cell) => cell?.v);
    assert.deepEqual(names(0), ['Process', 'Entries', 'Count in', 'Count out', 'Weight in (kg)', 'Weight out (kg)', 'Weight lost (kg)', 'Waste (kg)', 'Yield (%)']);
    assert.deepEqual(names(1), ['Date and time', 'Coil ID', 'Width (mm)', 'Thickness (mm)', 'Weight (kg)', 'Entered by']);
    assert.deepEqual(names(2), ['Date and time', 'Parent coil ID', 'Parent weight (kg)', 'Child coil ID', 'Width (mm)', 'Weight (kg)', 'Waste (kg)', 'Entered by']);
    assert.deepEqual(names(3), ['Start date and time', 'End date and time', 'Coil ID', 'Weight in (kg)', 'Weight out (kg)', 'Weight lost (kg)', 'Entered by']);
    assert.deepEqual(names(4), ['Start date and time', 'End date and time', 'Coil ID', 'Thickness in (mm)', 'Thickness out (mm)', 'Weight in (kg)',
      'Weight out (kg)', 'Waste (kg)', 'Entered by']);
    assert.deepEqual(sheets[3].rows[1].slice(0, 2).map((cell) => cell?.v), ['05-12-2026 08:10', '05-12-2026 09:30']);
    for (const sheet of sheets.slice(0, 6)) assert.equal(sheet.rows[0][0]?.s, 10, `${sheet.name}: column names green`);
    for (const sheet of sheets.slice(0, 6)) assert.equal(sheet.tailRows, 1, `${sheet.name}: Total kept out of the filter`);
    const big = sheets[0].rows.find((row) => row[0]?.v === 'Big slitting');
    assert.deepEqual([big[2].v, big[2].s, big[3].s], ['1 coils', 19, 19], 'count text right-aligned, never read into Entries (fix round)');
  });

  it('a day still running adds "up to HH:mm"', () => {
    const today = { ...report, day: '2026-12-13' };
    assert.equal(reportDataTime(today, at), 'Data for: 13-12-2026, whole day (00:00–23:59, factory time) · up to 18:42');
    assert.equal(reportDataTime(report, at), 'Data for: 05-12-2026, whole day (00:00–23:59, factory time)');
  });

  it('builds a Summary plus the picked sheets, numbers as numbers, header frozen', () => {
    const files = open(buildReportXlsx(report, REPORT_PROCESSES, download));
    assert.match(files['xl/workbook.xml'], /<sheet name="Summary" sheetId="1" r:id="rId1"\/>.*<sheet name="Pipe making" sheetId="7" r:id="rId7"\/>/);
    assert.equal(Object.keys(files).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).length, 7);
    assert.match(files['xl/worksheets/sheet1.xml'], /<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"\/>/);
    assert.match(files['xl/worksheets/sheet2.xml'], /<c r="E5" s="2"><v>10100<\/v><\/c>/, 'kg is a number with the #,##0 style');
    assert.match(files['xl/worksheets/sheet2.xml'], /<autoFilter ref="A4:F5"\/>/, 'filter on the column names, Total left out');
    assert.match(files['xl/worksheets/sheet7.xml'], /<pane ySplit="3" topLeftCell="A4"/, 'machine blocks: rows 1–3 frozen');
    assert.doesNotMatch(files['xl/worksheets/sheet7.xml'], /<autoFilter/);
    assert.match(files['xl/worksheets/sheet7.xml'], /<mergeCell ref="A4:H4"\/>/, 'block title merge moved under the header block');
    assert.match(files['xl/sharedStrings.xml'], /worker\.a/);
    assert.match(files['xl/sharedStrings.xml'], /Downloaded: 13-12-2026 18:42 by Admin user · FactoryApp/);
    const only = open(buildReportXlsx(report, ['washing'], download));
    assert.equal(Object.keys(only).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).length, 2);
  });
});
