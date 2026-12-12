// The dispatcher's language (#117): their choice on this device, else the browser's preference.
// Staff choices stay on the device (no server sync). Sits above the sign-in gate so its notices
// are translated too. Storage can be blocked (some browsers throw on access): then the choice is
// simply not remembered.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isLang, pickLang, type Lang, type Translate } from '../../../packages/i18n/src/index.ts';
import { adminT, type AdminKey } from '../../../packages/i18n/src/admin.ts';

const KEY = 'traqbus.admin.lang';
function read(): Lang | null {
  try { const v = globalThis.localStorage?.getItem(KEY) ?? null; return isLang(v) ? v : null; } catch { return null; }
}
function write(lang: Lang) {
  try { globalThis.localStorage?.setItem(KEY, lang); } catch { /* not remembered */ }
}

type Ctx = { lang: Lang; t: Translate<AdminKey>; setLang: (lang: Lang) => void };
const LangContext = createContext<Ctx>({ lang: 'en', t: adminT('en'), setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => read() ?? pickLang(globalThis.navigator?.languages ?? []));
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = adminT(lang)('app.title');
  }, [lang]);
  const value = useMemo<Ctx>(() => ({
    lang, t: adminT(lang),
    setLang: next => { setLangState(next); write(next); },
  }), [lang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
