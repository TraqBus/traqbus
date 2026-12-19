import './globals.css';
import { CONTENT } from './content';
import { fontVars } from './fonts';

// The site's 404 page (static export writes it as 404.html). With one root layout per language,
// Next renders this outside both, so it brings its own html, language and styles. Links to both.
export default function GlobalNotFound() {
  const en = CONTENT.en.notFound;
  const hi = CONTENT.hi.notFound;
  return (
    <html lang="en" className={fontVars}>
      <body>
        <main id="main" className="wrap lost">
          <h1>{en.title}</h1>
          <p className="body" lang="hi">{hi.title}</p>
          <div className="lost-links">
            <a className="textlink" href="/">{en.home}</a>
            <a className="textlink" href="/hi/" lang="hi">{hi.home}</a>
          </div>
        </main>
      </body>
    </html>
  );
}
