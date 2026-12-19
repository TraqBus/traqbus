import { CONTENT, type Lang } from '../content';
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
          <a href="#product">{c.nav.product}</a>
          <a href="#story">{c.nav.story}</a>
          <a href="#safety">{c.nav.safety}</a>
          <a href="#parents">{c.nav.parents}</a>
          <a href="#status">{c.nav.status}</a>
          <a href="#faq">{c.nav.faq}</a>
        </nav>
        <a className="lang" href={c.nav.otherHref} hrefLang={other} lang={other}>{c.nav.other}</a>
      </header>

      <main id="main" tabIndex={-1}>
        <Now hero={c.hero} action={demo} />

        <section id="screens" className="sec" aria-labelledby="h-screens">
          <div className="lead"><h2 id="h-screens">{c.screens.title}</h2><p>{c.screens.body}</p></div>
          <div className="shots">
            <figure>
              <img src={`/screens/office-${lang}.webp`} width={1920} height={930} alt={c.screens.officeAlt} loading="lazy" />
              <figcaption>{c.screens.office}</figcaption>
            </figure>
            <figure className="shot-phone">
              <img src={`/screens/parent-${lang}.webp`} width={780} height={1240} alt={c.screens.parentAlt} loading="lazy" />
              <figcaption>{c.screens.parent}</figcaption>
            </figure>
          </div>
          <p className="fine">{c.screens.note}</p>
        </section>

        <section id="freshness" className="sec" aria-labelledby="h-fresh">
          <div className="lead"><h2 id="h-fresh">{c.fresh.title}</h2><p>{c.fresh.body}</p></div>
          <dl className="states">
            {c.fresh.demo.map(s => <div key={s.label} data-tone={s.tone}><dt>{s.label}</dt><dd><b>{s.age}</b><span>{s.note}</span></dd></div>)}
          </dl>
          <ul className="plain three">{c.fresh.ticks.map(t => <li key={t}>{t}</li>)}</ul>
        </section>

        <section id="story" className="sec" aria-labelledby="h-story">
          <div className="lead"><h2 id="h-story">{c.story.title}</h2></div>
          <ol className="times">
            {c.story.steps.map(s => (
              <li key={s.time}>
                <span className="t">{s.time}</span>
                <div><h3>{s.title}</h3><p>{s.body}</p></div>
                <p className={s.push ? 'says' : 'says none'}><small>{c.story.phoneSays}</small>{s.push || c.story.noPush}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="product" className="sec" aria-labelledby="h-product">
          <div className="lead"><h2 id="h-product">{c.apps.title}</h2></div>
          <div className="who">
            {c.apps.items.map(a => (
              <div key={a.tag}><h3>{a.tag}</h3><p>{a.title}</p><ul className="plain">{a.points.map(p => <li key={p}>{p}</li>)}</ul></div>
            ))}
          </div>
        </section>

        <section id="safety" className="sec split" aria-labelledby="h-safety">
          <h2 id="h-safety">{c.safety.title}</h2>
          <dl className="rules">{c.safety.items.map(s => <div key={s.title}><dt>{s.title}</dt><dd>{s.body}</dd></div>)}</dl>
        </section>

        <section id="parents" className="sec split" aria-labelledby="h-parents">
          <div><h2 id="h-parents">{c.parents.title}</h2><p>{c.parents.body}</p></div>
          <div>
            <div className="alerts"><p lang="en">{c.languages.sampleEn}</p><p lang="hi">{c.languages.sampleHi}</p></div>
            <h3>{c.languages.title}</h3><p>{c.languages.body}</p>
          </div>
        </section>

        <section id="hardware" className="sec split" aria-labelledby="h-hw">
          <h2 id="h-hw">{c.hardware.title}</h2>
          <dl className="rules">{c.hardware.items.map(h => <div key={h.tag}><dt>{h.tag}: {h.title}</dt><dd>{h.body}</dd></div>)}</dl>
        </section>

        <section id="compliance" className="sec split" aria-labelledby="h-comp">
          <h2 id="h-comp">{c.compliance.title}</h2>
          <p>{c.compliance.body}</p>
        </section>

        <section id="status" className="sec" aria-labelledby="h-status">
          <div className="lead"><h2 id="h-status">{c.status.title}</h2><p>{c.status.body}</p></div>
          <div className="built">
            {c.status.cols.map(col => <div key={col.label} data-tone={col.tone}><h3>{col.label}</h3><ul className="plain">{col.items.map(x => <li key={x}>{x}</li>)}</ul></div>)}
          </div>
          <div id="open" className="split open">
            <div>
              <h3>{c.open.title}</h3><p>{c.open.body}</p>
              <dl className="rules one">{c.open.practices.map(p => <div key={p.k}><dt>{p.k}</dt><dd>{p.v}</dd></div>)}</dl>
            </div>
            <div><h3>{c.open.timelineTitle}</h3><ol className="log">{c.open.timeline.map(t => <li key={t.date}><b>{t.date}</b><span>{t.text}</span></li>)}</ol></div>
          </div>
        </section>

        <section id="faq" className="sec split" aria-labelledby="h-faq">
          <h2 id="h-faq">{c.faq.title}</h2>
          <div className="faq">{c.faq.items.map(f => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
        </section>

        <section id="demo" className="end" aria-labelledby="h-demo">
          <h2 id="h-demo">{c.demo.title}</h2>
          <p>{c.demo.body}</p>
          {CONTACT ? <a className="btn" href={mailto}>{c.nav.demo}</a> : <p className="soon">{c.demo.soon}</p>}
        </section>
      </main>

      <footer className="foot">
        <span className="logo">Traqbus</span><span>{c.footer.made}</span>
        <a className="link" href={c.nav.otherHref} hrefLang={other} lang={other}>{c.nav.other}</a>
      </footer>
    </>
  );
}
