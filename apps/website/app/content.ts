// Every word on the public site, in English and Hindi. One shape, two languages: the Hindi object
// must match the English one field for field (checked by TypeScript and by test/site.test.mjs).
// Hindi: DRAFT pending native review. Claims here must be true of the product today; anything not
// proved yet is listed under status. Plain copy: no emoji, no dashes.

export type Lang = 'en' | 'hi';

const en = {
  meta: {
    title: 'Traqbus: live school bus tracking parents can trust',
    description: 'Live school bus tracking for Indian schools, in English and Hindi. Boarding marks and bus-near alerts, from the attendant\'s phone or a 2G GPS tracker.',
  },
  nav: { skip: 'Skip to content', story: 'A school morning', schools: 'For schools', status: 'What works today', faq: 'FAQ', demo: 'Book a demo', demoSoon: 'Demo requests open soon', other: 'हिन्दी', otherHref: '/hi/', home: 'Traqbus home', main: 'Main' },
  hero: {
    h1: 'Every school bus, live',
    lede: 'Parents see where the bus is, when it will reach their stop, and when their child got on and off. When we do not know something, we say so.',
    example: 'Example bus, made-up data',
    pause: 'Pause',
    play: 'Play again',
    pick: 'Pick a time',
    stops: ['Depot', 'Park Gate', 'Flyover', 'School'],
    moments: [
      { time: '7:12', tone: 'live', say: 'Bus 7 has left the depot', label: 'Live', age: 'updated 2 seconds ago' },
      { time: '7:25', tone: 'live', say: 'Bus 7 is 6 minutes from Park Gate', label: 'Live', age: 'updated 4 seconds ago' },
      { time: '7:31', tone: 'live', say: 'Your child is on Bus 7', label: 'Boarded', age: 'at Park Gate, 7:31' },
      { time: '7:52', tone: 'idle', say: 'Everyone is at school', label: 'Trip completed', age: 'location sharing has ended' },
    ],
  },
  // Each fact about the product is said once, at the moment of the morning where it matters.
  story: {
    title: 'One morning on the Park Gate route',
    phoneSays: 'The parent\'s phone says',
    start: { time: '7:12', title: 'One tap at the depot', body: 'The attendant taps Start trip and puts the phone away. It keeps sharing the bus location with the screen off. Before the trip, parents see no location at all.', push: 'Bus has started', alt: 'Model of a yellow school bus at the depot. The attendant stands at the open door with a phone, and a dog sleeps by the back wheel.' },
    ready: { time: '7:21', title: 'Time to find the other shoe', body: 'Parents choose how early they want the warning, and whether it comes in English or Hindi. This family chose ten minutes.', push: 'Bus is about 10 min from Park Gate', alt: 'Model of a small block of flats. A mother looks at her phone while her daughter sits on the step with her school bag.' },
    board: { time: '7:31', title: 'A card that only works on this bus', body: 'The child shows a QR card, or the attendant taps the name. A child who is not on this trip is refused. The alert waits 60 seconds, so a wrong tap can be undone before it goes out.', push: 'Your child boarded the bus', alt: 'Model of three children queueing at the bus door. The first holds out a card to the attendant.' },
    end: { time: '7:52', title: 'Who is still on the bus?', body: 'Children are marked off at the gate. When the crew goes to end the trip, the app first lists everyone still marked on board, so someone can walk back and check the seats.', push: 'Your child got off the bus', alt: 'Model of the bus with its roof lifted off. One child is still asleep in a back seat while the attendant checks her phone at the door.' },
  },
  screens: {
    title: 'What the office and a parent see',
    body: 'The office sees every bus at once. A parent sees only their child\'s bus, and only during the trip.',
    office: 'School office',
    officeAlt: 'School office app with today\'s trips, each with its crew, bus and status, above a map of the buses on the road.',
    parent: 'Parent',
    parentAlt: 'Parent app showing Live, the bus number, the child\'s stop and when it last updated.',
    note: 'Test data. No real school, crew or child is shown.',
  },
  facts: [
    { n: '60 s', t: 'to undo a wrong boarding tap before the alert goes out' },
    { n: '0', t: 'child names or map positions in any alert' },
    { n: '90 days', t: 'that bus locations are kept for the school' },
    { n: '2', t: 'languages on every screen: English and Hindi' },
  ],
  stack: {
    title: 'Three parts, one morning',
    body: 'Nothing new to fit on the bus. Traqbus sits between the bus and the people waiting for it.',
    layers: [
      { name: 'Parents and the school office', note: 'Parent app on the phone, office app in the browser' },
      { name: 'Traqbus', note: 'Works out where each bus is, when it reaches each stop, and who is on board' },
      { name: 'The bus', note: 'The attendant\'s Android phone, or a 2G GPS tracker' },
    ],
  },
  planner: {
    title: 'Every parent chooses their own warning',
    body: 'Pick a stop, how early, and the language. This is the alert that parent gets.',
    stop: 'Stop', lead: 'Warn me', lang: 'Language', min: 'min',
    stops: [{ name: 'Park Gate', at: '7:31' }, { name: 'Market Gate', at: '7:36' }, { name: 'Water Tank', at: '7:42' }],
    reaches: 'The bus usually reaches {stop} at {at}.', gets: 'The alert comes at about {time}.',
    push: { en: 'Bus is about {m} min from {stop}', hi: 'बस {stop} से करीब {m} मिनट दूर है' },
    example: 'Example route, made-up times',
  },
  schools: {
    title: 'A phone, or a small GPS tracker',
    alt: 'Model of the crew phone next to a GPS tracker with its antenna and a red panic button.',
    items: [
      { title: 'What goes on the bus', body: 'The attendant\'s Android phone is enough. If the bus already has a 2G GPS tracker, Traqbus can read that instead. We check each tracker model with you before its first trip.' },
      { title: 'What you set up', body: 'Import the student list from a CSV file, add routes and stops, print the QR cards, and send each parent an invite code.' },
      { title: 'Who sees which bus', body: 'Only the guardians you link to a child, and only during that child\'s trip. Alerts never carry a child\'s name or a map position.' },
      { title: 'When someone leaves, or loses a phone', body: 'Your office removes a parent\'s or crew member\'s access and it stops at once. You have 24 hours to undo it. For office staff, tell us and we remove it.' },
      { title: 'When someone asks about that trip', body: 'Trips, crew, vehicles, locations and boarding marks are kept with their times. Locations are kept for 90 days.' },
    ],
  },
  status: {
    title: 'Built and tested, not yet on a real school run',
    body: 'The morning above works in our tests, in English and Hindi. Traqbus is not running at a school yet, and the first pilots will be its first real use.',
    cols: [
      { tone: 'warn', label: 'Still being proved', items: ['GPS trackers: tested on a simulator, next on real units with pilot vendors', 'Panic button alerts: built, not yet tried on real units and phones', 'The parent and crew apps are not in the app stores yet; they come with the pilot'] },
      { tone: 'idle', label: 'Next', items: ['Alerts by distance as well as time', 'QR cards you can cancel', 'State transport reports', 'More Indian languages'] },
    ],
  },
  faq: {
    title: 'Before you ask us',
    items: [
      { q: 'What if the bus has no signal for a while?', a: 'The parent app says how old the last position is, and never shows an old one as live. The phone keeps its positions and sends them when the signal comes back.' },
      { q: 'What do you do with parents\' phone numbers?', a: 'The school gives us parents\' numbers to invite them, to check it is really them at sign-in, and so the office can find them. We use them for nothing else. A privacy notice and a way to have your number deleted will be in place before invitations go out.' },
      { q: 'What happens when the panic button is pressed?', a: 'The alert shows in the school office app first, so someone must have it open. Once the office acknowledges it, that bus\'s crew is alerted too. Parents are not, and the crew decides whether to escalate. This is built but not yet tried on real panic units and phones. Traqbus does not replace 112: in an emergency, call 112.' },
    ],
  },
  demo: {
    title: 'See it on one of your routes',
    body: 'We are looking for a small number of schools for our first pilots. We will set up your routes, import your roster, train your crew and run it with you for a term.',
    alt: 'Model of the school bus driving away. Two children wave from the back window, above a sign that says 40.',
    soon: 'Demo requests open shortly.',
  },
  footer: { made: 'Made in India for Indian schools.' },
  notFound: { title: 'This page does not exist', home: 'Go to the Traqbus home page' },
};

export type Content = typeof en;

const hi: Content = {
  meta: {
    title: 'Traqbus: स्कूल बस की लाइव ट्रैकिंग, जिस पर माता-पिता भरोसा कर सकें',
    description: 'भारतीय स्कूलों के लिए स्कूल बस की लाइव ट्रैकिंग, हिन्दी और अंग्रेज़ी में। बस में चढ़ने और उतरने की जानकारी और बस पास आने का अलर्ट, अटेंडेंट के फ़ोन या 2G GPS ट्रैकर से।',
  },
  nav: { skip: 'मुख्य सामग्री पर जाएँ', story: 'स्कूल की एक सुबह', schools: 'स्कूलों के लिए', status: 'आज क्या चलता है', faq: 'सवाल', demo: 'डेमो बुक करें', demoSoon: 'डेमो के अनुरोध जल्द खुलेंगे', other: 'English', otherHref: '/', home: 'Traqbus होम', main: 'मुख्य मेन्यू' },
  hero: {
    h1: 'हर स्कूल बस, लाइव',
    lede: 'माता-पिता देखते हैं कि बस कहाँ है, उनके स्टॉप पर कब पहुँचेगी, और बच्चा कब चढ़ा और कब उतरा। जब हमें कोई बात पता नहीं होती, तो हम साफ़ बताते हैं।',
    example: 'उदाहरण बस, काल्पनिक डेटा',
    pause: 'रोकें',
    play: 'फिर चलाएँ',
    pick: 'समय चुनें',
    stops: ['डिपो', 'पार्क गेट', 'फ़्लाईओवर', 'स्कूल'],
    moments: [
      { time: '7:12', tone: 'live', say: 'बस 7 डिपो से निकल चुकी है', label: 'लाइव', age: '2 सेकंड पहले अपडेट हुआ' },
      { time: '7:25', tone: 'live', say: 'बस 7 पार्क गेट से 6 मिनट दूर है', label: 'लाइव', age: '4 सेकंड पहले अपडेट हुआ' },
      { time: '7:31', tone: 'live', say: 'आपका बच्चा बस 7 में है', label: 'सवार हुआ', age: 'पार्क गेट पर, 7:31' },
      { time: '7:52', tone: 'idle', say: 'सब बच्चे स्कूल पहुँच गए', label: 'यात्रा पूरी हुई', age: 'लोकेशन भेजना बंद हो गया है' },
    ],
  },
  story: {
    title: 'पार्क गेट रूट की एक सुबह',
    phoneSays: 'माता-पिता के फ़ोन पर',
    start: { time: '7:12', title: 'डिपो पर बस एक टैप', body: 'अटेंडेंट "यात्रा शुरू करें" दबाते हैं और फ़ोन रख देते हैं। स्क्रीन बंद होने पर भी फ़ोन बस की लोकेशन भेजता रहता है। यात्रा से पहले माता-पिता को कोई लोकेशन नहीं दिखती।', push: 'बस चल पड़ी है', alt: 'डिपो पर खड़ी पीली स्कूल बस का मॉडल। खुले दरवाज़े पर अटेंडेंट फ़ोन लिए खड़ी हैं, और पिछले पहिये के पास एक कुत्ता सो रहा है।' },
    ready: { time: '7:21', title: 'दूसरा जूता ढूँढने का समय', body: 'माता-पिता खुद चुनते हैं कि अलर्ट कितनी देर पहले आए, और हिन्दी में आए या अंग्रेज़ी में। इस परिवार ने दस मिनट चुना है।', push: 'बस पार्क गेट से करीब 10 मिनट दूर है', alt: 'दो मंज़िल के घर का मॉडल। माँ फ़ोन देख रही हैं और बेटी स्कूल बैग के साथ सीढ़ी पर बैठी है।' },
    board: { time: '7:31', title: 'कार्ड जो सिर्फ़ इसी बस पर चलता है', body: 'बच्चा QR कार्ड दिखाता है, या अटेंडेंट नाम पर टैप करते हैं। जो बच्चा इस यात्रा में नहीं है, उसका कार्ड नहीं चलता। अलर्ट 60 सेकंड रुकता है, ताकि गलत टैप भेजे जाने से पहले वापस लिया जा सके।', push: 'आपका बच्चा बस में सवार हुआ', alt: 'बस के दरवाज़े पर कतार में खड़े तीन बच्चों का मॉडल। पहली बच्ची अटेंडेंट को कार्ड दिखा रही है।' },
    end: { time: '7:52', title: 'बस में अभी कौन है?', body: 'गेट पर बच्चों के उतरने का निशान लगता है। जब क्रू यात्रा खत्म करने लगता है, तो ऐप पहले उन सबकी सूची दिखाता है जो अभी बस में दर्ज हैं, ताकि कोई पीछे जाकर सीटें देख सके।', push: 'आपका बच्चा बस से उतरा', alt: 'बिना छत की बस का मॉडल। पीछे की सीट पर एक बच्ची अब भी सो रही है और अटेंडेंट दरवाज़े पर फ़ोन देख रही हैं।' },
  },
  screens: {
    title: 'ऑफ़िस और माता-पिता क्या देखते हैं',
    body: 'ऑफ़िस एक साथ सारी बसें देखता है। माता-पिता सिर्फ़ अपने बच्चे की बस देखते हैं, और सिर्फ़ यात्रा के दौरान।',
    office: 'स्कूल ऑफ़िस',
    officeAlt: 'स्कूल ऑफ़िस ऐप में आज की ट्रिप, हर एक के साथ उसका स्टाफ़, बस और हाल, नीचे सड़क पर चल रही बसों का नक्शा।',
    parent: 'माता-पिता',
    parentAlt: 'माता-पिता के ऐप में लाइव, बस का नंबर, बच्चे का स्टॉप और आखिरी अपडेट का समय।',
    note: 'टेस्ट डेटा। इसमें कोई असली स्कूल, क्रू या बच्चा नहीं है।',
  },
  facts: [
    { n: '60 सेकंड', t: 'गलत टैप वापस लेने के लिए, अलर्ट जाने से पहले' },
    { n: '0', t: 'किसी भी अलर्ट में बच्चे का नाम या नक्शे पर जगह' },
    { n: '90 दिन', t: 'तक बस की लोकेशन स्कूल के लिए रखी जाती है' },
    { n: '2', t: 'भाषाएँ हर स्क्रीन पर: हिन्दी और अंग्रेज़ी' },
  ],
  stack: {
    title: 'तीन हिस्से, एक सुबह',
    body: 'बस में कुछ नया लगाने की ज़रूरत नहीं। Traqbus बस और उसका इंतज़ार करने वालों के बीच काम करता है।',
    layers: [
      { name: 'माता-पिता और स्कूल ऑफ़िस', note: 'फ़ोन पर माता-पिता का ऐप, ब्राउज़र में ऑफ़िस ऐप' },
      { name: 'Traqbus', note: 'हर बस कहाँ है, किस स्टॉप पर कब पहुँचेगी, और उसमें कौन है' },
      { name: 'बस', note: 'अटेंडेंट का Android फ़ोन, या 2G GPS ट्रैकर' },
    ],
  },
  planner: {
    title: 'हर माता-पिता अपना अलर्ट खुद चुनते हैं',
    body: 'स्टॉप, कितनी देर पहले, और भाषा चुनें। उन्हें यही अलर्ट मिलेगा।',
    stop: 'स्टॉप', lead: 'कितने पहले', lang: 'भाषा', min: 'मिनट',
    stops: [{ name: 'पार्क गेट', at: '7:31' }, { name: 'मार्केट गेट', at: '7:36' }, { name: 'पानी की टंकी', at: '7:42' }],
    reaches: 'बस आम तौर पर {at} पर {stop} पहुँचती है।', gets: 'अलर्ट करीब {time} पर आता है।',
    push: { en: 'Bus is about {m} min from {stop}', hi: 'बस {stop} से करीब {m} मिनट दूर है' },
    example: 'उदाहरण रूट, काल्पनिक समय',
  },
  schools: {
    title: 'फ़ोन से चलाएँ, या छोटे GPS ट्रैकर से',
    alt: 'क्रू के फ़ोन का मॉडल, साथ में एंटीना और लाल पैनिक बटन वाला GPS ट्रैकर।',
    items: [
      { title: 'बस में क्या चाहिए', body: 'अटेंडेंट का Android फ़ोन काफ़ी है। अगर बस में पहले से 2G GPS ट्रैकर लगा है, तो Traqbus उसे भी पढ़ सकता है। पहली यात्रा से पहले हम हर ट्रैकर मॉडल की आपके साथ जाँच करते हैं।' },
      { title: 'आपको क्या सेट करना है', body: 'CSV फ़ाइल से बच्चों की सूची इम्पोर्ट करें, रूट और स्टॉप जोड़ें, QR कार्ड प्रिंट करें, और हर माता-पिता को निमंत्रण कोड भेजें।' },
      { title: 'कौन-सी बस किसे दिखती है', body: 'सिर्फ़ उन अभिभावकों को जिन्हें आपने बच्चे से जोड़ा है, और सिर्फ़ उस बच्चे की यात्रा के दौरान। अलर्ट में कभी बच्चे का नाम या नक्शे पर जगह नहीं होती।' },
      { title: 'जब कोई चला जाए, या फ़ोन खो जाए', body: 'आपका ऑफ़िस माता-पिता या क्रू सदस्य की पहुँच हटाता है और वह तुरंत बंद हो जाती है। 24 घंटे तक इसे वापस लिया जा सकता है। ऑफ़िस स्टाफ़ के लिए हमें बताएँ, हम हटा देंगे।' },
      { title: 'जब कोई उस यात्रा के बारे में पूछे', body: 'यात्रा, क्रू, गाड़ी, लोकेशन और चढ़ने-उतरने के निशान समय के साथ दर्ज रहते हैं। लोकेशन 90 दिन तक रखी जाती है।' },
    ],
  },
  status: {
    title: 'बन चुका है, जाँचा गया है, असली स्कूल पर चलना बाकी है',
    body: 'ऊपर की पूरी सुबह हमारी जाँच में हिन्दी और अंग्रेज़ी दोनों में चलती है। Traqbus अभी किसी स्कूल में नहीं चल रहा; पहले पायलट ही इसका पहला असली इस्तेमाल होंगे।',
    cols: [
      { tone: 'warn', label: 'जिसकी जाँच बाकी है', items: ['GPS ट्रैकर: सिम्युलेटर पर जाँचे, अब पायलट कंपनियों के असली यूनिट पर', 'पैनिक बटन के अलर्ट: बन चुके हैं, असली यूनिट और फ़ोन पर जाँच बाकी है', 'माता-पिता और क्रू के ऐप अभी ऐप स्टोर पर नहीं हैं; ये पायलट के साथ मिलेंगे'] },
      { tone: 'idle', label: 'आगे', items: ['समय के साथ दूरी के हिसाब से भी अलर्ट', 'रद्द किए जा सकने वाले QR कार्ड', 'राज्य परिवहन रिपोर्ट', 'और भारतीय भाषाएँ'] },
    ],
  },
  faq: {
    title: 'पूछने से पहले',
    items: [
      { q: 'अगर कुछ देर बस का सिग्नल न मिले तो?', a: 'माता-पिता का ऐप बताता है कि आखिरी लोकेशन कितनी पुरानी है, और पुरानी लोकेशन को कभी लाइव नहीं दिखाता। फ़ोन लोकेशन सँभालकर रखता है और सिग्नल लौटते ही भेज देता है।' },
      { q: 'माता-पिता के फ़ोन नंबरों का आप क्या करते हैं?', a: 'स्कूल हमें माता-पिता के नंबर इसलिए देता है कि उन्हें ऐप में बुलाया जा सके, साइन इन पर उनकी पहचान जाँची जा सके और ऑफ़िस उन्हें ढूँढ सके। हम उनका और कोई इस्तेमाल नहीं करते। निमंत्रण भेजने से पहले निजता की सूचना और अपना नंबर हटवाने का तरीका तैयार होगा।' },
      { q: 'पैनिक बटन दबाने पर क्या होता है?', a: 'अलर्ट पहले स्कूल ऑफ़िस के ऐप में दिखता है, इसलिए वह ऐप खुला होना चाहिए। ऑफ़िस के स्वीकार करने पर उस बस के क्रू को भी अलर्ट मिलता है। माता-पिता को नहीं मिलता, और आगे बढ़ाना है या नहीं, यह क्रू तय करता है। यह बन चुका है, पर असली पैनिक यूनिट और फ़ोन पर इसकी जाँच अभी बाकी है। Traqbus 112 की जगह नहीं लेता: आपात स्थिति में 112 पर कॉल करें।' },
    ],
  },
  demo: {
    title: 'इसे अपने किसी रूट पर देखें',
    body: 'हम अपने पहले पायलट के लिए कुछ स्कूल ढूँढ रहे हैं। हम आपके रूट सेट करेंगे, बच्चों की सूची इम्पोर्ट करेंगे, क्रू को सिखाएँगे और एक टर्म तक आपके साथ चलाएँगे।',
    alt: 'जाती हुई स्कूल बस का मॉडल। पिछली खिड़की से दो बच्चे हाथ हिला रहे हैं, नीचे 40 का निशान है।',
    soon: 'डेमो के अनुरोध जल्द शुरू होंगे।',
  },
  footer: { made: 'भारत में, भारतीय स्कूलों के लिए बना।' },
  notFound: { title: 'यह पेज मौजूद नहीं है', home: 'Traqbus के होम पेज पर जाएँ' },
};

export const CONTENT: Record<Lang, Content> = { en, hi };
