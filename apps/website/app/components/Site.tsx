import { CONTENT, type Lang } from '../content';
import { Hero } from './Hero';
import { PageMotion } from './Motion';
import { Franking, InkDefs, Pin, Postmark, RegLabel, type Ink } from './Postal';
import { TripStory } from './TripStory';

// Contact comes from build config; we do not publish an address we have not set up.
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

// Every section is addressed like a letter: a PIN on the strict grid, and a postmark that stamps
// when the section arrives. The PINs are real codes along the pilot states, used as addresses only.
const PIN = { product: '110001', story: '110021', fresh: '122001', safety: '121001', parents: '124001', hardware: '751001', compliance: '753001', status: '760001', open: '769001', faq: '768001', demo: '110003' };

function Head({ pin, pinLabel, title, body, id }: { pin: string; pinLabel: string; title: string; body?: string; id?: string }) {
  return (
    <div className="head grid">
      <div className="head-mark"><Pin code={pin} label={pinLabel} /></div>
      <div className="head-text">
        <h2 id={id}>{title}</h2>
        {body && <p className="body">{body}</p>}
      </div>
    </div>
  );
}

// The whole public page, in one language. / is English, /hi/ is Hindi; both are static files.
export function Site({ lang }: { lang: Lang }) {
  const c = CONTENT[lang];
  const other = lang === 'en' ? 'hi' : 'en';
  const demoHref = CONTACT ? `mailto:${CONTACT}?subject=Traqbus%20demo` : '#demo';
  const P = c.hero.pin;
  return (
    <>
      <InkDefs />
      <a className="skip" href="#main">{c.nav.skip}</a>
      <header className="nav" id="top">
        <div className="nav-in">
          <a href="#top" className="logo" aria-label={c.nav.home}>
            <svg className="logo-mark" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11.5" /><circle cx="14" cy="14" r="4.5" className="logo-dot" /></svg>
            <span aria-hidden="true">Traqbus</span>
          </a>
          <nav aria-label="Main">
            <a href="#product">{c.nav.product}</a>
            <a href="#story">{c.nav.story}</a>
            <a href="#safety">{c.nav.safety}</a>
            <a href="#parents">{c.nav.parents}</a>
            <a href="#status">{c.nav.status}</a>
            <a href="#faq">{c.nav.faq}</a>
          </nav>
          <div className="nav-end">
            <Franking href={c.nav.otherHref} hrefLang={other} text={c.nav.other} />
            <RegLabel href={demoHref} text={c.nav.demo} code="RD 110001 IN" className="small" />
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <Hero c={c} demoHref={demoHref} />

        <div className="franking-run wrap" role="list">
          {c.proof.map(p => (
            <div className="meter" role="listitem" key={p.k}>
              <svg className="meter-waves" viewBox="0 0 60 40" aria-hidden="true">{[0, 1, 2, 3, 4].map(k => <path key={k} d={`M 0 ${6 + k * 7} q 7.5 -4 15 0 t 15 0 t 15 0 t 15 0`} />)}</svg>
              <span className="meter-k">{p.k}</span>
              <p className="meter-v">{p.v}</p>
            </div>
          ))}
        </div>

        <div className="route-host">
          <PageMotion />

          <section id="product" className="sec paper" data-route="" aria-labelledby="h-product">
            <div className="wrap">
              <Head id="h-product" pin={PIN.product} pinLabel={P} title={c.apps.title} />
              <div className="register">
                {c.apps.items.slice(1).map(a => (
                  <article className="reg-row grid" key={a.tag}>
                    <div className="reg-who">
                      <p className="reg-tag">{a.tag}</p>
                      <h3>{a.title}</h3>
                    </div>
                    <ul className="ruled">{a.points.map(p => <li key={p}>{p}</li>)}</ul>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section id="story" className="sec ground" data-route="" aria-labelledby="h-story">
            <div className="wrap">
              <Head id="h-story" pin={PIN.story} pinLabel={P} title={c.story.title} />
              <div className="sheet perf story-sheet"><TripStory story={c.story} phone={c.phone} /></div>
            </div>
          </section>

          <section id="freshness" className="sec paper" data-route="" aria-labelledby="h-fresh">
            <div className="wrap">
              <Head id="h-fresh" pin={PIN.fresh} pinLabel={P} title={c.fresh.title} body={c.fresh.body} />
              <div className="specimens">
                {c.fresh.demo.map(s => (
                  <div className="specimen" key={s.label}>
                    <Postmark ring={s.label} mid={s.age} foot={c.card.bus} ink={s.tone as Ink} waves={false} />
                    <h3>{s.label}</h3>
                    <p className="spec-age">{s.age}</p>
                    <p>{s.note}</p>
                  </div>
                ))}
              </div>
              <ul className="ticks">{c.fresh.ticks.map(t => <li key={t}>{t}</li>)}</ul>
            </div>
          </section>

          <section id="safety" className="sec ground" data-route="" aria-labelledby="h-safety">
            <div className="wrap">
              <Head id="h-safety" pin={PIN.safety} pinLabel={P} title={c.safety.title} />
              <div className="rules">
                {c.safety.items.map(s => (
                  <article className="rule" key={s.title}>
                    <h3>{s.title}</h3>
                    <p>{s.body}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section id="parents" className="sec paper" data-route="" aria-labelledby="h-parents">
            <div className="wrap">
              <Head id="h-parents" pin={PIN.parents} pinLabel={P} title={c.parents.title} body={c.parents.body} />
              <div className="grid parents-grid">
                <ul className="ruled parent-points">{c.apps.items[0].points.map(p => <li key={p}>{p}</li>)}</ul>
                <div className="parent-lang">
                  <h3>{c.languages.title}</h3>
                  <p className="body">{c.languages.body}</p>
                  <div className="slips" aria-hidden="true">
                    <div className="slip" lang="en"><span className="slip-fr">EN</span><p>{c.languages.sampleEn}</p></div>
                    <div className="slip" lang="hi"><span className="slip-fr">हि</span><p>{c.languages.sampleHi}</p></div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section id="hardware" className="sec ground" data-route="" aria-labelledby="h-hw">
            <div className="wrap">
              <Head id="h-hw" pin={PIN.hardware} pinLabel={P} title={c.hardware.title} />
              <div className="senders grid">
                {c.hardware.items.map(h => (
                  <article className="sender" key={h.tag}>
                    <p className="sender-tag">{h.tag}</p>
                    <h3>{h.title}</h3>
                    <p>{h.body}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section id="status" className="sec paper" data-route="" aria-labelledby="h-status">
            <div className="wrap">
              <Head id="h-status" pin={PIN.status} pinLabel={P} title={c.status.title} body={c.status.body} />
              <div className="board">
                {c.status.cols.map(col => (
                  <div className={`board-col ${col.tone}`} key={col.label}>
                    <Postmark ring={col.label} mid="Traqbus" ink={col.tone as Ink} waves={false} className="board-stamp" />
                    <h3>{col.label}</h3>
                    <ul>{col.items.map(item => <li key={item}>{item}</li>)}</ul>
                  </div>
                ))}
              </div>
              <div id="open" className="grid open-grid">
                <div className="open-text">
                  <h3 id="h-open" className="h3-big">{c.open.title}</h3>
                  <p className="body">{c.open.body}</p>
                  <dl className="practices">
                    {c.open.practices.map(p => (
                      <div className="practice" key={p.k}><dt>{p.k}</dt><dd>{p.v}</dd></div>
                    ))}
                  </dl>
                </div>
                <div className="dispatch">
                  <h3>{c.open.timelineTitle}</h3>
                  <ol>{c.open.timeline.map(t => <li key={t.date}><span className="date-box">{t.date}</span><span>{t.text}</span></li>)}</ol>
                </div>
              </div>
            </div>
          </section>

          <section id="compliance" className="sec ground quiet" data-route="" aria-labelledby="h-comp">
            <div className="wrap">
              <Head id="h-comp" pin={PIN.compliance} pinLabel={P} title={c.compliance.title} body={c.compliance.body} />
            </div>
          </section>

          <section id="faq" className="sec paper" data-route="" aria-labelledby="h-faq">
            <div className="wrap">
              <Head id="h-faq" pin={PIN.faq} pinLabel={P} title={c.faq.title} />
              <div className="faq">
                {c.faq.items.map(f => (
                  <details key={f.q}>
                    <summary><span>{f.q}</span><svg className="fold-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8 h12 M8 2 v12" /></svg></summary>
                    <p>{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>

          <section id="demo" className="sec ground close" data-route="" aria-labelledby="h-demo">
            <div className="wrap">
              <div className="envelope grid">
                <div className="env-address">
                  <p className="to">{c.hero.to}</p>
                  <h2 id="h-demo">{c.demo.title}</h2>
                  <p className="body">{c.demo.body}</p>
                  <Pin code={PIN.demo} label={P} />
                </div>
                <div className="env-act">
                  <Postmark ring={c.nav.demo} mid="Traqbus" foot={c.hero.eyebrow} className="env-stamp" />
                  {CONTACT ? <RegLabel href={demoHref} text={c.nav.demo} code="RD 110003 IN" className="big" /> : <p className="soon">{c.demo.soon}</p>}
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="footer">
        <div className="wrap foot-in">
          <span className="logo"><svg className="logo-mark" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11.5" /><circle cx="14" cy="14" r="4.5" className="logo-dot" /></svg>Traqbus</span>
          <Franking href={c.nav.otherHref} hrefLang={other} text={c.nav.other} />
          <span className="made">{c.footer.made}</span>
        </div>
      </footer>
    </>
  );
}
