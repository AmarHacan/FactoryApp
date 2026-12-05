import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { en } from './en.ts';
import { zh } from './zh.ts';
import { english, textFor } from './text.ts';
import { ACCESS_CATALOG, catalogRows } from '../features/access/catalog.ts';
import { catalogText, roleSummary } from '../features/access/access-logic.ts';
import { saveLabel, STAGES, stageText } from '../features/opening/opening-logic.ts';
import { moldsHeader } from '../features/molds/molds-logic.ts';

const zhT = textFor('zh');

describe('LNG-001 part 3: English stays as it was', () => {
  it('every access catalog word has a line equal to the catalog', () => {
    for (const process of ACCESS_CATALOG) {
      assert.equal(en[`accessCatalog.process.${process.id}`], process.name, process.id);
    }
    for (const row of catalogRows().filter((r) => r.isActive)) {
      assert.equal(en[`accessCatalog.${row.key}`], row.label, row.key);
      assert.equal(catalogText(english, row.key, row.label), row.label);
    }
  });
  it('every opening stage line equals its stage', () => {
    for (const stage of STAGES) {
      assert.deepEqual(stageText(stage), { process: stage.process, title: stage.title, joins: stage.joins, weightLabel: stage.weightLabel });
      assert.equal(en[`opening.process.${stage.process}`], stage.process);
    }
  });
});

describe('LNG-001 part 3: Chinese', () => {
  it('shows the settings words in Chinese', () => {
    assert.equal(moldsHeader(3, zhT), '3 个模具');
    assert.equal(roleSummary([], true, zhT), '全部');
    assert.equal(catalogText(zhT, 'process.washing', 'Washing'), '酸洗');
  });
  it('Save on Opening stock names the first problem in Chinese too', () => {
    assert.equal(saveLabel(2, [{ line: 2, field: 'code', message: zhT('opening.error.enterId') }], zhT), '请在第 2 行输入编号');
    assert.equal(saveLabel(1, [], zhT), '保存 1 项');
  });
  it('uses 酸洗 and 大纵剪机 only (owner word rule; parts 1 and 2 are fixed in their own PR)', () => {
    const part3 = /^(molds|gauges|machines|delete|roles|access|users|accessCatalog|opening|callback|settingsList)\./;
    for (const [key, text] of Object.entries(zh).filter(([name]) => part3.test(name) && name !== 'users.language.title' && name !== 'users.language.hint')) {
      assert.ok(!text.includes('清洗'), key);
      assert.ok(!/大纵剪(?!机)/.test(text), key);
    }
  });
});
