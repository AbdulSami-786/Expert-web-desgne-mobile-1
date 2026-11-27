// Settings → "Go-live clean-up" (super admin).
//
// Brings the books to the agreed starting point: only the record up to the cut-off day (9 November)
// stays, in the shape the shop asked for —
//   * bills: all removed except running instalment bills; every other sold item moves into "Old Sold
//     Items" (view only: it stays in stock and on the Old tabs, but in no ledger, bill list or account);
//   * returns: none;  parties: only the instalment customers;
//   * accounts: only expenses, salaries and instalment money;
//   * suppliers: their bills stay, unpaid (no payments);
//   * nothing dated after the cut-off, except the records of the supplier(s) ticked below.
//
// Shows exactly what would happen first, downloads a backup file, and needs "CLEAN UP" typed.

import { useMemo, useState } from 'react';
import { Eraser, Eye } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { Card, Button, Field, Input } from './ui';
import { goLivePlan } from '../lib/calc';
import { downloadBackup } from '../lib/exporters';
import { money, fmtDate } from '../lib/format';
import { useBackendFeature } from '../lib/useBackendFeature';
import OutdatedBackend from './OutdatedBackend';

const DEFAULT_CUTOFF = '2026-11-09';

export default function GoLiveCleanup() {
  const { data, settings, mutate, toast } = useApp();
  const [cutoff, setCutoff] = useState(settings.cutoffDate || DEFAULT_CUTOFF);
  const suppliers = useMemo(() => (data.suppliers || []).filter((s) => s.status !== 'archived'), [data.suppliers]);
  // "New Ronin" is the one supplier whose record may run past the cut-off: pre-ticked when its name is clear.
  const [keep, setKeep] = useState(() => new Set(
    (data.suppliers || []).filter((s) => /ronin/i.test(s.name) && /new/i.test(s.name)).map((s) => s.id)));
  const [shown, setShown] = useState(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const support = useBackendFeature('bulkCleanup', true);

  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(cutoff);
  const key = `${cutoff}|${[...keep].sort().join(',')}`;
  const plan = useMemo(
    () => (shown && shown.key === key ? goLivePlan(data, { cutoff, keepSupplierIds: [...keep] }) : null),
    [shown, key, data, cutoff, keep]
  );
  const stale = shown && shown.key !== key;
  const c = plan?.counts;
  const canRun = plan && !stale && typed.trim() === 'CLEAN UP' && support.state !== 'old' && support.state !== 'checking';

  const toggle = (id) => {
    setKeep((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
    setTyped('');
  };

  const run = async () => {
    if (busy || !canRun) return;
    setBusy(true);
    try {
      downloadBackup(data, settings.shopName);       // the restore point, before anything is touched
      await mutate(() => api.bulkCleanup({
        cutoffDate: cutoff, add: plan.add, remove: plan.remove, unlinkSuppliers: plan.unlinkSuppliers,
      }), 'Clean-up done');
      setTyped(''); setShown(null);
      toast('Clean-up done. A backup file was downloaded first.', 'success', 8000);
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  const Row = ({ label, value, strong }) => (value || value === 0) && value !== 0 ? (
    <tr><td>{label}</td><td className="r" style={{ fontWeight: strong ? 700 : 600 }}>{value}</td></tr>
  ) : null;

  return (
    <Card title="Go-live clean-up"
          subtitle="Keep only the record up to the cut-off day, set up the way the shop asked">
      <div style={{
        padding: '9px 12px', marginBottom: 12, background: 'var(--danger-bg)', border: '1px solid #FECACA',
        borderRadius: 'var(--r-sm)', fontSize: 12.5, color: '#991B1B', lineHeight: 1.55,
      }}>
        Permanent. Bills are removed (running instalment bills stay), every other sold item moves to
        <strong> Old Sold Items</strong> where it can be looked at but is not part of any ledger, bill or account.
        Returns, non-instalment parties, other payments, supplier payments, investments and transfers go, and so does
        everything dated after the cut-off. A backup file is downloaded first.
        {settings.cutoffDate && <div style={{ marginTop: 6 }}>Already run once for <strong>{fmtDate(settings.cutoffDate)}</strong>.</div>}
      </div>

      <Field label="Cut-off day (the last day that stays)">
        <Input type="date" value={cutoff} onChange={(e) => { setCutoff(e.target.value); setTyped(''); }} />
      </Field>

      <div style={{ fontWeight: 600, fontSize: 13, margin: '4px 0 6px' }}>
        Keep ALL records of these suppliers, even after the cut-off
      </div>
      <div className="col" style={{ gap: 4, maxHeight: 150, overflowY: 'auto', marginBottom: 12 }}>
        {suppliers.length === 0 && <div className="small muted">No suppliers yet.</div>}
        {suppliers.map((s) => (
          <label key={s.id} className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
            <input type="checkbox" checked={keep.has(s.id)} onChange={() => toggle(s.id)} /> {s.name}
          </label>
        ))}
      </div>
      <div className="small muted" style={{ marginBottom: 10 }}>
        Tick the new Ronin supplier here: it is the only supplier whose record is allowed past the cut-off.
      </div>

      <Button icon={Eye} block disabled={!dateOk} onClick={() => { setShown({ key }); setTyped(''); }}>
        Show what would happen
      </Button>

      {plan && (
        <div style={{ marginTop: 14 }}>
          <table className="tbl" style={{ marginBottom: 10 }}>
            <tbody>
              <Row label="Sold items moved to Old Sold Items" value={c.soldItemsKept} strong />
              <Row label="Instalment bills that stay" value={c.billsKept} />
              <Row label="Instalment payments that stay" value={c.paymentsKept} />
              <Row label="Bills removed" value={c.billsRemoved} />
              <Row label="Returns removed" value={c.returns} />
              <Row label="Payments removed" value={c.payments} />
              <Row label="Parties removed (stay: instalment customers only)" value={c.partiesRemoved} />
              <Row label="Advances removed" value={c.advances} />
              <Row label="Payments to suppliers removed (bills become unpaid)" value={c.supplierPayments} />
              <Row label="Purchase bills removed (after the cut-off)" value={c.purchaseBills} />
              <Row label="Expenses removed (after the cut-off)" value={c.expenses} />
              <Row label="Staff salary entries removed (after the cut-off)" value={c.staffEntries} />
              <Row label="Assets removed (after the cut-off)" value={c.assets} />
              <Row label="Investments removed" value={c.investments} />
              <Row label="Transfers between accounts removed" value={c.transfers} />
            </tbody>
          </table>
          <div className="small" style={{ lineHeight: 1.7, marginBottom: 10 }}>
            <div>Old sold items worth <strong>{money(c.soldValue)}</strong> ({c.soldQty} pieces) are kept for viewing.</div>
            {plan.keptParties.length > 0 && <div>Parties kept: <strong>{plan.keptParties.join(', ')}</strong></div>}
            {plan.keptParties.length === 0 && <div>No instalment customers were found, so every party would be removed.</div>}
          </div>

          {stale && <div className="small" style={{ color: 'var(--danger)', marginBottom: 8 }}>Something changed — show it again.</div>}
          {support.state === 'old' && <OutdatedBackend what="the go-live clean-up" onRecheck={support.recheck} />}

          <Field label="Type CLEAN UP to confirm">
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="CLEAN UP" autoComplete="off" />
          </Field>
          <Button variant="danger" icon={Eraser} block loading={busy} disabled={!canRun} onClick={run}>
            Download backup and clean up
          </Button>
        </div>
      )}
    </Card>
  );
}
