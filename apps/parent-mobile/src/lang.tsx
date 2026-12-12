// The reader's language (#117): their saved choice, else the phone's language setting.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isLang, pickLang, translator, type Lang, type T } from '../../../packages/i18n/src/index.ts';

const KEY = 'traqbus.lang';
type Ctx = { lang: Lang; t: T; setLang: (lang: Lang) => void };
const deviceLang = () => pickLang(getLocales().map(l => l.languageTag));
const LangContext = createContext<Ctx>({ lang: 'en', t: translator('en'), setLang: () => {} });

// Renders nothing until the saved choice is read (a few milliseconds), so the wrong language never
// flashes; if storage fails, the phone's language is used.
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(deviceLang);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Never a blank screen: if storage does not answer quickly, go on in the phone's language.
    const fallback = setTimeout(() => setReady(true), 1500);
    void AsyncStorage.getItem(KEY).then(saved => { if (isLang(saved)) setLangState(saved); }, () => {})
      .finally(() => { clearTimeout(fallback); setReady(true); });
    return () => clearTimeout(fallback);
  }, []);
  const value = useMemo<Ctx>(() => ({
    lang, t: translator(lang),
    setLang: next => { setLangState(next); void AsyncStorage.setItem(KEY, next).catch(() => {}); },
  }), [lang]);
  return ready ? <LangContext.Provider value={value}>{children}</LangContext.Provider> : null;
}

export const useLang = () => useContext(LangContext);
