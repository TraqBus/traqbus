// The reader's language (#117): their saved choice, else the phone's language setting.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isLang, pickLang, translator, type Lang, type T } from '../../../packages/i18n/src/index.ts';

const KEY = 'traqbus.lang';
// Set while a choice made here has not yet been saved on the server, so a failed save (offline) is
// retried instead of being overwritten by the server's older value.
const UNSYNCED = 'traqbus.lang.unsynced';
// chosen: the reader picked a language on this device (not just the phone default).
// unsynced: that choice is not yet on the server. setLang(lang) is the reader's own choice;
// adopt(lang) takes the server's value; synced(lang) records a successful save of lang.
type Ctx = { lang: Lang; t: T; chosen: boolean; unsynced: boolean; setLang: (lang: Lang) => void; adopt: (lang: Lang) => void; synced: (lang: Lang) => void };
const deviceLang = () => pickLang(getLocales().map(l => l.languageTag));
const LangContext = createContext<Ctx>({ lang: 'en', t: translator('en'), chosen: false, unsynced: false, setLang: () => {}, adopt: () => {}, synced: () => {} });
const store = (key: string, value: string | null) => void (value === null ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, value)).catch(() => {});

// Renders nothing until the saved choice is read (a few milliseconds), so the wrong language never
// flashes; if storage fails, the phone's language is used.
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(deviceLang);
  const [ready, setReady] = useState(false);
  const [chosen, setChosen] = useState(false);
  const [unsynced, setUnsynced] = useState(false);
  const current = useRef(lang);
  current.current = lang;
  useEffect(() => {
    // Never a blank screen: if storage does not answer quickly, go on in the phone's language.
    const fallback = setTimeout(() => setReady(true), 1500);
    void AsyncStorage.multiGet([KEY, UNSYNCED]).then(([[, saved], [, pending]]) => {
      if (isLang(saved)) { setLangState(saved); setChosen(true); setUnsynced(pending === '1'); }
    }, () => {}).finally(() => { clearTimeout(fallback); setReady(true); });
    return () => clearTimeout(fallback);
  }, []);
  const value = useMemo<Ctx>(() => ({
    lang, t: translator(lang), chosen, unsynced,
    setLang: next => { setLangState(next); setChosen(true); setUnsynced(true); store(KEY, next); store(UNSYNCED, '1'); },
    adopt: next => { setLangState(next); setChosen(true); setUnsynced(false); store(KEY, next); store(UNSYNCED, null); },
    // Only if the reader has not switched again since that save started.
    synced: done => { if (done === current.current) { setUnsynced(false); store(UNSYNCED, null); } },
  }), [lang, chosen, unsynced]);
  return ready ? <LangContext.Provider value={value}>{children}</LangContext.Provider> : null;
}

export const useLang = () => useContext(LangContext);
