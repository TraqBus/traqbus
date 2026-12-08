import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Traqbus: live school bus tracking parents can trust',
  description:
    'Live school bus tracking for Indian schools. Works with a phone or your existing AIS-140 tracker. Honest freshness for parents, records for compliance.',
  openGraph: {
    title: 'Traqbus',
    description: 'Every school bus, live. With a phone or the tracker you already have.',
    type: 'website',
  },
};

export const viewport: Viewport = { themeColor: '#05070A', colorScheme: 'dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        {/* Content is visible without JS; only with JS do sections wait to reveal on scroll. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        {children}
      </body>
    </html>
  );
}
