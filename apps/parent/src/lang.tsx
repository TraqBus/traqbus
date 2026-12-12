// The reader's language (#117): their saved choice, else the browser's preference. Sits above the
// sign-in gate so its notices are translated too. Storage can be blocked (some Safari and WebView
// settings throw on access): then the choice simply is not remembered.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isLang, pickLang, translator, type Lang, type T } from '../../../packages/i18n/src/index.ts';

const KEY = 'traqbus.lang';
function saved(): Lang | null {
  try { const v = globalThis.localStorage?.getItem(KEY); return isLang(v) ? v : null; } catch { return null; }
}
function remember(lang: Lang) {
  try { globalThis.localStorage?.setItem(KEY, lang); } catch { /* not remembered */ }
}

// chosen: the reader picked a language on this device (not just the browser or phone default).
type Ctx = { lang: Lang; t: T; chosen: boolean; setLang: (lang: Lang) => void };
const LangContext = createContext<Ctx>({ lang: 'en', t: translator('en'), chosen: false, setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState(() => saved() !== null);
  const [lang, setLangState] = useState<Lang>(() => saved() ?? pickLang(globalThis.navigator?.languages ?? []));
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => ({ lang, t: translator(lang), chosen, setLang: next => { setLangState(next); setChosen(true); remember(next); } }), [lang, chosen]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
