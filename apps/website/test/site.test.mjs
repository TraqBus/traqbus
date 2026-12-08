// Runs against the static export (npm run build first). Guards the claims on the public page.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const html = await readFile(new URL('../out/index.html', import.meta.url), 'utf8');
const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');

test('every section and the primary call to action are present', () => {
  for (const id of ['product', 'hardware', 'compliance', 'faq', 'demo']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(text, /Every school bus, live\./);
  assert.match(text, /Book a demo/);
});

test('no unverified or invented claims ship', () => {
  assert.doesNotMatch(text, /\[verify\]/i, 'FAQ draft markers');
  assert.doesNotMatch(text, /AIS-140 (certified|compliant) (app|platform)|makes your buses compliant/i, 'we do not certify compliance');
  assert.doesNotMatch(text, /every change is recorded|trusted by|\d+\+? schools|testimonial/i, 'no customers to cite yet');
  assert.doesNotMatch(html, /@traqbus\.|lorem ipsum/i, 'no made-up contact addresses');
});

test('accessibility basics', () => {
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<nav aria-label="Main"/);
  assert.match(html, /aria-hidden="true"[^>]*class="route-field"|class="route-field"[^>]*aria-hidden="true"/);
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, 'exactly one h1');
});
