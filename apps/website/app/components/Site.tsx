import { CONTENT, type Lang } from '../content';
import { FreshnessDemo, RevealOnScroll } from './Motion';
import { RouteField } from './RouteField';
import { TripStory } from './TripStory';

// Contact comes from build config; we do not publish an address we have not set up.
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

// The whole public page, in one language. /  is English, /hi/ is Hindi; both are static files.
export function Site({ lang }: { lang: Lang }) {
  const c = CONTENT[lang];
  const demoHref = CONTACT ? `mailto:${CONTACT}?subject=Traqbus%20demo` : '#demo';
  return (
    <>
      <RevealOnScroll />
      <a className="skip" href="#main">{c.nav.product}</a>
      <header className="nav">
        <a href="#top" className="logo" aria-label={c.nav.home}><span className="logo-mark" aria-hidden="true" />Traqbus</a>
        <nav aria-label="Main">
          <a href="#product">{c.nav.product}</a>
          <a href="#story">{c.nav.story}</a>
          <a href="#safety">{c.nav.safety}</a>
          <a href="#status">{c.nav.status}</a>
          <a href="#open">{c.nav.open}</a>
          <a href="#faq">{c.nav.faq}</a>
        </nav>
        <div className="nav-end">
          <a className="lang-link" href={c.nav.otherHref} hrefLang={lang === 'en' ? 'hi' : 'en'} lang={lang === 'en' ? 'hi' : 'en'}>{c.nav.other}</a>
          <a className="btn btn-small" href={demoHref}>{c.nav.demo}</a>
        </div>
      </header>

      <main id="top">
        <section className="hero" id="main">
          <RouteField />
          <div className="hero-glow" aria-hidden="true" />
          <div className="hero-inner">
            <p className="eyebrow"><span className="live-dot" aria-hidden="true" />{c.hero.eyebrow}</p>
            <h1>{c.hero.h1a}<br /><span className="grad">{c.hero.h1b}</span></h1>
            <p className="lede">{c.hero.lede}</p>
            <div className="cta-row">
              <a className="btn" href={demoHref}>{c.hero.primary}</a>
              <a className="btn btn-ghost" href="#story">{c.hero.secondary}</a>
            </div>
          </div>
        </section>

        <section className="proof reveal" aria-label={c.hero.eyebrow}>
          {c.proof.map(p => (
            <div className="proof-item" key={p.k}><span className="proof-k">{p.k}</span><p>{p.v}</p></div>
          ))}
        </section>

        <section id="product" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">{c.apps.eyebrow}</p>
            <h2>{c.apps.title}</h2>
          </div>
          <div className="cards">
            {c.apps.items.map((a, i) => (
              <article className="card reveal" style={{ transitionDelay: `${i * 90}ms` }} key={a.tag}>
                <p className="tag">{a.tag}</p>
                <h3>{a.title}</h3>
                <ul className="ticks small">{a.points.map(p => <li key={p}>{p}</li>)}</ul>
              </article>
            ))}
          </div>
        </section>

        <section id="story" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">{c.story.eyebrow}</p>
            <h2>{c.story.title}</h2>
          </div>
          <div className="reveal"><TripStory story={c.story} phone={c.phone} /></div>
        </section>

        <section className="section split">
          <div className="reveal">
            <p className="eyebrow">{c.fresh.eyebrow}</p>
            <h2>{c.fresh.title}</h2>
            <p className="body">{c.fresh.body}</p>
            <ul className="ticks">{c.fresh.ticks.map(t => <li key={t}>{t}</li>)}</ul>
          </div>
          <div className="reveal demo-wrap"><FreshnessDemo states={c.fresh.demo} label={c.fresh.demoLabel} /></div>
        </section>

        <section id="safety" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">{c.safety.eyebrow}</p>
            <h2>{c.safety.title}</h2>
          </div>
          <div className="cards">
            {c.safety.items.map((s, i) => (
              <article className="card reveal" style={{ transitionDelay: `${(i % 3) * 90}ms` }} key={s.title}>
                <span className="card-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section split langs">
          <div className="reveal">
            <p className="eyebrow">{c.languages.eyebrow}</p>
            <h2>{c.languages.title}</h2>
            <p className="body">{c.languages.body}</p>
          </div>
          <div className="reveal lang-pair" aria-hidden="true">
            <div className="lang-card" lang="en"><span className="push-icon" /><span>{c.languages.sampleEn}</span></div>
            <div className="lang-card hi" lang="hi"><span className="push-icon" /><span>{c.languages.sampleHi}</span></div>
          </div>
        </section>

        <section id="hardware" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">{c.hardware.eyebrow}</p>
            <h2>{c.hardware.title}</h2>
          </div>
          <div className="cards two">
            {c.hardware.items.map((h, i) => (
              <article className="card reveal" style={{ transitionDelay: `${i * 90}ms` }} key={h.tag}>
                <p className="tag">{h.tag}</p>
                <h3>{h.title}</h3>
                <p>{h.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="compliance" className="section compliance reveal">
          <p className="eyebrow">{c.compliance.eyebrow}</p>
          <h2>{c.compliance.title}</h2>
          <p className="body">{c.compliance.body}</p>
        </section>

        <section id="status" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">{c.status.eyebrow}</p>
            <h2>{c.status.title}</h2>
            <p className="body">{c.status.body}</p>
          </div>
          <div className="board">
            {c.status.cols.map((col, i) => (
              <div className={`board-col reveal ${col.tone}`} style={{ transitionDelay: `${i * 90}ms` }} key={col.label}>
                <p className="board-label"><span className="dot" aria-hidden="true" />{col.label}</p>
                <ul>{col.items.map(item => <li key={item}>{item}</li>)}</ul>
              </div>
            ))}
          </div>
        </section>

        <section id="open" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">{c.open.eyebrow}</p>
            <h2>{c.open.title}</h2>
            <p className="body">{c.open.body}</p>
          </div>
          <div className="open-grid">
            <div className="practices">
              {c.open.practices.map((p, i) => (
                <div className="practice reveal" style={{ transitionDelay: `${i * 90}ms` }} key={p.k}>
                  <span className="practice-k">{p.k}</span><p>{p.v}</p>
                </div>
              ))}
            </div>
            <div className="timeline reveal">
              <h3>{c.open.timelineTitle}</h3>
              <ol>{c.open.timeline.map(t => <li key={t.date}><span className="tl-date">{t.date}</span><span>{t.text}</span></li>)}</ol>
            </div>
          </div>
        </section>

        <section id="faq" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">{c.faq.eyebrow}</p>
            <h2>{c.faq.title}</h2>
          </div>
          <div className="faq">
            {c.faq.items.map(f => (
              <details className="reveal" key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="demo" className="section final reveal">
          <h2>{c.demo.title}</h2>
          <p className="body">{c.demo.body}</p>
          {CONTACT ? <a className="btn" href={demoHref}>{c.nav.demo}</a> : <p className="muted">{c.demo.soon}</p>}
        </section>
      </main>

      <footer className="footer">
        <span className="logo"><span className="logo-mark" aria-hidden="true" />Traqbus</span>
        <a className="lang-link" href={c.nav.otherHref} lang={lang === 'en' ? 'hi' : 'en'}>{c.nav.other}</a>
        <span className="muted">{c.footer.made}</span>
      </footer>
    </>
  );
}
