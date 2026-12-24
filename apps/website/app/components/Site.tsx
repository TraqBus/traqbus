import { CONTENT, type Lang } from '../content';
import { Motion } from './Motion';
import { Now } from './Now';
import { Planner } from './Planner';
import { Stack } from './Stack';

// Contact comes from build config; we do not publish an address we have not set up.
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
// Each moment of the morning, with its picture size and the sky at that hour.
const SCENES = [['start', 1500, 1000, 'dawn'], ['ready', 1200, 960, 'early'], ['board', 1500, 1000, 'sun'], ['end', 1500, 1000, 'day']] as const;

// The whole public page, in one language. / is English, /hi/ is Hindi; both are static files.
export function Site({ lang }: { lang: Lang }) {
  const c = CONTENT[lang];
  const other = lang === 'en' ? 'hi' : 'en';
  const mailto = `mailto:${CONTACT}?subject=Traqbus%20demo`;
  // Until a contact address is configured, the label says so and points to the closing section.
  const demo = CONTACT ? <a className="btn" href={mailto}>{c.nav.demo}</a> : <a className="btn" href="#demo">{c.nav.demoSoon}</a>;
  return (
    <>
      <Motion />
      <a className="skip" href="#main">{c.nav.skip}</a>
      <header className="nav" id="top">
        <div className="wrap nav-in">
          <a href="#top" className="logo" aria-label={c.nav.home}><Mark /><span aria-hidden="true">Traqbus</span></a>
          <nav aria-label={c.nav.main}>
            <a href="#story">{c.nav.story}</a>
            <a href="#schools">{c.nav.schools}</a>
            <a href="#status">{c.nav.status}</a>
            <a href="#faq">{c.nav.faq}</a>
          </nav>
          <a className="lang" href={c.nav.otherHref} hrefLang={other} lang={other}>{c.nav.other}</a>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <Now hero={c.hero} action={demo} />

        <div className="facts">
          <div className="wrap facts-in">
            {c.facts.map(f => <p key={f.n} data-rise><b>{f.n}</b><span>{f.t}</span></p>)}
          </div>
        </div>

        <section className="band stack" aria-labelledby="h-stack">
          <div className="wrap split">
            <div className="stack-say"><h2 id="h-stack">{c.stack.title}</h2><p className="lede" data-rise>{c.stack.body}</p></div>
            <Stack labels={c.stack.layers} />
          </div>
        </section>

        <section id="story" className="morning" aria-labelledby="h-story">
          <div className="morning-title wrap"><h2 id="h-story" className="big">{c.story.title}</h2></div>
          {SCENES.map(([name, w, h, sky]) => {
            const s = c.story[name];
            return (
              <article key={name} className="scene" data-sky={sky}>
                <div className="wrap scene-in">
                  <div className="scene-say">
                    <p className="t">{s.time}</p>
                    <h3>{s.title}</h3>
                    <p>{s.body}</p>
                  </div>
                  <figure className="scene-art">
                    <img src={`/art/${name}.webp`} width={w} height={h} alt={s.alt} loading="lazy" data-lift="36" />
                    <Push says={c.story.phoneSays} time={s.time} text={s.push} />
                  </figure>
                </div>
              </article>
            );
          })}
        </section>

        <section className="band" aria-labelledby="h-plan">
          <div className="wrap">
            <div className="head"><h2 id="h-plan">{c.planner.title}</h2><p data-rise>{c.planner.body}</p></div>
            <Planner p={c.planner} lang={lang} />
          </div>
        </section>

        <section className="band" aria-labelledby="h-screens">
          <div className="wrap">
            <div className="head"><h2 id="h-screens">{c.screens.title}</h2><p data-rise>{c.screens.body}</p></div>
            <div className="screens">
              <figure className="pane shot-office" data-rise>
                <img src={`/screens/office-${lang}.webp`} width={1420} height={1060} alt={c.screens.officeAlt} loading="lazy" />
                <figcaption className="meta">{c.screens.office}</figcaption>
              </figure>
              <figure className="pane shot-phone" data-rise>
                <img src={`/screens/parent-${lang}.webp`} width={780} height={1560} alt={c.screens.parentAlt} loading="lazy" data-lift="40" />
                <figcaption className="meta">{c.screens.parent}</figcaption>
              </figure>
            </div>
            <p className="meta note">{c.screens.note}</p>
          </div>
        </section>

        <section id="schools" className="band" aria-labelledby="h-schools">
          <div className="wrap">
            <h2 id="h-schools">{c.schools.title}</h2>
            <dl className="cells">
              <div className="cell cell-art"><img src="/art/kit.webp" width={1200} height={800} alt={c.schools.alt} loading="lazy" /></div>
              {c.schools.items.map(x => <div key={x.title} className="cell" data-rise><dt>{x.title}</dt><dd>{x.body}</dd></div>)}
            </dl>
          </div>
        </section>

        <section id="status" className="band" aria-labelledby="h-status">
          <div className="wrap split">
            <div><h2 id="h-status">{c.status.title}</h2><p className="lede" data-rise>{c.status.body}</p></div>
            <div className="built">
              {c.status.cols.map(col => <div key={col.label} data-tone={col.tone} data-rise><h3>{col.label}</h3><ul>{col.items.map(x => <li key={x}>{x}</li>)}</ul></div>)}
            </div>
          </div>
        </section>

        <section id="faq" className="band" aria-labelledby="h-faq">
          <div className="wrap split">
            <h2 id="h-faq">{c.faq.title}</h2>
            <div className="faq">{c.faq.items.map(f => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
          </div>
        </section>

        <section id="demo" className="end" aria-labelledby="h-demo">
          <Streets />
          <div className="wrap end-in">
            <div>
              <h2 id="h-demo">{c.demo.title}</h2>
              <p>{c.demo.body}</p>
              {CONTACT ? <a className="btn" href={mailto}>{c.nav.demo}</a> : <p className="soon">{c.demo.soon}</p>}
            </div>
            <img src="/art/away.webp" width={1500} height={1000} alt={c.demo.alt} loading="lazy" data-lift="40" />
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <span>{c.footer.made}</span>
          <a className="link" href={c.nav.otherHref} hrefLang={other} lang={other}>{c.nav.other}</a>
        </div>
        <p className="word" aria-hidden="true">Traqbus</p>
      </footer>
    </>
  );
}

// The alert as it lands on a parent's lock screen.
function Push({ says, time, text }: { says: string; time: string; text: string }) {
  return <p className="push"><small><Mark />Traqbus<span>{time}</span></small>{text}<span className="sr-only">, {says}</span></p>;
}

// A stop on a route line: the one mark the site repeats.
function Mark() {
  return <svg className="mark" viewBox="0 0 20 20" aria-hidden="true"><path d="M0 10h20" /><circle cx="10" cy="10" r="5.5" /></svg>;
}

// A street plan behind the closing section: a fixed set of roads, one route drawn over them.
function Streets() {
  const roads = ['M-20 120 C 220 140 380 60 620 90 S 980 180 1460 120', 'M-20 330 C 300 300 520 380 760 340 S 1160 260 1460 300', 'M-20 560 C 260 520 560 600 860 560 S 1240 500 1460 540',
    'M180 -20 C 160 200 240 400 200 720', 'M520 -20 C 560 220 480 420 540 720', 'M900 -20 C 860 180 960 420 900 720', 'M1240 -20 C 1280 240 1200 460 1260 720'];
  return (
    <svg className="streets" viewBox="0 0 1440 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {roads.map(d => <path key={d} d={d} />)}
      <path className="streets-route" pathLength={1} d="M900 720 C 870 560 930 420 905 300 C 1020 290 1140 280 1255 300 C 1235 180 1270 60 1240 -20" />
    </svg>
  );
}
