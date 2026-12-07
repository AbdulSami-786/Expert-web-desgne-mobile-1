// One SIM's history — every credit (balance added) and debit (balance sold), with a running balance.

import { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Download, Smartphone, ArrowDownLeft, ArrowUpRight, Wallet, PlusCircle, Pencil, Trash2, Printer,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { Card, Button, Empty, PageHead, Money, Stat, Pill, Confirm } from '../components/ui';
import { SimModal, AddBalanceModal } from '../components/forms/SimForms';
import { simHistory, simSummaries } from '../lib/calc';
import { money, fmtDate, r2 } from '../lib/format';
import { exportExcel } from '../lib/exporters';
import { printSimEntrySlip } from '../lib/slipPrint';

export default function SimLedger() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, settings, mutate, toast } = useApp();
  const [topUp, setTopUp] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(null);

  const sim = (data.sims || []).find((s) => s.id === id);
  const summary = useMemo(
    () => simSummaries((data.sims || []).filter((s) => s.id === id), data)[0],
    [data, id]);
  const rows = useMemo(() => simHistory(id, data), [data, id]);
  // Newest first for display; the running balance was worked out oldest-first.
  const display = useMemo(() => [...rows].reverse(), [rows]);

  if (!sim) {
    return <Empty icon={Smartphone} title="SIM not found"
                  message="This SIM does not exist (or was removed)."
                  action={<Button onClick={() => nav('/balance')}>Back to Balance</Button>} />;
  }

  const archived = sim.status === 'archived';
  const label = `${sim.name}${sim.number ? ` · ${sim.number}` : ''}`;

  const onExcel = () => {
    exportExcel(`SIM_${sim.name}`,
      ['Date', 'Description', 'Credit', 'Debit', 'Balance'],
      rows.map((r) => [fmtDate(r.date), r.desc,
        r.type === 'credit' ? r.amount.toFixed(2) : '', r.type === 'debit' ? r.amount.toFixed(2) : '',
        r.runningBalance.toFixed(2)]),
      [`${settings.shopName} — SIM ${label}`, `Balance: ${money(summary.balance)}`]);
    toast('SIM history exported');
  };

  const doRemove = async () => {
    const r = removing;
    try {
      await mutate(() => api.deleteSimTx(r.id), 'Entry deleted');
    } catch { /* toast shown */ } finally { setRemoving(null); }
  };

  const kind = (r) => (r.source === 'service' ? 'Sold' : r.source === 'opening' ? 'Opening' : 'Added');

  const removeBtn = (r) => (
    <>
      <button className="btn btn-ghost btn-sm" title="Print this entry" aria-label="Print this entry"
              onClick={() => printSimEntrySlip(settings, sim, r)}>
        <Printer size={14} />
      </button>
      {r.removable && (
        <button className="btn btn-ghost btn-sm" title="Delete this entry" onClick={() => setRemoving(r)}>
          <Trash2 size={14} color="var(--danger)" />
        </button>
      )}
    </>
  );

  return (
    <>
      <PageHead title={sim.name}
                subtitle={`${sim.number || 'No number'}${archived ? ' · Archived' : ''} — every credit and debit on this SIM`}>
        <Button icon={ArrowLeft} onClick={() => nav('/balance')}>Back</Button>
        <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        {!archived && <Button variant="primary" icon={PlusCircle} onClick={() => setTopUp(true)}>Add Balance</Button>}
      </PageHead>

      <div className="stat-grid">
        <Stat label="Balance" value={money(summary.balance)} icon={Wallet} tone={summary.balance < 0 ? '#DC2626' : '#16A34A'} />
        <Stat label="Credit (added)" value={money(summary.credit)} icon={ArrowDownLeft} tone="#2563EB" />
        <Stat label="Debit (sold)" value={money(summary.debit)} icon={ArrowUpRight} tone="#D9390B" />
      </div>

      <Card tight>
        {!display.length ? (
          <Empty icon={Smartphone} title="No history yet"
                 message="Add balance to this SIM, or sell some from the Easyload page."
                 action={!archived ? <Button variant="primary" icon={PlusCircle} onClick={() => setTopUp(true)}>Add Balance</Button> : null} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th><th>Description</th><th>Type</th>
                    <th className="r">Credit</th><th className="r">Debit</th><th className="r">Balance</th>
                    <th style={{ width: 80 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {display.map((r) => (
                    <tr key={r.id} className={r.billId ? 'clickable' : ''}
                        onClick={r.billId ? () => nav(`/bill/${r.billId}`) : undefined}>
                      <td className="nowrap">{fmtDate(r.date)}</td>
                      <td>{r.desc}</td>
                      <td><Pill status={r.type === 'credit' ? 'paid' : 'due'} label={kind(r)} /></td>
                      <td className="r">
                        {r.type === 'credit' ? <span className="money pos">{money(r.amount)}</span> : <span className="muted">—</span>}
                      </td>
                      <td className="r">
                        {r.type === 'debit' ? <span className="money neg">{money(r.amount)}</span> : <span className="muted">—</span>}
                      </td>
                      <td className="r strong"><Money value={r.runningBalance} /></td>
                      <td onClick={(e) => e.stopPropagation()}><div className="row-actions">{removeBtn(r)}</div></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>{display.length} entries</td>
                    <td className="r">{money(summary.credit)}</td>
                    <td className="r">{money(summary.debit)}</td>
                    <td className="r" style={{ fontSize: 15 }}>{money(summary.balance)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {display.map((r) => (
                <div key={r.id} className="mcard"
                     onClick={r.billId ? () => nav(`/bill/${r.billId}`) : undefined}>
                  <div className="top">
                    <span className="name">{r.desc}</span>
                    <span className="amt" style={{ color: r.type === 'credit' ? 'var(--success)' : 'var(--danger)' }}>
                      {r.type === 'credit' ? '+' : '−'}{money(r.amount)}
                    </span>
                  </div>
                  <div className="meta">
                    <span>{fmtDate(r.date)}</span>
                    <span>Balance {money(r.runningBalance)}</span>
                    <span className="spacer" />
                    <div className="row-actions" style={{ opacity: 1 }} onClick={(e) => e.stopPropagation()}>
                      {removeBtn(r)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <AddBalanceModal open={topUp} simId={sim.id} onClose={() => setTopUp(false)} />
      <SimModal open={editing} sim={sim} onClose={() => setEditing(false)} />

      <Confirm open={Boolean(removing)} title="Delete this entry?" danger confirmLabel="Delete"
               message={removing
                 ? `${money(removing.amount)} is taken off ${sim.name}.${removing.method
                   ? ` It was paid from ${removing.method}, so that amount goes back into ${removing.method}.`
                   : ''}`
                 : ''}
               onConfirm={doRemove} onCancel={() => setRemoving(null)} />
    </>
  );
}
