// Printable boarding cards (ADR 0012). Each card has the roll number and a QR the crew phone
// scans to mark boarding. The QR holds only the opaque student id: no name, no school.
import { useState } from 'react';
import QRCode from 'qrcode';
import { cardPayload } from '../../../packages/api-client/src/boarding.ts';
import type { Student } from './api.ts';

type Card = { studentId: string; rosterNumber: string; qr: string };

export function CardsPanel({ students }: { students: Student[] }) {
  const [filter, setFilter] = useState('');
  const [cards, setCards] = useState<Card[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = students.filter(s => !filter.trim() || s.rosterNumber.includes(filter.trim()));

  async function prepare() {
    setBusy(true); setError('');
    try {
      setCards(await Promise.all(chosen.map(async s => ({
        studentId: s.studentId, rosterNumber: s.rosterNumber,
        // SVG: sharp at any print size, and no canvas needed.
        qr: 'data:image/svg+xml;utf8,' + encodeURIComponent(await QRCode.toString(cardPayload(s.studentId), { type: 'svg', errorCorrectionLevel: 'M', margin: 2 })),
      }))));
    } catch {
      setError('Could not make the cards. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Boarding cards" style={{ marginTop: 32 }}>
      <style>{`@media print {
        body * { visibility: hidden; }
        #boarding-cards, #boarding-cards * { visibility: visible; }
        #boarding-cards { position: absolute; left: 0; top: 0; }
      }`}</style>
      <h2>Boarding cards</h2>
      <p style={{ color: '#6b7280', marginTop: 0 }}>
        Print a card for each student. The bus crew scans it to mark boarding and drop-off. The card shows only the roll number.
      </p>
      <label>Roll number contains <input value={filter} onChange={e => { setFilter(e.target.value); setCards(null); }} /></label>{' '}
      <button type="button" onClick={() => void prepare()} disabled={busy || chosen.length === 0}>
        {busy ? 'Preparing…' : `Prepare ${chosen.length} card${chosen.length === 1 ? '' : 's'}`}
      </button>
      {cards && <>{' '}<button type="button" onClick={() => window.print()}>Print</button></>}
      {error && <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>}
      {cards && (
        <div id="boarding-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 200px)', gap: 12, marginTop: 16 }}>
          {cards.map(c => (
            <figure key={c.studentId} style={{ border: '1px dashed #9ca3af', borderRadius: 8, padding: 8, margin: 0, textAlign: 'center', breakInside: 'avoid' }}>
              <img src={c.qr} alt={`Boarding card QR for roll ${c.rosterNumber}`} width={160} height={160} />
              <figcaption style={{ fontWeight: 700 }}>Roll {c.rosterNumber}</figcaption>
              <div style={{ fontSize: 11, color: '#6b7280' }}>Show this to the bus crew</div>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
