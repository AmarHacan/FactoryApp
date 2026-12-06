import { english, type Translate } from '../../i18n/text.ts';
import { moldLabel } from '../molds/molds-logic.ts';

/**
 * Pure Sales rules for Customers and Prices (docs/41 FR-SAL-003 to FR-SAL-007; unit-tested in sales.test.mjs).
 * save_customer, save_pipe_price and save_tax_rate check every rule again. Money stays a string as the database
 * returns it; sums are done in paise (whole numbers), so per ft ⇄ per length never drifts.
 */

/** A pipe length is 20 ft (FR-SAL-006): per ft = per length ÷ 20. */
export const LENGTH_FT = 20;

export interface Customer {
  id: string;
  code: string;
  name: string;
  city: string;
  address: string | null;
  phone: string;
  isActive: boolean;
}

export interface CustomerInput {
  id: string | null;
  name: string;
  city: string;
  address: string;
  phone: string;
  isActive: boolean;
}

export type CustomerField = 'name' | 'city' | 'address' | 'phone' | 'form';

const PHONE = /^[0-9+() -]{1,20}$/;

/** The field rules, as save_customer has them (FR-SAL-004). */
export function customerErrors(input: Pick<CustomerInput, 'name' | 'city' | 'address' | 'phone'>, t: Translate = english) {
  const name = input.name.trim();
  const city = input.city.trim();
  const phone = input.phone.trim();
  return {
    name: !name ? t('customers.error.name') : name.length > 60 ? t('customers.error.nameLength') : null,
    city: !city ? t('customers.error.city') : city.length > 40 ? t('customers.error.cityLength') : null,
    address: input.address.trim().length > 200 ? t('customers.error.addressLength') : null,
    phone: !phone ? t('customers.error.phone') : !PHONE.test(phone) || !/\d/.test(phone) ? t('customers.error.phoneFormat') : null,
  } satisfies Record<Exclude<CustomerField, 'form'>, string | null>;
}

/** Where a database refusal belongs on the customer form. */
export function customerErrorPlace(message: string): CustomerField {
  if (/^(Enter the name|Name )/.test(message)) return 'name';
  if (/^(Enter the city|City )/.test(message)) return 'city';
  if (message.startsWith('Address ')) return 'address';
  if (/^(Enter the phone|Phone )/.test(message)) return 'phone';
  return 'form';
}

const digits = (text: string) => text.replace(/\D/g, '');

/** FR-SAL-003: search by name, city or phone (phone digits only, so "0305 555" finds "0305-555 0123"), or code. */
export function matchesCustomer(customer: Customer, search: string): boolean {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  if ([customer.name, customer.city, customer.code].some((text) => text.toLowerCase().includes(query))) return true;
  const queryDigits = digits(query);
  return queryDigits.length > 0 && queryDigits === query.replace(/[\s()+-]/g, '') && digits(customer.phone).includes(queryDigits);
}

/** "Lahore · 0305-555 0123" (SAL-CUSTOMERS). */
export const customerSubtitle = (customer: Pick<Customer, 'city' | 'phone'>) => `${customer.city} · ${customer.phone}`;

// ---- Money ---------------------------------------------------------------------------------------------------------

const MONEY = /^\d{1,10}(\.\d{1,2})?$/;

/** A typed amount in paise, or null when it isn't a number with at most 2 decimals. */
export function toPaise(text: string): number | null {
  const value = text.trim().replace(/,/g, '');
  if (!MONEY.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Paise as a plain number for an input or the database: 428000 → "4280", 21425 → "214.25", 21430 → "214.3". */
export function paiseText(paise: number): string {
  const whole = Math.floor(paise / 100);
  const fraction = String(paise % 100).padStart(2, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** "4,280" or "214.25": thousands with commas, decimals only when there are any. */
export function groupRupees(paise: number): string {
  const [whole = '0', fraction] = paiseText(paise).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction ? `${grouped}.${fraction.padEnd(2, '0')}` : grouped;
}

/** Per length from per ft: × 20, exact. */
export const perLengthPaise = (perFtPaise: number) => perFtPaise * LENGTH_FT;
/** Per ft from per length: ÷ 20, to the nearest paisa (half up). */
export const perFtPaise = (perLength: number) => Math.round(perLength / LENGTH_FT);

export type RateBasis = 'ft' | 'length';

/** The typed rate checked (FR-SAL-006): a number above 0 with at most 2 decimals; per ft × 20 must fit too. */
export function rateError(text: string, t: Translate = english): string | null {
  if (!text.trim()) return t('prices.error.rate');
  const paise = toPaise(text);
  if (paise === null || paise <= 0) return t('prices.error.rateFormat');
  return null;
}

/** What is saved: the rate per length in rupees, from whichever basis was typed. Null while the rate is wrong. */
export function ratePerLength(text: string, basis: RateBasis): string | null {
  const paise = toPaise(text);
  if (paise === null || paise <= 0) return null;
  return paiseText(basis === 'length' ? paise : perLengthPaise(paise));
}

/** The other basis, worked out and shown beside the typed one: "230" for 4,600 per length, "4,600" for 230 per ft. */
export function otherRate(text: string, basis: RateBasis): string | null {
  const paise = toPaise(text);
  if (paise === null || paise <= 0) return null;
  return groupRupees(basis === 'length' ? perFtPaise(paise) : perLengthPaise(paise));
}

// ---- Prices --------------------------------------------------------------------------------------------------------

export interface Price {
  id: string;
  moldId: string;
  moldCode: string;
  moldWidthMm: string | null;
  moldLengthMm: string | null;
  gaugeId: string;
  gaugeName: string;
  /** Rupees per 20 ft length, as the database returns it ("4280.00"). */
  ratePerLength: string;
  /** yyyy-mm-dd */
  effectiveFrom: string;
  replacedFrom: string | null;
  isActive: boolean;
}

export type PriceState = 'active' | 'old' | 'off';
export type PriceField = 'mold' | 'gauge' | 'rate' | 'date' | 'active' | 'form';

/** Active; Old = replaced by a newer price; Off = switched off by hand. */
export const priceState = (price: Pick<Price, 'isActive' | 'replacedFrom'>): PriceState =>
  (price.isActive ? 'active' : price.replacedFrom ? 'old' : 'off');

/** "SQ-25 · 25 × 25 mm · 16 G" */
export const priceTitle = (price: Pick<Price, 'moldCode' | 'moldWidthMm' | 'moldLengthMm' | 'gaugeName'>) =>
  `${moldLabel({ code: price.moldCode, widthMm: price.moldWidthMm, lengthMm: price.moldLengthMm })} · ${price.gaugeName}`;

/** FR-SAL-005 chips: Active (the default) or All; active first, then size, gauge and the newest start. */
export function shownPrices(prices: readonly Price[], filter: 'active' | 'all', search = ''): Price[] {
  const query = search.trim().toLowerCase();
  return prices
    .filter((price) => filter === 'all' || price.isActive)
    .filter((price) => !query || priceTitle(price).toLowerCase().includes(query));
}

/** The paise of a saved rate per length ("4280.00" → 428000). */
export const savedPaise = (rate: string) => toPaise(rate) ?? 0;

/** Where a database refusal belongs on the price form. */
export function priceErrorPlace(message: string): PriceField {
  if (/^(Choose the pipe size|Mold )/.test(message)) return 'mold';
  if (/^(Choose a gauge|Gauge )/.test(message)) return 'gauge';
  if (/^(Enter the rate|Rate)/.test(message)) return 'rate';
  if (/^(Enter the start date|Starts from|This size has a price from)/.test(message)) return 'date';
  if (/(already has an active price|can't be turned back on)/.test(message.replace(/’/g, '\''))) return 'active';
  return 'form';
}

/** Tax rate (FR-SAL-007): 0 to 100 with at most 2 decimals. */
export function taxError(text: string, t: Translate = english): string | null {
  const value = text.trim();
  if (!value) return t('prices.tax.error.enter');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) > 100) return t('prices.tax.error.range');
  return null;
}

/** "18%" or "17.5%" */
export const pctText = (value: string | number) => `${Number(value)}%`;
