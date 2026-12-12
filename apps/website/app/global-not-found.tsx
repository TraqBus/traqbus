import './globals.css';
import { CONTENT } from './content';

// The site's 404 page (static export writes it as 404.html). With one root layout per language,
// Next renders this outside both, so it brings its own html, language and styles. Links to both.
export default function GlobalNotFound() {
  const en = CONTENT.en.notFound;
  const hi = CONTENT.hi.notFound;
  return (
    <html lang="en">
      <body>
        <main id="main" className="section final" style={{ paddingTop: 160 }}>
          <h1 style={{ fontSize: 'clamp(32px, 5vw, 56px)' }}>{en.title}</h1>
          <p className="body" lang="hi">{hi.title}</p>
          <div className="cta-row">
            <a className="btn" href="/">{en.home}</a>
            <a className="btn btn-ghost" href="/hi/" lang="hi">{hi.home}</a>
          </div>
        </main>
      </body>
    </html>
  );
}
