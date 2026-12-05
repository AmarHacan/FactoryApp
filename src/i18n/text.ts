import { en, type TextKey } from './en.ts';
import { zh } from './zh.ts';

/**
 * The text lookup (LNG-001, FR-LNG-003, 006): pure, so screens and pure helpers share it and it is unit-tested. A text
 * missing in Chinese shows the English one, never a name or a blank.
 */
export type { TextKey };
export type Language = 'en' | 'zh';
export type Params = Record<string, string | number>;
/** A text lookup for one language; `language` lets a pure helper format dates the same way. */
export type Translate = ((key: TextKey, params?: Params) => string) & { readonly language: Language };

const FILES: Record<Language, Partial<Record<TextKey, string>>> = { en, zh };

/** A saved value as a language; anything else is null (unknown or not saved yet). */
export const asLanguage = (value: unknown): Language | null => (value === 'en' || value === 'zh' ? value : null);

export function translate(language: Language, key: TextKey, params?: Params): string {
  const template = FILES[language][key] ?? en[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

export const textFor = (language: Language): Translate =>
  Object.assign((key: TextKey, params?: Params) => translate(language, key, params), { language });

/** English, for pure helpers called without a language (their tests and callers stay as they were). */
export const english: Translate = textFor('en');

/** The base names that have `.one` and `.other` lines. */
export type CountKey = { [K in TextKey]: K extends `${infer Base}.one` ? Base : never }[TextKey];

/** "{n} coil" or "{n} coils": the `.one` line for 1, else `.other`; `params` fill any other {names}. */
export const countText = (t: Translate, key: CountKey, n: number, params: Params = {}) =>
  t(`${key}.${n === 1 ? 'one' : 'other'}` as TextKey, { ...params, n });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A day and month: "5 Dec" in English, "12月5日" in Chinese (FR-LNG-003). */
export const dayMonth = (language: Language, date: Date) =>
  (language === 'zh' ? `${date.getMonth() + 1}月${date.getDate()}日` : `${date.getDate()} ${MONTHS[date.getMonth()]}`);

/** A full date: "5 Dec 2026" in English, "2026年12月5日" in Chinese. */
export const fullDate = (language: Language, date: Date) =>
  (language === 'zh' ? `${date.getFullYear()}年${dayMonth('zh', date)}` : `${dayMonth('en', date)} ${date.getFullYear()}`);

/** The text before and after `{name}`, so a screen can style the filled-in part ("Received <b>today</b>"). */
export function around(template: string, name: string): [string, string] {
  const [before = '', after = ''] = template.split(`{${name}}`);
  return [before, after];
}
