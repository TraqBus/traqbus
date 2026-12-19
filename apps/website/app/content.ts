// Every word on the public site, in English and Hindi. One shape, two languages: the Hindi object
// must match the English one field for field (checked by TypeScript and by test/site.test.mjs).
// Hindi: DRAFT pending native review. Claims here must be true of the product today; anything not
// proved yet is listed under status. Plain copy: no emoji, no dashes.

export type Lang = 'en' | 'hi';

const en = {
  meta: {
    title: 'Traqbus: live school bus tracking parents can trust',
    description: 'Live school bus tracking for Indian schools, in English and Hindi. Boarding marks, bus-near alerts, a phone or your AIS-140 tracker. Honest about what it knows.',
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
      { time: '7:25', tone: 'live', say: 'Bus 7 is 6 minutes from Park Gate', label: 'Live', age: 'updated 4 seconds ago' },
      { time: '7:42', tone: 'warn', say: 'We lost Bus 7 four minutes ago', label: 'Signal delayed', age: 'last update at 7:38' },
      { time: '7:46', tone: 'live', say: 'Bus 7 is back on the map', label: 'Live', age: 'updated 3 seconds ago' },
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
    lost: { time: '7:38', title: 'Under the flyover, the signal goes', body: 'The app says "Signal delayed" and shows how old the last update is. After five minutes it sends an alert. The phone saves its positions and sends them when the signal returns, so the map may replay a few older ones. If the office ends the trip first, unsent positions are lost.', push: 'Bus location not updating', alt: 'Model of the school bus half hidden under a concrete flyover, with an auto rickshaw behind it.' },
    end: { time: '7:52', title: 'Who is still on the bus?', body: 'Children are marked off at the gate. When the crew goes to end the trip, the app first lists everyone still marked on board, so someone can walk back and check the seats.', push: 'Your child got off the bus', alt: 'Model of the bus with its roof lifted off. One child is still asleep in a back seat while the attendant checks her phone at the door.' },
  },
  screens: {
    title: 'What both apps show when that happens',
    body: 'Our own apps, after a test bus stopped sending. On a bus with a fitted tracker the office warning can still miss a lost location, and the office app says so.',
    office: 'School office',
    officeAlt: 'School office app. The headline says the Park Gate bus location is not updating, above the list of today\'s trips.',
    parent: 'Parent',
    parentAlt: 'Parent app showing Signal delayed, the last estimate for the stop, and a note that it may be out of date.',
    note: 'Test data. No real school, crew or child is shown.',
  },
  schools: {
    title: 'A phone, or the tracker you already have',
    alt: 'Model of the crew phone next to an AIS-140 tracker with its antenna and red panic button.',
    items: [
      { title: 'What goes on the bus', body: 'The attendant\'s Android phone is enough. If the bus already has an AIS-140 unit or a GPS vendor, Traqbus can use that instead, and your state backend keeps receiving its data. We check each unit model with you before its first trip.' },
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
      { tone: 'warn', label: 'Still being proved', items: ['AIS-140 units: tested on a simulator, next on real units with pilot vendors', 'Panic button alerts: built, not yet tried on real units and phones', 'The parent and crew apps are not in the app stores yet; they come with the pilot'] },
      { tone: 'idle', label: 'Next', items: ['Alerts by distance as well as time', 'QR cards you can cancel', 'State transport reports', 'More Indian languages'] },
    ],
  },
  faq: {
    title: 'Before you ask us',
    items: [
      { q: 'Does Traqbus make our buses AIS-140 compliant?', a: 'No. Where your state requires a certified tracker and panic button, you still need one. Traqbus reads that device\'s data and keeps the records that help you show what happened on each trip.' },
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
    description: 'भारतीय स्कूलों के लिए स्कूल बस की लाइव ट्रैकिंग, हिन्दी और अंग्रेज़ी में। बस में चढ़ने और उतरने की जानकारी, बस पास आने का अलर्ट, फ़ोन या आपका AIS-140 ट्रैकर।',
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
      { time: '7:25', tone: 'live', say: 'बस 7 पार्क गेट से 6 मिनट दूर है', label: 'लाइव', age: '4 सेकंड पहले अपडेट हुआ' },
      { time: '7:42', tone: 'warn', say: 'बस 7 से संपर्क टूटे चार मिनट हो गए', label: 'सिग्नल में देरी', age: 'आखिरी अपडेट 7:38 पर' },
      { time: '7:46', tone: 'live', say: 'बस 7 फिर नक्शे पर दिख रही है', label: 'लाइव', age: '3 सेकंड पहले अपडेट हुआ' },
      { time: '7:52', tone: 'idle', say: 'सब बच्चे स्कूल पहुँच गए', label: 'यात्रा पूरी हुई', age: 'लोकेशन भेजना बंद हो गया है' },
    ],
  },
  story: {
    title: 'पार्क गेट रूट की एक सुबह',
    phoneSays: 'माता-पिता के फ़ोन पर',
    start: { time: '7:12', title: 'डिपो पर बस एक टैप', body: 'अटेंडेंट "यात्रा शुरू करें" दबाते हैं और फ़ोन रख देते हैं। स्क्रीन बंद होने पर भी फ़ोन बस की लोकेशन भेजता रहता है। यात्रा से पहले माता-पिता को कोई लोकेशन नहीं दिखती।', push: 'बस चल पड़ी है', alt: 'डिपो पर खड़ी पीली स्कूल बस का मॉडल। खुले दरवाज़े पर अटेंडेंट फ़ोन लिए खड़ी हैं, और पिछले पहिये के पास एक कुत्ता सो रहा है।' },
    ready: { time: '7:21', title: 'दूसरा जूता ढूँढने का समय', body: 'माता-पिता खुद चुनते हैं कि अलर्ट कितनी देर पहले आए, और हिन्दी में आए या अंग्रेज़ी में। इस परिवार ने दस मिनट चुना है।', push: 'बस पार्क गेट से करीब 10 मिनट दूर है', alt: 'दो मंज़िल के घर का मॉडल। माँ फ़ोन देख रही हैं और बेटी स्कूल बैग के साथ सीढ़ी पर बैठी है।' },
    board: { time: '7:31', title: 'कार्ड जो सिर्फ़ इसी बस पर चलता है', body: 'बच्चा QR कार्ड दिखाता है, या अटेंडेंट नाम पर टैप करते हैं। जो बच्चा इस यात्रा में नहीं है, उसका कार्ड नहीं चलता। अलर्ट 60 सेकंड रुकता है, ताकि गलत टैप भेजे जाने से पहले वापस लिया जा सके।', push: 'आपका बच्चा बस में सवार हुआ', alt: 'बस के दरवाज़े पर कतार में खड़े तीन बच्चों का मॉडल। पहली बच्ची अटेंडेंट को कार्ड दिखा रही है।' },
    lost: { time: '7:38', title: 'फ़्लाईओवर के नीचे सिग्नल चला जाता है', body: 'ऐप "सिग्नल में देरी" लिखता है और बताता है कि आखिरी अपडेट कितना पुराना है। पाँच मिनट बाद अलर्ट भेजता है। फ़ोन लोकेशन सँभालकर रखता है और सिग्नल लौटने पर भेज देता है, इसलिए नक्शे पर कुछ पुरानी जगहें थोड़ी देर दिख सकती हैं। अगर ऑफ़िस पहले ही यात्रा खत्म कर दे, तो जो लोकेशन नहीं भेजी गई, वह खो जाती है।', push: 'बस की लोकेशन अपडेट नहीं हो रही', alt: 'कंक्रीट के फ़्लाईओवर के नीचे आधी छिपी स्कूल बस का मॉडल, पीछे एक ऑटो रिक्शा है।' },
    end: { time: '7:52', title: 'बस में अभी कौन है?', body: 'गेट पर बच्चों के उतरने का निशान लगता है। जब क्रू यात्रा खत्म करने लगता है, तो ऐप पहले उन सबकी सूची दिखाता है जो अभी बस में दर्ज हैं, ताकि कोई पीछे जाकर सीटें देख सके।', push: 'आपका बच्चा बस से उतरा', alt: 'बिना छत की बस का मॉडल। पीछे की सीट पर एक बच्ची अब भी सो रही है और अटेंडेंट दरवाज़े पर फ़ोन देख रही हैं।' },
  },
  screens: {
    title: 'ऐसे में दोनों ऐप क्या दिखाते हैं',
    body: 'ये हमारे अपने ऐप हैं, एक टेस्ट बस की लोकेशन आनी बंद होने के बाद। जिस बस में ट्रैकर लगा है, वहाँ ऑफ़िस की चेतावनी से लोकेशन रुकना अभी छूट सकता है, और ऑफ़िस ऐप यह बताता है।',
    office: 'स्कूल ऑफ़िस',
    officeAlt: 'स्कूल ऑफ़िस ऐप। सबसे ऊपर लिखा है कि Park Gate की बस की लोकेशन अपडेट नहीं हो रही, नीचे आज की ट्रिप की सूची है।',
    parent: 'माता-पिता',
    parentAlt: 'माता-पिता के ऐप में सिग्नल में देरी, स्टॉप का आखिरी अनुमान, और यह सूचना कि वह पुराना हो सकता है।',
    note: 'टेस्ट डेटा। इसमें कोई असली स्कूल, क्रू या बच्चा नहीं है।',
  },
  schools: {
    title: 'फ़ोन से चलाएँ, या बस में लगे ट्रैकर से',
    alt: 'क्रू के फ़ोन का मॉडल, साथ में एंटीना और लाल पैनिक बटन वाला AIS-140 ट्रैकर।',
    items: [
      { title: 'बस में क्या चाहिए', body: 'अटेंडेंट का Android फ़ोन काफ़ी है। अगर बस में पहले से AIS-140 यूनिट या किसी GPS कंपनी का ट्रैकर है, तो Traqbus उसका इस्तेमाल कर सकता है, और आपके राज्य के सर्वर को डेटा मिलता रहता है। पहली यात्रा से पहले हम हर यूनिट मॉडल की आपके साथ जाँच करते हैं।' },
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
      { tone: 'warn', label: 'जिसकी जाँच बाकी है', items: ['AIS-140 यूनिट: सिम्युलेटर पर जाँचे, अब पायलट कंपनियों के असली यूनिट पर', 'पैनिक बटन के अलर्ट: बन चुके हैं, असली यूनिट और फ़ोन पर जाँच बाकी है', 'माता-पिता और क्रू के ऐप अभी ऐप स्टोर पर नहीं हैं; ये पायलट के साथ मिलेंगे'] },
      { tone: 'idle', label: 'आगे', items: ['समय के साथ दूरी के हिसाब से भी अलर्ट', 'रद्द किए जा सकने वाले QR कार्ड', 'राज्य परिवहन रिपोर्ट', 'और भारतीय भाषाएँ'] },
    ],
  },
  faq: {
    title: 'पूछने से पहले',
    items: [
      { q: 'क्या Traqbus से हमारी बसें AIS-140 के नियमों के अनुरूप हो जाएँगी?', a: 'नहीं। जहाँ आपका राज्य प्रमाणित ट्रैकर और पैनिक बटन माँगता है, वहाँ वह अब भी ज़रूरी है। Traqbus उस डिवाइस का डेटा पढ़ता है और ऐसे रिकॉर्ड रखता है जिनसे आप हर यात्रा का हाल दिखा सकें।' },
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
