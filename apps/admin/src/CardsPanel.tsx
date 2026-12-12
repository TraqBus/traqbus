// Printable boarding cards (ADR 0012). Each card has the roll number and a QR the crew phone
// scans to mark boarding. The QR holds only the opaque student id: no name, no school.
import { useState } from 'react';
import QRCode from 'qrcode';
import { cardPayload } from '../../../packages/api-client/src/boarding.ts';
import type { Student } from './api.ts';
import { useLang } from './lang.tsx';

type Card = { studentId: string; rosterNumber: string; qr: string };

export function CardsPanel({ students }: { students: Student[] }) {
  const { t } = useLang();
  const [filter, setFilter] = useState('');
  const [cards, setCards] = useState<Card[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const chosen = students.filter(s => !filter.trim() || s.rosterNumber.includes(filter.trim()));

  async function prepare() {
    setBusy(true); setError(false);
    try {
      setCards(await Promise.all(chosen.map(async s => ({
        studentId: s.studentId, rosterNumber: s.rosterNumber,
        // SVG: sharp at any print size, and no canvas needed.
        qr: 'data:image/svg+xml;utf8,' + encodeURIComponent(await QRCode.toString(cardPayload(s.studentId), { type: 'svg', errorCorrectionLevel: 'M', margin: 2 })),
      }))));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={t('cards.title')} style={{ marginTop: 32 }}>
      <style>{`@media print {
        body * { visibility: hidden; }
        #boarding-cards, #boarding-cards * { visibility: visible; }
        #boarding-cards { position: absolute; left: 0; top: 0; }
      }`}</style>
      <h2>{t('cards.title')}</h2>
      <p style={{ color: '#6b7280', marginTop: 0 }}>{t('cards.help')}</p>
      <label>{t('cards.filter')} <input value={filter} onChange={e => { setFilter(e.target.value); setCards(null); }} /></label>{' '}
      <button type="button" onClick={() => void prepare()} disabled={busy || chosen.length === 0}>
        {busy ? t('cards.preparing') : t(chosen.length === 1 ? 'cards.prepare.one' : 'cards.prepare.many', { n: chosen.length })}
      </button>
      {cards && <>{' '}<button type="button" onClick={() => window.print()}>{t('cards.print')}</button></>}
      {error && <p role="alert" style={{ color: '#b91c1c' }}>{t('cards.failed')}</p>}
      {cards && (
        <div id="boarding-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 200px)', gap: 12, marginTop: 16 }}>
          {cards.map(c => (
            <figure key={c.studentId} style={{ border: '1px dashed #9ca3af', borderRadius: 8, padding: 8, margin: 0, textAlign: 'center', breakInside: 'avoid' }}>
              <img src={c.qr} alt={t('cards.qrAlt', { roll: c.rosterNumber })} width={160} height={160} />
              <figcaption style={{ fontWeight: 700 }}>{t('cards.roll', { roll: c.rosterNumber })}</figcaption>
              <div style={{ fontSize: 11, color: '#6b7280' }}>{t('cards.show')}</div>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
