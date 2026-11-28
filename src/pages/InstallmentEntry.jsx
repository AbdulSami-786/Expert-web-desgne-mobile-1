// Installment Entry — every bill sold on an instalment plan, with what has been received and what
// is left. No ledger lines here: one row per bill. Open a bill to see its payments.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Download, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Card, Button, Empty, PageHead, Money, Stat, TypeAhead, Field, Pill } from '../components/ui';
import { installmentOverview } from '../lib/calc';
import { money, fmtDate, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';

export default function InstallmentEntry() {
  usePrintShortcut(() => onPDF());
  const { data, settings, activeParties, toast } = useApp();
  const nav = useNavigate();
  const [partyId, setPartyId] = useState('');
  const [show, setShow] = useState('all'); // all | running | cleared

  const all = useMemo(() => installmentOverview(data, partyId || null), [data, partyId]);
  const rows = useMemo(
    () => all.filter((o) => show === 'all' || (show === 'cleared' ? o.cleared : !o.cleared)),
    [all, show]);

  const totals = useMemo(() => ({
    total: r2(rows.reduce((s, o) => s + o.total, 0)),
    paid: r2(rows.reduce((s, o) => s + o.paid, 0)),
    due: r2(rows.reduce((s, o) => s + o.due, 0)),
  }), [rows]);
  const running = all.filter((o) => !o.cleared).length;
  const cleared = all.length - running;

  const party = data.parties.find((p) => p.id === partyId);
  const scope = party ? party.name : 'Whole business';
  const nextText = (o) => (o.cleared ? '' : o.next ? `${fmtDate(o.next.due)} · ${money(o.next.left)}` : 'no plan');
  const statusText = (o) => (o.cleared ? 'Cleared' : o.status === 'overdue' ? 'Running · overdue' : 'Running');

  const onExcel = () => {
    exportExcel(`InstallmentEntry_${party ? party.name : 'Business'}`,
      ['Customer', 'Bill', 'Date', 'Total', 'Received', 'Balance', 'Instalments paid', 'Next instalment', 'Status'],
      rows.map((o) => [o.party, o.billNo, fmtDate(o.date), o.total.toFixed(2), o.paid.toFixed(2), o.due.toFixed(2),
        o.parts ? `${o.paidParts}/${o.parts}` : '', nextText(o), statusText(o)]),
      [`${settings.shopName} — Installment Entry`, scope,
       `Total ${money(totals.total)} · Received ${money(totals.paid)} · Balance ${money(totals.due)}`]);
    toast('Installment Entry exported');
  };

  const onPDF = () => printReport({
    title: 'Installment Entry', subtitle: scope, shopName: settings.shopName,
    headers: ['Customer', 'Bill', 'Date', { label: 'Total', align: 'r' }, { label: 'Received', align: 'r' },
              { label: 'Balance', align: 'r' }, 'Next instalment', 'Status'],
    rows: rows.map((o) => [o.party, o.billNo, fmtDate(o.date), money(o.total), money(o.paid), money(o.due),
      nextText(o) || '—', statusText(o)]),
    totals: ['', '', 'Totals', money(totals.total), money(totals.paid), money(totals.due), '', ''],
  });

  const tabs = [['all', `All (${all.length})`], ['running', `Running (${running})`], ['cleared', `Cleared (${cleared})`]];

  return (
    <>
      <PageHead title="Installment Entry"
                subtitle={`${scope} · ${rows.length} bills paid in instalments`}>
        <Button icon={Download} onClick={onExcel} disabled={!rows.length}>Excel</Button>
        <Button icon={Printer} onClick={onPDF} disabled={!rows.length}>PDF</Button>
      </PageHead>

      <Card className="mb-2">
        <div className="row wrap" style={{ gap: 14, alignItems: 'flex-end' }}>
          <Field label="Filter to a party" className="mb-0" style={{ minWidth: 260, flex: 1 }}>
            <TypeAhead items={activeParties} value={partyId}
                       onChange={(id) => setPartyId(id || '')}
                       getLabel={(p) => p.name} getSub={(p) => p.phone || ''}
                       placeholder="Whole business — or search a party…" />
          </Field>
          <div className="row" style={{ gap: 6 }}>
            {tabs.map(([k, label]) => (
              <Button key={k} variant={show === k ? 'primary' : undefined} onClick={() => setShow(k)}>{label}</Button>
            ))}
          </div>
        </div>
      </Card>

      <div className="stat-grid">
        <Stat label="Total Sold on Instalments" value={money(totals.total)} icon={CalendarClock} tone="#D9390B" />
        <Stat label="Received (INST)" value={money(totals.paid)} icon={CalendarClock} tone="#16A34A" />
        <Stat label="Balance Left" value={money(totals.due)} icon={CalendarClock} tone="#DC2626" />
      </div>

      <Card tight>
        {!rows.length ? (
          <Empty icon={CalendarClock} title="No instalment bills"
                 message='Only bills made with "Pay the credit in instalments", or numbered INST-00xx, appear here.' />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Customer</th><th>Bill</th><th>Date</th>
                    <th className="r">Total</th><th className="r">Received (INST)</th><th className="r">Balance</th>
                    <th>Next instalment</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => (
                    <tr key={o.bill.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/bill/${o.bill.id}`)}>
                      <td style={{ fontWeight: 600 }}>{o.party}</td>
                      <td>{o.billNo}</td>
                      <td className="nowrap">{fmtDate(o.date)}</td>
                      <td className="r"><Money value={o.total} /></td>
                      <td className="r"><span className="money pos">{money(o.paid)}</span></td>
                      <td className="r strong"><Money value={o.due} /></td>
                      <td className="small nowrap">
                        {o.cleared ? <span className="muted">—</span>
                          : o.next ? `${fmtDate(o.next.due)} · ${money(o.next.left)}` : <span className="muted">no plan</span>}
                        {o.parts > 0 && <div className="muted">{o.paidParts}/{o.parts} paid</div>}
                      </td>
                      <td>
                        <Pill status={o.cleared ? 'paid' : 'partial'} label={statusText(o)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>{rows.length} bills</td>
                    <td className="r">{money(totals.total)}</td>
                    <td className="r">{money(totals.paid)}</td>
                    <td className="r">{money(totals.due)}</td>
                    <td></td><td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((o) => (
                <div key={o.bill.id} className="mcard" onClick={() => nav(`/bill/${o.bill.id}`)}>
                  <div className="top">
                    <span className="name">{o.party} · {o.billNo}</span>
                    <span className="amt" style={{ color: o.cleared ? 'var(--success)' : 'var(--danger)' }}>
                      {money(o.due)}
                    </span>
                  </div>
                  <div className="meta">
                    <span>{fmtDate(o.date)}</span>
                    <span>Total {money(o.total)}</span>
                    <span>Received {money(o.paid)}</span>
                    <span className="spacer" />
                    <Pill status={o.cleared ? 'paid' : 'partial'} label={statusText(o)} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
    </>
  );
}
