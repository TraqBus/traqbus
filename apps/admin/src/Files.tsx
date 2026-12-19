// Papers kept with a bus or a staff member, and the photos sent with a complaint or an issue.
import { useState } from 'react';
import { FILE_ACCEPT, readyFile, saveBlob } from '../../../packages/ui/file.ts';
import { ops, type FileRef, type Identity, type StoredFile } from './api.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';

export function FileLinks({ identity, files }: { identity: Identity; files: FileRef[] }) {
  const { t } = useLang();
  const [error, setError] = useState<Msg | null>(null);
  if (!files.length) return null;
  return (
    <p>{files.map(f => (
      <button key={f.id} type="button" onClick={() => { setError(null); ops.openFile(identity, f.id).then(b => saveBlob(b, f.label), e => setError(errorMsg(e))); }}>{t('file.download', { name: f.label })}</button>
    ))} {error && <span role="alert">{show(t, error)}</span>}</p>
  );
}

// Read when opened: most buses are never looked at in a session.
export function Papers({ identity, kind, ownerId, name }: { identity: Identity; kind: 'vehicle' | 'staff'; ownerId: string; name: string }) {
  const { t } = useLang();
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(work?: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await work?.(); setFiles(await ops.listFiles(identity, kind, ownerId)); } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  }
  async function add(file: File | undefined) {
    if (!file) return;
    const ready = await readyFile(file);
    if (!ready) { setError(msg('file.refused')); return; }
    await run(() => ops.uploadFile(identity, { ownerKind: kind, ownerId, ...ready }));
  }
  return (
    <details onToggle={e => { if (e.currentTarget.open && !files) void run(); }}>
      <summary>{t('file.papers')}</summary>
      {error && <p role="alert">{show(t, error)}</p>}
      {!files && busy && <p>{t('status.loading')}</p>}
      {files?.length === 0 && <p className="muted">{t('file.none')}</p>}
      {files && files.length > 0 && (
        <ul className="rows">{files.map(f => (
          <li key={f.id}><span className="row-main">{f.label} <small>{Math.max(1, Math.round(f.size / 1024))} KB</small></span>
            <FileLinks identity={identity} files={[f]} />
            <button type="button" disabled={busy} aria-label={t('file.deleteLabel', { name: f.label })}
              onClick={() => { if (window.confirm(t('file.deleteConfirm', { name: f.label }))) void run(() => ops.deleteFile(identity, f.id)); }}>{t('action.delete')}</button></li>
        ))}</ul>
      )}
      <label className="field">{t('file.add', { name })} <input type="file" accept={FILE_ACCEPT} disabled={busy} onChange={e => { const input = e.currentTarget; void add(input.files?.[0]).finally(() => { input.value = ''; }); }} /></label>
      <small>{t('file.hint')}</small>
    </details>
  );
}
