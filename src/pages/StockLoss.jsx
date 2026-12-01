// Damaged / Expired Stock (FR-36 / Plan 4.6).
//
// Its own log, separate from general Expenses, because it tracks physical stock
// loss rather than cash spending. Each entry reduces stock AND auto-creates a
// linked Expenses entry under "Stock Loss" — one entry, correct accounting.

import { useEffect, useMemo, useState } from 'react';
import { Plus, Boxes, Download, Printer, Link2, Save, AlertTriangle, Pencil, Trash2, Repeat } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  Card, Button, Modal, Empty, PageHead, SearchBar, Money, Pill, Field, Input,
  Select, Stat, RangePicker, Textarea, TypeAhead, Confirm,
} from '../components/ui';
import OutdatedBackend from '../components/OutdatedBackend';
import { useBackendFeature } from '../lib/useBackendFeature';
import { rangeFor, inRange, itemStock, stockBySupplier } from '../lib/calc';
import { withoutDeletedItems } from '../lib/itemVisibility';
import { money, fmtDate, norm, todayISO, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';
import { STOCK_LOSS_REASONS } from '../lib/config';

export default function StockLoss() {
  const { data, settings, toast, mutate } = useApp();
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState('month');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);     // the entry being edited
  const [replacing, setReplacing] = useState(null);  // the entry the company changed some of
  const [deleting, setDeleting] = useState(null);

  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);

  const rows = useMemo(() => {
    const term = norm(q);
    // Entries for an item that was deleted from the Items sheet are hidden (the sheet is not touched).
    return withoutDeletedItems(data.stockLoss, data.items)
      .map((l) => ({ ...l, item: data.items.find((i) => i.id === l.itemId) }))
      .filter((l) => inRange(l.date, range.from, range.to))
      .filter((l) => !term || norm(l.item?.name).includes(term) || norm(l.reason).includes(term))
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [data, q, range]);

  const totals = useMemo(() => ({
    value: r2(rows.reduce((s, l) => s + (Number(l.estimatedValue) || 0), 0)),
    count: rows.length,
    units: r2(rows.reduce((s, l) => s + (Number(l.qty) || 0), 0)),
  }), [rows]);

  const byReason = useMemo(() => {
    const m = new Map();
    rows.forEach((l) => m.set(l.reason, r2((m.get(l.reason) || 0) + (Number(l.estimatedValue) || 0))));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const doDelete = async () => {
    const l = deleting;
    try {
      await mutate(() => api.deleteStockLoss(l.id), 'Entry deleted — stock restored');
    } catch { /* toast shown */ } finally { setDeleting(null); }
  };

  const qtyLabel = (l) => (
    <>
      {l.qty} {l.item?.baseUnit || ''}
      {Number(l.replacedQty) > 0 && (
        <div className="small" style={{ color: 'var(--success)' }}>{l.replacedQty} changed by company</div>
      )}
    </>
  );

  const actions = (l) => (
    <div className="row-actions" style={{ opacity: 1 }}>
      <button className="btn btn-ghost btn-sm" title="Company changed some of these (they go back in stock)"
              disabled={!(Number(l.qty) > 0)} onClick={() => setReplacing(l)}>
        <Repeat size={14} color="var(--success)" />
      </button>
      <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => setEditing(l)}>
        <Pencil size={14} />
      </button>
      <button className="btn btn-ghost btn-sm" title="Delete — the stock goes back" onClick={() => setDeleting(l)}>
        <Trash2 size={14} color="var(--danger)" />
      </button>
    </div>
  );

  usePrintShortcut(() => onPrint());
  const onPrint = () => printReport({
    title: 'Damaged / Expired Stock', subtitle: `${totals.count} entries - ${money(totals.value)} lost`, shopName: settings.shopName,
    headers: ['Date', 'Item', { label: 'Qty', align: 'r' }, 'Reason', 'Note', { label: 'Estimated value', align: 'r' }],
    rows: rows.map((l) => [fmtDate(l.date), l.item?.name || '', l.qty, l.reason, l.note || '', money(l.estimatedValue)]),
    totals: [`${totals.count} entries`, '', '', '', '', money(totals.value)],
  });

  const onExcel = () => {
    exportExcel('StockLoss',
      ['Date', 'Item', 'Qty', 'Reason', 'Estimated Value', 'Note'],
      rows.map((l) => [fmtDate(l.date), l.item?.name || '', l.qty, l.reason,
                       Number(l.estimatedValue).toFixed(2), l.note || '']),
      [`${settings.shopName} — Damaged / Expired Stock`, `Total value lost: ${money(totals.value)}`]);
    toast('Stock loss log exported');
  };

  return (
    <>
      <PageHead title="Damaged / Expired Stock"
                subtitle={`${totals.count} entries · ${money(totals.value)} lost in the selected period`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search item or reason…" />
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button icon={Printer} onClick={onPrint}>Print</Button>
        <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Log Stock Loss</Button>
      </PageHead>

      <div className="stat-grid">
        <Stat label="Value Lost" value={money(totals.value)} icon={AlertTriangle} tone="#DC2626" />
        <Stat label="Entries" value={totals.count} icon={Boxes} tone="#F59E0B" />
        <Stat label="Units Lost" value={totals.units} icon={Boxes} tone="#6B7280" />
      </div>

      <div className="mb-2">
        <RangePicker value={preset} onChange={setPreset} custom={custom} onCustomChange={setCustom} />
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)', alignItems: 'start' }}>
        <Card tight>
          {!rows.length ? (
            <Empty icon={Boxes} title="No stock loss recorded"
                   message="Log damaged or expired goods here. Stock reduces automatically and a matching expense is created for you."
                   action={<Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Log stock loss</Button>} />
          ) : (
            <>
              <div className="table-wrap hide-mobile">
                <table className="tbl">
                  <thead>
                    <tr><th>Date</th><th>Item</th><th className="r">Qty</th><th>Reason</th>
                        <th>Note</th><th className="r">Value lost</th><th style={{ width: 120 }}></th></tr>
                  </thead>
                  <tbody>
                    {rows.map((l) => (
                      <tr key={l.id}>
                        <td className="nowrap">{fmtDate(l.date)}</td>
                        <td style={{ fontWeight: 500 }}>
                          {l.item?.name || 'Item'}
                          {l.supplierId && (
                            <div className="small muted" style={{ fontWeight: 400 }}>
                              from {(data.suppliers || []).find((x) => x.id === l.supplierId)?.name || 'supplier'}
                            </div>
                          )}
                        </td>
                        <td className="r">{qtyLabel(l)}</td>
                        <td><Pill status={l.reason === 'Expired' ? 'partial' : 'due'} label={l.reason} /></td>
                        <td className="small muted">{l.note || '—'}</td>
                        <td className="r strong"><Money value={l.estimatedValue} /></td>
                        <td>{actions(l)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5}>{totals.count} entries</td>
                      <td className="r" style={{ color: 'var(--danger)' }}>{money(totals.value)}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="mcards" style={{ padding: 12 }}>
                {rows.map((l) => (
                  <div key={l.id} className="mcard due-30">
                    <div className="top">
                      <span className="name">{l.item?.name || 'Item'}</span>
                      <span className="amt">{money(l.estimatedValue)}</span>
                    </div>
                    <div className="meta">
                      <Pill status={l.reason === 'Expired' ? 'partial' : 'due'} label={l.reason} />
                      <span>{l.qty} {l.item?.baseUnit}</span>
                      {Number(l.replacedQty) > 0 && <span style={{ color: 'var(--success)' }}>{l.replacedQty} changed by company</span>}
                      <span>{fmtDate(l.date)}</span>
                      <span className="spacer" />
                      {actions(l)}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card title="By Reason" tight>
          {byReason.length ? (
            <div className="table-wrap">
            <table className="tbl">
              <tbody>
                {byReason.map(([reason, amt]) => (
                  <tr key={reason}>
                    <td>{reason}</td>
                    <td className="r strong"><Money value={amt} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td>Total</td><td className="r">{money(totals.value)}</td></tr>
              </tfoot>
            </table></div>
          ) : (
            <Empty title="Nothing logged" message="Entries will be summarised here." />
          )}
        </Card>
      </div>

      <StockLossModal open={adding} onClose={() => setAdding(false)} />
      <StockLossModal open={Boolean(editing)} loss={editing} onClose={() => setEditing(null)} />
      <ReplaceModal loss={replacing} onClose={() => setReplacing(null)} />

      <Confirm open={Boolean(deleting)} title="Delete this stock loss?" danger confirmLabel="Delete"
               message={deleting
                 ? `${deleting.qty} ${deleting.item?.baseUnit || ''} of ${deleting.item?.name || 'this item'} go back into stock, and its Stock Loss expense of ${money(deleting.estimatedValue)} is removed.`
                 : ''}
               onConfirm={doDelete} onCancel={() => setDeleting(null)} />
    </>
  );
}

const blankLoss = () => ({
  itemId: '', qty: '', reason: 'Damaged', estimatedValue: '', date: todayISO(), note: '', supplierId: '',
});

/** Log a new entry, or (with `loss`) edit one. Lowering the quantity of an entry puts the rest back in stock. */
function StockLossModal({ open, onClose, loss = null }) {
  const { data, activeItems, mutate } = useApp();
  const support = useBackendFeature('updateStockLoss', open && Boolean(loss));
  // Naming a supplier needs the current Sheet script (see api.js).
  const supSupport = useBackendFeature('updateStockLossFrom', open);
  const [f, setF] = useState(blankLoss);
  const [busy, setBusy] = useState(false);
  const editing = Boolean(loss);

  // Opening for an entry fills the form with it.
  useEffect(() => {
    if (!open) return;
    setF(loss ? {
      itemId: loss.itemId, qty: String(loss.qty), reason: loss.reason || 'Damaged',
      estimatedValue: String(loss.estimatedValue ?? ''), date: String(loss.date || todayISO()).slice(0, 10),
      note: loss.note || '', supplierId: loss.supplierId || '',
    } : blankLoss());
  }, [open, loss]);

  const item = data.items.find((i) => i.id === f.itemId);
  // While editing, what this entry already took is available to it again.
  const stock = f.itemId ? r2(itemStock(f.itemId, data) + (editing ? Number(loss.qty) || 0 : 0)) : null;
  const restock = editing && Number(f.qty) >= 0 && Number(f.qty) < Number(loss.qty)
    ? r2(Number(loss.qty) - Number(f.qty)) : 0;
  const outdated = (editing && support.state === 'old') || (Boolean(f.supplierId) && supSupport.state === 'old');

  // The suppliers that still hold this item, with how much each has: the loss comes off one of them.
  const heldBy = useMemo(() => (f.itemId ? (stockBySupplier(data).get(f.itemId) || []) : []), [data, f.itemId]);
  const supplierChoices = useMemo(() => {
    const list = heldBy.map((h) => ({ value: h.supplierId, label: `${h.name} — ${h.available} in stock` }));
    // An entry already tied to a supplier that has nothing left still shows it.
    if (f.supplierId && !list.some((o) => o.value === f.supplierId)) {
      const sup = (data.suppliers || []).find((x) => x.id === f.supplierId);
      list.push({ value: f.supplierId, label: `${sup?.name || 'Supplier'} — none in stock` });
    }
    return [{ value: '', label: 'Any supplier (oldest purchase first)' }, ...list];
  }, [heldBy, f.supplierId, data.suppliers]);
  const supplierHas = f.supplierId
    ? r2((heldBy.find((h) => h.supplierId === f.supplierId)?.available || 0)
        + (editing && loss.supplierId === f.supplierId ? Number(loss.qty) || 0 : 0))
    : null;

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  /** Estimated value defaults to qty × the item's current cost price. */
  const pickItem = (id) => {
    const it = data.items.find((x) => x.id === id);
    setF((x) => ({
      ...x, itemId: id,
      // When only one supplier holds the item, the loss comes off theirs.
      supplierId: (() => { const h = stockBySupplier(data).get(id) || []; return h.length === 1 ? h[0].supplierId : ''; })(),
      estimatedValue: x.qty && it ? String(r2(Number(x.qty) * Number(it.costPrice || 0))) : x.estimatedValue,
    }));
  };

  const setQty = (e) => {
    const qty = e.target.value;
    setF((x) => ({
      ...x, qty,
      estimatedValue: item ? String(r2(Number(qty || 0) * Number(item.costPrice || 0))) : x.estimatedValue,
    }));
  };

  const overStock = stock !== null && Number(f.qty) > stock;
  const overSupplier = supplierHas !== null && Number(f.qty) > supplierHas;

  const submit = async () => {
    if (busy) return; // guard: block a duplicate submit while saving
    if (!f.itemId || !(Number(f.qty) > 0) || outdated) return;
    setBusy(true);
    try {
      if (editing) {
        await mutate(() => api.updateStockLoss({
          id: loss.id, qty: Number(f.qty), reason: f.reason, supplierId: f.supplierId,
          hadSupplier: Boolean(loss.supplierId),
          estimatedValue: Number(f.estimatedValue) || 0, date: f.date, note: f.note,
        }), restock ? `Entry updated — ${restock} put back in stock` : 'Entry updated');
      } else {
        await mutate(() => api.saveStockLoss({
          itemId: f.itemId, qty: Number(f.qty), reason: f.reason, supplierId: f.supplierId,
          estimatedValue: Number(f.estimatedValue) || 0, date: f.date, note: f.note,
        }), f.supplierId
          ? 'Stock loss logged — cut from the item and the supplier’s stock'
          : 'Stock loss logged and expense created');
        setF(blankLoss());
      }
      onClose();
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title={editing ? 'Edit Damaged / Expired Stock' : 'Log Damaged / Expired Stock'} onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} loading={busy}
                       disabled={!f.itemId || !(Number(f.qty) > 0) || outdated}>
                 {editing ? 'Save Changes' : 'Log Stock Loss'}
               </Button>
             </>
           }>
      {outdated && (
        <OutdatedBackend what={f.supplierId ? 'cutting damaged stock from a supplier' : 'editing damaged stock'}
                         onRecheck={() => { support.recheck(); supSupport.recheck(); }} />
      )}
      <Field label="Item"
             hint={stock !== null ? `${editing ? 'Available to this entry' : 'Current stock'}: ${stock} ${item?.baseUnit || ''}` : undefined}>
        {editing ? (
          <Input value={item?.name || 'Item'} disabled />
        ) : (
        <TypeAhead items={activeItems} value={f.itemId} onChange={pickItem}
                   getLabel={(i) => i.name}
                   getSub={(i) => `${i.category || 'Uncategorised'} · cost ${money(i.costPrice)}`}
                   placeholder="Search item…" autoFocus />
        )}
      </Field>

      {f.itemId && (
        <Field label="Supplier"
               hint="Whose stock the damaged goods came from — it is cut from that supplier's stock as well as the item's"
               error={!overStock && overSupplier ? `This supplier only has ${supplierHas} ${item?.baseUnit || ''}` : ''}>
          <Select value={f.supplierId} onChange={set('supplierId')} options={supplierChoices} />
        </Field>
      )}

      <div className="form-grid">
        <Field label="Quantity lost"
               error={overStock ? `Only ${stock} ${item?.baseUnit} in stock` : ''}>
          <Input type="number" min="0" step="any" value={f.qty} onChange={setQty} placeholder="0" />
        </Field>
        <Field label="Reason">
          <Select value={f.reason} onChange={set('reason')} options={STOCK_LOSS_REASONS} />
        </Field>
        <Field label="Estimated value lost" hint="Defaults to quantity × cost price">
          <Input type="number" min="0" step="any" value={f.estimatedValue}
                 onChange={set('estimatedValue')} placeholder="0" />
        </Field>
        <Field label="Date">
          <Input type="date" value={f.date} onChange={set('date')} />
        </Field>
        <Field label="Note" className="full">
          <Textarea value={f.note} onChange={set('note')} rows={2} placeholder="What happened?" />
        </Field>
      </div>

      <div style={{
        padding: '10px 12px', background: 'var(--info-bg)', border: '1px solid #BFDBFE',
        borderRadius: 'var(--r-sm)', fontSize: 12.5, color: '#1D4ED8',
        display: 'flex', gap: 7,
      }}>
        <Link2 size={14} style={{ flex: 'none', marginTop: 1 }} />
        <span>
          {editing ? (
            <>
              {restock > 0
                ? <><strong>{restock} {item?.baseUnit || ''}</strong> go back into stock. </>
                : 'Lowering the quantity puts the difference back into stock. '}
              The matching <strong>Stock Loss</strong> expense is updated too.
            </>
          ) : (
            <>
              Saving reduces this item's stock{f.supplierId ? ' (and that supplier’s)' : ''} and creates a matching
              <strong> Stock Loss </strong> entry in Expenses automatically.
            </>
          )}
        </span>
      </div>
    </Modal>
  );
}

/** "The company changed it": how many were replaced. They go back into stock and stop counting as lost. */
function ReplaceModal({ loss, onClose }) {
  const { data, mutate } = useApp();
  const support = useBackendFeature('updateStockLoss', Boolean(loss));
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (loss) setQty(''); }, [loss]);

  const item = loss ? data.items.find((i) => i.id === loss.itemId) : null;
  const unit = item?.baseUnit || '';
  const have = Number(loss?.qty) || 0;
  const n = Number(qty) || 0;
  const bad = n > have ? `Only ${have} ${unit} are recorded as lost` : '';
  const valid = n > 0 && !bad;
  const outdated = support.state === 'old';
  const stockNow = loss ? itemStock(loss.itemId, data) : 0;

  const submit = async () => {
    if (busy || !valid || outdated) return;
    setBusy(true);
    try {
      await mutate(() => api.replaceStockLoss(loss.id, n), `${n} ${unit} put back in stock`);
      onClose();
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <Modal open={Boolean(loss)} title="Company Changed Item" onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} loading={busy}
                       disabled={!valid || outdated}>Put Back In Stock</Button>
             </>
           }>
      {outdated && <OutdatedBackend what="company changes" onRecheck={support.recheck} />}
      {loss && (
        <>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>{item?.name || 'Item'}</div>
          <div className="small muted" style={{ marginBottom: 12 }}>
            {have} {unit} recorded as {String(loss.reason || 'damaged').toLowerCase()} · {stockNow} {unit} in stock now
          </div>
          <Field label="How many did the company change?" error={bad}
                 hint="These come back into stock and are no longer counted as a loss">
            <Input type="number" min="0" step="any" value={qty} autoFocus
                   onChange={(e) => setQty(e.target.value)} placeholder="0" />
          </Field>
          {valid && (
            <div style={{
              padding: '10px 13px', background: 'var(--neutral-bg)', borderRadius: 'var(--r)',
              fontSize: 13, display: 'grid', gap: 4,
            }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span>Stock after</span><strong>{r2(stockNow + n)} {unit}</strong>
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span>Still counted as lost</span><strong>{r2(have - n)} {unit}</strong>
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span>Value lost after</span>
                <strong>{money(have > 0 ? r2((Number(loss.estimatedValue) || 0) * (have - n) / have) : 0)}</strong>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
