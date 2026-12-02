// Notes — a free-standing notebook with an amount on each line.
//
// Each entry is a note plus a payment: "+" (in) or "−" (out). The footer shows the
// running total and stays on screen while the entries scroll.
//
// This page is deliberately NOT connected to anything else in the app. It keeps its
// own list in this device's browser storage under its own key — it never reads or
// writes bills, accounts, cash in hand, the profit report, sales, backups or sync.

import { useEffect, useMemo, useState } from 'react';
import { Plus, NotebookPen, Save, Trash2, Pencil } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Card, Button, Modal, Confirm, Empty, PageHead, SearchBar, Field, Input, Textarea,
} from '../components/ui';
import { money, fmtDate, norm, todayISO, r2 } from '../lib/format';

const STORE_KEY = 'ewd_notes_standalone';

function loadNotes() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

const newId = () => `n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
/** Signed amount of an entry: in = +, out = −. */
const signed = (n) => (n.type === 'out' ? -1 : 1) * (Number(n.amount) || 0);

export default function Notes() {
  const { toast } = useApp();
  const [notes, setNotes] = useState(loadNotes);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);   // null | 'new' | entry
  const [deleting, setDeleting] = useState(null);

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(notes)); }
    catch { toast('Could not save notes on this device (storage full or blocked)', 'error'); }
  }, [notes]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const term = norm(q);
    return notes
      .filter((n) => !term || norm(n.text).includes(term) || String(n.amount).includes(term))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.createdAt || 0) - (a.createdAt || 0));
  }, [notes, q]);

  const totalIn  = useMemo(() => r2(rows.reduce((s, n) => s + (n.type === 'out' ? 0 : Number(n.amount) || 0), 0)), [rows]);
  const totalOut = useMemo(() => r2(rows.reduce((s, n) => s + (n.type === 'out' ? Number(n.amount) || 0 : 0), 0)), [rows]);
  const net = r2(totalIn - totalOut);

  const save = (entry) => {
    setNotes((all) => (entry.id
      ? all.map((n) => (n.id === entry.id ? { ...n, ...entry } : n))
      : [...all, { ...entry, id: newId(), createdAt: Date.now() }]));
    toast(entry.id ? 'Note updated' : 'Note added', 'success');
    setEditing(null);
  };

  const doDelete = () => {
    setNotes((all) => all.filter((n) => n.id !== deleting.id));
    setDeleting(null);
    toast('Note deleted');
  };

  const actions = (n) => (
    <>
      <button className="btn btn-sm" title="Edit this note" onClick={() => setEditing(n)}>
        <Pencil size={14} /> Edit
      </button>
      <button className="btn btn-ghost btn-sm" title="Delete this note" onClick={() => setDeleting(n)}>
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
      <PageHead title="Notes" subtitle={`${notes.length} ${notes.length === 1 ? 'entry' : 'entries'} · private to this page, not linked to any report`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search notes…" />
        <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>Add Note</Button>
      </PageHead>

      <Card tight>
        {!rows.length ? (
          <Empty icon={NotebookPen} title={q ? 'No matching notes' : 'No notes yet'}
                 message={q ? `Nothing matches "${q}".`
                   : 'Write a note and add a payment in (+) or out (−). The total is shown at the bottom. Nothing here affects any other page.'}
                 action={!q ? <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>Add your first note</Button> : null} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr><th>Date</th><th>Note</th><th className="r">Payment</th><th style={{ width: 130 }}></th></tr>
                </thead>
                <tbody>
                  {rows.map((n) => (
                    <tr key={n.id}>
                      <td className="nowrap">{fmtDate(n.date)}</td>
                      <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.text || <span className="muted">—</span>}</td>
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
                    <span className="name" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.text || 'Note'}</span>
                    <span className="amt">{amountCell(n)}</span>
                  </div>
                  <div className="meta">
                    <span>{fmtDate(n.date)}</span>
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
               message={deleting ? `"${(deleting.text || 'Note').slice(0, 60)}" (${deleting.type === 'out' ? '−' : '+'} ${money(deleting.amount)}) will be removed from the total.` : ''}
               onConfirm={doDelete} onCancel={() => setDeleting(null)} />
    </>
  );
}

function NoteModal({ entry, onClose, onSave }) {
  const open = Boolean(entry);
  const isEdit = open && entry !== 'new';
  const [f, setF] = useState(() => (isEdit
    ? { text: entry.text || '', amount: String(entry.amount ?? ''), type: entry.type === 'out' ? 'out' : 'in', date: entry.date || todayISO() }
    : { text: '', amount: '', type: 'in', date: todayISO() }));
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const valid = f.text.trim() && Number(f.amount) > 0;

  const submit = () => {
    if (!valid) return;
    onSave({ ...(isEdit ? { id: entry.id } : {}), text: f.text.trim(), amount: r2(Number(f.amount)), type: f.type, date: f.date });
  };

  return (
    <Modal open={open} title={isEdit ? 'Edit Note' : 'Add Note'} onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} disabled={!valid}>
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
