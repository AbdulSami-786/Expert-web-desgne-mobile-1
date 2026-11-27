// Assets (FR-35) — business assets and their value, feeding the Balance Sheet.

import { useMemo, useState } from 'react';
import { Plus, Building2, Download, Save, Printer, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  Card, Button, Modal, Empty, PageHead, SearchBar, Money, Field, Input, Stat, Textarea, Confirm,
} from '../components/ui';
import { money, fmtDate, norm, todayISO, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';

export default function Assets() {
  usePrintShortcut(() => onPDF());
  const { data, settings, toast, mutate, isAdmin } = useApp();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const doDelete = async () => {
    const a = deleting;
    setDeleting(null);
    try {
      await mutate(() => api.deleteAsset(a.id), `Asset "${a.name}" deleted`);
    } catch { /* toast shown */ }
  };

  const delBtn = (a) => (isAdmin ? (
    <button className="btn btn-ghost btn-sm" title="Delete this asset" style={{ color: 'var(--danger)' }}
            onClick={() => setDeleting(a)}>
      <Trash2 size={14} />
    </button>
  ) : null);

  const rows = useMemo(() => {
    const term = norm(q);
    return data.assets
      .filter((a) => !term || norm(a.name).includes(term) || norm(a.note).includes(term))
      .sort((a, b) => Number(b.value) - Number(a.value));
  }, [data.assets, q]);

  const total = useMemo(() => r2(rows.reduce((s, a) => s + (Number(a.value) || 0), 0)), [rows]);

  const onExcel = () => {
    exportExcel('Assets',
      ['Asset', 'Value', 'Date Acquired', 'Note'],
      rows.map((a) => [a.name, Number(a.value).toFixed(2), fmtDate(a.date), a.note || '']),
      [`${settings.shopName} — Assets`, `Total asset value: ${money(total)}`]);
    toast('Assets exported');
  };

  const onPDF = () => printReport({
    title: 'Assets', subtitle: `${rows.length} assets worth ${money(total)}`, shopName: settings.shopName,
    headers: ['Asset', 'Date acquired', 'Note', { label: 'Value', align: 'r' }],
    rows: rows.map((a) => [a.name, fmtDate(a.date), a.note || '', money(a.value)]),
    totals: [`${rows.length} assets`, '', '', money(total)],
  });

  return (
    <>
      <PageHead title="Assets" subtitle={`${rows.length} assets worth ${money(total)}`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search assets…" />
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button icon={Printer} onClick={onPDF} disabled={!rows.length}>PDF</Button>
        <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add Asset</Button>
      </PageHead>

      <div className="stat-grid">
        <Stat label="Total Asset Value" value={money(total)} icon={Building2} tone="#D9390B" />
        <Stat label="Assets Recorded" value={rows.length} icon={Building2} tone="#16A34A" />
      </div>

      <Card tight>
        {!rows.length ? (
          <Empty icon={Building2} title={q ? 'No matching assets' : 'No assets recorded'}
                 message={q ? `Nothing matches "${q}".` : 'Record vehicles, equipment, fixtures and other business assets. They appear on the Balance Sheet.'}
                 action={!q ? <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add your first asset</Button> : null} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr><th>Asset</th><th>Date acquired</th><th>Note</th><th className="r">Value</th>{isAdmin && <th style={{ width: 44 }}></th>}</tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.id}>
                      <td style={{ fontWeight: 600 }}>{a.name}</td>
                      <td className="nowrap">{fmtDate(a.date)}</td>
                      <td className="small muted">{a.note || '—'}</td>
                      <td className="r strong"><Money value={a.value} /></td>
                      {isAdmin && <td>{delBtn(a)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>{rows.length} assets</td>
                    <td className="r">{money(total)}</td>
                    {isAdmin && <td></td>}
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((a) => (
                <div key={a.id} className="mcard">
                  <div className="top">
                    <span className="name">{a.name}</span>
                    <span className="amt">{money(a.value)}</span>
                  </div>
                  <div className="meta">
                    <span>Acquired {fmtDate(a.date)}</span>
                    {a.note && <span>{a.note}</span>}
                    <span className="spacer" />
                    {delBtn(a)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <AssetModal open={adding} onClose={() => setAdding(false)} />

      <Confirm open={Boolean(deleting)} title="Delete this asset?" danger confirmLabel="Delete asset"
               message={deleting ? `"${deleting.name}" (${money(deleting.value)}) will be removed from Assets and from the Balance Sheet. The Activity Log keeps a line saying it was deleted.` : ''}
               onConfirm={doDelete} onCancel={() => setDeleting(null)} />
    </>
  );
}

function AssetModal({ open, onClose }) {
  const { mutate } = useApp();
  const [f, setF] = useState({ name: '', value: '', date: todayISO(), note: '' });
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async () => {
    if (busy) return; // guard: block a duplicate submit while saving
    if (!f.name.trim() || !(Number(f.value) > 0)) return;
    setBusy(true);
    try {
      await mutate(() => api.saveAsset({
        name: f.name.trim(), value: Number(f.value), date: f.date, note: f.note,
      }), 'Asset added');
      setF({ name: '', value: '', date: todayISO(), note: '' });
      onClose();
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Add Asset" onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} loading={busy}
                       disabled={!f.name.trim() || !(Number(f.value) > 0)}>Add Asset</Button>
             </>
           }>
      <Field label="Asset name">
        <Input value={f.name} onChange={set('name')} autoFocus
               placeholder="e.g. Delivery Van (Suzuki Bolan)" />
      </Field>
      <div className="form-grid">
        <Field label="Value">
          <Input type="number" min="0" step="any" value={f.value} onChange={set('value')} placeholder="0" />
        </Field>
        <Field label="Date acquired">
          <Input type="date" value={f.date} onChange={set('date')} />
        </Field>
      </div>
      <Field label="Note">
        <Textarea value={f.note} onChange={set('note')} rows={2} placeholder="Optional details" />
      </Field>
    </Modal>
  );
}
