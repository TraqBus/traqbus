// Runs against the static export (npm run build first). Guards the claims on the public page, in
// both languages.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const page = async path => {
  const html = await readFile(new URL(`../out/${path}`, import.meta.url), 'utf8');
  return { html, text: html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ') };
};
const en = await page('index.html');
const hi = await page('hi/index.html');

test('every section and the primary call to action are present, in both languages', () => {
  for (const { html } of [en, hi]) {
    for (const id of ['story', 'schools', 'status', 'faq', 'demo']) assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(en.text, /Every school bus, live/);
  // The demo action says what is true: booking once a contact is configured, otherwise "soon".
  assert.match(en.text, /Book a demo|Demo requests open soon/);
  assert.match(hi.text, /हर स्कूल बस, लाइव/);
  assert.match(hi.text, /डेमो बुक करें|डेमो के अनुरोध जल्द खुलेंगे/);
});

test('no unverified or invented claims ship', () => {
  for (const { html, text } of [en, hi]) {
    assert.doesNotMatch(text, /\[verify\]/i, 'FAQ draft markers');
    assert.doesNotMatch(text, /AIS-140 (certified|compliant) (app|platform)|makes your buses compliant/i, 'we do not certify compliance');
    assert.doesNotMatch(text, /every change is recorded|trusted by|\d+\+? schools|testimonial/i, 'no customers to cite yet');
    assert.doesNotMatch(html, /@traqbus\.|lorem ipsum/i, 'no made-up contact addresses');
    assert.doesNotMatch(text, /[—–]/, 'plain copy: no dashes');
    assert.doesNotMatch(text, /AIS[- ]?140/i, 'HoE 2026-12-24: say phone or 2G GPS tracker, not AIS-140');
  }
  // The first screen is an example and has to say so.
  assert.match(en.text, /Example bus, made-up data/);
  assert.match(hi.text, /उदाहरण बस, काल्पनिक डेटा/);
  // Not live anywhere yet, and panic is untried on real units: the page must say so.
  assert.match(en.text, /Once the office acknowledges it[\s\S]*built but not yet tried on real panic units/);
  assert.match(en.text, /not running at a school yet/);
  assert.match(hi.text, /अभी किसी स्कूल में नहीं चल रहा/);
});

test('accessibility basics', () => {
  assert.match(en.html, /<nav aria-label="Main"/);
  assert.match(hi.html, /<nav aria-label="मुख्य मेन्यू"/);
  assert.match(en.html, /<html lang="en"/);
  assert.match(hi.html, /<html lang="hi"/);
  for (const { html } of [en, hi]) {
    assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, 'exactly one h1');
  }
  assert.match(en.html, /href="\/hi\/"[^>]*hrefLang="hi"|hrefLang="hi"[^>]*href="\/hi\/"/i, 'link to the Hindi page');
});

test('the Hindi page has the same shape as the English one', async () => {
  const { CONTENT } = await import('../app/content.ts');
  const shape = v => Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;
  assert.deepEqual(shape(CONTENT.hi), shape(CONTENT.en));
});
