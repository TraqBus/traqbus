// English and Hindi copy for the guardian apps (#117). Pure: no React, no I/O.
// Hindi status: DRAFT, pending review by a native speaker before parents see it. Wording avoids
// gendered verbs (the app does not know the child's gender) and uses the respectful form.
// Plain copy only: no emoji, no em dashes.

export type Lang = 'en' | 'hi';
export const LANGS: { code: Lang; name: string }[] = [{ code: 'en', name: 'English' }, { code: 'hi', name: 'हिन्दी' }];

const en = {
  'app.title': "Your child's bus",
  'lang.label': 'Language',
  'action.retry': 'Retry',
  'action.tryAgain': 'Try again',
  'action.back': 'Back',
  'status.saved': 'Saved',
  'status.couldNotSave': 'Could not save. Try again.',
  'status.loading': 'Loading…',

  'alert.unavailable': 'Alert timing is unavailable right now.',
  'alert.prompt': 'Alert me this long before the bus reaches the stop',
  'alert.minutes': '{n} min',
  'alert.off': 'Off',

  'fresh.fresh': 'Live',
  'fresh.stale': 'Signal delayed',
  'fresh.unavailable': 'Waiting for the bus to start',
  'fresh.completed': 'Trip completed',

  'stop.label': "Your child's stop: {stop}",
  'stop.paused': "Your child's stop: {stop}. ETA paused until the bus location updates.",
  'stop.arriving': 'Arriving at {stop}',
  'stop.roughly': 'Roughly {n} min to {stop}',
  'stop.about': 'About {n} min to {stop}',

  'attendance.boarded': 'On the bus. Boarded at {time}.',
  'attendance.dropped': 'Got off the bus at {time}.',
  'attendance.absent': 'Marked absent for this trip by the bus crew.',

  'age.seconds': 'Last updated {n}s ago',
  'age.minutes': 'Last updated {n} min ago',

  'error.signIn': 'Please sign in again.',
  'error.generic': 'Something went wrong ({status}).',
  'error.offline': 'No connection. Check your internet and try again.',
  'error.offlineRetrying': 'No connection. Retrying.',

  'trip.unavailable': 'This trip is not available.',
  'trip.none': 'No bus trip for your child today.',
  'trip.noneOn': 'No trip for your child on {date}.',
  'trip.finished': "Your child's bus has finished this trip.",
  'trip.notifyStart': 'We will notify you when the bus starts.',
  'trip.stale': 'The bus has not sent its location recently. It may be in a low-signal area.',
  'trip.scheduled': 'Trip not started yet.',
  'trip.active': 'Trip in progress.',
  'trip.completed': 'Trip completed.',
  'trip.cancelled': 'Trip cancelled',
  'trip.cancelledBody': 'The school has cancelled this trip. Please call the school office if you need help.',
  'trip.late': 'Running about {n} min late',
  'trip.lateReported': 'Reported at {time}. The bus may make up time.',
  'trip.busLocation': 'Bus location. {status}',
  'map.label': "Map showing your child's bus",
  'source.device': 'Source: bus GPS unit',
  'source.phone': 'Source: crew phone',

  'push.off': 'Notifications are off. Turn them on in Settings to hear when the bus starts.',
  'push.started': 'Bus has started',
  'push.followLive': 'Tap to follow the bus live.',
  'push.ended': 'Trip completed',
  'push.endedBody': 'The bus has finished this trip.',
  'push.boarded': 'Your child boarded the bus',
  'push.dropped': 'Your child got off the bus',
  'push.at': 'At {time}.',
  'push.tapLive': 'Tap to follow live.',
  'push.byCrew': 'Marked by the bus crew.',
  'push.almost': 'Bus is almost at {stop}',
  'push.roughly': 'Bus is roughly {n} min from {stop}',
  'push.about': 'Bus is about {n} min from {stop}',
  'push.again': 'We will alert you again when it is close.',
  'push.yourStop': 'your stop',
  'push.cancelled': 'Bus trip cancelled',
  'push.cancelledBody': 'The school has cancelled this trip. Please call the school office if you need help.',
  'push.onTime': 'Bus is back on time',
  'push.late': 'Bus is running late',
  'push.lateBy': 'Bus is running about {n} min late',
  'push.lateBody': 'Reported by the school. Tap to see the trip.',
  'push.busRemoved': 'Bus assignment removed',
  'push.busChanged': 'Bus changed to {bus}',
  'push.crewChanged': 'New driver or attendant for this trip',
  'push.crewChangedToo': 'The driver or attendant has changed too.',
  'push.changedBody': 'Tap to see the trip.',
  'push.signalLost': 'Bus location not updating',
  'push.signalLostBody': 'The app shows the last known position and estimate. The school has been told.',
  'cancel.reasonBody': 'Reason: {reason}. Please call the school office if you need help.',
  'reason.weather': 'bad weather',
  'reason.breakdown': 'bus breakdown',
  'reason.school_closed': 'school closed',
  'stop.last': 'Last estimate: about {n} min to {stop}. It may be out of date.',
  'lang.ask': 'Which language do you prefer? You can change it any time.',

  'children.title': 'Your children',
  'children.none': 'No children are linked to this account yet. Ask the school office to add you.',
  'children.loading': 'Loading children…',
  'child.label': 'Child',
  'child.roll': 'Roll no. {roll}',
  'child.tap': 'Tap to see the bus',
  'date.label': 'Date',
  'trip.view': "View today's trip",
  'trip.statusRegion': 'Trip status',
  'child.choose': 'Child and date',
  'school.label': 'School',
  'gate.loadFailed': 'We could not load your school. Check your connection.',
  'gate.notLinked': 'Your account is not linked to a school for this app yet. Ask your school office for an invitation.',
  'claim.title': 'Enter your invite code',
  'claim.code': 'Invite code',
  'claim.submit': 'Continue',
  'claim.working': 'Checking…',
  'claim.invalid': 'That code was not found. Check it against the slip and try again.',
  'claim.expired': 'This code has expired. Ask your school office for a new one.',
  'claim.used': 'This code has already been used. Each code works once. Ask your school office if you need a new one.',
  'claim.cancelled': 'This code was cancelled or replaced by a newer one. Ask your school office for a new one.',
  'claim.loginDisabled': 'This sign-in has been turned off. Contact your school office.',
  'claim.tooManyTries': 'Too many codes did not work. Wait 15 minutes, check the code on the slip and try again.',
  'claim.phoneRequired': 'Sign in with the phone number the school has for you, then enter the code again.',
  'claim.phoneMismatch': 'This code is for a different phone number. Sign in with the phone number the school has for you.',
  'claim.failed': 'Could not check the code. Check your connection and try again.',
  'claim.help': 'Your school office gives you a code that looks like ABCD-EFGH-JKMN. Enter it to see your child\'s bus.',
  'claim.add': 'Add another child with an invite code',
  'claim.added': 'Done. Your child has been added.',
  'gate.notConfigured': 'Sign-in is not configured for this build.',
  'gate.unavailable': 'Sign-in is unavailable right now. Please try again shortly.',
  'signin.title': 'Sign in',
  'signin.help': 'Enter the mobile number the school has for you. We will send you a one-time code.',
  'signin.phone': 'Mobile number',
  'signin.badPhone': 'Enter a 10-digit mobile number.',
  'signin.badEmail': 'Enter a 10-digit mobile number.',
  'signin.send': 'Send code',
  'signin.codeSent': 'We sent a code to {to}. Enter it below.',
  'signin.code': 'Code',
  'signin.verify': 'Sign in',
  'signin.resend': 'Send the code again',
  'signin.resendIn': 'Send again in {s} s',
  'signin.change': 'Use a different number',
  'signin.badIdentifier': 'Check the number and try again.',
  'signin.badCode': 'That code is not right. Check the message and try again.',
  'signin.codeExpired': 'This code has expired. Send a new one.',
  'signin.tooMany': 'Too many tries. Wait a few minutes and try again.',
  'signin.notAllowed': 'This number cannot be used to sign in here. Contact your school office.',
  'signin.failed': 'Could not sign in. Check your connection and try again.',
  'signin.out': 'Sign out',
  'signin.outFailed': 'Could not sign out. Check your internet and try again, so this phone stops getting bus alerts.',
} as const;

export type Key = keyof typeof en;

const hi: Record<Key, string> = {
  'app.title': 'आपके बच्चे की बस',
  'lang.label': 'भाषा',
  'action.retry': 'फिर से कोशिश करें',
  'action.tryAgain': 'फिर से कोशिश करें',
  'action.back': 'वापस',
  'status.saved': 'सेव हो गया',
  'status.couldNotSave': 'सेव नहीं हो सका। फिर से कोशिश करें।',
  'status.loading': 'लोड हो रहा है…',

  'alert.unavailable': 'अलर्ट का समय अभी उपलब्ध नहीं है।',
  'alert.prompt': 'स्टॉप पर बस पहुँचने से इतने समय पहले मुझे अलर्ट करें',
  'alert.minutes': '{n} मिनट',
  'alert.off': 'बंद',

  'fresh.fresh': 'लाइव',
  'fresh.stale': 'सिग्नल में देरी',
  'fresh.unavailable': 'बस के चलने का इंतज़ार',
  'fresh.completed': 'यात्रा पूरी हुई',

  'stop.label': 'आपके बच्चे का स्टॉप: {stop}',
  'stop.paused': 'आपके बच्चे का स्टॉप: {stop}। बस की लोकेशन अपडेट होने तक समय का अनुमान रुका है।',
  'stop.arriving': 'बस {stop} पहुँचने वाली है',
  'stop.roughly': '{stop} तक लगभग {n} मिनट',
  'stop.about': '{stop} तक करीब {n} मिनट',

  'attendance.boarded': 'बस में सवार हैं। सवार होने का समय: {time}।',
  'attendance.dropped': 'बस से उतरने का समय: {time}।',
  'attendance.absent': 'बस स्टाफ़ ने इस यात्रा के लिए अनुपस्थित दर्ज किया है।',

  'age.seconds': 'आख़िरी अपडेट {n} सेकंड पहले',
  'age.minutes': 'आख़िरी अपडेट {n} मिनट पहले',

  'error.signIn': 'कृपया फिर से साइन इन करें।',
  'error.generic': 'कुछ गड़बड़ हुई ({status})।',
  'error.offline': 'इंटरनेट कनेक्शन नहीं है। अपना इंटरनेट जाँचें और फिर से कोशिश करें।',
  'error.offlineRetrying': 'इंटरनेट कनेक्शन नहीं है। फिर से कोशिश हो रही है।',

  'trip.unavailable': 'यह यात्रा उपलब्ध नहीं है।',
  'trip.none': 'आज आपके बच्चे की कोई बस यात्रा नहीं है।',
  'trip.noneOn': '{date} को आपके बच्चे की कोई यात्रा नहीं है।',
  'trip.finished': 'आपके बच्चे की बस ने यह यात्रा पूरी कर ली है।',
  'trip.notifyStart': 'बस चलते ही हम आपको सूचना देंगे।',
  'trip.stale': 'बस ने कुछ समय से अपनी लोकेशन नहीं भेजी है। हो सकता है बस कमज़ोर सिग्नल वाले इलाके में हो।',
  'trip.scheduled': 'यात्रा अभी शुरू नहीं हुई है।',
  'trip.active': 'यात्रा जारी है।',
  'trip.completed': 'यात्रा पूरी हुई।',
  'trip.cancelled': 'यात्रा रद्द',
  'trip.cancelledBody': 'स्कूल ने यह यात्रा रद्द कर दी है। मदद के लिए स्कूल ऑफ़िस को फ़ोन करें।',
  'trip.late': 'करीब {n} मिनट देर से',
  'trip.lateReported': '{time} पर बताया गया। बस समय की भरपाई कर सकती है।',
  'trip.busLocation': 'बस की लोकेशन। {status}',
  'map.label': 'आपके बच्चे की बस दिखाता नक्शा',
  'source.device': 'स्रोत: बस का GPS यंत्र',
  'source.phone': 'स्रोत: बस स्टाफ़ का फ़ोन',

  'push.off': 'सूचनाएँ बंद हैं। बस चलने की खबर पाने के लिए सेटिंग्स में इन्हें चालू करें।',
  'push.started': 'बस चल पड़ी है',
  'push.followLive': 'बस को लाइव देखने के लिए टैप करें।',
  'push.ended': 'यात्रा पूरी हुई',
  'push.endedBody': 'बस ने यह यात्रा पूरी कर ली है।',
  'push.boarded': 'आपका बच्चा बस में सवार हुआ',
  'push.dropped': 'आपका बच्चा बस से उतरा',
  'push.at': 'समय: {time}।',
  'push.tapLive': 'लाइव देखने के लिए टैप करें।',
  'push.byCrew': 'बस स्टाफ़ ने दर्ज किया।',
  'push.almost': 'बस {stop} पहुँचने वाली है',
  'push.roughly': 'बस {stop} से लगभग {n} मिनट दूर है',
  'push.about': 'बस {stop} से करीब {n} मिनट दूर है',
  'push.again': 'बस पास आने पर हम आपको फिर बताएँगे।',
  'push.yourStop': 'आपके स्टॉप',
  'push.cancelled': 'बस यात्रा रद्द',
  'push.cancelledBody': 'स्कूल ने यह यात्रा रद्द कर दी है। मदद के लिए स्कूल ऑफ़िस को फ़ोन करें।',
  'push.onTime': 'बस फिर से समय पर चल रही है',
  'push.late': 'बस देर से चल रही है',
  'push.lateBy': 'बस करीब {n} मिनट देर से चल रही है',
  'push.lateBody': 'स्कूल ने बताया है। यात्रा देखने के लिए टैप करें।',
  'push.busRemoved': 'इस यात्रा से बस हटा दी गई है',
  'push.busChanged': 'बस बदली गई: {bus}',
  'push.crewChanged': 'इस यात्रा के लिए नए ड्राइवर या सहायक',
  'push.crewChangedToo': 'ड्राइवर या सहायक भी बदले गए हैं।',
  'push.changedBody': 'यात्रा देखने के लिए टैप करें।',
  'push.signalLost': 'बस की लोकेशन अपडेट नहीं हो रही',
  'push.signalLostBody': 'ऐप आख़िरी मिली लोकेशन और अनुमान दिखा रहा है। स्कूल को बता दिया गया है।',
  'cancel.reasonBody': 'कारण: {reason}। मदद के लिए स्कूल ऑफ़िस को फ़ोन करें।',
  'reason.weather': 'ख़राब मौसम',
  'reason.breakdown': 'बस ख़राब',
  'reason.school_closed': 'स्कूल बंद',
  'stop.last': 'आख़िरी अनुमान: {stop} तक करीब {n} मिनट। यह पुराना हो सकता है।',
  'lang.ask': 'आप कौन-सी भाषा पसंद करेंगे? आप इसे कभी भी बदल सकते हैं।',

  'children.title': 'आपके बच्चे',
  'children.none': 'इस खाते से अभी कोई बच्चा नहीं जुड़ा है। स्कूल ऑफ़िस से आपको जोड़ने के लिए कहें।',
  'children.loading': 'बच्चों की सूची लोड हो रही है…',
  'child.label': 'बच्चा',
  'child.roll': 'रोल नं. {roll}',
  'child.tap': 'बस देखने के लिए टैप करें',
  'date.label': 'तारीख',
  'trip.view': 'आज की यात्रा देखें',
  'trip.statusRegion': 'यात्रा की स्थिति',
  'child.choose': 'बच्चा और तारीख',
  'school.label': 'स्कूल',
  'gate.loadFailed': 'हम आपका स्कूल लोड नहीं कर सके। अपना इंटरनेट कनेक्शन जाँचें।',
  'gate.notLinked': 'आपका खाता अभी इस ऐप के किसी स्कूल से नहीं जुड़ा है। स्कूल ऑफ़िस से निमंत्रण माँगें।',
  'claim.title': 'अपना आमंत्रण कोड डालें',
  'claim.code': 'आमंत्रण कोड',
  'claim.submit': 'आगे बढ़ें',
  'claim.working': 'जाँच हो रही है…',
  'claim.invalid': 'यह कोड नहीं मिला। पर्ची से मिलाकर फिर से कोशिश करें।',
  'claim.expired': 'यह कोड समाप्त हो गया है। स्कूल ऑफ़िस से नया कोड माँगें।',
  'claim.used': 'यह कोड पहले ही इस्तेमाल हो चुका है। हर कोड एक बार चलता है। नया कोड चाहिए तो स्कूल ऑफ़िस से माँगें।',
  'claim.cancelled': 'यह कोड रद्द हो गया है या इसकी जगह नया कोड बना है। स्कूल ऑफ़िस से नया कोड माँगें।',
  'claim.loginDisabled': 'यह साइन इन बंद कर दिया गया है। स्कूल ऑफ़िस से संपर्क करें।',
  'claim.tooManyTries': 'कई कोड सही नहीं निकले। 15 मिनट रुकें, पर्ची पर कोड जाँचें और फिर से कोशिश करें।',
  'claim.phoneRequired': 'स्कूल के पास आपका जो फ़ोन नंबर है, उससे साइन इन करें, फिर कोड दोबारा डालें।',
  'claim.phoneMismatch': 'यह कोड किसी दूसरे फ़ोन नंबर के लिए है। स्कूल के पास आपका जो फ़ोन नंबर है, उससे साइन इन करें।',
  'claim.failed': 'कोड जाँचा नहीं जा सका। अपना इंटरनेट कनेक्शन जाँचें और फिर से कोशिश करें।',
  'claim.help': 'स्कूल ऑफ़िस आपको ABCD-EFGH-JKMN जैसा एक कोड देता है। अपने बच्चे की बस देखने के लिए इसे डालें।',
  'claim.add': 'आमंत्रण कोड से एक और बच्चा जोड़ें',
  'claim.added': 'हो गया। आपका बच्चा जोड़ दिया गया है।',
  'gate.notConfigured': 'इस बिल्ड में साइन इन सेट नहीं है।',
  'gate.unavailable': 'साइन इन अभी उपलब्ध नहीं है। कृपया थोड़ी देर बाद फिर कोशिश करें।',
  'signin.title': 'साइन इन करें',
  'signin.help': 'स्कूल के पास आपका जो मोबाइल नंबर है, वह डालें। हम आपको एक बार चलने वाला कोड भेजेंगे।',
  'signin.phone': 'मोबाइल नंबर',
  'signin.badPhone': '10 अंकों का मोबाइल नंबर डालें।',
  'signin.badEmail': '10 अंकों का मोबाइल नंबर डालें।',
  'signin.send': 'कोड भेजें',
  'signin.codeSent': 'हमने {to} पर कोड भेजा है। उसे नीचे डालें।',
  'signin.code': 'कोड',
  'signin.verify': 'साइन इन करें',
  'signin.resend': 'कोड फिर से भेजें',
  'signin.resendIn': '{s} सेकंड बाद फिर से भेजें',
  'signin.change': 'दूसरा नंबर इस्तेमाल करें',
  'signin.badIdentifier': 'नंबर जाँचकर फिर से कोशिश करें।',
  'signin.badCode': 'यह कोड सही नहीं है। मैसेज देखकर फिर से कोशिश करें।',
  'signin.codeExpired': 'यह कोड समाप्त हो गया है। नया कोड भेजें।',
  'signin.tooMany': 'बहुत बार कोशिश हुई। कुछ मिनट रुककर फिर से कोशिश करें।',
  'signin.notAllowed': 'इस नंबर से यहाँ साइन इन नहीं हो सकता। स्कूल ऑफ़िस से संपर्क करें।',
  'signin.failed': 'साइन इन नहीं हो सका। अपना इंटरनेट कनेक्शन जाँचें और फिर से कोशिश करें।',
  'signin.out': 'साइन आउट',
  'signin.outFailed': 'साइन आउट नहीं हो सका। इंटरनेट जाँचें और फिर कोशिश करें, ताकि इस फ़ोन पर बस अलर्ट आना बंद हो।',
};


export type T = (key: Key, vars?: Record<string, string | number>) => string;
// A message kept as a key, translated when shown, so a language switch re-translates it.
export type Msg = { key: Key; vars?: Record<string, string | number> };

// {name} placeholders; a missing variable stays visible rather than silently disappearing.
export function translator(lang: Lang): T {
  return translatorFor({ en, hi }, lang);
}

// Each app keeps its own catalog file (crew.ts, admin.ts, ...) built the same way: an English
// object "as const" and a Hindi Record over its keys, so a missing Hindi string fails typecheck.
// The shared parity test (tests/packages.test.mjs) checks every catalog file in this folder.
export type Catalog<K extends string> = { en: Record<K, string>; hi: Record<K, string> };
export type Translate<K extends string> = (key: K, vars?: Record<string, string | number>) => string;
export function translatorFor<K extends string>(catalog: Catalog<K>, lang: Lang): Translate<K> {
  const table = catalog[lang];
  return (key, vars) => table[key].replace(/\{(\w+)\}/g, (m, name: string) => (vars && name in vars ? String(vars[name]) : m));
}
export const guardian: Catalog<Key> = { en, hi };

// The first supported language in the user's preference list (browser or phone settings).
export function pickLang(preferred: readonly (string | null | undefined)[]): Lang {
  for (const tag of preferred) {
    const base = tag?.toLowerCase().split(/[-_]/)[0];
    if (base === 'hi' || base === 'en') return base;
  }
  return 'en';
}

export const isLang = (v: unknown): v is Lang => v === 'en' || v === 'hi';
// Cancel reasons a parent may see (ADR 0015); the school's free text never reaches them.
export type ReasonCode = 'weather' | 'breakdown' | 'school_closed' | 'other';
export const isReasonCode = (v: unknown): v is ReasonCode => v === 'weather' || v === 'breakdown' || v === 'school_closed' || v === 'other';
// Times and dates in the reader's language, Indian conventions.
export const locale = (lang: Lang) => (lang === 'hi' ? 'hi-IN' : 'en-IN');
