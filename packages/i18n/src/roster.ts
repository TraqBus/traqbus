// Roster import report (#169): the server returns each problem, warning and change as a code with
// values; the school office app shows it in the reader's language. The server's English strings in
// the same report are rendered from this catalog too, so the two never drift.
// Values such as column, route and stop names are the school's own data and stay as written.
import { translatorFor, type Catalog, type Lang } from './index.ts';

const en = {
  // Whole file
  'quoteNotClosed': 'A quoted value is not closed.',
  'noRows': 'The file has no student rows.',
  'tooManyRows': 'At most {max} students per file.',
  'tooManyColumns': 'At most {max} columns. Remove the columns Traqbus does not use.',
  'duplicateColumn': 'Column "{column}" appears twice.',
  'noKeyColumn': 'Add an "admission number" column (or "class", "section" and "roll number").',
  'stopColumnMissing': 'Column "{column}" needs a matching "stop" column.',
  'routeColumnMissing': 'Column "{column}" needs a matching "route" column.',
  'tooManyPhoneColumns': 'At most {max} phone columns.',
  'keyMismatch': 'This school\'s students are matched by {was}, but this file uses {now}. Every student would look new. Use the same columns as before, or ask Traqbus support to switch.',
  'noneMatch': 'None of the students in this file match the students already in Traqbus. Check the numbers: spreadsheets often drop leading zeros (00123 becomes 123). Ask Traqbus support if this really is a new roster.',
  'key.admission': 'admission number',
  'key.class_roll': 'class, section and roll number',
  'key.roll': 'roll number',
  // A row
  'admissionEmpty': 'Admission number is empty.',
  'rollEmpty': 'Roll number is empty.',
  'classEmpty': 'Class is empty.',
  'dashInKey': 'Class, section and roll number cannot contain "-".',
  'keyTooLong': 'The student number is longer than 60 characters.',
  'formulaStart': 'The student number cannot start with = + - or @.',
  'duplicateAdmission': 'This admission number appears more than once in the file.',
  'duplicateClassRoll': 'This class, section and roll number appear more than once in the file.',
  'routeStopPair': 'Give both the route and the stop, or neither.',
  'noRoute': 'No route named "{route}". Add it in Routes first.',
  'ambiguousRoute': 'Two routes are named "{route}". Rename one.',
  'noStop': 'Route "{route}" has no stop named "{stop}".',
  'routeTwice': 'Route "{route}" is given twice.',
  'phoneSkipped': 'Skipped "{raw}": not a 10-digit Indian mobile number.',
  'nameTooLong': 'The name is longer than {max} characters.',
  'classTooLong': 'The class is longer than {max} characters.',
  'formulaStartText': 'The name and class cannot start with = + - or @.',
  'hiddenChars': 'The roll number, name or class has hidden characters (line breaks or text direction marks). Retype the cell.',
  // Changes
  'newStudent': 'New student',
  'stop': '{route}: {stop}',
  'name': 'Name: {name}',
  'class': 'Class: {class}',
  'phonesAdded.one': '{n} guardian phone added',
  'phonesAdded.many': '{n} guardian phones added',
  'phonesRemoved.one': '{n} guardian phone removed',
  'phonesRemoved.many': '{n} guardian phones removed',
};

export type RosterCode = keyof typeof en;

const hi: Record<RosterCode, string> = {
  'quoteNotClosed': 'उद्धरण चिह्न (") में लिखी कोई वैल्यू बंद नहीं हुई है।',
  'noRows': 'फ़ाइल में छात्रों की कोई पंक्ति नहीं है।',
  'tooManyRows': 'एक फ़ाइल में ज़्यादा से ज़्यादा {max} छात्र।',
  'tooManyColumns': 'ज़्यादा से ज़्यादा {max} कॉलम। जो कॉलम Traqbus इस्तेमाल नहीं करता, उन्हें हटा दें।',
  'duplicateColumn': 'कॉलम "{column}" दो बार है।',
  'noKeyColumn': '"admission number" कॉलम जोड़ें (या "class", "section" और "roll number")।',
  'stopColumnMissing': 'कॉलम "{column}" के साथ उसका "stop" कॉलम भी चाहिए।',
  'routeColumnMissing': 'कॉलम "{column}" के साथ उसका "route" कॉलम भी चाहिए।',
  'tooManyPhoneColumns': 'ज़्यादा से ज़्यादा {max} फ़ोन कॉलम।',
  'keyMismatch': 'इस स्कूल के छात्रों का मिलान {was} से होता है, पर यह फ़ाइल {now} इस्तेमाल करती है। हर छात्र नया दिखेगा। पहले जैसे कॉलम इस्तेमाल करें, या बदलने के लिए Traqbus सहायता से कहें।',
  'noneMatch': 'इस फ़ाइल का कोई भी छात्र Traqbus में पहले से मौजूद छात्रों से नहीं मिलता। नंबर जाँचें: स्प्रेडशीट अक्सर शुरू के शून्य हटा देती हैं (00123 बन जाता है 123)। अगर यह सच में नई सूची है तो Traqbus सहायता से पूछें।',
  'key.admission': 'एडमिशन नंबर',
  'key.class_roll': 'क्लास, सेक्शन और रोल नंबर',
  'key.roll': 'रोल नंबर',
  'admissionEmpty': 'एडमिशन नंबर खाली है।',
  'rollEmpty': 'रोल नंबर खाली है।',
  'classEmpty': 'क्लास खाली है।',
  'dashInKey': 'क्लास, सेक्शन और रोल नंबर में "-" नहीं हो सकता।',
  'keyTooLong': 'छात्र का नंबर 60 अक्षरों से लंबा है।',
  'formulaStart': 'छात्र का नंबर = + - या @ से शुरू नहीं हो सकता।',
  'duplicateAdmission': 'यह एडमिशन नंबर फ़ाइल में एक से ज़्यादा बार है।',
  'duplicateClassRoll': 'यह क्लास, सेक्शन और रोल नंबर फ़ाइल में एक से ज़्यादा बार है।',
  'routeStopPair': 'रूट और स्टॉप दोनों दें, या कोई भी नहीं।',
  'noRoute': '"{route}" नाम का कोई रूट नहीं है। पहले इसे रूट में जोड़ें।',
  'ambiguousRoute': 'दो रूट का नाम "{route}" है। एक का नाम बदलें।',
  'noStop': 'रूट "{route}" में "{stop}" नाम का कोई स्टॉप नहीं है।',
  'routeTwice': 'रूट "{route}" दो बार दिया गया है।',
  'phoneSkipped': '"{raw}" छोड़ा गया: यह 10 अंकों का भारतीय मोबाइल नंबर नहीं है।',
  'nameTooLong': 'नाम {max} अक्षरों से लंबा है।',
  'classTooLong': 'क्लास {max} अक्षरों से लंबी है।',
  'formulaStartText': 'नाम और क्लास = + - या @ से शुरू नहीं हो सकते।',
  'hiddenChars': 'रोल नंबर, नाम या क्लास में छिपे अक्षर हैं (लाइन ब्रेक या दिशा के निशान)। सेल दोबारा टाइप करें।',
  'newStudent': 'नया छात्र',
  'stop': '{route}: {stop}',
  'name': 'नाम: {name}',
  'class': 'क्लास: {class}',
  'phonesAdded.one': 'अभिभावक का {n} फ़ोन जोड़ा गया',
  'phonesAdded.many': 'अभिभावकों के {n} फ़ोन जोड़े गए',
  'phonesRemoved.one': 'अभिभावक का {n} फ़ोन हटाया गया',
  'phonesRemoved.many': 'अभिभावकों के {n} फ़ोन हटाए गए',
};

export const roster: Catalog<RosterCode> = { en, hi };

export type RosterNote = { code: RosterCode; vars?: Record<string, string | number> };

const KEY_TYPES = new Set(['admission', 'class_roll', 'roll']);

// One note as text. {was} and {now} carry key types and are translated too. An unknown code (a
// newer server than this app) shows the code itself rather than nothing.
export function rosterText(note: RosterNote, lang: Lang): string {
  const t = translatorFor(roster, lang);
  if (!Object.hasOwn(en, note.code)) return String(note.code);
  const vars = { ...note.vars };
  for (const k of ['was', 'now']) {
    const v = vars[k];
    if (typeof v === 'string' && KEY_TYPES.has(v)) vars[k] = t(`key.${v}` as RosterCode);
  }
  return t(note.code, vars);
}
