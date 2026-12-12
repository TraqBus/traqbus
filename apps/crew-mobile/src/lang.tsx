// The crew member's language (#117): their saved choice, else the phone's language setting.
import { getLocales } from 'expo-localization';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isLang, pickLang, type Lang } from '../../../packages/i18n/src/index.ts';
import { crewT, type CrewT } from '../../../packages/i18n/src/crew.ts';
import { loadSetting, saveSetting } from './store.ts';

const KEY = 'lang';
type Ctx = { lang: Lang; t: CrewT; setLang: (lang: Lang) => void };
const deviceLang = () => pickLang(getLocales().map(l => l.languageTag));
const LangContext = createContext<Ctx>({ lang: 'en', t: crewT('en'), setLang: () => {} });

// Renders nothing until the saved choice is read (a few milliseconds), so the wrong language never
// flashes; if storage is slow or fails, the phone's language is used.
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(deviceLang);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const fallback = setTimeout(() => setReady(true), 1500);
    void loadSetting(KEY).then(saved => { if (isLang(saved)) setLangState(saved); }, () => {})
      .finally(() => { clearTimeout(fallback); setReady(true); });
    return () => clearTimeout(fallback);
  }, []);
  const value = useMemo<Ctx>(() => ({
    lang, t: crewT(lang),
    setLang: next => { setLangState(next); void saveSetting(KEY, next).catch(() => {}); },
  }), [lang]);
  return ready ? <LangContext.Provider value={value}>{children}</LangContext.Provider> : null;
}

export const useLang = () => useContext(LangContext);
