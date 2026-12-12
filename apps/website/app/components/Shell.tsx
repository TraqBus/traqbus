import type { Metadata, Viewport } from 'next';
import { CONTENT, type Lang } from '../content';

// Shared by the two root layouts: one per language, so each page's <html lang> is right without
// any script (screen readers pick the voice from it).
export const viewport: Viewport = { themeColor: '#05070A', colorScheme: 'dark' };

export function metadataFor(lang: Lang): Metadata {
  const c = CONTENT[lang];
  return {
    title: c.meta.title,
    description: c.meta.description,
    alternates: { languages: { en: '/', hi: '/hi/' } },
    openGraph: { title: 'Traqbus', description: c.meta.description, type: 'website', locale: lang === 'hi' ? 'hi_IN' : 'en_IN' },
  };
}

export function Shell({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <html lang={lang} suppressHydrationWarning>
      <body>
        {/* Content is visible without JS; only with JS do sections wait to reveal on scroll. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        {children}
      </body>
    </html>
  );
}
