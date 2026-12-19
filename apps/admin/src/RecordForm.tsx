// One small form for the school's records: a list of fields, a save button, and what happened.
import { useState, type ReactNode } from 'react';
import { useLang } from './lang.tsx';
import { errorMsg, show, type Msg } from './messages.ts';
import type { AdminKey } from '../../../packages/i18n/src/admin.ts';

export type Field<K extends string> = { name: K; label: AdminKey; type?: string; max?: number; required?: boolean; readOnly?: boolean; options?: [string, string][] };

// Empty boxes are sent as null: the record has no value.
export function RecordForm<K extends string>({ label, fields, value, save, onClose, children }: {
  label: string; fields: Field<K>[]; value: Partial<Record<K, string | null>>; save: (v: Record<K, string | null>) => Promise<unknown>; onClose?: () => void; children?: ReactNode;
}) {
  const { t } = useLang();
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  async function submit() {
    if (busy) return;
    setBusy(true); setError(null); setSaved(false);
    try {
      await save(Object.fromEntries(fields.map(f => [f.name, draft[f.name]?.trim() || null])) as Record<K, string | null>);
      setSaved(true);
    } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  }
  return (
    <form aria-label={label} className="record" onSubmit={e => { e.preventDefault(); void submit(); }}>
      {fields.map(f => {
        const common = { value: draft[f.name] ?? '', required: f.required, onChange: (e: { target: { value: string } }) => { setSaved(false); setDraft({ ...draft, [f.name]: e.target.value }); } };
        return <label key={f.name}>{t(f.label)} {f.options
          ? <select {...common}>{f.options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
          : <input {...common} type={f.type ?? 'text'} maxLength={f.max} readOnly={f.readOnly} />}</label>;
      })}
      {children}
      <span className="actions"><button type="submit" disabled={busy}>{t(busy ? 'status.saving' : 'action.save')}</button>{' '}
        {onClose && <button type="button" onClick={onClose}>{t('action.close')}</button>}{' '}
        <span role="status">{saved ? t('status.saved') : ''}</span></span>
      {error && <p role="alert">{show(t, error)}</p>}
    </form>
  );
}
