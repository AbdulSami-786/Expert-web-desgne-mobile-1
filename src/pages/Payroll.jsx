// Payroll — one month's running costs in one place: staff salaries, electricity / utility bills and
// the other monthly expenses (rent, maintenance, tea & food …).
//
// Nothing is entered twice: it reads what is already recorded on the Employees and Expenses pages
// and adds up one month at a time. Use the buttons to record a missing bill or open a person's ledger.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Banknote, UserCog, Zap, Wallet, Plus, Download, Printer, ChevronLeft, ChevronRight, ChevronRight as Go,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Card, Button, Empty, PageHead, Money, Pill, Stat } from '../components/ui';
import { ExpenseModal } from './Expenses';
import { employeePaidIn } from '../lib/employeeFilter';
import { employeeMonthBalance } from '../lib/calc';
import { money, fmtDate, todayISO, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';
import { printSalarySlip, printExpenseSlip } from '../lib/slipPrint';
import { EXPENSE_CATEGORIES } from '../lib/config';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM' of today. */
const thisMonth = () => todayISO().slice(0, 7);

/** The month `delta` months from a 'YYYY-MM'. */
function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** First day, last day and a mid-month date (what employeeMonthBalance wants) of a 'YYYY-MM'. */
function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${ym}-01`, to: `${ym}-${pad(last)}`, monthISO: `${ym}-15`, label: `${MONTHS[m - 1]} ${y}` };
}

/** Electricity and other utility bills: the Electricity / Utilities categories, or a bill noted as electricity. */
const ELECTRIC_WORDS = /electric|bijli|wapda|k-?electric|lesco|iesco|fesco|mepco|gepco|hesco|pesco|sepco|qesco/i;
const isUtility = (e) => e.category === 'Electricity' || e.category === 'Utilities'
  || ELECTRIC_WORDS.test(`${e.category} ${e.note || ''}`);

export default function Payroll() {
  usePrintShortcut(() => onPrint());
  const { data, settings, toast } = useApp();
  const nav = useNavigate();
  const [month, setMonth] = useState(thisMonth);
  const [adding, setAdding] = useState(null);       // category to preset in the Add Expense dialog

  const range = useMemo(() => monthRange(month), [month]);
  const isCurrent = month === thisMonth();

  /* ---------- salaries ---------- */
  const staff = useMemo(() => data.employees
    .filter((e) => e.status !== 'archived')
    .map((e) => {
      const got = employeePaidIn(e.id, data.employeeTx, range);
      const rem = employeeMonthBalance(e, data.employeeTx, range.monthISO).remaining;
      return { ...e, got, remaining: rem, salary: Number(e.monthlySalary) || 0 };
    })
    .sort((a, b) => a.name.localeCompare(b.name)), [data.employees, data.employeeTx, range]);

  const pay = useMemo(() => ({
    payroll: r2(staff.reduce((s, e) => s + e.salary, 0)),
    salary: r2(staff.reduce((s, e) => s + e.got.salary, 0)),
    advance: r2(staff.reduce((s, e) => s + e.got.advance, 0)),
    bonus: r2(staff.reduce((s, e) => s + e.got.bonus, 0)),
    paid: r2(staff.reduce((s, e) => s + e.got.total, 0)),
    remaining: r2(staff.reduce((s, e) => s + e.remaining, 0)),
  }), [staff]);

  /* ---------- expenses of the month ---------- */
  // A stock-loss write-off is not money spent, so it stays out (as in the account balances).
  const monthExpenses = useMemo(() => data.expenses
    .filter((e) => !e.linkedStockLossId)
    .filter((e) => {
      const d = String(e.date || '').slice(0, 10);
      return d >= range.from && d <= range.to;
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date))), [data.expenses, range]);

  const utilities = useMemo(() => monthExpenses.filter(isUtility), [monthExpenses]);
  const others = useMemo(() => monthExpenses.filter((e) => !isUtility(e)), [monthExpenses]);
  const utilityTotal = r2(utilities.reduce((s, e) => s + (Number(e.amount) || 0), 0));
  const otherTotal = r2(others.reduce((s, e) => s + (Number(e.amount) || 0), 0));

  const byCategory = useMemo(() => {
    const m = new Map();
    others.forEach((e) => m.set(e.category, r2((m.get(e.category) || 0) + (Number(e.amount) || 0))));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [others]);

  const grand = r2(pay.paid + utilityTotal + otherTotal);

  // Categories offered in the Add Expense dialog
  const categories = useMemo(() => {
    const custom = Array.isArray(settings.customCategories) ? settings.customCategories : [];
    return [...new Set([...EXPENSE_CATEGORIES, ...custom, ...data.expenses.map((e) => e.category)])]
      .filter(Boolean).sort();
  }, [data.expenses, settings.customCategories]);

  /* ---------- export ---------- */
  const flat = () => [
    ...staff.map((e) => ['Salary', `${e.name}${e.role ? ` (${e.role})` : ''}`,
      `Monthly ${money(e.salary)} · salary ${money(e.got.salary)} · advance ${money(e.got.advance)} · bonus ${money(e.got.bonus)}`,
      e.got.total]),
    ...utilities.map((e) => ['Electricity & utilities', `${e.category}${e.note ? ` — ${e.note}` : ''}`, fmtDate(e.date), Number(e.amount) || 0]),
    ...others.map((e) => [e.category, e.note || '—', fmtDate(e.date), Number(e.amount) || 0]),
  ];

  const onExcel = () => {
    exportExcel(`Payroll_${month}`, ['Section', 'Item', 'Details', 'Amount'],
      flat().map((r) => [r[0], r[1], r[2], Number(r[3]).toFixed(2)]),
      [`${settings.shopName} — Payroll & monthly expenses`, range.label,
       `Salaries paid ${money(pay.paid)} · Electricity & utilities ${money(utilityTotal)} · Other expenses ${money(otherTotal)}`,
       `Total ${money(grand)}`]);
    toast('Payroll exported');
  };

  function onPrint() {
    printReport({
      title: 'Payroll & monthly expenses', subtitle: range.label, shopName: settings.shopName,
      headers: ['Section', 'Item', 'Details', { label: 'Amount', align: 'r' }],
      rows: flat().map((r) => [r[0], r[1], r[2], money(r[3])]),
      totals: ['Total', '', '', money(grand)],
    });
  }

  // Salary slip of one employee for the month on screen, on the receipt (portable printer) paper.
  const slipBtn = (e) => (
    <button className="btn btn-ghost btn-sm" title={`Print ${e.name}'s salary slip`}
            onClick={(ev) => { ev.stopPropagation(); printSalarySlip(data, settings, e, month); }}>
      <Printer size={14} />
    </button>
  );

  const addBtn = (cat, label) => (
    <Button size="sm" icon={Plus} onClick={() => setAdding(cat)}>{label}</Button>
  );

  const expenseTable = (list) => (
    <div className="table-wrap">
      <table className="tbl">
        <thead>
          <tr><th>Date</th><th>Category</th><th>Note</th><th>Paid from</th><th className="r">Amount</th><th style={{ width: 44 }}></th></tr>
        </thead>
        <tbody>
          {list.map((e) => (
            <tr key={e.id}>
              <td className="nowrap">{fmtDate(e.date)}</td>
              <td style={{ fontWeight: 600 }}>{e.category}</td>
              <td className="small muted">{e.note || '—'}</td>
              <td>{e.method || '—'}</td>
              <td className="r strong"><Money value={e.amount} /></td>
              <td>
                <button className="btn btn-ghost btn-sm" title="Print this expense"
                        onClick={() => printExpenseSlip(settings, e)}>
                  <Printer size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <PageHead title="Payroll" subtitle={`${range.label} — salaries, electricity bills and monthly expenses`}>
        <div className="row" style={{ gap: 4, alignItems: 'center' }}>
          <Button icon={ChevronLeft} aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))} />
          <input type="month" className="input" style={{ width: 160 }} value={month}
                 onChange={(e) => e.target.value && setMonth(e.target.value)} />
          <Button icon={ChevronRight} aria-label="Next month" disabled={isCurrent}
                  onClick={() => setMonth((m) => shiftMonth(m, 1))} />
        </div>
        {!isCurrent && <Button onClick={() => setMonth(thisMonth())}>This month</Button>}
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button icon={Printer} onClick={onPrint}>Print</Button>
      </PageHead>

      <div className="stat-grid">
        <Stat label="Total this month" value={money(grand)} icon={Banknote} tone="#D9390B"
              note="Salaries paid + electricity & utilities + other expenses" />
        <Stat label="Salaries paid" value={money(pay.paid)} icon={UserCog} tone="#2563EB"
              note={pay.remaining > 0 ? `${money(pay.remaining)} salary still to pay` : 'All salaries paid'}
              noteTone={pay.remaining > 0 ? '#B45309' : undefined} />
        <Stat label="Electricity & utilities" value={money(utilityTotal)} icon={Zap} tone="#F59E0B" />
        <Stat label="Other expenses" value={money(otherTotal)} icon={Wallet} tone="#6B7280" />
      </div>

      {/* ---------------- Salaries ---------------- */}
      <h3 style={{ margin: '18px 0 10px', fontSize: 15 }}>Salaries</h3>
      <Card tight>
        {!staff.length ? (
          <Empty icon={UserCog} title="No employees yet"
                 message="Add your staff on the Employees page to track their monthly salaries here."
                 action={<Button onClick={() => nav('/employees')}>Open Employees</Button>} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Employee</th><th className="r">Monthly salary</th><th className="r">Salary paid</th>
                    <th className="r">Advance</th><th className="r">Bonus</th><th className="r">Total paid</th>
                    <th className="r">Remaining</th><th style={{ width: 44 }}></th><th style={{ width: 30 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((e) => (
                    <tr key={e.id} className="clickable" onClick={() => nav(`/employee/${e.id}`)}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{e.name}</div>
                        {e.role && <div className="small muted">{e.role}</div>}
                      </td>
                      <td className="r"><Money value={e.salary} /></td>
                      <td className="r"><Money value={e.got.salary} /></td>
                      <td className="r"><Money value={e.got.advance} /></td>
                      <td className="r"><Money value={e.got.bonus} /></td>
                      <td className="r strong"><Money value={e.got.total} /></td>
                      <td className="r">
                        {e.remaining > 0
                          ? <span className="money neg">{money(e.remaining)}</span>
                          : <Pill status="paid" label="Paid" />}
                      </td>
                      <td>{slipBtn(e)}</td>
                      <td><Go size={15} className="muted" /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>{staff.length} {staff.length === 1 ? 'employee' : 'employees'}</td>
                    <td className="r">{money(pay.payroll)}</td>
                    <td className="r">{money(pay.salary)}</td>
                    <td className="r">{money(pay.advance)}</td>
                    <td className="r">{money(pay.bonus)}</td>
                    <td className="r">{money(pay.paid)}</td>
                    <td className="r">{money(pay.remaining)}</td>
                    <td></td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {staff.map((e) => (
                <div key={e.id} className="mcard" onClick={() => nav(`/employee/${e.id}`)}>
                  <div className="top">
                    <span className="name">{e.name}</span>
                    <span className="amt">{money(e.got.total)}</span>
                  </div>
                  <div className="meta">
                    <span>Salary {money(e.salary)}</span>
                    {e.got.advance > 0 && <span>Advance {money(e.got.advance)}</span>}
                    {e.got.bonus > 0 && <span>Bonus {money(e.got.bonus)}</span>}
                    <span className="spacer" />
                    {e.remaining > 0
                      ? <span style={{ color: 'var(--danger)' }}>{money(e.remaining)} to pay</span>
                      : <Pill status="paid" label="Paid" />}
                    {slipBtn(e)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* ---------------- Electricity & utilities ---------------- */}
      <div className="row" style={{ margin: '22px 0 10px', alignItems: 'center' }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Electricity &amp; utility bills</h3>
        <span className="spacer" />
        {addBtn('Electricity', 'Add electricity bill')}
      </div>
      <Card tight>
        {!utilities.length ? (
          <Empty icon={Zap} title="No electricity or utility bills this month"
                 message={`Nothing recorded for ${range.label}. Add the bill when it is paid.`}
                 action={<Button variant="primary" icon={Plus} onClick={() => setAdding('Electricity')}>Add electricity bill</Button>} />
        ) : (
          <>
            {expenseTable(utilities)}
            <div className="row" style={{ justifyContent: 'space-between', padding: '10px 16px', fontWeight: 700 }}>
              <span>Total</span><span>{money(utilityTotal)}</span>
            </div>
          </>
        )}
      </Card>

      {/* ---------------- Other monthly expenses ---------------- */}
      <div className="row" style={{ margin: '22px 0 10px', alignItems: 'center' }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Other monthly expenses</h3>
        <span className="spacer" />
        {addBtn('Rent', 'Add expense')}
      </div>
      <Card tight>
        {!others.length ? (
          <Empty icon={Wallet} title="No other expenses this month"
                 message={`Rent, maintenance, tea & food and the rest appear here once recorded for ${range.label}.`}
                 action={<Button variant="primary" icon={Plus} onClick={() => setAdding('Rent')}>Add expense</Button>} />
        ) : (
          <>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', padding: '12px 16px 0' }}>
              {byCategory.map(([c, amt]) => (
                <span key={c} className="pill pill-neutral" style={{ fontWeight: 600 }}>
                  {c}: {money(amt)}
                </span>
              ))}
            </div>
            {expenseTable(others)}
            <div className="row" style={{ justifyContent: 'space-between', padding: '10px 16px', fontWeight: 700 }}>
              <span>Total</span><span>{money(otherTotal)}</span>
            </div>
          </>
        )}
      </Card>

      <ExpenseModal open={adding !== null} onClose={() => setAdding(null)} categories={categories}
                    defaultCategory={adding || 'Rent'} defaultDate={isCurrent ? '' : range.to} />
    </>
  );
}
