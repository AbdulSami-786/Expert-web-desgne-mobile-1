// Easypaisa / JazzCash — every money transfer done for a customer.
//
// Each one moves money between two of the shop's own accounts (e.g. Cash → Easypaisa) and is a real bill for
// the customer: the amount moved plus our profit. It shows in All Bills, the customer's ledger and the Ledger
// Book. Charges paid to the vendor come off the profit as an expense.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Download, Wallet, TrendingUp, ArrowRightLeft, Printer, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  Card, Button, Empty, PageHead, SearchBar, Money, Pill, Stat, RangePicker, Confirm,
} from '../components/ui';
import { transferServices, rangeFor, inRange } from '../lib/calc';
import { money, fmtDate, norm, r2 } from '../lib/format';
import { exportExcel } from '../lib/exporters';
import { printSavedTransferBill } from '../lib/balancePrint';

export default function MoneyTransfer() {
  const { data, settings, toast, mutate } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState('month');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [undoing, setUndoing] = useState(null);

  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);

  const all = useMemo(() => transferServices(data), [data]);
  const rows = useMemo(() => {
    const term = norm(q);
    return all
      .filter((r) => inRange(r.date, range.from, range.to))
      .filter((r) => !term || [r.party, r.phone, r.billNo, r.from, r.to, r.note].some((v) => norm(v).includes(term)));
  }, [all, q, range]);

  // A deleted transfer's bill is voided, so it is not counted.
  const live = rows.filter((r) => !r.voided);
  const totals = useMemo(() => ({
    amount: r2(live.reduce((s, r) => s + r.amount, 0)),
    profit: r2(live.reduce((s, r) => s + r.profit, 0)),
    fee: r2(live.reduce((s, r) => s + r.fee, 0)),
    total: r2(live.reduce((s, r) => s + r.total, 0)),
    due: r2(live.reduce((s, r) => s + r.due, 0)),
  }), [live]);

  const onPrint = (r) => {
    if (!printSavedTransferBill(data, settings, r)) toast('Bill not found', 'error');
  };
  const doUndo = async () => {
    const r = undoing;
    try {
      await mutate(() => api.deleteTransfer(r.id), 'Transfer deleted — the money went back');
    } catch { /* toast shown */ } finally { setUndoing(null); }
  };

  const actions = (r) => (
    <div className="row-actions" style={{ opacity: 1 }}>
      <button className="btn btn-ghost btn-sm" title={r.voided ? 'A deleted transfer cannot be printed' : 'Print this bill'}
              disabled={r.voided} onClick={(e) => { e.stopPropagation(); onPrint(r); }}>
        <Printer size={14} />
      </button>
      <button className="btn btn-ghost btn-sm" title="Delete this transfer"
              onClick={(e) => { e.stopPropagation(); setUndoing(r); }}>
        <Trash2 size={14} color="var(--danger)" />
      </button>
    </div>
  );

  const onExcel = () => {
    exportExcel('EasypaisaJazzCash',
      ['Date', 'Bill', 'Customer', 'Phone', 'From', 'To', 'Amount', 'Profit', 'Charges paid', 'Customer pays', 'Still due', 'Status', 'Note'],
      rows.map((r) => [fmtDate(r.date), r.billNo, r.party, r.phone, r.from, r.to || 'Receiver', r.amount.toFixed(2),
        r.profit.toFixed(2), r.fee.toFixed(2), r.total.toFixed(2), r.voided ? '' : r.due.toFixed(2),
        r.voided ? 'deleted' : r.status, r.note]),
      [`${settings.shopName} — Easypaisa / JazzCash`, `Profit: ${money(totals.profit)}`]);
    toast('Transfers exported');
  };

  return (
    <>
      <PageHead title="Easypaisa / JazzCash"
                subtitle={`${live.length} ${live.length === 1 ? 'transfer' : 'transfers'} · ${money(totals.profit)} profit`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search customer, phone, bill or account…" />
        <RangePicker value={preset} onChange={setPreset} custom={custom} onCustomChange={setCustom} />
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button variant="primary" icon={ArrowRightLeft} onClick={() => nav('/money-transfer/new')}>Transfer</Button>
      </PageHead>

      <div className="stat-grid">
        <Stat label="Money transferred" value={money(totals.amount)} icon={ArrowRightLeft} tone="#2563EB" />
        <Stat label="Our profit" value={money(totals.profit)} icon={TrendingUp} tone="#16A34A" />
        <Stat label="Charges paid" value={money(totals.fee)} icon={Wallet} tone="#F59E0B" />
        <Stat label="Still to collect" value={money(totals.due)} icon={Wallet} tone="#DC2626" />
      </div>

      <Card tight>
        {!rows.length ? (
          <Empty icon={ArrowRightLeft} title={q ? 'No matching transfers' : 'No transfers yet'}
                 message={q ? `Nothing matches "${q}".`
                   : 'Transfer money for a customer: it moves between your own accounts and a bill is made for them.'}
                 action={!q ? <Button variant="primary" icon={Plus} onClick={() => nav('/money-transfer/new')}>Transfer</Button> : null} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th><th>Bill</th><th>Customer</th><th>From → To</th>
                    <th className="r">Amount</th><th className="r">Profit</th><th className="r">Charges</th>
                    <th className="r">Customer pays</th><th className="r">Due</th><th>Status</th>
                    <th style={{ width: 80 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => nav(`/bill/${r.billId}`)}
                        style={r.voided ? { opacity: 0.55 } : undefined}>
                      <td className="nowrap">{fmtDate(r.date)}</td>
                      <td className="nowrap">{r.billNo}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.party}</div>
                        {r.phone && <div className="small muted">{r.phone}</div>}
                      </td>
                      <td className="nowrap">{r.from} → {r.to || 'Receiver'}</td>
                      <td className="r"><Money value={r.amount} /></td>
                      <td className="r"><span className="money pos">{money(r.profit)}</span></td>
                      <td className="r">{r.fee > 0 ? <Money value={r.fee} /> : <span className="muted">—</span>}</td>
                      <td className="r strong"><Money value={r.total} /></td>
                      <td className="r">{r.voided ? <span className="muted">—</span> : <Money value={r.due} />}</td>
                      <td><Pill status={r.voided ? 'voided' : r.status} /></td>
                      <td>{actions(r)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>{live.length} transfers</td>
                    <td className="r">{money(totals.amount)}</td>
                    <td className="r">{money(totals.profit)}</td>
                    <td className="r">{money(totals.fee)}</td>
                    <td className="r">{money(totals.total)}</td>
                    <td className="r">{money(totals.due)}</td>
                    <td></td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((r) => (
                <div key={r.id} className="mcard" onClick={() => nav(`/bill/${r.billId}`)}
                     style={r.voided ? { opacity: 0.55 } : undefined}>
                  <div className="top">
                    <span className="name">{r.party}</span>
                    <span className="amt">{money(r.total)}</span>
                  </div>
                  <div className="meta">
                    <span>{fmtDate(r.date)}</span>
                    <span>{r.from} → {r.to || 'Receiver'}</span>
                    <span>Amount {money(r.amount)}</span>
                    <span style={{ color: 'var(--success)' }}>Profit {money(r.profit)}</span>
                    <span className="spacer" />
                    <Pill status={r.voided ? 'voided' : r.status} />
                    {actions(r)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <Confirm open={Boolean(undoing)} danger title="Delete this transfer?"
               message={undoing
                 ? `${money(undoing.amount)} from ${undoing.from}${undoing.to ? ` to ${undoing.to}` : ''} for ${undoing.party}. `
                   + 'The money goes back to the account it came from, and the customer’s bill is cancelled. '
                   + 'If the customer already paid on it, reverse that payment first.'
                 : ''}
               confirmLabel="Delete" onConfirm={doUndo} onCancel={() => setUndoing(null)} />
    </>
  );
}
