// The reader's language (#117): their saved choice, else the browser's preference. Sits above the
// sign-in gate so its notices are translated too. Storage can be blocked (some Safari and WebView
// settings throw on access): then the choice simply is not remembered.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isLang, pickLang, translator, type Lang, type T } from '../../../packages/i18n/src/index.ts';

const KEY = 'traqbus.lang';
// Set while a choice made here has not yet been saved on the server, so a failed save (offline) is
// retried instead of being overwritten by the server's older value.
const UNSYNCED = 'traqbus.lang.unsynced';
function read(key: string): string | null {
  try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
}
function write(key: string, value: string | null) {
  try { if (value === null) globalThis.localStorage?.removeItem(key); else globalThis.localStorage?.setItem(key, value); } catch { /* not remembered */ }
}
const saved = (): Lang | null => { const v = read(KEY); return isLang(v) ? v : null; };

// chosen: the reader picked a language on this device (not just the browser default).
// unsynced: that choice is not yet on the server. setLang(lang) is the reader's own choice;
// adopt(lang) takes the server's value; synced(lang) records a successful save of lang.
type Ctx = { lang: Lang; t: T; chosen: boolean; unsynced: boolean; setLang: (lang: Lang) => void; adopt: (lang: Lang) => void; synced: (lang: Lang) => void };
const LangContext = createContext<Ctx>({ lang: 'en', t: translator('en'), chosen: false, unsynced: false, setLang: () => {}, adopt: () => {}, synced: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState(() => saved() !== null);
  const [unsynced, setUnsynced] = useState(() => read(UNSYNCED) === '1');
  const [lang, setLangState] = useState<Lang>(() => saved() ?? pickLang(globalThis.navigator?.languages ?? []));
  const current = useRef(lang);
  current.current = lang;
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => ({
    lang, t: translator(lang), chosen, unsynced,
    setLang: next => { setLangState(next); setChosen(true); setUnsynced(true); write(KEY, next); write(UNSYNCED, '1'); },
    adopt: next => { setLangState(next); setChosen(true); setUnsynced(false); write(KEY, next); write(UNSYNCED, null); },
    // Only if the reader has not switched again since that save started.
    synced: done => { if (done === current.current) { setUnsynced(false); write(UNSYNCED, null); } },
  }), [lang, chosen, unsynced]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
