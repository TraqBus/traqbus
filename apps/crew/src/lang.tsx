// The crew member's language (#117): their saved choice, else the browser's preference. Sits above
// the sign-in gate so its notices are translated too. Storage can be blocked (some Safari and
// WebView settings throw on access): then the choice simply is not remembered.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isLang, pickLang, type Lang } from '../../../packages/i18n/src/index.ts';
import { crewT, type CrewT } from '../../../packages/i18n/src/crew.ts';

const KEY = 'traqbus.crew.lang';
function saved(): Lang | null {
  try { const v = globalThis.localStorage?.getItem(KEY); return isLang(v) ? v : null; } catch { return null; }
}
function remember(lang: Lang) {
  try { globalThis.localStorage?.setItem(KEY, lang); } catch { /* not remembered */ }
}

type Ctx = { lang: Lang; t: CrewT; setLang: (lang: Lang) => void };
const LangContext = createContext<Ctx>({ lang: 'en', t: crewT('en'), setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => saved() ?? pickLang(globalThis.navigator?.languages ?? []));
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => ({ lang, t: crewT(lang), setLang: next => { setLangState(next); remember(next); } }), [lang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
