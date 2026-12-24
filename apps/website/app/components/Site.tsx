import { CONTENT, type Content, type Lang } from '../content';
import { Motion } from './Motion';
import { Now } from './Now';

// Contact comes from build config; we do not publish an address we have not set up.
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
const SCENES = [['start', 1500, 1000], ['ready', 1200, 960], ['board', 1500, 1000], ['end', 1500, 1000]] as const;

// The whole public page, in one language. / is English, /hi/ is Hindi; both are static files.
export function Site({ lang }: { lang: Lang }) {
  const c = CONTENT[lang];
  const other = lang === 'en' ? 'hi' : 'en';
  const mailto = `mailto:${CONTACT}?subject=Traqbus%20demo`;
  // Until a contact address is configured, the label says so and points to the closing section.
  const demo = CONTACT ? <a className="btn" href={mailto}>{c.nav.demo}</a> : <a className="btn" href="#demo">{c.nav.demoSoon}</a>;
  const steps = SCENES.map(([name]) => [name, c.story[name]] as const);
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
        <span className="progress" aria-hidden="true" />
      </header>

      <main id="main" tabIndex={-1}>
        <Now hero={c.hero} action={demo} />

        <section id="story" className="band" aria-labelledby="h-story">
          <div className="wrap">
            <h2 id="h-story" className="big">{c.story.title}</h2>
            <div className="story">
              <div className="stage" data-at="0" aria-hidden="true">
                {steps.map(([name, s], i) => (
                  <div key={name} className="plate" data-i={i}>
                    <img src={`/art/${name}.webp`} width={SCENES[i][1]} height={SCENES[i][2]} alt="" loading={i ? 'lazy' : undefined} />
                    <Push says={c.story.phoneSays} time={s.time} text={s.push} />
                  </div>
                ))}
              </div>
              <ol className="steps">
                {steps.map(([name, s], i) => (
                  <li key={name} className="step">
                    <figure className="step-art">
                      <img src={`/art/${name}.webp`} width={SCENES[i][1]} height={SCENES[i][2]} alt={s.alt} loading="lazy" />
                      <Push says={c.story.phoneSays} time={s.time} text={s.push} />
                    </figure>
                    <p className="t">{s.time}</p>
                    <h3>{s.title}</h3>
                    <p>{s.body}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section className="band" aria-labelledby="h-screens">
          <div className="wrap">
            <div className="head">
              <h2 id="h-screens">{c.screens.title}</h2>
              <p data-rise>{c.screens.body}</p>
            </div>
            <div className="screens">
              <figure className="shot-office" data-rise>
                <img src={`/screens/office-${lang}.webp`} width={1420} height={1060} alt={c.screens.officeAlt} loading="lazy" />
                <figcaption className="meta">{c.screens.office}</figcaption>
              </figure>
              <figure className="shot-phone" data-lift="48">
                <img src={`/screens/parent-${lang}.webp`} width={780} height={1560} alt={c.screens.parentAlt} loading="lazy" />
                <figcaption className="meta">{c.screens.parent}</figcaption>
              </figure>
            </div>
            <p className="meta note">{c.screens.note}</p>
          </div>
        </section>

        <section id="schools" className="band" aria-labelledby="h-schools">
          <div className="wrap split">
            <div>
              <h2 id="h-schools">{c.schools.title}</h2>
              <img className="kit" src="/art/kit.webp" width={1200} height={800} alt={c.schools.alt} loading="lazy" data-rise />
            </div>
            <dl className="rules">{c.schools.items.map(x => <div key={x.title} data-rise><dt>{x.title}</dt><dd>{x.body}</dd></div>)}</dl>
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
