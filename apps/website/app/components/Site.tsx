import { CONTENT, type Content, type Lang } from '../content';
import { Now } from './Now';

// Contact comes from build config; we do not publish an address we have not set up.
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

// The whole public page, in one language. / is English, /hi/ is Hindi; both are static files.
export function Site({ lang }: { lang: Lang }) {
  const c = CONTENT[lang];
  const other = lang === 'en' ? 'hi' : 'en';
  const mailto = `mailto:${CONTACT}?subject=Traqbus%20demo`;
  // Until a contact address is configured, the label says so and points to the closing section.
  const demo = CONTACT ? <a className="btn" href={mailto}>{c.nav.demo}</a> : <a className="btn quiet" href="#demo">{c.nav.demoSoon}</a>;
  return (
    <>
      <a className="skip" href="#main">{c.nav.skip}</a>
      <header className="nav" id="top">
        <a href="#top" className="logo" aria-label={c.nav.home}><span aria-hidden="true">Traqbus</span></a>
        <nav aria-label={c.nav.main}>
          <a href="#story">{c.nav.story}</a>
          <a href="#schools">{c.nav.schools}</a>
          <a href="#status">{c.nav.status}</a>
          <a href="#faq">{c.nav.faq}</a>
        </nav>
        <a className="lang" href={c.nav.otherHref} hrefLang={other} lang={other}>{c.nav.other}</a>
      </header>

      <main id="main" tabIndex={-1}>
        <Now hero={c.hero} action={demo} />

        <section id="story" aria-labelledby="h-story">
          <h2 id="h-story" className="story-title">{c.story.title}</h2>
          <Scene name="start" s={c.story.start} says={c.story.phoneSays} size={[1500, 1000]} />
          <Scene name="ready" s={c.story.ready} says={c.story.phoneSays} size={[1200, 960]} />
          <Scene name="board" s={c.story.board} says={c.story.phoneSays} size={[1500, 1000]} />
          <div className="dead">
            <Scene name="lost" s={c.story.lost} says={c.story.phoneSays} size={[1500, 833]} />
            <div className="screens">
              <figure className="shot-office">
                <img src={`/screens/office-${lang}.webp`} width={1920} height={930} alt={c.screens.officeAlt} loading="lazy" />
                <figcaption>{c.screens.office}</figcaption>
              </figure>
              <figure className="shot-phone">
                <img src={`/screens/parent-${lang}.webp`} width={780} height={1240} alt={c.screens.parentAlt} loading="lazy" />
                <figcaption>{c.screens.parent}</figcaption>
              </figure>
              <div className="screens-say"><h3>{c.screens.title}</h3><p>{c.screens.body}</p><p className="fine">{c.screens.note}</p></div>
            </div>
          </div>
          <Scene name="end" s={c.story.end} says={c.story.phoneSays} size={[1500, 1000]} />
        </section>

        <section id="schools" className="sec schools" aria-labelledby="h-schools">
          <div className="schools-top">
            <h2 id="h-schools">{c.schools.title}</h2>
            <img src="/art/kit.webp" width={1200} height={800} alt={c.schools.alt} loading="lazy" />
          </div>
          <dl className="rules">{c.schools.items.map(x => <div key={x.title}><dt>{x.title}</dt><dd>{x.body}</dd></div>)}</dl>
        </section>

        <section id="status" className="sec split" aria-labelledby="h-status">
          <div><h2 id="h-status">{c.status.title}</h2><p>{c.status.body}</p></div>
          <div className="built">
            {c.status.cols.map(col => <div key={col.label} data-tone={col.tone}><h3>{col.label}</h3><ul>{col.items.map(x => <li key={x}>{x}</li>)}</ul></div>)}
          </div>
        </section>

        <section id="faq" className="sec split" aria-labelledby="h-faq">
          <h2 id="h-faq">{c.faq.title}</h2>
          <div className="faq">{c.faq.items.map(f => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
        </section>

        <section id="demo" className="end" aria-labelledby="h-demo">
          <div>
            <h2 id="h-demo">{c.demo.title}</h2>
            <p>{c.demo.body}</p>
            {CONTACT ? <a className="btn" href={mailto}>{c.nav.demo}</a> : <p className="soon">{c.demo.soon}</p>}
          </div>
          <img src="/art/away.webp" width={1500} height={1000} alt={c.demo.alt} loading="lazy" />
        </section>
      </main>

      <footer className="foot">
        <span className="logo">Traqbus</span><span>{c.footer.made}</span>
        <a className="link" href={c.nav.otherHref} hrefLang={other} lang={other}>{c.nav.other}</a>
      </footer>
    </>
  );
}

// One moment of the morning: the picture, what happens, and the alert a parent gets.
function Scene({ name, s, says, size: [width, height] }: { name: string; s: Content['story']['start']; says: string; size: [number, number] }) {
  return (
    <article className={'scene at-' + name}>
      <div className="scene-art">
        <img src={`/art/${name}.webp`} width={width} height={height} alt={s.alt} loading="lazy" />
        <p className="push"><small>{says}</small>{s.push}</p>
      </div>
      <div className="scene-say"><p className="t">{s.time}</p><h3>{s.title}</h3><p>{s.body}</p></div>
    </article>
  );
}
