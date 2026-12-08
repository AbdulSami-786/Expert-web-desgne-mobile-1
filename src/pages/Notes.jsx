// Notes — a shared notebook with an amount on each line.
//
// Each entry is a note plus a payment: "+" (in) or "−" (out). The footer shows the
// running total and stays on screen while the entries scroll.
//
// Entries are saved in the Google Sheet's own "Notes" tab, so every user sees the same list.
// The page is still deliberately NOT connected to anything else: the amounts are never read by
// bills, accounts, cash in hand, sales, the profit report, the activity log or any other page.
// The only things that touch `data.notes` are this page and the Sheet.

import { useMemo, useState } from 'react';
import { Plus, NotebookPen, Save, Trash2, Pencil, UploadCloud, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { useBackendFeature } from '../lib/useBackendFeature';
import OutdatedBackend from '../components/OutdatedBackend';
import {
  Card, Button, Modal, Confirm, Empty, PageHead, SearchBar, Field, Input, Textarea,
} from '../components/ui';
import { money, fmtDate, norm, todayISO, r2 } from '../lib/format';
import { printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';
import { printNoteSlip, printNotesList } from '../lib/slipPrint';

// Where the first version of this page kept its notes (this browser only). Anything still there is
// offered for upload to the shared list, once.
const OLD_LOCAL_KEY = 'ewd_notes_standalone';

function oldLocalNotes() {
  try {
    const v = JSON.parse(localStorage.getItem(OLD_LOCAL_KEY) || '[]');
    return Array.isArray(v) ? v.filter((n) => n && String(n.text || '').trim() && Number(n.amount) > 0) : [];
  } catch { return []; }
}

const textOf = (n) => String(n.text ?? '');

export default function Notes() {
  usePrintShortcut(() => onPDF());
  const { data, settings, mutate, toast } = useApp();
  const support = useBackendFeature('saveNote');
  const outdated = support.state === 'old';
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);   // null | 'new' | entry
  const [deleting, setDeleting] = useState(null);
  const [leftover, setLeftover] = useState(oldLocalNotes);
  const [uploading, setUploading] = useState(false);

  const notes = data.notes || [];

  const sorted = useMemo(() => [...notes].sort((a, b) => String(b.date).localeCompare(String(a.date))
    || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), [notes]);

  const rows = useMemo(() => {
    const term = norm(q);
    return sorted.filter((n) => !term || norm(textOf(n)).includes(term) || String(n.amount).includes(term));
  }, [sorted, q]);

  const totalIn  = useMemo(() => r2(rows.reduce((s, n) => s + (n.type === 'out' ? 0 : Number(n.amount) || 0), 0)), [rows]);
  const totalOut = useMemo(() => r2(rows.reduce((s, n) => s + (n.type === 'out' ? Number(n.amount) || 0 : 0), 0)), [rows]);
  const net = r2(totalIn - totalOut);

  const save = async (entry) => {
    try {
      await mutate(() => api.saveNote(entry), entry.id ? 'Note updated' : 'Note added');
      setEditing(null);
    } catch { /* toast shown */ }
  };

  const doDelete = async () => {
    const n = deleting;
    try {
      await mutate(() => api.deleteNote(n.id), 'Note deleted');
    } catch { /* toast shown */ } finally { setDeleting(null); }
  };

  // One-time move of the notes the first version kept in this browser into the shared list.
  const uploadLeftover = async () => {
    if (uploading) return;
    setUploading(true);
    try {
      for (const n of leftover) {
        await api.saveNote({
          text: String(n.text), amount: Number(n.amount), type: n.type === 'out' ? 'out' : 'in', date: n.date,
        });
      }
      localStorage.removeItem(OLD_LOCAL_KEY);
      const count = leftover.length;
      setLeftover([]);
      await mutate(async () => {}, `${count} note${count === 1 ? '' : 's'} uploaded`);
    } catch (err) {
      toast(err?.message || 'Upload failed', 'error');
    } finally { setUploading(false); }
  };

  // The PDF is the full list (every entry, whatever is typed in the search box) with its totals.
  const onPDF = () => {
    if (!sorted.length) { toast('There are no notes to download yet', 'info'); return; }
    const inTotal = r2(sorted.reduce((s, n) => s + (n.type === 'out' ? 0 : Number(n.amount) || 0), 0));
    const outTotal = r2(sorted.reduce((s, n) => s + (n.type === 'out' ? Number(n.amount) || 0 : 0), 0));
    const total = r2(inTotal - outTotal);
    printReport({
      title: 'Notes', subtitle: `${sorted.length} ${sorted.length === 1 ? 'entry' : 'entries'}`, shopName: settings.shopName,
      headers: ['Date', 'Note', { label: 'Payment In (+)', align: 'r' }, { label: 'Payment Out (−)', align: 'r' }],
      rows: sorted.map((n) => [
        fmtDate(n.date), textOf(n),
        n.type === 'out' ? '' : money(n.amount),
        n.type === 'out' ? money(n.amount) : '',
      ]),
      totals: ['', 'Total', money(inTotal), money(outTotal)],
      meta: [`Net total: ${total < 0 ? '−' : ''}${money(Math.abs(total))}`],
    });
  };

  // Every entry (whatever is typed in the search box) as one slip on the portable printer.
  const onSlip = () => {
    if (!sorted.length) { toast('There are no notes to print yet', 'info'); return; }
    printNotesList(settings, sorted);
  };

  const actions = (n) => (
    <>
      <button className="btn btn-ghost btn-sm" title="Print this note on the portable printer"
              aria-label="Print this note" onClick={() => printNoteSlip(settings, n)}>
        <Printer size={14} />
      </button>
      <button className="btn btn-sm" title="Edit this note" onClick={() => setEditing(n)} disabled={outdated}>
        <Pencil size={14} /> Edit
      </button>
      <button className="btn btn-ghost btn-sm" title="Delete this note" onClick={() => setDeleting(n)} disabled={outdated}>
        <Trash2 size={14} color="var(--danger)" />
      </button>
    </>
  );
  const amountCell = (n) => (
    <span style={{ color: n.type === 'out' ? 'var(--danger)' : 'var(--success)', fontWeight: 700 }}>
      {n.type === 'out' ? '−' : '+'} {money(n.amount)}
    </span>
  );

  return (
    <>
      <PageHead title="Notes" subtitle={`${notes.length} ${notes.length === 1 ? 'entry' : 'entries'} · shared with all users · not linked to any report`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search notes…" />
        <Button icon={Printer} onClick={onSlip} disabled={!sorted.length}
                title="Print every note on the portable printer (slip size)">Slip</Button>
        <Button icon={Printer} onClick={onPDF} disabled={!sorted.length}>PDF</Button>
        <Button variant="primary" icon={Plus} onClick={() => setEditing('new')} disabled={outdated}>Add Note</Button>
      </PageHead>

      {outdated && <OutdatedBackend what="Notes" onRecheck={support.recheck} />}

      {leftover.length > 0 && !outdated && (
        <div className="row mb-2" style={{
          gap: 10, flexWrap: 'wrap', padding: '10px 12px', background: 'var(--surface)',
          border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', fontSize: 13,
        }}>
          <span style={{ flex: 1, minWidth: 220 }}>
            {leftover.length} note{leftover.length === 1 ? '' : 's'} saved only on this device from before.
            Upload {leftover.length === 1 ? 'it' : 'them'} so everyone can see {leftover.length === 1 ? 'it' : 'them'}.
          </span>
          <Button icon={UploadCloud} onClick={uploadLeftover} loading={uploading}>Upload to shared Notes</Button>
        </div>
      )}

      <Card tight>
        {!rows.length ? (
          <Empty icon={NotebookPen} title={q ? 'No matching notes' : 'No notes yet'}
                 message={q ? `Nothing matches "${q}".`
                   : 'Write a note and add a payment in (+) or out (−). Everyone sees the same list and the total is shown at the bottom. Nothing here affects any other page.'}
                 action={!q && !outdated ? <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>Add your first note</Button> : null} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr><th>Date</th><th>Note</th><th className="r">Payment</th><th style={{ width: 170 }}></th></tr>
                </thead>
                <tbody>
                  {rows.map((n) => (
                    <tr key={n.id}>
                      <td className="nowrap">{fmtDate(n.date)}</td>
                      <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{textOf(n) || <span className="muted">—</span>}</td>
                      <td className="r nowrap">{amountCell(n)}</td>
                      <td><div className="row-actions" style={{ opacity: 1 }}>{actions(n)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((n) => (
                <div key={n.id} className="mcard">
                  <div className="top">
                    <span className="name" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{textOf(n) || 'Note'}</span>
                    <span className="amt">{amountCell(n)}</span>
                  </div>
                  <div className="meta">
                    <span>{fmtDate(n.date)}</span>
                    {n.createdBy && <span>by {n.createdBy}</span>}
                    <span className="spacer" />
                    <div className="row-actions" style={{ opacity: 1 }}>{actions(n)}</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* Total — sticks to the bottom of the screen while the entries scroll */}
      <div className="notes-total">
        <div><span className="lbl">Payment In (+)</span><span className="val in">{money(totalIn)}</span></div>
        <div><span className="lbl">Payment Out (−)</span><span className="val out">{money(totalOut)}</span></div>
        <div className="grand"><span className="lbl">Total{q ? ' (filtered)' : ''}</span>
          <span className="val">{net < 0 ? '−' : ''}{money(Math.abs(net))}</span></div>
      </div>

      <NoteModal key={editing && editing !== 'new' ? editing.id : editing ? 'new' : 'closed'}
                 entry={editing} onClose={() => setEditing(null)} onSave={save} />

      <Confirm open={Boolean(deleting)} title="Delete this note?" danger confirmLabel="Delete"
               message={deleting ? `"${(textOf(deleting) || 'Note').slice(0, 60)}" (${deleting.type === 'out' ? '−' : '+'} ${money(deleting.amount)}) will be removed for every user.` : ''}
               onConfirm={doDelete} onCancel={() => setDeleting(null)} />
    </>
  );
}

function NoteModal({ entry, onClose, onSave }) {
  const [busy, setBusy] = useState(false);
  const open = Boolean(entry);
  const isEdit = open && entry !== 'new';
  const [f, setF] = useState(() => (isEdit
    ? { text: String(entry.text ?? ''), amount: String(entry.amount ?? ''), type: entry.type === 'out' ? 'out' : 'in', date: entry.date || todayISO() }
    : { text: '', amount: '', type: 'in', date: todayISO() }));
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const valid = f.text.trim() && Number(f.amount) > 0;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onSave({
        ...(isEdit ? { id: entry.id } : {}),
        text: f.text.trim(), amount: r2(Number(f.amount)), type: f.type, date: f.date,
      });
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title={isEdit ? 'Edit Note' : 'Add Note'} onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} loading={busy} disabled={!valid}>
                 {isEdit ? 'Save' : 'Add Note'}
               </Button>
             </>
           }>
      <Field label="Note">
        <Textarea value={f.text} onChange={set('text')} rows={3} autoFocus placeholder="Write your note…" />
      </Field>
      <Field label="Payment">
        <div className="row" style={{ gap: 8 }}>
          <Button style={{ flex: 1 }} variant={f.type === 'in' ? 'primary' : undefined}
                  onClick={() => setF((x) => ({ ...x, type: 'in' }))}>+ In</Button>
          <Button style={{ flex: 1 }} variant={f.type === 'out' ? 'primary' : undefined}
                  onClick={() => setF((x) => ({ ...x, type: 'out' }))}>− Out</Button>
        </div>
      </Field>
      <div className="form-grid">
        <Field label="Amount">
          <Input type="number" min="0" step="any" value={f.amount} onChange={set('amount')} placeholder="0"
                 onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) submit(); }} />
        </Field>
        <Field label="Date">
          <Input type="date" value={f.date} onChange={set('date')} />
        </Field>
      </div>
    </Modal>
  );
}
