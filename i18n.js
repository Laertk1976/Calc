import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import en from './locales/en.json';
import hy from './locales/hy.json';
import ru from './locales/ru.json';
import ja from './locales/ja.json';
import hi from './locales/hi.json';
import ko from './locales/ko.json';
import account from './locales/account.json';
import pro from './locales/pro.json';
import privacy from './locales/privacy.json';
import menu from './locales/menu.json';
import localHistory from './locales/localHistory.json';
import backupSettings from './locales/backupSettings.json';

export const languages = [
  { code: 'hy', name: 'Հայերեն' },
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Русский' },
  { code: 'ja', name: '日本語' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'ko', name: '한국어' },
];
const storageKey = 'calculator.language';
let selectionChanged = false;
let pendingSave = Promise.resolve();
i18n.use(initReactI18next).init({
  resources: Object.fromEntries(Object.entries({ en, hy, ru, ja, hi, ko }).map(([code, messages]) => [code, { translation: { ...messages, ...account[code], ...pro[code], ...privacy[code], ...menu[code], ...localHistory[code], ...backupSettings[code] } }])),
  lng: 'en', fallbackLng: 'en', supportedLngs: languages.map(({ code }) => code),
  keySeparator: false, nsSeparator: false,
  interpolation: { escapeValue: false },
  initImmediate: false,
  react: { useSuspense: false },
});
AsyncStorage.getItem(storageKey).then(code => {
  if (!selectionChanged && languages.some(language => language.code === code)) void i18n.changeLanguage(code);
}).catch(() => {});

export function selectLanguage(code) {
  if (!languages.some(language => language.code === code)) return;
  selectionChanged = true;
  void i18n.changeLanguage(code);
  pendingSave = pendingSave.then(() => AsyncStorage.setItem(storageKey, code)).catch(() => {});
}
export default i18n;
