import type { Metadata, Viewport } from 'next';
import { CONTENT, type Lang } from '../content';
import { fontVars } from '../fonts';

// Shared by the two root layouts: one per language, so each page's <html lang> is right without
// any script (screen readers pick the voice from it).
export const viewport: Viewport = { themeColor: '#8DB3DB', colorScheme: 'light' };

// Absolute URLs need the public address, which is set at build time; none is invented here.
const SITE = process.env.NEXT_PUBLIC_SITE_URL;

export function metadataFor(lang: Lang): Metadata {
  const c = CONTENT[lang];
  return {
    ...(SITE ? { metadataBase: new URL(SITE) } : {}),
    title: c.meta.title,
    description: c.meta.description,
    // Search engines ignore relative hreflang, so language links ship only with a real address.
    ...(SITE ? { alternates: { canonical: lang === 'hi' ? '/hi/' : '/', languages: { en: '/', hi: '/hi/', 'x-default': '/' } } } : {}),
    openGraph: { title: 'Traqbus', description: c.meta.description, type: 'website', locale: lang === 'hi' ? 'hi_IN' : 'en_IN' },
  };
}

export function Shell({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <html lang={lang} className={fontVars} suppressHydrationWarning>
      <body>
        {/* Content is visible without JS. With JS and motion allowed, the letter's inner panel waits to unfold. */}
        <script dangerouslySetInnerHTML={{ __html: "var d=document.documentElement;d.classList.add('js');if(!matchMedia('(prefers-reduced-motion: reduce)').matches)d.classList.add('motion')" }} />
        {children}
      </body>
    </html>
  );
}
