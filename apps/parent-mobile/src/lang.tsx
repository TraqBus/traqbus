// The reader's language (#117): their saved choice, else the phone's language setting.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isLang, pickLang, translator, type Lang, type T } from '../../../packages/i18n/src/index.ts';

const KEY = 'traqbus.lang';
type Ctx = { lang: Lang; t: T; setLang: (lang: Lang) => void };
const deviceLang = () => pickLang(getLocales().map(l => l.languageTag));
const LangContext = createContext<Ctx>({ lang: 'en', t: translator('en'), setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(deviceLang);
  useEffect(() => { void AsyncStorage.getItem(KEY).then(saved => { if (isLang(saved)) setLangState(saved); }, () => {}); }, []);
  const value = useMemo<Ctx>(() => ({
    lang, t: translator(lang),
    setLang: next => { setLangState(next); void AsyncStorage.setItem(KEY, next).catch(() => {}); },
  }), [lang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
