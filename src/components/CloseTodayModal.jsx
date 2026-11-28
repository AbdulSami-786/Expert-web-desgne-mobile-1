// Closing summary (FR-50 / Plan 4.5).
// One tap produces the numbers for a day, a week, a month, three months or any custom range,
// shareable to WhatsApp as the owner's own record.

import { useMemo, useState } from 'react';
import { Send, Printer, CalendarCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal, Button, Money } from './ui';
import { deriveBills, accountBalances } from '../lib/calc';
import { money, todayISO, fmtDate, waLink, r2 } from '../lib/format';

const PERIODS = [
  { value: 'day',    label: 'Close Day' },
  { value: 'week',   label: 'Close Week' },
  { value: 'month',  label: 'Close Month' },
  { value: '3month', label: 'Close 3 Months' },
  { value: 'custom', label: 'Custom range' },
];

const isoOf = (d) => {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** { from, to } (YYYY-MM-DD, both included) for a period; today is always the last day. */
function periodRange(period, custom) {
  const end = new Date();
  const start = new Date(end);
  if (period === 'week') start.setDate(start.getDate() - 6);                  // the last 7 days
  else if (period === 'month') start.setDate(1);                              // this month so far
  else if (period === '3month') start.setMonth(start.getMonth() - 2, 1);      // this and the two months before
  else if (period === 'custom') return { from: custom.from || todayISO(), to: custom.to || custom.from || todayISO() };
  return { from: isoOf(start), to: isoOf(end) };
}
import { printClosingSlip } from '../lib/exporters';

export default function CloseTodayModal({ open, onClose }) {
  const { data, settings, methods } = useApp();
  const today = todayISO();
  const [period, setPeriod] = useState('day');
  const [custom, setCustom] = useState({ from: today, to: today });
  const { from, to } = useMemo(() => periodRange(period, custom), [period, custom]);
  const inSpan = (d) => { const x = String(d || '').slice(0, 10); return x >= from && x <= to; };
  const single = from === to;
  const spanLabel = single ? fmtDate(from) : `${fmtDate(from)} - ${fmtDate(to)}`;
  const periodName = (PERIODS.find((x) => x.value === period) || PERIODS[0]).label.replace('Close ', '');

  const summary = useMemo(() => {
    const derived = deriveBills(data.bills, data).filter((b) => b.status !== 'voided');
    const todays = derived.filter((b) => inSpan(b.date));

    const sales = r2(todays.reduce((s, b) => s + b.net, 0));

    const todayPays = data.payments.filter((p) => !p.reversed && !p.isOpening && inSpan(p.date));
    const collected = r2(todayPays.reduce((s, p) => s + (Number(p.amount) || 0), 0));

    const byMethod = methods.map((m) => ({
      method: m,
      amount: r2(todayPays.filter((p) => p.method === m).reduce((s, p) => s + (Number(p.amount) || 0), 0)),
    })).filter((x) => x.amount > 0);

    const newCredit = r2(todays.reduce((s, b) => s + b.due, 0));

    const expenses = r2(
      data.expenses.filter((e) => inSpan(e.date)).reduce((s, e) => s + (Number(e.amount) || 0), 0)
    );

    const balances = accountBalances(methods, data);
    const cashInHand = r2(balances.reduce((s, b) => s + b.balance, 0));

    const totalOutstanding = r2(derived.reduce((s, b) => s + b.due, 0));

    return { sales, collected, byMethod, newCredit, expenses, cashInHand, totalOutstanding, billCount: todays.length };
  }, [data, methods, from, to]);

  const text = useMemo(() => [
    `*${settings.shopName} — ${single ? 'Daily' : periodName} Summary*`,
    spanLabel,
    '',
    `Bills made: ${summary.billCount}`,
    `Total sales: ${money(summary.sales)}`,
    `Collected${single ? ' today' : ''}: ${money(summary.collected)}`,
    ...summary.byMethod.map((m) => `  • ${m.method}: ${money(m.amount)}`),
    `New credit given: ${money(summary.newCredit)}`,
    `Expenses${single ? ' today' : ''}: ${money(summary.expenses)}`,
    '',
    `Cash in hand: ${money(summary.cashInHand)}`,
    `Total outstanding: ${money(summary.totalOutstanding)}`,
  ].join('\n'), [summary, settings.shopName, spanLabel, single, periodName]);

  const onPrint = () => {
    // Same slip format as a bill print (paper width, type, header, rules).
    printClosingSlip({
      title: single ? 'Daily Closing Summary' : `${periodName} Closing Summary`,
      subtitle: spanLabel,
      settings,
      lines: [
        { label: 'Bills made', value: String(summary.billCount) },
        { label: 'Total sales', value: money(summary.sales) },
        { label: 'Collected', value: money(summary.collected) },
        ...summary.byMethod.map((m) => ({ label: m.method, value: money(m.amount), sub: true })),
        { label: 'New credit given', value: money(summary.newCredit) },
        { label: 'Expenses', value: money(summary.expenses) },
      ],
      grand: { label: 'CASH IN HAND', value: money(summary.cashInHand) },
      balances: [{ label: 'TOTAL OUTSTANDING', value: money(summary.totalOutstanding) }],
    });
  };

  const Row = ({ label, value, strong, tone }) => (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10,
      padding: '9px 0', borderBottom: '1px solid #F1F3F5',
    }}>
      <span style={{ fontWeight: strong ? 700 : 500, color: tone }}>{label}</span>
      <span className="spacer" />
      <Money value={value} className={strong ? '' : 'small'} />
    </div>
  );

  return (
    <Modal
      open={open}
      title={single && period === 'day' ? 'Close Today' : `Close ${periodName}`}
      onClose={onClose}
      footer={
        <>
          <Button icon={Printer} onClick={onPrint}>Print</Button>
          <a className="btn btn-primary" target="_blank" rel="noreferrer"
             href={waLink(settings.phone, text)}>
            <Send size={15} /> Send on WhatsApp
          </a>
        </>
      }
    >
      <div className="seg mb-2" style={{ flexWrap: 'wrap' }}>
        {PERIODS.map((x) => (
          <button key={x.value} className={period === x.value ? 'active' : ''} onClick={() => setPeriod(x.value)}>
            {x.label}
          </button>
        ))}
      </div>
      {period === 'custom' && (
        <div className="row mb-2" style={{ gap: 6, flexWrap: 'wrap' }}>
          <input type="date" className="input" style={{ width: 150 }} value={custom.from} max={today}
                 onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value, to: c.to < e.target.value ? e.target.value : c.to }))} />
          <span className="muted small">to</span>
          <input type="date" className="input" style={{ width: 150 }} value={custom.to} min={custom.from} max={today}
                 onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
        </div>
      )}

      <div className="row mb-2" style={{ gap: 9 }}>
        <span className="ico" style={{
          width: 34, height: 34, borderRadius: 9, background: 'var(--info-bg)',
          color: '#1D4ED8', display: 'grid', placeItems: 'center', flex: 'none',
        }}>
          <CalendarCheck size={17} />
        </span>
        <div>
          <div style={{ fontWeight: 700 }}>{spanLabel}</div>
          <div className="small muted">
            {summary.billCount} bill{summary.billCount === 1 ? '' : 's'} made{single ? ' today' : ' in this period'}
          </div>
        </div>
      </div>

      <Row label="Total sales" value={summary.sales} strong />
      <Row label={single ? 'Collected today' : 'Collected'} value={summary.collected} />
      {summary.byMethod.map((m) => (
        <Row key={m.method} label={`    ${m.method}`} value={m.amount} tone="var(--text-muted)" />
      ))}
      <Row label="New credit given" value={summary.newCredit} tone="var(--danger)" />
      <Row label={single ? 'Expenses today' : 'Expenses'} value={summary.expenses} />

      <div style={{
        marginTop: 14, padding: 13, background: 'var(--bg)',
        borderRadius: 'var(--r)', border: '1px solid var(--border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 7 }}>
          <span style={{ fontWeight: 700 }}>Cash in hand</span>
          <span className="spacer" />
          <Money value={summary.cashInHand} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <span style={{ fontWeight: 700 }}>Total outstanding</span>
          <span className="spacer" />
          <span className="money" style={{ color: 'var(--danger)' }}>{money(summary.totalOutstanding)}</span>
        </div>
      </div>
    </Modal>
  );
}
