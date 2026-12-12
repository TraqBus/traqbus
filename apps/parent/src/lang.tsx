// The reader's language (#117): their saved choice, else the browser's preference. Sits above the
// sign-in gate so its notices are translated too. Storage can be blocked (some Safari and WebView
// settings throw on access): then the choice simply is not remembered.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isLang, pickLang, translator, type Lang, type T } from '../../../packages/i18n/src/index.ts';

const KEY = 'traqbus.lang';
// Set while a choice made here has not yet been saved on the server, so a failed save (offline) is
// retried instead of being overwritten by the server's older value. Holds the account (school and
// user) the choice was made under: the server keeps one language per school membership.
const UNSYNCED = 'traqbus.lang.unsynced';
function read(key: string): string | null {
  try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
}
function write(key: string, value: string | null) {
  try { if (value === null) globalThis.localStorage?.removeItem(key); else globalThis.localStorage?.setItem(key, value); } catch { /* not remembered */ }
}
const saved = (): Lang | null => { const v = read(KEY); return isLang(v) ? v : null; };

// chosen: the reader picked a language on this device (not just the browser default).
// unsyncedFor: the account whose choice is not yet on the server, if any. setLang(lang, account) is
// the reader's own choice; adopt(lang) takes the server's value; synced(lang) records a save of lang.
type Ctx = { lang: Lang; t: T; chosen: boolean; unsyncedFor: string | null; setLang: (lang: Lang, account: string) => void; adopt: (lang: Lang) => void; synced: (lang: Lang) => void };
const LangContext = createContext<Ctx>({ lang: 'en', t: translator('en'), chosen: false, unsyncedFor: null, setLang: () => {}, adopt: () => {}, synced: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState(() => saved() !== null);
  const [unsyncedFor, setUnsyncedFor] = useState<string | null>(() => read(UNSYNCED));
  const [lang, setLangState] = useState<Lang>(() => saved() ?? pickLang(globalThis.navigator?.languages ?? []));
  const current = useRef(lang);
  current.current = lang;
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => ({
    lang, t: translator(lang), chosen, unsyncedFor,
    setLang: (next, account) => { setLangState(next); setChosen(true); setUnsyncedFor(account); write(KEY, next); write(UNSYNCED, account); },
    adopt: next => { setLangState(next); setChosen(true); setUnsyncedFor(null); write(KEY, next); write(UNSYNCED, null); },
    // Only if the reader has not switched again since that save started.
    synced: done => { if (done === current.current) { setUnsyncedFor(null); write(UNSYNCED, null); } },
  }), [lang, chosen, unsyncedFor]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
