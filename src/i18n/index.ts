import type { LanguageCode } from '../db/schema';
import { ar } from './ar';
import { en } from './en';

export function getMessages(lang: LanguageCode) {
  return lang === 'en' ? en : ar;
}
