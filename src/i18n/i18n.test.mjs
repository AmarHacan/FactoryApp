import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { en } from './en.ts';
import { zh } from './zh.ts';
import { asLanguage, countText, dayMonth, english, textFor, translate } from './text.ts';
import { formatNow, formatToday } from '../features/home/process-counts.ts';
import { signInError } from '../features/access/users-logic.ts';
import { toAccess } from '../features/access/access-logic.ts';

describe('text lookup (LNG-001, FR-LNG-006)', () => {
  it('fills {names} and keeps unknown ones', () => {
    assert.equal(translate('en', 'home.updated', { time: '09:12' }), 'Updated 09:12');
    assert.equal(translate('zh', 'home.updated', { time: '09:12' }), '更新于 09:12');
    assert.equal(translate('en', 'home.updated'), 'Updated {time}');
  });
  it('a missing Chinese line shows the English text, never a name or a blank', () => {
    assert.equal(translate('zh', 'language.en'), 'English');
    for (const key of Object.keys(en)) assert.ok(translate('zh', key).length > 0, key);
  });
  it('the Chinese file only has names the English file has, each with the same {names}', () => {
    const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    for (const [key, text] of Object.entries(zh)) {
      assert.ok(key in en, `unknown name ${key}`);
      assert.equal(names(text), names(en[key]), key);
    }
  });
  it('counts and dates', () => {
    assert.equal(countText(english, 'settings.roles.count', 1), '1 role');
    assert.equal(countText(english, 'settings.roles.count', 3), '3 roles');
    assert.equal(countText(textFor('zh'), 'settings.roles.count', 3), '3 个角色');
    const date = new Date(2026, 11, 5);
    assert.equal(dayMonth('en', date), '5 Dec');
    assert.equal(dayMonth('zh', date), '12月5日');
  });
  it('only en and zh are languages', () => {
    assert.equal(asLanguage('zh'), 'zh');
    assert.equal(asLanguage('fr'), null);
    assert.equal(asLanguage(undefined), null);
  });
});

describe('screens in Chinese (LNG-HOME-ZH, LNG-SIGNIN)', () => {
  const zhText = textFor('zh');
  it('Home lines: words change, numbers and kg stay', () => {
    assert.deepEqual(formatNow({ process: 'receiving', available: 2 }, zhText).map((p) => p.text), ['可用 2 卷']);
    assert.deepEqual(formatNow({ process: 'washing', ready: 0, inProcess: 0 }, zhText), [{ text: '无待处理', amber: false, idle: true }]);
    assert.deepEqual(formatToday({ count: 3, kgMilli: 18_420_000 }, 'coil', zhText), { main: '3 卷', sub: '18,420 kg' });
    assert.equal(formatNow({ process: 'washing', ready: 0, inProcess: 0 })[0]?.idle, true);
  });
  it('sign-in messages', () => {
    assert.equal(signInError({ code: 'invalid_credentials' }, zhText), '用户名或密码错误。');
    assert.equal(signInError({ code: 'invalid_credentials' }), 'Wrong username or password.');
  });
  it('the user language from my_access; unknown before PROP-024', () => {
    const row = { is_admin: false, roles: [], extra_keys: [], access_keys: [], is_active: true, first_name: 'A', last_name: 'B', username: 'ab' };
    assert.equal(toAccess({ ...row, language: 'zh' }).language, 'zh');
    assert.equal(toAccess(row).language, null);
    assert.equal(toAccess(null).language, null);
  });
});

describe('HR coil receiving in Chinese (LNG-001 part 2)', async () => {
  const { formatDateTime, formatLongDate, formatShortDate } = await import('../features/receiving/services/receiving-format.ts');
  const { firstProblemLabel, validateReceivingFields } = await import('../features/receiving/services/receiving-validation.ts');
  const zhText = textFor('zh');
  it('dates in Chinese form; English unchanged', () => {
    assert.equal(formatShortDate('2026-11-20', 'zh'), '11月20日');
    assert.equal(formatLongDate('2026-01-05', 'zh'), '2026年1月5日');
    assert.equal(formatLongDate('2026-01-05'), '5 Jan 2026');
    assert.match(formatDateTime('2026-11-20T04:58:00Z', 'zh'), /^2026年11月20日 \d\d:\d\d$/);
    assert.match(formatDateTime('2026-11-20T04:58:00Z'), /^20 Nov 2026, \d\d:\d\d$/);
  });
  it('field errors and the button label', () => {
    const input = { thicknessMm: '2.8', widthMm: '', weightKg: '81.0505', entryDate: '2026-02-30' };
    const errors = validateReceivingFields(input, zhText);
    assert.equal(errors.widthMm, '必填');
    assert.equal(errors.weightKg, '请输入大于 0 的数字，最多 3 位小数，例如 8105');
    assert.equal(errors.entryDate, '请选择钢卷到货日期。');
    assert.equal(firstProblemLabel(input, errors, zhText), '请输入宽度后继续');
  });
});

describe('Big slitting in Chinese (LNG-001 part 2)', async () => {
  const { computeBalance, firstSlittingProblem, validateLines } = await import('../features/slitting/slitting-math.ts');
  const zhText = textFor('zh');
  const parent = { coilCode: 'AAA', widthMm: '1250', originalWeightKg: '8000' };
  const line = (childCode, widthMm, weightKg) => ({ key: childCode || 'x', type: 'coil', childCode, widthMm, weightKg });
  it('record problems name the record in Chinese, with the same rules', () => {
    const lines = [line('AAA-1', '', '100')];
    const errors = validateLines(lines, new Set(), zhText);
    assert.equal(errors[0].widthMm, '必填');
    assert.equal(firstSlittingProblem(lines, errors, computeBalance(parent, [], lines), undefined, zhText), '请在第 1 条记录输入宽度');
    const taken = [line('AAA-1', '600', '100')];
    assert.equal(firstSlittingProblem(taken, validateLines(taken, new Set(['aaa-1']), zhText), computeBalance(parent, [], taken), undefined, zhText),
      '子卷编号 AAA-1 已存在');
    const empty = [line('', '600', '100')];
    assert.equal(firstSlittingProblem(empty, validateLines(empty, new Set(), zhText), computeBalance(parent, [], empty), undefined, zhText),
      '请在第 1 条记录输入子卷编号');
  });
  it('English is unchanged', () => {
    const lines = [line('AAA-1', 'x', '100')];
    assert.equal(firstSlittingProblem(lines, validateLines(lines, new Set()), computeBalance(parent, [], lines)), 'Fix width on record 1');
  });
});

describe('Washing in Chinese (LNG-001 part 2)', async () => {
  const { checkWeigh, formatDuration } = await import('../features/washing/washing-math.ts');
  const { coilFrom, fromParent } = await import('../features/opening/opening-logic.ts');
  const zhText = textFor('zh');
  const start = new Date(2026, 10, 21, 10, 30);
  const now = new Date(2026, 10, 21, 12, 0);
  it('weigh problems in Chinese keep their kind, so the same field is marked', () => {
    assert.deepEqual(checkWeigh('3950', '', now, start, now, zhText), { error: '请输入洗后重量', problem: 'weightMissing', diffMilli: null });
    assert.equal(checkWeigh('3950', 'x', now, start, now, zhText).problem, 'weightInvalid');
    assert.equal(checkWeigh('3950', '3931', new Date(2026, 10, 21, 10, 0), start, now, zhText).error, '出槽时间必须晚于 10:30');
    assert.equal(checkWeigh('3950', '3931', new Date(2026, 10, 21, 10, 0), start, now).problem, 'timeBefore');
  });
  it('durations and coil lines', () => {
    assert.equal(formatDuration(85 * 60000, zhText), '1 小时 25 分');
    assert.equal(formatDuration(85 * 60000), '1 h 25 min');
    assert.equal(fromParent('FST-1', false, '未清洗', zhText), '来自 FST-1 · 未清洗');
    assert.equal(coilFrom('FST-1', true, '', zhText), '钢卷 · 期初库存');
  });
});

describe('Cold rolling in Chinese (LNG-001 part 2)', async () => {
  const { finishProblem, firstFinishProblem, reductionText, wasteText } = await import('../features/rolling/rolling-math.ts');
  const zhText = textFor('zh');
  const base = { thicknessInMm: '2.500', actualThickness: '1.5', width: '620', startedAt: new Date(2026, 10, 21, 10, 0), now: new Date(2026, 10, 21, 12, 0) };
  it('finish problems keep their kind; the text follows the language', () => {
    assert.deepEqual(finishProblem({ ...base, endAt: new Date(2026, 10, 21, 9, 0) }, zhText), { text: '结束时间必须晚于 10:00', about: 'time' });
    assert.equal(firstFinishProblem({ ...base, actualThickness: '', endAt: base.now }, zhText), '请输入实际厚度');
    assert.equal(firstFinishProblem({ ...base, actualThickness: '', endAt: base.now }), 'Enter actual thickness');
    assert.equal(reductionText(2_500, 1_500, zhText), '薄了 1 mm（−40.0%）');
  });
  it('the actual weight and waste follow the language (ROL-001)', () => {
    const weighed = { ...base, endAt: base.now, weightInKg: '3931', weight: '3932' };
    assert.deepEqual(finishProblem(weighed, zhText), { text: '重量不能超过 3,931 kg', about: 'weight' });
    assert.equal(firstFinishProblem({ ...weighed, weight: '' }, zhText), '请输入实际重量');
    assert.equal(wasteText(3_931_000, 3_878_000, zhText), '废料 53 kg（1.3%）· 投入 3,931 kg');
  });
});

describe('Small slitting in Chinese (LNG-001 part 2)', async () => {
  const { outputStatus } = await import('../features/small-slitting/small-slitting-math.ts');
  const zhText = textFor('zh');
  const out = (over) => ({ outputType: 'strip', status: 'available', isToleranceWaste: false, remainingKg: null, ...over });
  it('status words follow the language; the kind stays', () => {
    assert.deepEqual(outputStatus(out({ status: 'in_process', remainingKg: '57.5' }), zhText), { kind: 'in_pipe_making', label: '制管中 · 剩余 57.5 kg' });
    assert.equal(outputStatus(out({ outputType: 'waste', status: 'recorded', isToleranceWaste: true }), zhText).label, '公差废料');
    assert.equal(outputStatus(out({})).label, 'Available');
  });
});

describe('Pipe making in Chinese (LNG-001 part 2)', async () => {
  const { bundleSavedNotice, cancelBody, CANCEL_ACTIONS, completeProblem, emptyCompleteForm, reasonText, TAB_LABELS, weightError } =
    await import('../features/pipe-making/pipe-logic.ts');
  const zhText = textFor('zh');
  it('notices, problems and words follow the language', () => {
    assert.equal(bundleSavedNotice('051226-3', 40, 551_000, zhText), '捆 051226-3 已入库：40 支 · 551 kg。');
    assert.equal(bundleSavedNotice('051226-3', 1, 14_000), 'Bundle 051226-3 saved to inventory: 1 pipe · 14 kg.');
    assert.equal(weightError('', 1000, zhText), '请输入重量');
    assert.equal(completeProblem(emptyCompleteForm(), 1000, zhText), '请输入废料重量（没有则填 0）');
    assert.equal(reasonText('Dent', zhText), '凹痕');
    assert.equal(zhText(TAB_LABELS.machines), '我的机器');
    assert.equal(english(CANCEL_ACTIONS.keep), 'Keep process');
    assert.equal(cancelBody('M1', [], zhText), '没有保存任何成捆。');
  });
});
