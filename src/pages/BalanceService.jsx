// Balance Service — mobile balance sold to customers.
//
// Each service is a real bill: it shows in All Bills, the customer's ledger and the Ledger Book, and
// the customer pays (or owes) like on any other bill. The balance comes off the chosen SIM.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Send, Download, Wallet, TrendingUp, Smartphone, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Card, Button, Empty, PageHead, SearchBar, Money, Pill, Stat, RangePicker,
} from '../components/ui';
import { BalanceServiceModal } from '../components/forms/SimForms';
import { balanceServices, rangeFor, inRange } from '../lib/calc';
import { money, fmtDate, norm, r2 } from '../lib/format';
import { exportExcel } from '../lib/exporters';
import { printSavedBalanceBill } from '../lib/balancePrint';

export default function BalanceService() {
  const { data, settings, toast } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState('month');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [adding, setAdding] = useState(false);

  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);

  const all = useMemo(() => balanceServices(data), [data]);
  const rows = useMemo(() => {
    const term = norm(q);
    return all
      .filter((r) => inRange(r.date, range.from, range.to))
      .filter((r) => !term || norm(r.party).includes(term) || norm(r.sim).includes(term)
        || norm(r.billNo).includes(term));
  }, [all, q, range]);

  // A voided service was cancelled: its balance went back to the SIM, so it is not counted.
  const live = rows.filter((r) => !r.voided);
  const totals = useMemo(() => ({
    amount: r2(live.reduce((s, r) => s + r.amount, 0)),
    profit: r2(live.reduce((s, r) => s + r.profit, 0)),
    total: r2(live.reduce((s, r) => s + r.total, 0)),
    due: r2(live.reduce((s, r) => s + r.due, 0)),
  }), [live]);

  // Print one service's bill on the shop's receipt.
  const onPrintRow = (r) => {
    if (!printSavedBalanceBill(data, settings, r)) toast('Bill not found', 'error');
  };
  const printBtn = (r) => (
    <button className="btn btn-ghost btn-sm" title={r.voided ? 'A voided bill cannot be printed' : 'Print this bill'}
            disabled={r.voided} onClick={(e) => { e.stopPropagation(); onPrintRow(r); }}>
      <Printer size={14} />
    </button>
  );

  const onExcel = () => {
    exportExcel('BalanceService',
      ['Date', 'Bill', 'Customer', 'SIM', 'Balance', 'Profit', 'Customer pays', 'Still due', 'Status'],
      rows.map((r) => [fmtDate(r.date), r.billNo, r.party, r.sim, r.amount.toFixed(2), r.profit.toFixed(2),
        r.total.toFixed(2), r.voided ? '' : r.due.toFixed(2), r.voided ? 'voided' : r.status]),
      [`${settings.shopName} — Balance Service`, `Profit: ${money(totals.profit)}`]);
    toast('Balance services exported');
  };

  return (
    <>
      <PageHead title="Balance Service"
                subtitle={`${live.length} ${live.length === 1 ? 'service' : 'services'} · ${money(totals.profit)} profit`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search customer, SIM or bill…" />
        <RangePicker value={preset} onChange={setPreset} custom={custom} onCustomChange={setCustom} />
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add Balance Service</Button>
      </PageHead>

      <div className="stat-grid">
        <Stat label="Balance sold" value={money(totals.amount)} icon={Smartphone} tone="#2563EB" />
        <Stat label="Our profit" value={money(totals.profit)} icon={TrendingUp} tone="#16A34A" />
        <Stat label="Billed to customers" value={money(totals.total)} icon={Wallet} tone="#D9390B" />
        <Stat label="Still to collect" value={money(totals.due)} icon={Wallet} tone="#DC2626" />
      </div>

      <Card tight>
        {!rows.length ? (
          <Empty icon={Send} title={q ? 'No matching services' : 'No balance services yet'}
                 message={q ? `Nothing matches "${q}".`
                   : 'Sell balance to a customer: the amount comes off the SIM and a bill is made for them.'}
                 action={!q ? <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add Balance Service</Button> : null} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th><th>Bill</th><th>Customer</th><th>SIM</th>
                    <th className="r">Balance</th><th className="r">Profit</th>
                    <th className="r">Customer pays</th><th className="r">Due</th><th>Status</th>
                    <th style={{ width: 44 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => nav(`/bill/${r.billId}`)}
                        style={r.voided ? { opacity: 0.55 } : undefined}>
                      <td className="nowrap">{fmtDate(r.date)}</td>
                      <td className="nowrap">{r.billNo}</td>
                      <td style={{ fontWeight: 600 }}>{r.party}</td>
                      <td>{r.sim}</td>
                      <td className="r"><Money value={r.amount} /></td>
                      <td className="r"><span className="money pos">{money(r.profit)}</span></td>
                      <td className="r strong"><Money value={r.total} /></td>
                      <td className="r">{r.voided ? <span className="muted">—</span> : <Money value={r.due} />}</td>
                      <td><Pill status={r.voided ? 'voided' : r.status} /></td>
                      <td><div className="row-actions" style={{ opacity: 1 }}>{printBtn(r)}</div></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>{live.length} services</td>
                    <td className="r">{money(totals.amount)}</td>
                    <td className="r">{money(totals.profit)}</td>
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
                    <span>{r.sim}</span>
                    <span>Balance {money(r.amount)}</span>
                    <span style={{ color: 'var(--success)' }}>Profit {money(r.profit)}</span>
                    <span className="spacer" />
                    <Pill status={r.voided ? 'voided' : r.status} />
                    <div className="row-actions" style={{ opacity: 1 }}>{printBtn(r)}</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <BalanceServiceModal open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
