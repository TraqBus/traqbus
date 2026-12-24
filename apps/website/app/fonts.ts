import { Geist_Mono, Mukta, Schibsted_Grotesk } from 'next/font/google';

// Schibsted Grotesk sets the Latin text, Mukta the Devanagari, Geist Mono the times and small meta.
// `subsets` and `preload` only pick what is preloaded: every script loads when the page uses it.
const sans = Schibsted_Grotesk({ subsets: ['latin'], variable: '--nf-sans', display: 'swap' });
const deva = Mukta({ weight: ['400', '500', '600'], subsets: ['devanagari'], variable: '--nf-deva', preload: false, display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--nf-mono', display: 'swap' });

export const fontVars = [sans, deva, mono].map(f => f.variable).join(' ');
