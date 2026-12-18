// Every word on the public site, in English and Hindi. One shape, two languages: the Hindi object
// must match the English one field for field (checked by TypeScript and by test/site.test.mjs).
// Hindi: DRAFT pending native review. Claims here must be true of the product today; anything not
// built yet lives in the status board with its honest status. Plain copy: no emoji, no dashes.

export type Lang = 'en' | 'hi';

const en = {
  meta: {
    title: 'Traqbus: live school bus tracking parents can trust',
    description: 'Live school bus tracking for Indian schools, in English and Hindi. Boarding marks, bus-near alerts, a phone or your AIS-140 tracker. Honest about what it knows.',
  },
  nav: { skip: 'Skip to content', product: 'Product', story: 'A school morning', safety: 'Safety', hardware: 'Hardware', status: 'What is built', open: 'How we build', faq: 'FAQ', parents: 'For parents', demo: 'Book a demo', other: 'हिन्दी', otherHref: '/hi/', home: 'Traqbus home' },
  hero: {
    eyebrow: 'School bus tracking for India',
    h1a: 'Every school bus, live.',
    h1b: 'Honestly.',
    lede: 'Parents see where the bus is, when it will reach their stop, and when their child got on and off. When we do not know something, we say so. In English and Hindi.',
    primary: 'Book a demo',
    secondary: 'Follow a school morning',
    to: 'To, the principal and the transport head,',
    pin: 'PIN',
  },
  card: {
    bus: 'Bus 7',
    route: 'Park Gate route',
    stops: ['Depot', 'Park Gate', 'Flyover', 'School'],
    example: 'Example bus. The data is made up.',
  },
  proof: [
    { k: '60 s', v: 'A wrong boarding tap can be undone for a minute before any parent is told.' },
    { k: '5 to 30', v: 'Minutes of warning before the bus reaches the stop. Each parent picks their own.' },
    { k: '2', v: 'Languages today, English and Hindi, chosen by each parent and each crew member.' },
  ],
  apps: {
    eyebrow: 'Three apps, one source of truth',
    title: 'Built for the people on and around the bus.',
    items: [
      { tag: 'Parents', title: 'Know, not guess.', points: ['Live map during your child\'s trip', 'Alert when the bus starts, and before it reaches your stop', 'Boarded and dropped-off notes from the crew', 'An honest "Signal delayed" instead of a frozen bus', 'English or Hindi, your choice'] },
      { tag: 'Crew', title: 'Start. Mark. Drive. End.', points: ['Tracking keeps running with the screen off', 'Mark each child on or off with a tap or a QR card', 'Works in dead zones: nothing is lost, it uploads later', 'A check for children still marked on board before ending', 'Large buttons, clear colours, Hindi or English'] },
      { tag: 'School office', title: 'Every route on one screen.', points: ['Publish trips, assign crew and vehicles', 'Draw routes and stops for arrival estimates', 'Import the student roster from a spreadsheet, with a preview first', 'Print QR boarding cards', 'Add vehicles and fitted trackers'] },
    ],
  },
  story: {
    eyebrow: 'A school morning',
    title: 'What everyone sees, minute by minute.',
    hint: 'Tap a moment, or let it play.',
    pause: 'Pause',
    play: 'Play',
    steps: [
      { time: '7:12', who: 'Crew', title: 'The trip starts', body: 'The attendant taps Start trip. From now on the phone shares the bus location, even with the screen off.', push: 'Bus has started', status: 'Live', tone: 'live', line: 'Tap to follow the bus live.' },
      { time: '7:21', who: 'Parents', title: 'Ten minutes away', body: 'The bus is about ten minutes from Park Gate. Parents who chose a ten minute warning get an alert. Others get theirs at the time they picked.', push: 'Bus is about 10 min from Park Gate', status: 'Live', tone: 'live', line: 'About 10 min to Park Gate' },
      { time: '7:31', who: 'Crew', title: 'On the bus', body: 'The child shows a QR card or the attendant taps the name. The parent hears about it a minute later, so a wrong tap can be undone first.', push: 'Your child boarded the bus', status: 'Live', tone: 'live', line: 'On the bus. Boarded at 7:31.' },
      { time: '7:38', who: 'Everyone', title: 'A dead zone', body: 'The signal drops near the flyover. Parents see "Signal delayed" with the time of the last update, never an old position shown as live. The phone keeps every position and sends them when the signal returns.', push: '', status: 'Signal delayed', tone: 'warn', line: 'Updated 41 seconds ago' },
      { time: '7:52', who: 'Crew', title: 'At school', body: 'Children are marked off at the gate. Before ending the trip, the app lists anyone still marked on board, so nobody is left on the bus.', push: 'Your child got off the bus', status: 'Trip completed', tone: 'idle', line: 'Got off the bus at 7:52.' },
    ],
  },
  fresh: {
    eyebrow: 'No lying maps',
    title: 'Freshness is a feature.',
    body: 'Most tracking apps keep showing the last point they received, so a bus stuck in a dead zone looks like a bus waiting at a signal. Traqbus shows every update with its age, and when updates stop, the status changes. Parents and schools always know how much to trust what they see.',
    ticks: ['Live, Signal delayed, Waiting and Completed, nothing in between', 'Age on every update, counted on the server', 'No location before or after the trip'],
    demo: [
      { label: 'Live', tone: 'live', age: 'Updated 4s ago', note: 'About 6 min to Park Gate' },
      { label: 'Signal delayed', tone: 'warn', age: 'Updated 41s ago', note: 'The bus may be in a low-signal area' },
      { label: 'Trip completed', tone: 'idle', age: 'Dropped at school 7:52', note: 'No location is shown after the trip' },
      { label: 'Waiting', tone: 'wait', age: 'Trip not started', note: 'No location is shown before the trip' },
    ],
    demoLabel: 'Example of the parent app showing bus freshness states',
  },
  safety: {
    eyebrow: 'Safety and privacy by design',
    title: 'Small rules that prevent big mistakes.',
    items: [
      { title: 'Undo before it matters', body: 'Boarding alerts wait 60 seconds. If the crew tapped the wrong child, the undo cancels the alert and no parent is wrongly told.' },
      { title: 'Nobody left on board', body: 'Ending a trip shows every child still marked on the bus. A swapped card at drop-off shows up here.' },
      { title: 'Cards that only work on their bus', body: 'A QR card marks a child only on a trip that child is on. The attendant sees the child\'s name and class for every scan.' },
      { title: 'Alerts without personal details', body: 'Notifications never contain a child\'s name or the bus location. The app shows details only after sign-in.' },
      { title: 'Only the right parents', body: 'A parent sees only the children the school linked to them, and only during that child\'s trip.' },
      { title: 'Personal sign-in for everyone', body: 'Every parent and staff member signs in with their own account. When a parent or crew member leaves or a phone is lost, the school office removes their access and it stops working at once. Office staff access is removed by us on the school\'s request.' },
    ],
  },
  parents: {
    title: 'For parents: the app comes with the school\'s invite.',
    body: 'When your school invites you, you get the Traqbus app on Android and sign in with the phone number the school invited. You follow your own child\'s bus during the trip and nobody else\'s. An iPhone app comes later.',
  },
  languages: {
    eyebrow: 'English and Hindi',
    title: 'In the language each person reads.',
    body: 'Parents choose English or Hindi the first time they open the app, and their alerts follow that choice. Crew and school office staff choose their own. More Indian languages are planned.',
    sampleEn: 'Bus is about 8 min from Park Gate',
    sampleHi: 'बस Park Gate से करीब 8 मिनट दूर है',
  },
  hardware: {
    eyebrow: 'Hardware optional',
    title: 'Use the phone. Or the tracker you already paid for.',
    items: [
      { tag: 'Phone', title: 'Start tomorrow', body: 'Install the crew app on the attendant\'s Android phone. Background tracking, an offline queue and battery-aware updates are built in.' },
      { tag: 'AIS-140 and GPS vendors', title: 'Bring your own device', body: 'Point your AIS-140 unit\'s second server at Traqbus, or push from your GPS vendor over HTTPS. Your state backend keeps receiving its data as before. We check each unit model with you before its first trip, and each trip says which source it uses, never a silent mix.' },
    ],
  },
  compliance: {
    eyebrow: 'Compliance, documented',
    title: 'When someone asks what happened on that trip, you have the answer.',
    body: 'Transport rules for schools keep tightening: AIS-140 tracking and panic buttons under the motor vehicle rules, board guidelines on transport safety, and state rules on records. Traqbus keeps a time-stamped record of trips, crew, vehicles, locations and boarding marks, so your transport office can show its work. Automated state reports are on our roadmap.',
  },
  status: {
    eyebrow: 'What is built',
    title: 'An honest status board.',
    body: 'What works today, what we are building now, and what comes next. We update this as things ship.',
    cols: [
      { tone: 'live', label: 'Working today', items: ['Live tracking with honest freshness', 'Parent alerts: trip started, bus near, boarded, dropped off', 'Arrival estimate for each child\'s stop', 'Boarding marks with undo and QR cards', 'Crew app that works offline', 'Routes, stops, vehicles and trackers', 'Roster import from a spreadsheet', 'GPS vendor feeds, and AIS-140 units (tested on a simulator so far)', 'Every app in English and Hindi', 'The school office removes and restores parent and crew access, with a 24 hour undo'] },
      { tone: 'warn', label: 'Building now', items: ['AIS-140 checks on real units with pilot vendors', 'Parent invitations by SMS, with a privacy notice', 'Panic button alerts to the school office and crew', 'Alert by distance from the stop, as well as by time'] },
      { tone: 'idle', label: 'Next', items: ['Revocable QR card codes', 'A default language per school', 'Trip incident timeline', 'State transport reports', 'More Indian languages'] },
    ],
  },
  open: {
    eyebrow: 'How we build',
    title: 'Built in the open, checked twice.',
    body: 'Changes go through independent reviewers before they ship, including one whose only job is to ask whether we are solving the right problem. Big decisions are written down with their reasons and approved by our Head of Engineering.',
    practices: [
      { k: 'Reviewed', v: 'Each change is read by fresh reviewers for its area: mobile, backend, security or design, plus a first-principles check.' },
      { k: 'Tested', v: 'Every pull request runs the unit tests, the database tests and a build of every app.' },
      { k: 'Written down', v: 'Decisions such as who hears about a panic alert, or how long a boarding alert waits, are recorded with the reasoning behind them.' },
    ],
    timelineTitle: 'Recently shipped',
    timeline: [
      { date: '29 Nov', text: 'Freshness measured on the server, so a slow phone clock cannot fake "Live"' },
      { date: '2 Dec', text: 'Trip API frozen and the server made ready to deploy' },
      { date: '6 to 7 Dec', text: 'School office, parent and crew web apps' },
      { date: '8 Dec', text: 'Native crew and parent apps, push alerts, and the AIS-140 gateway' },
      { date: '9 Dec', text: 'Routes and arrival estimates, bus-near alerts, boarding marks, QR cards, vehicles and trackers' },
      { date: '12 Dec', text: 'Roster import, and English and Hindi in every app, with alerts in the parent\'s language' },
    ],
  },
  faq: {
    eyebrow: 'Questions',
    title: 'Straight answers.',
    items: [
      { q: 'Do we need to install GPS hardware?', a: 'No. A phone carried by the attendant or the driver is enough. If your buses already have an AIS-140 tracker, Traqbus can use its data instead, so you do not pay for a second device.' },
      { q: 'Does Traqbus make our buses AIS-140 compliant?', a: 'No. Where your state requires a certified tracker and panic button, you still need one. Traqbus reads that device\'s data and keeps the records that help you show what happened on each trip.' },
      { q: 'What happens with no mobile signal?', a: 'The crew phone keeps every position and every boarding mark, and sends them when the signal returns. Meanwhile parents see "Signal delayed", never an old position presented as live.' },
      { q: 'Who can see my child\'s bus?', a: 'Only the guardians the school links to your child, and only during your child\'s trip. Before a trip starts and after it ends, no location is shown.' },
      { q: 'What do you do with parents\' phone numbers?', a: 'The school gives us parents\' numbers only to invite them to the app, and we use them for nothing else. A privacy notice and a way to have your number deleted will be in place before invitations go out.' },
      { q: 'What happens when the panic button is pressed?', a: 'We are building this now. The alert will go to the school office and that bus\'s crew, not to parents, and the crew decides whether to escalate. Traqbus does not replace 112: in an emergency, call 112.' },
      { q: 'What if a phone is lost or a staff member leaves?', a: 'For a parent or crew member, the school office removes their access itself and can undo it within 24 hours; their login stops working at once. For office staff, tell us and we remove their access.' },
    ],
  },
  demo: {
    title: 'See it on a real route.',
    body: 'We are onboarding a small number of pilot schools. We will set up your routes, import your roster, train your crew and run it with you for a term.',
    soon: 'Demo requests open shortly.',
  },
  footer: { made: 'Made in India for Indian schools.' },
  phone: { appLabel: 'Example of the parent app during a school morning', notice: 'Traqbus', now: 'now' },
  notFound: { title: 'This page does not exist.', home: 'Go to the Traqbus home page' },
};

export type Content = typeof en;

const hi: Content = {
  meta: {
    title: 'Traqbus: स्कूल बस की लाइव ट्रैकिंग, जिस पर माता-पिता भरोसा कर सकें',
    description: 'भारतीय स्कूलों के लिए स्कूल बस की लाइव ट्रैकिंग, हिन्दी और अंग्रेज़ी में। बस में चढ़ने और उतरने की जानकारी, बस पास आने का अलर्ट, फ़ोन या आपका AIS-140 ट्रैकर।',
  },
  nav: { skip: 'मुख्य सामग्री पर जाएँ', product: 'प्रोडक्ट', story: 'स्कूल की एक सुबह', safety: 'सुरक्षा', hardware: 'हार्डवेयर', status: 'क्या बन चुका है', open: 'हम कैसे बनाते हैं', faq: 'सवाल', parents: 'माता-पिता के लिए', demo: 'डेमो बुक करें', other: 'English', otherHref: '/', home: 'Traqbus होम' },
  hero: {
    eyebrow: 'भारत के लिए स्कूल बस ट्रैकिंग',
    h1a: 'हर स्कूल बस, लाइव।',
    h1b: 'ईमानदारी से।',
    lede: 'माता-पिता देखते हैं कि बस कहाँ है, उनके स्टॉप पर कब पहुँचेगी, और बच्चा कब चढ़ा और कब उतरा। जब हमें कोई बात पता नहीं होती, तो हम साफ़ बताते हैं। हिन्दी और अंग्रेज़ी में।',
    primary: 'डेमो बुक करें',
    secondary: 'स्कूल की एक सुबह देखें',
    to: 'सेवा में, प्रधानाचार्य और परिवहन प्रमुख,',
    pin: 'पिन',
  },
  card: {
    bus: 'बस 7',
    route: 'Park Gate रूट',
    stops: ['डिपो', 'Park Gate', 'फ़्लाईओवर', 'स्कूल'],
    example: 'उदाहरण बस। डेटा काल्पनिक है।',
  },
  proof: [
    { k: '60 s', v: 'बस में चढ़ने का गलत निशान एक मिनट तक वापस लिया जा सकता है, उससे पहले किसी माता-पिता को खबर नहीं जाती।' },
    { k: '5 से 30', v: 'बस के स्टॉप पहुँचने से इतने मिनट पहले अलर्ट। हर माता-पिता अपना समय खुद चुनते हैं।' },
    { k: '2', v: 'भाषाएँ आज, हिन्दी और अंग्रेज़ी। हर माता-पिता और हर क्रू सदस्य अपनी भाषा चुनते हैं।' },
  ],
  apps: {
    eyebrow: 'तीन ऐप, एक ही सच्ची जानकारी',
    title: 'बस में और बस के आसपास के लोगों के लिए बना।',
    items: [
      { tag: 'माता-पिता', title: 'अंदाज़ा नहीं, जानकारी।', points: ['बच्चे की यात्रा के दौरान लाइव नक्शा', 'बस चलने पर और स्टॉप पहुँचने से पहले अलर्ट', 'क्रू की ओर से चढ़ने और उतरने की जानकारी', 'रुकी हुई बस की जगह साफ़ "सिग्नल में देरी"', 'हिन्दी या अंग्रेज़ी, आपकी पसंद'] },
      { tag: 'क्रू', title: 'शुरू करें। निशान लगाएँ। चलाएँ। खत्म करें।', points: ['स्क्रीन बंद होने पर भी ट्रैकिंग चलती रहती है', 'हर बच्चे का चढ़ना और उतरना एक टैप या QR कार्ड से', 'नेटवर्क न होने पर भी कुछ नहीं खोता, बाद में अपलोड होता है', 'यात्रा खत्म करने से पहले बस में रह गए बच्चों की जाँच', 'बड़े बटन, साफ़ रंग, हिन्दी या अंग्रेज़ी'] },
      { tag: 'स्कूल ऑफ़िस', title: 'हर रूट एक ही स्क्रीन पर।', points: ['यात्राएँ तय करें, क्रू और गाड़ियाँ लगाएँ', 'पहुँचने के अनुमान के लिए रूट और स्टॉप बनाएँ', 'स्प्रेडशीट से बच्चों की सूची इम्पोर्ट करें, पहले झलक देखकर', 'QR बोर्डिंग कार्ड प्रिंट करें', 'गाड़ियाँ और लगे हुए ट्रैकर जोड़ें'] },
    ],
  },
  story: {
    eyebrow: 'स्कूल की एक सुबह',
    title: 'हर मिनट कौन क्या देखता है।',
    hint: 'किसी पल पर टैप करें, या चलने दें।',
    pause: 'रोकें',
    play: 'चलाएँ',
    steps: [
      { time: '7:12', who: 'क्रू', title: 'यात्रा शुरू', body: 'अटेंडेंट "यात्रा शुरू करें" दबाते हैं। अब से फ़ोन बस की लोकेशन भेजता है, स्क्रीन बंद होने पर भी।', push: 'बस चल पड़ी है', status: 'लाइव', tone: 'live', line: 'बस को लाइव देखने के लिए टैप करें।' },
      { time: '7:21', who: 'माता-पिता', title: 'दस मिनट दूर', body: 'बस Park Gate से करीब दस मिनट दूर है। जिन माता-पिता ने दस मिनट चुना है, उन्हें अलर्ट मिलता है। बाकी को उनके चुने समय पर।', push: 'बस Park Gate से करीब 10 मिनट दूर है', status: 'लाइव', tone: 'live', line: 'Park Gate तक करीब 10 मिनट' },
      { time: '7:31', who: 'क्रू', title: 'बस में सवार', body: 'बच्चा QR कार्ड दिखाता है या अटेंडेंट नाम पर टैप करते हैं। माता-पिता को एक मिनट बाद खबर जाती है, ताकि गलत टैप पहले वापस लिया जा सके।', push: 'आपका बच्चा बस में सवार हुआ', status: 'लाइव', tone: 'live', line: 'बस में सवार हैं। सवार होने का समय: 7:31।' },
      { time: '7:38', who: 'सभी', title: 'नेटवर्क नहीं', body: 'फ़्लाईओवर के पास सिग्नल चला जाता है। माता-पिता आखिरी अपडेट के समय के साथ "सिग्नल में देरी" देखते हैं, पुरानी जगह कभी लाइव बनकर नहीं दिखती। फ़ोन हर लोकेशन सँभालकर रखता है और सिग्नल लौटने पर भेज देता है।', push: '', status: 'सिग्नल में देरी', tone: 'warn', line: '41 सेकंड पहले अपडेट हुआ' },
      { time: '7:52', who: 'क्रू', title: 'स्कूल पहुँचे', body: 'गेट पर बच्चों के उतरने का निशान लगता है। यात्रा खत्म करने से पहले ऐप बताता है कि कौन अभी भी बस में दर्ज है, ताकि कोई बच्चा बस में न छूटे।', push: 'आपका बच्चा बस से उतरा', status: 'यात्रा पूरी हुई', tone: 'idle', line: 'बस से उतरने का समय: 7:52।' },
    ],
  },
  fresh: {
    eyebrow: 'झूठा नक्शा नहीं',
    title: 'ताज़ा जानकारी ही असली खूबी है।',
    body: 'ज़्यादातर ट्रैकिंग ऐप आखिरी मिली जगह दिखाते रहते हैं, इसलिए नेटवर्क न होने पर अटकी बस सिग्नल पर रुकी बस जैसी दिखती है। Traqbus हर अपडेट के साथ बताता है कि वह कितना पुराना है, और अपडेट रुकते ही स्थिति बदल जाती है। माता-पिता और स्कूल हमेशा जानते हैं कि जो दिख रहा है उस पर कितना भरोसा करें।',
    ticks: ['लाइव, सिग्नल में देरी, इंतज़ार और पूरी हुई, बीच में कुछ नहीं', 'हर अपडेट की उम्र, सर्वर पर गिनी गई', 'यात्रा से पहले या बाद में कोई लोकेशन नहीं'],
    demo: [
      { label: 'लाइव', tone: 'live', age: '4 सेकंड पहले अपडेट हुआ', note: 'Park Gate तक करीब 6 मिनट' },
      { label: 'सिग्नल में देरी', tone: 'warn', age: '41 सेकंड पहले अपडेट हुआ', note: 'बस शायद कम नेटवर्क वाली जगह पर है' },
      { label: 'यात्रा पूरी हुई', tone: 'idle', age: '7:52 पर स्कूल पहुँचे', note: 'यात्रा के बाद कोई लोकेशन नहीं दिखती' },
      { label: 'इंतज़ार', tone: 'wait', age: 'यात्रा शुरू नहीं हुई', note: 'यात्रा से पहले कोई लोकेशन नहीं दिखती' },
    ],
    demoLabel: 'माता-पिता के ऐप का उदाहरण, बस की ताज़ा जानकारी की स्थितियाँ',
  },
  safety: {
    eyebrow: 'शुरू से सुरक्षा और निजता',
    title: 'छोटे नियम, जो बड़ी गलतियाँ रोकते हैं।',
    items: [
      { title: 'असर से पहले सुधार', body: 'बस में चढ़ने के अलर्ट 60 सेकंड रुकते हैं। अगर क्रू ने गलत बच्चे पर टैप किया, तो वापस लेने से अलर्ट रद्द हो जाता है और किसी माता-पिता को गलत खबर नहीं जाती।' },
      { title: 'बस में कोई न छूटे', body: 'यात्रा खत्म करते समय हर वह बच्चा दिखता है जो अभी भी बस में दर्ज है। उतरते समय बदला हुआ कार्ड यहीं पकड़ में आता है।' },
      { title: 'कार्ड सिर्फ़ अपनी बस पर चलते हैं', body: 'QR कार्ड से निशान सिर्फ़ उसी यात्रा में लगता है जिसमें वह बच्चा है। हर स्कैन पर अटेंडेंट बच्चे का नाम और कक्षा देखते हैं।' },
      { title: 'अलर्ट में निजी जानकारी नहीं', body: 'सूचनाओं में कभी बच्चे का नाम या बस की लोकेशन नहीं होती। ऐप साइन इन के बाद ही जानकारी दिखाता है।' },
      { title: 'सिर्फ़ सही माता-पिता', body: 'माता-पिता सिर्फ़ उन्हीं बच्चों को देखते हैं जिन्हें स्कूल ने उनसे जोड़ा है, और सिर्फ़ उस बच्चे की यात्रा के दौरान।' },
      { title: 'हर किसी का अपना साइन इन', body: 'हर माता-पिता और स्टाफ़ सदस्य अपने खाते से साइन इन करते हैं। जब कोई माता-पिता या क्रू सदस्य चला जाए या फ़ोन खो जाए, तो स्कूल ऑफ़िस उनकी पहुँच हटा देता है और वह तुरंत बंद हो जाती है। ऑफ़िस स्टाफ़ की पहुँच स्कूल के कहने पर हम हटाते हैं।' },
    ],
  },
  parents: {
    title: 'माता-पिता के लिए: ऐप स्कूल के निमंत्रण के साथ आता है।',
    body: 'जब आपका स्कूल आपको निमंत्रण भेजता है, तो आप Android पर Traqbus ऐप पाते हैं और उसी फ़ोन नंबर से साइन इन करते हैं जिस पर स्कूल ने निमंत्रण भेजा। यात्रा के दौरान आप सिर्फ़ अपने बच्चे की बस देखते हैं, किसी और की नहीं। iPhone ऐप बाद में आएगा।',
  },
  languages: {
    eyebrow: 'हिन्दी और अंग्रेज़ी',
    title: 'हर व्यक्ति की अपनी भाषा में।',
    body: 'माता-पिता पहली बार ऐप खोलने पर हिन्दी या अंग्रेज़ी चुनते हैं, और उनके अलर्ट उसी भाषा में आते हैं। क्रू और स्कूल ऑफ़िस का स्टाफ़ अपनी भाषा खुद चुनता है। और भारतीय भाषाएँ जोड़ने की योजना है।',
    sampleEn: 'Bus is about 8 min from Park Gate',
    sampleHi: 'बस Park Gate से करीब 8 मिनट दूर है',
  },
  hardware: {
    eyebrow: 'हार्डवेयर ज़रूरी नहीं',
    title: 'फ़ोन से चलाएँ। या उस ट्रैकर से, जो पहले से लगा है।',
    items: [
      { tag: 'फ़ोन', title: 'कल से शुरू करें', body: 'अटेंडेंट के Android फ़ोन पर क्रू ऐप डालें। बैकग्राउंड ट्रैकिंग, बिना नेटवर्क के सँभालकर रखना और बैटरी का ध्यान, सब पहले से है।' },
      { tag: 'AIS-140 और GPS कंपनियाँ', title: 'अपना डिवाइस लाएँ', body: 'अपने AIS-140 यूनिट का दूसरा सर्वर Traqbus पर सेट करें, या अपनी GPS कंपनी से HTTPS पर डेटा भेजें। आपके राज्य के सर्वर को पहले की तरह डेटा मिलता रहता है। पहली यात्रा से पहले हम हर यूनिट मॉडल की आपके साथ जाँच करते हैं, और हर यात्रा बताती है कि वह कौन-सा स्रोत इस्तेमाल करती है, चुपचाप मिलावट कभी नहीं।' },
    ],
  },
  compliance: {
    eyebrow: 'नियमों का पालन, दर्ज रिकॉर्ड के साथ',
    title: 'जब कोई पूछे कि उस यात्रा में क्या हुआ, तो आपके पास जवाब होगा।',
    body: 'स्कूल परिवहन के नियम सख्त होते जा रहे हैं: मोटर वाहन नियमों में AIS-140 ट्रैकिंग और पैनिक बटन, बोर्ड के परिवहन सुरक्षा दिशानिर्देश, और रिकॉर्ड के राज्य नियम। Traqbus यात्राओं, क्रू, गाड़ियों, लोकेशन और चढ़ने-उतरने के निशानों का समय के साथ रिकॉर्ड रखता है, ताकि आपका परिवहन विभाग अपना काम दिखा सके। राज्य की रिपोर्ट अपने आप बनाना हमारी योजना में है।',
  },
  status: {
    eyebrow: 'क्या बन चुका है',
    title: 'स्थिति का ईमानदार बोर्ड।',
    body: 'आज क्या काम करता है, अभी क्या बना रहे हैं, और आगे क्या आएगा। जैसे-जैसे चीज़ें तैयार होती हैं, हम इसे अपडेट करते हैं।',
    cols: [
      { tone: 'live', label: 'आज काम करता है', items: ['ताज़ा जानकारी के साथ लाइव ट्रैकिंग', 'माता-पिता के अलर्ट: बस चली, बस पास है, चढ़ा, उतरा', 'हर बच्चे के स्टॉप पर पहुँचने का अनुमान', 'वापस लेने की सुविधा और QR कार्ड के साथ चढ़ने के निशान', 'बिना नेटवर्क के भी चलने वाला क्रू ऐप', 'रूट, स्टॉप, गाड़ियाँ और ट्रैकर', 'स्प्रेडशीट से बच्चों की सूची इम्पोर्ट', 'GPS कंपनियों का डेटा, और AIS-140 यूनिट (अभी तक सिम्युलेटर पर जाँचे)', 'हर ऐप हिन्दी और अंग्रेज़ी में', 'स्कूल ऑफ़िस खुद माता-पिता और क्रू की पहुँच हटाता और लौटाता है, 24 घंटे तक वापस लेने की सुविधा के साथ'] },
      { tone: 'warn', label: 'अभी बन रहा है', items: ['पायलट कंपनियों के असली यूनिट पर AIS-140 की जाँच', 'निजता सूचना के साथ SMS से माता-पिता को निमंत्रण', 'पैनिक बटन के अलर्ट स्कूल ऑफ़िस और क्रू को', 'समय के साथ स्टॉप से दूरी के हिसाब से भी अलर्ट'] },
      { tone: 'idle', label: 'आगे', items: ['रद्द किए जा सकने वाले QR कार्ड कोड', 'हर स्कूल की अपनी डिफ़ॉल्ट भाषा', 'यात्रा की घटनाओं की समय-रेखा', 'राज्य परिवहन रिपोर्ट', 'और भारतीय भाषाएँ'] },
    ],
  },
  open: {
    eyebrow: 'हम कैसे बनाते हैं',
    title: 'खुले में बना, दो बार जाँचा।',
    body: 'बदलाव जारी होने से पहले स्वतंत्र समीक्षकों से गुज़रते हैं, जिनमें एक का काम सिर्फ़ यह पूछना है कि क्या हम सही समस्या हल कर रहे हैं। बड़े फ़ैसले उनके कारणों के साथ लिखे जाते हैं और हमारे इंजीनियरिंग प्रमुख उन्हें मंज़ूरी देते हैं।',
    practices: [
      { k: 'समीक्षा', v: 'हर बदलाव को उसके क्षेत्र के नए समीक्षक पढ़ते हैं: मोबाइल, बैकएंड, सुरक्षा या डिज़ाइन, और साथ में बुनियादी सवालों की जाँच।' },
      { k: 'टेस्ट', v: 'हर पुल रिक्वेस्ट पर यूनिट टेस्ट, डेटाबेस टेस्ट और हर ऐप का बिल्ड चलता है।' },
      { k: 'लिखित', v: 'पैनिक अलर्ट किसे मिले, या चढ़ने का अलर्ट कितनी देर रुके, जैसे फ़ैसले उनके कारणों के साथ दर्ज होते हैं।' },
    ],
    timelineTitle: 'हाल में जारी',
    timeline: [
      { date: '29 नवंबर', text: 'ताज़ा जानकारी सर्वर पर मापी जाती है, ताकि फ़ोन की धीमी घड़ी "लाइव" का दिखावा न कर सके' },
      { date: '2 दिसंबर', text: 'यात्रा API तय हुआ और सर्वर डिप्लॉय के लिए तैयार हुआ' },
      { date: '6 से 7 दिसंबर', text: 'स्कूल ऑफ़िस, माता-पिता और क्रू के वेब ऐप' },
      { date: '8 दिसंबर', text: 'क्रू और माता-पिता के मोबाइल ऐप, पुश अलर्ट और AIS-140 गेटवे' },
      { date: '9 दिसंबर', text: 'रूट और पहुँचने का अनुमान, बस पास आने के अलर्ट, चढ़ने के निशान, QR कार्ड, गाड़ियाँ और ट्रैकर' },
      { date: '12 दिसंबर', text: 'बच्चों की सूची इम्पोर्ट, और हर ऐप में हिन्दी और अंग्रेज़ी, अलर्ट माता-पिता की भाषा में' },
    ],
  },
  faq: {
    eyebrow: 'सवाल',
    title: 'सीधे जवाब।',
    items: [
      { q: 'क्या हमें GPS हार्डवेयर लगाना होगा?', a: 'नहीं। अटेंडेंट या ड्राइवर का फ़ोन काफ़ी है। अगर आपकी बसों में पहले से AIS-140 ट्रैकर है, तो Traqbus उसका डेटा इस्तेमाल कर सकता है, ताकि आपको दूसरे डिवाइस का खर्च न उठाना पड़े।' },
      { q: 'क्या Traqbus से हमारी बसें AIS-140 के नियमों के अनुरूप हो जाएँगी?', a: 'नहीं। जहाँ आपका राज्य प्रमाणित ट्रैकर और पैनिक बटन माँगता है, वहाँ वह अब भी ज़रूरी है। Traqbus उस डिवाइस का डेटा पढ़ता है और ऐसे रिकॉर्ड रखता है जिनसे आप हर यात्रा का हाल दिखा सकें।' },
      { q: 'मोबाइल नेटवर्क न हो तो क्या होता है?', a: 'क्रू का फ़ोन हर लोकेशन और चढ़ने-उतरने का हर निशान सँभालकर रखता है, और सिग्नल लौटने पर भेज देता है। तब तक माता-पिता "सिग्नल में देरी" देखते हैं, पुरानी जगह कभी लाइव बनकर नहीं दिखती।' },
      { q: 'मेरे बच्चे की बस कौन देख सकता है?', a: 'सिर्फ़ वे अभिभावक जिन्हें स्कूल ने आपके बच्चे से जोड़ा है, और सिर्फ़ बच्चे की यात्रा के दौरान। यात्रा शुरू होने से पहले और खत्म होने के बाद कोई लोकेशन नहीं दिखती।' },
      { q: 'माता-पिता के फ़ोन नंबरों का आप क्या करते हैं?', a: 'स्कूल हमें माता-पिता के नंबर सिर्फ़ ऐप में बुलाने के लिए देता है, और हम उनका और कोई इस्तेमाल नहीं करते। निमंत्रण भेजने से पहले निजता की सूचना और अपना नंबर हटवाने का तरीका तैयार होगा।' },
      { q: 'पैनिक बटन दबाने पर क्या होता है?', a: 'यह हम अभी बना रहे हैं। अलर्ट स्कूल ऑफ़िस और उस बस के क्रू को जाएगा, माता-पिता को नहीं, और आगे बढ़ाना है या नहीं, यह क्रू तय करेगा। Traqbus 112 की जगह नहीं लेता: आपात स्थिति में 112 पर कॉल करें।' },
      { q: 'फ़ोन खो जाए या कोई स्टाफ़ सदस्य चला जाए तो?', a: 'माता-पिता या क्रू सदस्य की पहुँच स्कूल ऑफ़िस खुद हटाता है और 24 घंटे के भीतर इसे वापस ले सकता है; उनका लॉगिन तुरंत बंद हो जाता है। ऑफ़िस स्टाफ़ के लिए हमें बताएँ, हम उनकी पहुँच हटा देंगे।' },
    ],
  },
  demo: {
    title: 'इसे किसी असली रूट पर देखें।',
    body: 'हम कुछ पायलट स्कूलों को जोड़ रहे हैं। हम आपके रूट सेट करेंगे, बच्चों की सूची इम्पोर्ट करेंगे, क्रू को सिखाएँगे और एक टर्म तक आपके साथ चलाएँगे।',
    soon: 'डेमो के अनुरोध जल्द शुरू होंगे।',
  },
  footer: { made: 'भारत में, भारतीय स्कूलों के लिए बना।' },
  phone: { appLabel: 'स्कूल की एक सुबह के दौरान माता-पिता के ऐप का उदाहरण', notice: 'Traqbus', now: 'अभी' },
  notFound: { title: 'यह पेज मौजूद नहीं है।', home: 'Traqbus के होम पेज पर जाएँ' },
};

export const CONTENT: Record<Lang, Content> = { en, hi };
