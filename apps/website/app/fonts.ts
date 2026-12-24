import { Geist, Geist_Mono, Mukta, Newsreader, Tiro_Devanagari_Hindi } from 'next/font/google';

// Newsreader (light, optical sizes) sets the Latin headlines, Tiro Devanagari Hindi the Hindi ones.
// Geist and Mukta set reading text; Geist Mono the small meta on the English page.
// `subsets` and `preload` only pick what is preloaded: every script loads when the page uses it.
const serif = Newsreader({ subsets: ['latin'], axes: ['opsz'], style: ['normal', 'italic'], variable: '--nf-serif', display: 'swap' });
const serifDeva = Tiro_Devanagari_Hindi({ weight: '400', subsets: ['devanagari'], variable: '--nf-serif-deva', preload: false, display: 'swap' });
const sans = Geist({ subsets: ['latin'], variable: '--nf-sans', display: 'swap' });
const deva = Mukta({ weight: ['400', '500', '600'], subsets: ['devanagari'], variable: '--nf-deva', preload: false, display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--nf-mono', display: 'swap' });

export const fontVars = [serif, serifDeva, sans, deva, mono].map(f => f.variable).join(' ');
