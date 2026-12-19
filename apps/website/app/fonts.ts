import { Anek_Devanagari, Anek_Latin, Mukta } from 'next/font/google';

// Anek carries the headlines in both scripts, Mukta the reading text. Latin is variable and uses
// the width axis; on Devanagari that axis nearly triples the file, so it ships one weight.
// `subsets` and `preload` only pick what is preloaded: every script loads when the page uses it.
const anekLatin = Anek_Latin({ subsets: ['latin'], axes: ['wdth'], variable: '--nf-display-latin', display: 'swap' });
const anekDeva = Anek_Devanagari({ subsets: ['devanagari'], weight: ['500'], variable: '--nf-display-deva', preload: false, display: 'swap' });
const mukta = Mukta({ weight: ['400', '600'], subsets: ['latin'], variable: '--nf-body', display: 'swap' });

export const fontVars = [anekLatin, anekDeva, mukta].map(f => f.variable).join(' ');
