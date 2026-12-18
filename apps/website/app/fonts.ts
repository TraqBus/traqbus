import { Anek_Devanagari, Anek_Latin, Kalam, Mukta } from 'next/font/google';

// Every face on the site is set up here; globals.css maps them to --font-display, --font-body and
// --font-hand. Anek carries headlines in both scripts (width axis for the narrow cut), Mukta the
// reading text, Kalam only the hand-written salutation.
const anekLatin = Anek_Latin({ subsets: ['latin'], axes: ['wdth'], variable: '--nf-display-latin', display: 'swap' });
const anekDeva = Anek_Devanagari({ subsets: ['devanagari'], axes: ['wdth'], variable: '--nf-display-deva', display: 'swap' });
const mukta = Mukta({ weight: ['400', '600'], subsets: ['latin', 'devanagari'], variable: '--nf-body', display: 'swap' });
const hand = Kalam({ weight: ['400'], subsets: ['latin', 'devanagari'], variable: '--nf-hand', display: 'swap' });

export const fontVars = [anekLatin, anekDeva, mukta, hand].map(f => f.variable).join(' ');
