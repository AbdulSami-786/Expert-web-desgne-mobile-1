// Move damaged goods of a supplier to "Claim".
//
// The goods already left the shelf when they were logged as damaged, so a claim changes no stock and no
// money: it only moves them from the supplier's Damaged tab to their Claim tab (where goods returned to
// the supplier are listed too). Deleting the claim puts them back on the Damaged tab.

import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import api from '../../lib/api';
import { useBackendFeature } from '../../lib/useBackendFeature';
import OutdatedBackend from '../OutdatedBackend';
import { Button, Modal, Field, Input } from '../ui';
import { money, todayISO, r2 } from '../../lib/format';

// `row` is one line of supplierStockRows (plus name / unit): { itemId, name, unit, damagedLeft, cost }.
export default function ClaimStockModal({ open, onClose, supplierId, row }) {
  const { mutate } = useApp();
  const support = useBackendFeature('saveStockClaim', open);
  const outdated = support.state === 'old';
  const [f, setF] = useState({ qty: '', date: todayISO(), note: '' });
  const [busy, setBusy] = useState(false);

  // Opening for an item offers everything still on the Damaged list.
  useEffect(() => {
    if (open && row) setF({ qty: String(row.damagedLeft), date: todayISO(), note: '' });
  }, [open, row]);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const left = row ? row.damagedLeft : 0;
  const qty = Number(f.qty) || 0;
  const tooMany = qty > left + 0.0001;
  const canSave = Boolean(row) && qty > 0 && !tooMany && !outdated;

  const submit = async () => {
    if (busy || !canSave) return;
    setBusy(true);
    try {
      await mutate(() => api.saveStockClaim({
        supplierId, itemId: row.itemId, qty, value: r2(qty * (Number(row.cost) || 0)),
        date: f.date, note: f.note.trim(),
      }), `${qty} ${row.unit} moved to Claim`);
      onClose();
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Move Damaged Stock to Claim" onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} loading={busy} disabled={!canSave}>
                 Move to Claim
               </Button>
             </>
           }>
      {outdated && <OutdatedBackend what="Claim stock" onRecheck={support.recheck} />}
      {row && (
        <>
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 700 }}>{row.name}</div>
            <div className="small muted">
              {left} {row.unit} damaged and not yet claimed · cost {money(row.cost)}
            </div>
          </div>
          <div className="form-grid">
            <Field label="Quantity to claim" error={tooMany ? `Only ${left} ${row.unit} is damaged` : undefined}
                   hint={qty > 0 && !tooMany ? `Worth ${money(qty * (Number(row.cost) || 0))} at cost` : undefined}>
              <Input type="number" min="0" step="any" value={f.qty} placeholder="0" autoFocus
                     onChange={set('qty')} />
            </Field>
            <Field label="Date">
              <Input type="date" value={f.date} onChange={set('date')} />
            </Field>
            <Field label="Note" className="full">
              <Input value={f.note} onChange={set('note')} placeholder="e.g. company will replace / credit note" />
            </Field>
          </div>
        </>
      )}
    </Modal>
  );
}
