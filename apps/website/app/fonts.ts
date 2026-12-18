import { Kalam, Martel_Sans, Sarpanch } from 'next/font/google';

// Three faces from the post office counter, all drawn for Devanagari and Latin alike:
// Sarpanch for franking and headlines, Martel Sans for reading, Kalam for the hand-written address.
export const franking = Sarpanch({ weight: ['600', '800'], subsets: ['latin', 'devanagari'], variable: '--font-franking', display: 'swap' });
export const reading = Martel_Sans({ weight: ['400', '700'], subsets: ['latin', 'devanagari'], variable: '--font-reading', display: 'swap' });
export const hand = Kalam({ weight: ['400'], subsets: ['latin', 'devanagari'], variable: '--font-hand', display: 'swap' });

export const fontVars = `${franking.variable} ${reading.variable} ${hand.variable}`;
