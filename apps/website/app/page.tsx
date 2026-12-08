import { FreshnessDemo, RevealOnScroll } from './components/Motion';
import { RouteField } from './components/RouteField';

// Contact comes from build config; we do not publish an address we have not set up.
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
const demoHref = CONTACT ? `mailto:${CONTACT}?subject=Traqbus%20demo` : '#demo';

const APPS = [
  { tag: 'Parents', title: 'The bus, live. Or an honest "delayed".', body: 'A live map during your child\'s trip, an alert when the bus starts, and a clear label the moment the signal drops. No stale point is ever shown as live.' },
  { tag: 'Crew', title: 'Start trip. Drive. End trip.', body: 'Tracking keeps running with the screen off. In a dead zone, positions queue on the phone and upload in order when the signal returns.' },
  { tag: 'Schools', title: 'One view of every route.', body: 'Publish trips, assign crew and vehicles, and see which buses are live. Trips, crew assignments and positions are time-stamped for the questions that come later.' },
];

const PROOF = [
  { k: '30 s', v: 'After 30 seconds with no update, parents see "Signal delayed" instead of a frozen bus.' },
  { k: 'Offline', v: 'Positions captured in a dead zone are stored on the crew phone and uploaded in order when the signal returns.' },
  { k: '1', v: 'Declared source per trip: crew phone or bus GPS unit, never a silent mix.' },
];

const FAQ = [
  { q: 'Do we need to install GPS hardware?', a: 'No. A phone carried by the attendant or the driver is enough. If your buses already have an AIS-140 tracker, Traqbus can use its data instead, so you do not pay for a second device.' },
  { q: 'Does Traqbus make our buses AIS-140 compliant?', a: 'No. Where your state requires a certified tracker and panic button, you still need one. Traqbus reads that device\'s data and keeps the records that help you show what happened on each trip.' },
  { q: 'What happens with no mobile signal?', a: 'The crew phone keeps every position and uploads it when the signal returns. Meanwhile parents see "Signal delayed", never an old position presented as live.' },
  { q: 'Who can see my child\'s bus?', a: 'Only the guardians the school links to your child, and only during your child\'s trip. Before a trip starts and after it ends, no location is shown.' },
  { q: 'What if a phone is lost or a staff member leaves?', a: 'The school removes their access and their login stops working immediately.' },
];

export default function Home() {
  return (
    <>
      <RevealOnScroll />
      <header className="nav">
        <a href="#top" className="logo" aria-label="Traqbus home"><span className="logo-mark" aria-hidden="true" />Traqbus</a>
        <nav aria-label="Main">
          <a href="#product">Product</a>
          <a href="#hardware">Hardware</a>
          <a href="#compliance">Compliance</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a className="btn btn-small" href={demoHref}>Book a demo</a>
      </header>

      <main id="top">
        <section className="hero">
          <RouteField />
          <div className="hero-glow" aria-hidden="true" />
          <div className="hero-inner">
            <p className="eyebrow"><span className="live-dot" aria-hidden="true" />School bus tracking for India</p>
            <h1>Every school bus, live.<br /><span className="grad">Honestly.</span></h1>
            <p className="lede">Parents see where the bus is, and when we do not know, we say so. Track with a crew phone or the AIS-140 unit your buses already carry.</p>
            <div className="cta-row">
              <a className="btn" href={demoHref}>Book a demo</a>
              <a className="btn btn-ghost" href="#product">See how it works</a>
            </div>
          </div>
        </section>

        <section className="proof reveal" aria-label="What we guarantee">
          {PROOF.map(p => (
            <div className="proof-item" key={p.k}><span className="proof-k">{p.k}</span><p>{p.v}</p></div>
          ))}
        </section>

        <section id="product" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">Three apps, one source of truth</p>
            <h2>Built for the people on and around the bus.</h2>
          </div>
          <div className="cards">
            {APPS.map((a, i) => (
              <article className="card reveal" style={{ transitionDelay: `${i * 90}ms` }} key={a.tag}>
                <p className="tag">{a.tag}</p>
                <h3>{a.title}</h3>
                <p>{a.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section split">
          <div className="reveal">
            <p className="eyebrow">No lying maps</p>
            <h2>Freshness is a feature.</h2>
            <p className="body">Most tracking apps keep showing the last point they received, and a bus stuck in a dead zone looks like a bus stopped at a signal. Traqbus shows every update with its age. When updates stop, the status changes, so parents and schools always know how much to trust what they see.</p>
            <ul className="ticks">
              <li>Live, Signal delayed, Waiting and Completed, nothing in between</li>
              <li>Age on every update, counted on the server</li>
              <li>No location before or after the trip</li>
            </ul>
          </div>
          <div className="reveal demo-wrap"><FreshnessDemo /></div>
        </section>

        <section id="hardware" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">Hardware optional</p>
            <h2>Use the phone. Or the tracker you already paid for.</h2>
          </div>
          <div className="cards two">
            <article className="card reveal">
              <p className="tag">Phone</p>
              <h3>Start tomorrow</h3>
              <p>Install the crew app on the attendant&apos;s Android phone. Background tracking, an offline queue and battery-aware updates are built in.</p>
            </article>
            <article className="card reveal" style={{ transitionDelay: '90ms' }}>
              <p className="tag">AIS-140 and GPS vendors</p>
              <h3>Bring your own device</h3>
              <p>Point your AIS-140 unit&apos;s second server at Traqbus, or push from your GPS vendor over HTTPS. Your state backend keeps receiving its data as before.</p>
            </article>
          </div>
        </section>

        <section id="compliance" className="section compliance reveal">
          <p className="eyebrow">Compliance, documented</p>
          <h2>When someone asks what happened on that trip, you have the answer.</h2>
          <p className="body">Transport rules for schools keep tightening: AIS-140 tracking and panic buttons under the motor vehicle rules, board guidelines on transport safety, and state rules on records and reporting. Traqbus keeps a time-stamped record of trips, crew, vehicles and locations, so your transport office can show its work. Automated state reports are on our roadmap.</p>
        </section>

        <section id="faq" className="section">
          <div className="section-head reveal">
            <p className="eyebrow">Questions</p>
            <h2>Straight answers.</h2>
          </div>
          <div className="faq">
            {FAQ.map(f => (
              <details className="reveal" key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="demo" className="section final reveal">
          <h2>See it on a real route.</h2>
          <p className="body">We are onboarding a small number of pilot schools. We will set up your routes, train your crew and run it with you for a term.</p>
          {CONTACT ? <a className="btn" href={demoHref}>Book a demo</a> : <p className="muted">Demo requests open shortly.</p>}
        </section>
      </main>

      <footer className="footer">
        <span className="logo"><span className="logo-mark" aria-hidden="true" />Traqbus</span>
        <span className="muted">Made in India for Indian schools.</span>
      </footer>
    </>
  );
}
