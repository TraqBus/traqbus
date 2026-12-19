import { Anek_Devanagari, Anek_Latin, Kalam, Mukta } from 'next/font/google';

// Every face on the site is set up here; globals.css maps them to --font-display, --font-body and
// --font-hand. Anek carries headlines in both scripts (Latin with the width axis for the narrow
// cut; on Devanagari that axis nearly triples the file), Mukta the reading text, Kalam only the
// hand-written salutation. `subsets` and `preload` only pick what is
// preloaded: every script is still in the CSS and loads when the page uses it.
const anekLatin = Anek_Latin({ subsets: ['latin'], axes: ['wdth'], variable: '--nf-display-latin', display: 'swap' });
const anekDeva = Anek_Devanagari({ subsets: ['devanagari'], weight: ['700', '800'], variable: '--nf-display-deva', preload: false, display: 'swap' });
const mukta = Mukta({ weight: ['400', '600'], subsets: ['latin'], variable: '--nf-body', display: 'swap' });
const hand = Kalam({ weight: ['400'], subsets: ['latin', 'devanagari'], variable: '--nf-hand', preload: false, display: 'swap' });

export const fontVars = [anekLatin, anekDeva, mukta, hand].map(f => f.variable).join(' ');
