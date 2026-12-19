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
  nav: { skip: 'Skip to content', product: 'Product', story: 'A school morning', safety: 'Safety', hardware: 'Hardware', status: 'What is built', open: 'How we build', faq: 'FAQ', parents: 'For parents', demo: 'Book a demo', demoSoon: 'Demo requests open soon', other: 'हिन्दी', otherHref: '/hi/', home: 'Traqbus home', main: 'Main' },
  hero: {
    h1: 'Every school bus, live',
    lede: 'Parents see where the bus is, when it will reach their stop, and when their child got on and off. When we do not know something, we say so.',
    secondary: 'See the whole morning',
    example: 'Example bus, made-up data',
    pause: 'Pause',
    play: 'Play again',
    pick: 'Pick a time',
    stops: ['Depot', 'Park Gate', 'Flyover', 'School'],
    // The morning as sentences. Times agree with story.steps: lost at 7:38, off the bus at 7:52.
    moments: [
      { time: '7:25', tone: 'live', say: 'Bus 7 is 6 minutes from Park Gate', label: 'Live', age: 'updated 4 seconds ago' },
      { time: '7:42', tone: 'warn', say: 'We lost Bus 7 four minutes ago', label: 'Signal delayed', age: 'last update at 7:38' },
      { time: '7:46', tone: 'live', say: 'Bus 7 is back on the map', label: 'Live', age: 'updated 3 seconds ago' },
      { time: '7:52', tone: 'idle', say: 'Everyone is at school', label: 'Trip completed', age: 'location sharing has ended' },
    ],
  },
  screens: {
    title: 'When the bus goes quiet, both screens say so',
    body: 'These are our own office and parent apps after a test bus stopped sending its location in the middle of a trip. The office sees which bus stopped reporting. The parent sees that the estimate may be old. One gap today: if the crew\'s phone tracks a bus that also has a fitted tracker, the office gets no warning when the phone goes quiet.',
    office: 'School office app',
    officeAlt: 'School office app. The headline says the Park Gate bus location is not updating, above the list of today\'s trips.',
    parent: 'Parent app, web version',
    parentAlt: 'Parent app showing Signal delayed, the last estimate for the stop, and a note that it may be out of date.',
    note: 'Test data. No real school, crew or child is shown.',
  },
  apps: {
    title: 'What each person does with it',
    items: [
      { tag: 'Parents', title: 'Follow the bus', points: ['Live map during your child\'s trip', 'Alert when the bus starts, and before it reaches your stop', 'Boarded and dropped-off notes from the crew', 'An honest "Signal delayed" instead of a frozen bus', 'English or Hindi, your choice'] },
      { tag: 'Crew', title: 'Start, mark, end', points: ['Tracking keeps running with the screen off', 'Mark each child on or off with a tap or a QR card', 'Works in dead zones: saved on the phone, sent when the signal returns', 'A check for children still marked on board before ending', 'Large buttons, clear colours, Hindi or English'] },
      { tag: 'School office', title: 'Plan the day, watch the buses', points: ['Publish trips, assign crew and vehicles', 'Add routes and stops for arrival estimates', 'Import the student roster from a CSV file, with a preview first', 'Print QR boarding cards', 'Add vehicles and fitted trackers'] },
    ],
  },
  story: {
    title: 'One morning on the Park Gate route',
    phoneSays: 'The parent\'s phone says',
    noPush: '"Signal delayed" in the app. After 5 minutes, an alert: "Bus location not updating"',
    steps: [
      { time: '7:12', who: 'Crew', title: 'The trip starts', body: 'The attendant taps Start trip. From now on the phone shares the bus location, even with the screen off.', push: 'Bus has started', status: 'Live', tone: 'live', line: 'Tap to follow the bus live.' },
      { time: '7:21', who: 'Parents', title: 'Ten minutes away', body: 'The bus is about ten minutes from Park Gate. Parents who chose a ten minute warning get an alert. Others get theirs at the time they picked.', push: 'Bus is about 10 min from Park Gate', status: 'Live', tone: 'live', line: 'About 10 min to Park Gate' },
      { time: '7:31', who: 'Crew', title: 'On the bus', body: 'The child shows a QR card or the attendant taps the name. The alert to the parent waits a minute, so a wrong tap can be undone first.', push: 'Your child boarded the bus', status: 'Live', tone: 'live', line: 'On the bus. Boarded at 7:31.' },
      { time: '7:38', who: 'Everyone', title: 'A dead zone', body: 'The signal drops near the flyover. Parents see "Signal delayed" with the time of the last update. The phone saves its positions and sends them when the signal returns. The map may replay a few older ones while it catches up.', push: '', status: 'Signal delayed', tone: 'warn', line: 'Updated 41 seconds ago' },
      { time: '7:52', who: 'Crew', title: 'At school', body: 'Children are marked off at the gate. Before ending the trip, the app lists anyone still marked on board, so the crew can check the seats.', push: 'Your child got off the bus', status: 'Trip completed', tone: 'idle', line: 'Got off the bus at 7:52.' },
    ],
  },
  fresh: {
    title: 'Four states, and the age of every update',
    body: 'Most tracking apps keep showing the last point they received, so a bus stuck in a dead zone looks like a bus waiting at a signal. Traqbus shows every update with its age, and when updates stop, the status changes. Parents can see how much to trust the map.',
    ticks: ['Live, Signal delayed, Waiting or Completed, and a cancelled trip says so', 'Age on every update, counted on the server', 'No location before or after the trip'],
    demo: [
      { label: 'Live', tone: 'live', age: 'Updated 4s ago', note: 'About 6 min to Park Gate' },
      { label: 'Signal delayed', tone: 'warn', age: 'Updated 41s ago', note: 'The bus may be in a low-signal area' },
      { label: 'Trip completed', tone: 'idle', age: 'Dropped at school 7:52', note: 'No location is shown after the trip' },
      { label: 'Waiting', tone: 'wait', age: 'Trip not started', note: 'No location is shown before the trip' },
    ],
  },
  safety: {
    title: 'Wrong child, wrong bus, lost phone',
    items: [
      { title: 'Undo before it matters', body: 'Boarding alerts wait 60 seconds. If the crew tapped the wrong child, the undo cancels the alert. A parent who has the app open sees the mark, and the undo, within seconds.' },
      { title: 'A check before the trip ends', body: 'When the crew ends a trip, the app first shows who is still marked on the bus. A swapped card at drop-off can show up here.' },
      { title: 'Cards that only work on their bus', body: 'A QR card marks a child only on a trip that child is on. The attendant sees the child\'s name and class when a scan is accepted.' },
      { title: 'Alerts without personal details', body: 'Notifications never contain a child\'s name or a map position, only lines like "Bus is about 10 min from Park Gate". The app shows the rest only after sign-in.' },
      { title: 'Only the right parents', body: 'A parent sees only the children the school linked to them, and only during that child\'s trip.' },
      { title: 'Personal sign-in for everyone', body: 'Every parent and staff member signs in with their own account. When a parent or crew member leaves or a phone is lost, the school office removes their access and it stops working at once. Office staff access is removed by us on the school\'s request.' },
    ],
  },
  parents: {
    title: 'Parents join with the school\'s invite',
    body: 'When your school invites you, you get the Traqbus app for Android or iPhone and sign in with the phone number the school invited. You follow your own child\'s bus during the trip and nobody else\'s. The app is not in the app stores yet; it comes with the pilot.',
  },
  languages: {
    title: 'Alerts arrive in the language you picked',
    body: 'Parents choose English or Hindi the first time they open the app, and their alerts follow that choice. Crew and school office staff choose their own. More Indian languages are planned.',
    sampleEn: 'Bus is about 8 min from Park Gate',
    sampleHi: 'बस Park Gate से करीब 8 मिनट दूर है',
  },
  hardware: {
    title: 'Use the phone, or the tracker already on the bus',
    items: [
      { tag: 'Phone', title: 'Start without hardware', body: 'Install the crew app on the attendant\'s Android phone. Background tracking and an offline queue are built in.' },
      { tag: 'AIS-140 and GPS vendors', title: 'Bring your own device', body: 'Point your AIS-140 unit\'s second server at Traqbus, or push from your GPS vendor over HTTPS. Your state backend keeps receiving its data as before. We check each unit model with you before its first trip, and each trip says which source it uses, never a silent mix.' },
    ],
  },
  compliance: {
    title: 'When someone asks what happened on that trip, you have the answer',
    body: 'Transport rules for schools keep tightening: AIS-140 tracking and panic buttons under the motor vehicle rules, board guidelines on transport safety, and state rules on records. Traqbus keeps a time-stamped record of trips, crew, vehicles, locations and boarding marks, so your transport office can show its work. Locations are kept for 90 days. Automated state reports are on our roadmap.',
  },
  status: {
    title: 'What works today, and what does not yet',
    body: 'What is built today, what we are building now, and what comes next. Traqbus is tested but not running at a school yet; the first pilots will be the first real use.',
    cols: [
      { tone: 'live', label: 'Built today', items: ['Live tracking with honest freshness', 'Parent alerts: trip started, bus near, boarded, dropped off', 'Arrival estimate for each child\'s stop', 'Boarding marks with undo and QR cards', 'Crew app that works offline', 'Routes, stops, vehicles and trackers', 'Roster import from a CSV file', 'Parent and crew invite codes, which the school sends itself', 'GPS vendor feeds, and AIS-140 units (tested on a simulator so far)', 'Every app in English and Hindi', 'The school office removes and restores parent and crew access, with a 24 hour undo'] },
      { tone: 'warn', label: 'Building now', items: ['AIS-140 checks on real units with pilot vendors', 'Panic button alerts to the school office, then the crew: built, not yet tried on real units and phones'] },
      { tone: 'idle', label: 'Next', items: ['Alert by distance from the stop, as well as by time', 'Revocable QR card codes', 'A default language per school', 'Trip incident timeline', 'State transport reports', 'More Indian languages'] },
    ],
  },
  open: {
    title: 'Written down, checked twice',
    body: 'Changes go through independent AI reviewers before they ship, including one whose only job is to ask whether we are solving the right problem. Big decisions are written down with their reasons and approved by our Head of Engineering.',
    practices: [
      { k: 'Reviewed', v: 'Each change is read by fresh reviewers for its area: mobile, backend, security or design, plus a first-principles check.' },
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
    title: 'Before you ask us',
    items: [
      { q: 'Do we need to install GPS hardware?', a: 'No. An Android phone carried by the attendant or the driver is enough. If your buses already have an AIS-140 tracker, Traqbus can use its data instead, so you do not pay for a second device.' },
      { q: 'Does Traqbus make our buses AIS-140 compliant?', a: 'No. Where your state requires a certified tracker and panic button, you still need one. Traqbus reads that device\'s data and keeps the records that help you show what happened on each trip.' },
      { q: 'What happens with no mobile signal?', a: 'The crew phone saves positions and boarding marks, and sends them when the signal returns and the trip is open. Meanwhile parents see "Signal delayed". While the phone catches up, the map may replay a few older positions. If the office ends the trip first, positions not yet sent are lost.' },
      { q: 'Who can see my child\'s bus?', a: 'Only the guardians the school links to your child, and only during your child\'s trip. Before a trip starts and after it ends, no location is shown.' },
      { q: 'What do you do with parents\' phone numbers?', a: 'The school gives us parents\' numbers to invite them, to check it is really them at sign-in, and so the office can find them. We use them for nothing else. A privacy notice and a way to have your number deleted will be in place before invitations go out.' },
      { q: 'What happens when the panic button is pressed?', a: 'The alert shows in the school office app first, so someone must have it open. Once the office acknowledges it, that bus\'s crew is alerted too. Parents are not, and the crew decides whether to escalate. This is built but not yet tried on real panic units and phones. Traqbus does not replace 112: in an emergency, call 112.' },
      { q: 'What if a phone is lost or a staff member leaves?', a: 'For a parent or crew member, the school office removes their access itself and can undo it within 24 hours; their access to your school stops at once. For office staff, tell us and we remove their access.' },
    ],
  },
  demo: {
    title: 'See it on one of your routes',
    body: 'We are looking for a small number of schools for our first pilots. We will set up your routes, import your roster, train your crew and run it with you for a term.',
    soon: 'Demo requests open shortly.',
  },
  footer: { made: 'Made in India for Indian schools.' },
  notFound: { title: 'This page does not exist', home: 'Go to the Traqbus home page' },
};

export type Content = typeof en;

const hi: Content = {
  meta: {
    title: 'Traqbus: स्कूल बस की लाइव ट्रैकिंग, जिस पर माता-पिता भरोसा कर सकें',
    description: 'भारतीय स्कूलों के लिए स्कूल बस की लाइव ट्रैकिंग, हिन्दी और अंग्रेज़ी में। बस में चढ़ने और उतरने की जानकारी, बस पास आने का अलर्ट, फ़ोन या आपका AIS-140 ट्रैकर।',
  },
  nav: { skip: 'मुख्य सामग्री पर जाएँ', product: 'प्रोडक्ट', story: 'स्कूल की एक सुबह', safety: 'सुरक्षा', hardware: 'हार्डवेयर', status: 'क्या बन चुका है', open: 'हम कैसे बनाते हैं', faq: 'सवाल', parents: 'माता-पिता के लिए', demo: 'डेमो बुक करें', demoSoon: 'डेमो के अनुरोध जल्द खुलेंगे', other: 'English', otherHref: '/', home: 'Traqbus होम', main: 'मुख्य मेन्यू' },
  hero: {
    h1: 'हर स्कूल बस, लाइव',
    lede: 'माता-पिता देखते हैं कि बस कहाँ है, उनके स्टॉप पर कब पहुँचेगी, और बच्चा कब चढ़ा और कब उतरा। जब हमें कोई बात पता नहीं होती, तो हम साफ़ बताते हैं।',
    secondary: 'पूरी सुबह देखें',
    example: 'उदाहरण बस, काल्पनिक डेटा',
    pause: 'रोकें',
    play: 'फिर चलाएँ',
    pick: 'समय चुनें',
    stops: ['डिपो', 'पार्क गेट', 'फ़्लाईओवर', 'स्कूल'],
    moments: [
      { time: '7:25', tone: 'live', say: 'बस 7 पार्क गेट से 6 मिनट दूर है', label: 'लाइव', age: '4 सेकंड पहले अपडेट हुआ' },
      { time: '7:42', tone: 'warn', say: 'बस 7 से संपर्क टूटे चार मिनट हो गए', label: 'सिग्नल में देरी', age: 'आखिरी अपडेट 7:38 पर' },
      { time: '7:46', tone: 'live', say: 'बस 7 फिर नक्शे पर दिख रही है', label: 'लाइव', age: '3 सेकंड पहले अपडेट हुआ' },
      { time: '7:52', tone: 'idle', say: 'सब बच्चे स्कूल पहुँच गए', label: 'यात्रा पूरी हुई', age: 'लोकेशन भेजना बंद हो गया है' },
    ],
  },
  screens: {
    title: 'बस की खबर रुके, तो दोनों स्क्रीन बता देती हैं',
    body: 'ये हमारे अपने ऑफ़िस और माता-पिता के ऐप हैं, यात्रा के बीच एक टेस्ट बस की लोकेशन आनी बंद होने के बाद। ऑफ़िस को दिखता है कि किस बस से जानकारी आना रुक गई। माता-पिता को दिखता है कि अनुमान पुराना हो सकता है। अभी एक कमी है: अगर लोकेशन क्रू के फ़ोन से आ रही हो और बस में ट्रैकर भी लगा हो, तो फ़ोन बंद होने पर ऑफ़िस को चेतावनी नहीं मिलती।',
    office: 'स्कूल ऑफ़िस ऐप',
    officeAlt: 'स्कूल ऑफ़िस ऐप। सबसे ऊपर लिखा है कि Park Gate की बस की लोकेशन अपडेट नहीं हो रही, नीचे आज की ट्रिप की सूची है।',
    parent: 'माता-पिता का ऐप, वेब पर',
    parentAlt: 'माता-पिता के ऐप में सिग्नल में देरी, स्टॉप का आखिरी अनुमान, और यह सूचना कि वह पुराना हो सकता है।',
    note: 'टेस्ट डेटा। इसमें कोई असली स्कूल, क्रू या बच्चा नहीं है।',
  },
  apps: {
    title: 'कौन इससे क्या करता है',
    items: [
      { tag: 'माता-पिता', title: 'बस पर नज़र रखें', points: ['बच्चे की यात्रा के दौरान लाइव नक्शा', 'बस चलने पर और स्टॉप पहुँचने से पहले अलर्ट', 'क्रू की ओर से चढ़ने और उतरने की जानकारी', 'रुकी हुई बस की जगह साफ़ "सिग्नल में देरी"', 'हिन्दी या अंग्रेज़ी, आपकी पसंद'] },
      { tag: 'क्रू', title: 'शुरू करें, निशान लगाएँ, खत्म करें', points: ['स्क्रीन बंद होने पर भी ट्रैकिंग चलती रहती है', 'हर बच्चे का चढ़ना और उतरना एक टैप या QR कार्ड से', 'नेटवर्क न होने पर फ़ोन में सँभला रहता है, सिग्नल लौटने पर जाता है', 'यात्रा खत्म करने से पहले बस में दर्ज बच्चों की जाँच', 'बड़े बटन, साफ़ रंग, हिन्दी या अंग्रेज़ी'] },
      { tag: 'स्कूल ऑफ़िस', title: 'दिन तय करें, बसें देखें', points: ['यात्राएँ तय करें, क्रू और गाड़ियाँ लगाएँ', 'पहुँचने के अनुमान के लिए रूट और स्टॉप बनाएँ', 'CSV फ़ाइल से बच्चों की सूची इम्पोर्ट करें, पहले झलक देखकर', 'QR बोर्डिंग कार्ड प्रिंट करें', 'गाड़ियाँ और लगे हुए ट्रैकर जोड़ें'] },
    ],
  },
  story: {
    title: 'पार्क गेट रूट की एक सुबह',
    phoneSays: 'माता-पिता के फ़ोन पर',
    noPush: 'ऐप में "सिग्नल में देरी"। 5 मिनट बाद अलर्ट: "बस की लोकेशन अपडेट नहीं हो रही"',
    steps: [
      { time: '7:12', who: 'क्रू', title: 'यात्रा शुरू', body: 'अटेंडेंट "यात्रा शुरू करें" दबाते हैं। अब से फ़ोन बस की लोकेशन भेजता है, स्क्रीन बंद होने पर भी।', push: 'बस चल पड़ी है', status: 'लाइव', tone: 'live', line: 'बस को लाइव देखने के लिए टैप करें।' },
      { time: '7:21', who: 'माता-पिता', title: 'दस मिनट दूर', body: 'बस पार्क गेट से करीब दस मिनट दूर है। जिन माता-पिता ने दस मिनट चुना है, उन्हें अलर्ट मिलता है। बाकी को उनके चुने समय पर।', push: 'बस पार्क गेट से करीब 10 मिनट दूर है', status: 'लाइव', tone: 'live', line: 'पार्क गेट तक करीब 10 मिनट' },
      { time: '7:31', who: 'क्रू', title: 'बस में सवार', body: 'बच्चा QR कार्ड दिखाता है या अटेंडेंट नाम पर टैप करते हैं। माता-पिता का अलर्ट एक मिनट रुकता है, ताकि गलत टैप पहले वापस लिया जा सके।', push: 'आपका बच्चा बस में सवार हुआ', status: 'लाइव', tone: 'live', line: 'बस में सवार हैं। सवार होने का समय: 7:31।' },
      { time: '7:38', who: 'सभी', title: 'नेटवर्क नहीं', body: 'फ़्लाईओवर के पास सिग्नल चला जाता है। माता-पिता आखिरी अपडेट के समय के साथ "सिग्नल में देरी" देखते हैं। फ़ोन लोकेशन सँभालकर रखता है और सिग्नल लौटने पर भेज देता है। तब नक्शे पर कुछ पुरानी जगहें थोड़ी देर दिख सकती हैं।', push: '', status: 'सिग्नल में देरी', tone: 'warn', line: '41 सेकंड पहले अपडेट हुआ' },
      { time: '7:52', who: 'क्रू', title: 'स्कूल पहुँचे', body: 'गेट पर बच्चों के उतरने का निशान लगता है। यात्रा खत्म करने से पहले ऐप बताता है कि कौन अभी भी बस में दर्ज है, ताकि क्रू सीटें जाँच सके।', push: 'आपका बच्चा बस से उतरा', status: 'यात्रा पूरी हुई', tone: 'idle', line: 'बस से उतरने का समय: 7:52।' },
    ],
  },
  fresh: {
    title: 'चार स्थितियाँ, और हर अपडेट का समय',
    body: 'ज़्यादातर ट्रैकिंग ऐप आखिरी मिली जगह दिखाते रहते हैं, इसलिए नेटवर्क न होने पर अटकी बस सिग्नल पर रुकी बस जैसी दिखती है। Traqbus हर अपडेट के साथ बताता है कि वह कितना पुराना है, और अपडेट रुकते ही स्थिति बदल जाती है। माता-पिता देख सकते हैं कि नक्शे पर कितना भरोसा करें।',
    ticks: ['लाइव, सिग्नल में देरी, इंतज़ार या पूरी हुई, और रद्द यात्रा साफ़ बताई जाती है', 'हर अपडेट की उम्र, सर्वर पर गिनी गई', 'यात्रा से पहले या बाद में कोई लोकेशन नहीं'],
    demo: [
      { label: 'लाइव', tone: 'live', age: '4 सेकंड पहले अपडेट हुआ', note: 'पार्क गेट तक करीब 6 मिनट' },
      { label: 'सिग्नल में देरी', tone: 'warn', age: '41 सेकंड पहले अपडेट हुआ', note: 'बस शायद कम नेटवर्क वाली जगह पर है' },
      { label: 'यात्रा पूरी हुई', tone: 'idle', age: '7:52 पर स्कूल पहुँचे', note: 'यात्रा के बाद कोई लोकेशन नहीं दिखती' },
      { label: 'इंतज़ार', tone: 'wait', age: 'यात्रा शुरू नहीं हुई', note: 'यात्रा से पहले कोई लोकेशन नहीं दिखती' },
    ],
  },
  safety: {
    title: 'गलत बच्चा, गलत बस, खोया फ़ोन',
    items: [
      { title: 'असर से पहले सुधार', body: 'बस में चढ़ने के अलर्ट 60 सेकंड रुकते हैं। अगर क्रू ने गलत बच्चे पर टैप किया, तो वापस लेने से अलर्ट रद्द हो जाता है। जिनका ऐप खुला है, उन्हें निशान और उसका हटना कुछ सेकंड में दिखता है।' },
      { title: 'यात्रा खत्म होने से पहले जाँच', body: 'जब क्रू यात्रा खत्म करता है, तो ऐप पहले दिखाता है कि कौन अभी भी बस में दर्ज है। उतरते समय बदला हुआ कार्ड यहाँ पकड़ में आ सकता है।' },
      { title: 'कार्ड सिर्फ़ अपनी बस पर चलते हैं', body: 'QR कार्ड से निशान सिर्फ़ उसी यात्रा में लगता है जिसमें वह बच्चा है। स्कैन सही होने पर अटेंडेंट बच्चे का नाम और कक्षा देखते हैं।' },
      { title: 'अलर्ट में निजी जानकारी नहीं', body: 'सूचनाओं में कभी बच्चे का नाम या नक्शे पर बस की जगह नहीं होती, सिर्फ़ "बस पार्क गेट से करीब 10 मिनट दूर है" जैसी बात होती है। बाकी जानकारी ऐप साइन इन के बाद ही दिखाता है।' },
      { title: 'सिर्फ़ सही माता-पिता', body: 'माता-पिता सिर्फ़ उन्हीं बच्चों को देखते हैं जिन्हें स्कूल ने उनसे जोड़ा है, और सिर्फ़ उस बच्चे की यात्रा के दौरान।' },
      { title: 'हर किसी का अपना साइन इन', body: 'हर माता-पिता और स्टाफ़ सदस्य अपने खाते से साइन इन करते हैं। जब कोई माता-पिता या क्रू सदस्य चला जाए या फ़ोन खो जाए, तो स्कूल ऑफ़िस उनकी पहुँच हटा देता है और वह तुरंत बंद हो जाती है। ऑफ़िस स्टाफ़ की पहुँच स्कूल के कहने पर हम हटाते हैं।' },
    ],
  },
  parents: {
    title: 'माता-पिता स्कूल के निमंत्रण से जुड़ते हैं',
    body: 'जब आपका स्कूल आपको निमंत्रण भेजता है, तो आपको Android या iPhone के लिए Traqbus ऐप मिलता है और आप उसी फ़ोन नंबर से साइन इन करते हैं जिस पर स्कूल ने निमंत्रण भेजा। यात्रा के दौरान आप सिर्फ़ अपने बच्चे की बस देखते हैं, किसी और की नहीं। ऐप अभी ऐप स्टोर पर नहीं है; यह पायलट के साथ मिलेगा।',
  },
  languages: {
    title: 'अलर्ट आपकी चुनी हुई भाषा में',
    body: 'माता-पिता पहली बार ऐप खोलने पर हिन्दी या अंग्रेज़ी चुनते हैं, और उनके अलर्ट उसी भाषा में आते हैं। क्रू और स्कूल ऑफ़िस का स्टाफ़ अपनी भाषा खुद चुनता है। और भारतीय भाषाएँ जोड़ने की योजना है।',
    sampleEn: 'Bus is about 8 min from Park Gate',
    sampleHi: 'बस पार्क गेट से करीब 8 मिनट दूर है',
  },
  hardware: {
    title: 'फ़ोन से चलाएँ, या बस में लगे ट्रैकर से',
    items: [
      { tag: 'फ़ोन', title: 'बिना हार्डवेयर शुरू करें', body: 'अटेंडेंट के Android फ़ोन पर क्रू ऐप डालें। बैकग्राउंड ट्रैकिंग और बिना नेटवर्क के सँभालकर रखना, दोनों पहले से हैं।' },
      { tag: 'AIS-140 और GPS कंपनियाँ', title: 'अपना डिवाइस लाएँ', body: 'अपने AIS-140 यूनिट का दूसरा सर्वर Traqbus पर सेट करें, या अपनी GPS कंपनी से HTTPS पर डेटा भेजें। आपके राज्य के सर्वर को पहले की तरह डेटा मिलता रहता है। पहली यात्रा से पहले हम हर यूनिट मॉडल की आपके साथ जाँच करते हैं, और हर यात्रा बताती है कि वह कौन-सा स्रोत इस्तेमाल करती है, चुपचाप मिलावट कभी नहीं।' },
    ],
  },
  compliance: {
    title: 'जब कोई पूछे कि उस यात्रा में क्या हुआ, तो आपके पास जवाब होगा',
    body: 'स्कूल परिवहन के नियम सख्त होते जा रहे हैं: मोटर वाहन नियमों में AIS-140 ट्रैकिंग और पैनिक बटन, बोर्ड के परिवहन सुरक्षा दिशानिर्देश, और रिकॉर्ड के राज्य नियम। Traqbus यात्राओं, क्रू, गाड़ियों, लोकेशन और चढ़ने-उतरने के निशानों का समय के साथ रिकॉर्ड रखता है, ताकि आपका परिवहन विभाग अपना काम दिखा सके। लोकेशन 90 दिन तक रखी जाती है। राज्य की रिपोर्ट अपने आप बनाना हमारी योजना में है।',
  },
  status: {
    title: 'आज क्या चलता है, और क्या अभी नहीं',
    body: 'आज क्या तैयार है, अभी क्या बना रहे हैं, और आगे क्या आएगा। Traqbus को जाँचा गया है, पर यह अभी किसी स्कूल में नहीं चल रहा; पहले पायलट ही इसका पहला असली इस्तेमाल होंगे।',
    cols: [
      { tone: 'live', label: 'आज तैयार है', items: ['ताज़ा जानकारी के साथ लाइव ट्रैकिंग', 'माता-पिता के अलर्ट: बस चली, बस पास है, चढ़ा, उतरा', 'हर बच्चे के स्टॉप पर पहुँचने का अनुमान', 'वापस लेने की सुविधा और QR कार्ड के साथ चढ़ने के निशान', 'बिना नेटवर्क के भी चलने वाला क्रू ऐप', 'रूट, स्टॉप, गाड़ियाँ और ट्रैकर', 'CSV फ़ाइल से बच्चों की सूची इम्पोर्ट', 'माता-पिता और क्रू के निमंत्रण कोड, जिन्हें स्कूल खुद भेजता है', 'GPS कंपनियों का डेटा, और AIS-140 यूनिट (अभी तक सिम्युलेटर पर जाँचे)', 'हर ऐप हिन्दी और अंग्रेज़ी में', 'स्कूल ऑफ़िस खुद माता-पिता और क्रू की पहुँच हटाता और लौटाता है, 24 घंटे तक वापस लेने की सुविधा के साथ'] },
      { tone: 'warn', label: 'अभी बन रहा है', items: ['पायलट कंपनियों के असली यूनिट पर AIS-140 की जाँच', 'पैनिक बटन के अलर्ट पहले स्कूल ऑफ़िस, फिर क्रू को: बन चुके हैं, असली यूनिट और फ़ोन पर जाँच बाकी है'] },
      { tone: 'idle', label: 'आगे', items: ['समय के साथ स्टॉप से दूरी के हिसाब से भी अलर्ट', 'रद्द किए जा सकने वाले QR कार्ड कोड', 'हर स्कूल की अपनी डिफ़ॉल्ट भाषा', 'यात्रा की घटनाओं की समय-रेखा', 'राज्य परिवहन रिपोर्ट', 'और भारतीय भाषाएँ'] },
    ],
  },
  open: {
    title: 'लिखकर तय, दो बार जाँचा',
    body: 'बदलाव जारी होने से पहले स्वतंत्र AI समीक्षकों से गुज़रते हैं, जिनमें एक का काम सिर्फ़ यह पूछना है कि क्या हम सही समस्या हल कर रहे हैं। बड़े फ़ैसले उनके कारणों के साथ लिखे जाते हैं और हमारे इंजीनियरिंग प्रमुख उन्हें मंज़ूरी देते हैं।',
    practices: [
      { k: 'समीक्षा', v: 'हर बदलाव को उसके क्षेत्र के नए समीक्षक पढ़ते हैं: मोबाइल, बैकएंड, सुरक्षा या डिज़ाइन, और साथ में बुनियादी सवालों की जाँच।' },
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
    title: 'पूछने से पहले',
    items: [
      { q: 'क्या हमें GPS हार्डवेयर लगाना होगा?', a: 'नहीं। अटेंडेंट या ड्राइवर का Android फ़ोन काफ़ी है। अगर आपकी बसों में पहले से AIS-140 ट्रैकर है, तो Traqbus उसका डेटा इस्तेमाल कर सकता है, ताकि आपको दूसरे डिवाइस का खर्च न उठाना पड़े।' },
      { q: 'क्या Traqbus से हमारी बसें AIS-140 के नियमों के अनुरूप हो जाएँगी?', a: 'नहीं। जहाँ आपका राज्य प्रमाणित ट्रैकर और पैनिक बटन माँगता है, वहाँ वह अब भी ज़रूरी है। Traqbus उस डिवाइस का डेटा पढ़ता है और ऐसे रिकॉर्ड रखता है जिनसे आप हर यात्रा का हाल दिखा सकें।' },
      { q: 'मोबाइल नेटवर्क न हो तो क्या होता है?', a: 'क्रू का फ़ोन लोकेशन और चढ़ने-उतरने के निशान सँभालकर रखता है, और सिग्नल लौटने पर, यात्रा खुली हो तो, भेज देता है। तब तक माता-पिता "सिग्नल में देरी" देखते हैं। बाद में नक्शे पर कुछ पुरानी जगहें थोड़ी देर दिख सकती हैं। अगर ऑफ़िस पहले ही यात्रा खत्म कर दे, तो जो लोकेशन नहीं भेजी गई, वह खो जाती है।' },
      { q: 'मेरे बच्चे की बस कौन देख सकता है?', a: 'सिर्फ़ वे अभिभावक जिन्हें स्कूल ने आपके बच्चे से जोड़ा है, और सिर्फ़ बच्चे की यात्रा के दौरान। यात्रा शुरू होने से पहले और खत्म होने के बाद कोई लोकेशन नहीं दिखती।' },
      { q: 'माता-पिता के फ़ोन नंबरों का आप क्या करते हैं?', a: 'स्कूल हमें माता-पिता के नंबर इसलिए देता है कि उन्हें ऐप में बुलाया जा सके, साइन इन पर उनकी पहचान जाँची जा सके और ऑफ़िस उन्हें ढूँढ सके। हम उनका और कोई इस्तेमाल नहीं करते। निमंत्रण भेजने से पहले निजता की सूचना और अपना नंबर हटवाने का तरीका तैयार होगा।' },
      { q: 'पैनिक बटन दबाने पर क्या होता है?', a: 'अलर्ट पहले स्कूल ऑफ़िस के ऐप में दिखता है, इसलिए वह ऐप खुला होना चाहिए। ऑफ़िस के स्वीकार करने पर उस बस के क्रू को भी अलर्ट मिलता है। माता-पिता को नहीं मिलता, और आगे बढ़ाना है या नहीं, यह क्रू तय करता है। यह बन चुका है, पर असली पैनिक यूनिट और फ़ोन पर इसकी जाँच अभी बाकी है। Traqbus 112 की जगह नहीं लेता: आपात स्थिति में 112 पर कॉल करें।' },
      { q: 'फ़ोन खो जाए या कोई स्टाफ़ सदस्य चला जाए तो?', a: 'माता-पिता या क्रू सदस्य की पहुँच स्कूल ऑफ़िस खुद हटाता है और 24 घंटे के भीतर इसे वापस ले सकता है; आपके स्कूल तक उनकी पहुँच तुरंत बंद हो जाती है। ऑफ़िस स्टाफ़ के लिए हमें बताएँ, हम उनकी पहुँच हटा देंगे।' },
    ],
  },
  demo: {
    title: 'इसे अपने किसी रूट पर देखें',
    body: 'हम अपने पहले पायलट के लिए कुछ स्कूल ढूँढ रहे हैं। हम आपके रूट सेट करेंगे, बच्चों की सूची इम्पोर्ट करेंगे, क्रू को सिखाएँगे और एक टर्म तक आपके साथ चलाएँगे।',
    soon: 'डेमो के अनुरोध जल्द शुरू होंगे।',
  },
  footer: { made: 'भारत में, भारतीय स्कूलों के लिए बना।' },
  notFound: { title: 'यह पेज मौजूद नहीं है', home: 'Traqbus के होम पेज पर जाएँ' },
};

export const CONTENT: Record<Lang, Content> = { en, hi };
