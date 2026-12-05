import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  customerErrorPlace, customerErrors, groupRupees, matchesCustomer, otherRate, paiseText, perFtPaise, priceErrorPlace, priceState,
  priceTitle, ratePerLength, rateError, shownPrices, taxError, toPaise,
} from './sales-logic.ts';

const customer = { id: '1', code: 'CUST-0001', name: 'Al-Madina Traders', city: 'Lahore', address: null, phone: '0305-555 0123', isActive: true };
const price = (over = {}) => ({
  id: 'p', moldId: 'm', moldCode: 'SQ-25', moldWidthMm: '25', moldLengthMm: '25', gaugeId: 'g', gaugeName: '16 G',
  ratePerLength: '4280.00', effectiveFrom: '2026-12-01', replacedFrom: null, isActive: true, ...over,
});

describe('customers (FR-SAL-003, 004)', () => {
  it('name, city and phone are required; address is optional', () => {
    assert.deepEqual(customerErrors({ name: ' ', city: '', address: '', phone: '' }), {
      name: 'Enter the name.', city: 'Enter the city.', address: null, phone: 'Enter the phone number.',
    });
    assert.deepEqual(customerErrors({ name: 'A', city: 'B', address: '', phone: '+92 (305) 555-0123' }),
      { name: null, city: null, address: null, phone: null });
  });
  it('limits: name 60, city 40, address 200; a phone is digits, spaces and + - ( )', () => {
    const errors = customerErrors({ name: 'x'.repeat(61), city: 'x'.repeat(41), address: 'x'.repeat(201), phone: 'call me' });
    assert.ok(errors.name && errors.city && errors.address && errors.phone);
    assert.ok(customerErrors({ name: 'a', city: 'b', address: '', phone: '---' }).phone, 'needs a digit');
  });
  it('search by name, city, code or phone digits', () => {
    assert.equal(matchesCustomer(customer, 'madina'), true);
    assert.equal(matchesCustomer(customer, 'lahore'), true);
    assert.equal(matchesCustomer(customer, 'cust-0001'), true);
    assert.equal(matchesCustomer(customer, '0305 5550'), true);
    assert.equal(matchesCustomer(customer, 'multan'), false);
    assert.equal(matchesCustomer(customer, '0333'), false);
  });
  it('a refusal lands on its field', () => {
    assert.equal(customerErrorPlace('Name needs at most 60 characters'), 'name');
    assert.equal(customerErrorPlace('Phone number: up to 20 digits, spaces and + - ( )'), 'phone');
    assert.equal(customerErrorPlace('You don\'t have access to do this.'), 'form');
  });
});

describe('prices (FR-SAL-005, 006)', () => {
  it('money in paise, never floats', () => {
    assert.equal(toPaise('4280'), 428000);
    assert.equal(toPaise('4,280.5'), 428050);
    assert.equal(toPaise('0.1'), 10);
    assert.equal(toPaise('1.005'), null);
    assert.equal(toPaise('abc'), null);
    assert.equal(paiseText(21425), '214.25');
    assert.equal(paiseText(21430), '214.3');
    assert.equal(groupRupees(428000), '4,280');
    assert.equal(groupRupees(1234567890), '12,345,678.90');
  });
  it('per length = per ft × 20; per ft = per length ÷ 20 (to the paisa)', () => {
    assert.equal(ratePerLength('230', 'ft'), '4600');
    assert.equal(ratePerLength('214.55', 'ft'), '4291');
    assert.equal(ratePerLength('4600', 'length'), '4600');
    assert.equal(otherRate('4600', 'length'), '230');
    assert.equal(otherRate('4285', 'length'), '214.25');
    assert.equal(otherRate('230', 'ft'), '4,600');
    assert.equal(perFtPaise(428501), 21425);
    assert.equal(ratePerLength('0', 'ft'), null);
  });
  it('the rate is required, above 0, at most 2 decimals', () => {
    assert.equal(rateError(''), 'Enter the rate.');
    assert.equal(rateError('0'), 'Enter a number above 0 with at most 2 decimals.');
    assert.equal(rateError('12.345'), 'Enter a number above 0 with at most 2 decimals.');
    assert.equal(rateError('4280'), null);
  });
  it('Active, Old (replaced) or Off; the Active chip shows active prices only', () => {
    assert.equal(priceState(price()), 'active');
    assert.equal(priceState(price({ isActive: false, replacedFrom: '2026-12-05' })), 'old');
    assert.equal(priceState(price({ isActive: false })), 'off');
    const list = [price(), price({ id: 'q', isActive: false, replacedFrom: '2026-12-05' })];
    assert.deepEqual(shownPrices(list, 'active').map((p) => p.id), ['p']);
    assert.deepEqual(shownPrices(list, 'all').map((p) => p.id), ['p', 'q']);
    assert.equal(priceTitle(price()), 'SQ-25 · 25 × 25 mm · 16 G');
  });
  it('a refusal lands on its field', () => {
    assert.equal(priceErrorPlace('Choose a gauge of SQ-25'), 'gauge');
    assert.equal(priceErrorPlace('Starts from can\'t be before 5 Dec 2026, when the current price starts.'), 'date');
    assert.equal(priceErrorPlace('Rate per length allows at most 2 decimals'), 'rate');
    assert.equal(priceErrorPlace('A replaced price can\'t be turned back on. Add a new price.'), 'active');
    assert.equal(priceErrorPlace('SQ-25 · 16 G already has an active price.'), 'active');
    assert.equal(priceErrorPlace('Mold SQ-25 is inactive'), 'mold');
  });
});

describe('tax rate (FR-SAL-007)', () => {
  it('0 to 100 with at most 2 decimals', () => {
    assert.equal(taxError('18'), null);
    assert.equal(taxError('17.5'), null);
    assert.equal(taxError(''), 'Enter the tax rate.');
    assert.equal(taxError('101'), 'Use 0 to 100%, at most 2 decimals.');
    assert.equal(taxError('1.234'), 'Use 0 to 100%, at most 2 decimals.');
  });
});
