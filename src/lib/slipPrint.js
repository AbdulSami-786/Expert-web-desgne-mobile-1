// Print buttons for bills, expenses and salary slips, all on the shop's thermal / portable printer paper
// (the same width, logo and one-slip-at-a-time settings as every bill receipt — Settings → Receipt printer).

import { printBill, printVoucher } from './exporters';
import { deriveBills, billDelivery, lineDeliveredQty, employeeMonthBalance } from './calc';
import { employeePaidIn } from './employeeFilter';
import { money, fmtDate, todayISO, r2 } from './format';

const TYPE_LABEL = { salary: 'Salary', advance: 'Advance', bonus: 'Bonus' };

/** Print a saved bill on the receipt, exactly as the bill page does. Returns false if the bill is missing. */
export function printBillById(data, settings, billId, { separate = false } = {}) {
  const bill = data.bills.find((b) => b.id === billId);
  if (!bill) return false;
  const state = deriveBills(data.bills.filter((b) => b.partyId === bill.partyId), data)
    .find((b) => b.id === bill.id);
  if (!state) return false;
  const lines = data.billItems
    .filter((bi) => bi.billId === bill.id)
    .map((bi) => ({
      ...bi,
      itemName: data.items.find((i) => i.id === bi.itemId)?.name || 'Item',
      delivered: lineDeliveredQty(bi, bill),
    }));
  printBill({
    bill, lines, settings, state,
    party: data.parties.find((p) => p.id === bill.partyId),
    payments: data.payments.filter((p) => p.billId === bill.id && !p.reversed),
    delivery: billDelivery(bill, data.billItems),
    separate: separate && lines.length > 1,
  });
  return true;
}

/** One expense as a slip. */
export function printExpenseSlip(settings, e) {
  printVoucher({
    title: `Expense - ${e.category}`, heading: 'Expense', settings,
    fields: [
      ['Date', fmtDate(e.date)],
      ['Category', e.category || ''],
      ['Paid from', e.method || '—'],
      ...(e.note ? [['Note', e.note]] : []),
    ],
    grand: { label: 'AMOUNT', value: money(e.amount) },
    signatures: ['Approved by'],
  });
}

/** A list of expenses (what the Expenses page shows) as one slip, with a total per category. */
export function printExpenseList(settings, rows, { subtitle = '' } = {}) {
  const total = r2(rows.reduce((s, e) => s + (Number(e.amount) || 0), 0));
  const cats = new Map();
  rows.forEach((e) => cats.set(e.category, r2((cats.get(e.category) || 0) + (Number(e.amount) || 0))));
  printVoucher({
    title: 'Expenses', heading: 'Expenses', settings,
    fields: [...(subtitle ? [['Period', subtitle]] : []), ['Entries', String(rows.length)]],
    entries: [
      ...rows.flatMap((e) => [
        { label: `${fmtDate(e.date)} ${e.category}`, value: money(e.amount) },
        ...(e.note ? [{ label: e.note, value: '', sub: true }] : []),
      ]),
    ],
    grand: { label: 'TOTAL', value: money(total) },
    ...(cats.size > 1 ? { footer: [...cats.entries()].map(([c, a]) => `${c}: ${money(a)}`).join(' | ') } : {}),
  });
}

/** 'YYYY-MM' (or any ISO date) → first day, last day, a mid-month date and a label. */
function monthSpan(ym) {
  const [y, m] = String(ym || todayISO()).slice(0, 7).split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  const last = new Date(y, m, 0).getDate();
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December'];
  return {
    from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}`, monthISO: `${y}-${pad(m)}-15`,
    label: `${names[m - 1]} ${y}`,
  };
}

/** An employee's salary slip for one month: what they are paid, what was already given, and what is left. */
export function printSalarySlip(data, settings, emp, month = todayISO().slice(0, 7)) {
  const span = monthSpan(month);
  const got = employeePaidIn(emp.id, data.employeeTx, span);
  const rem = employeeMonthBalance(emp, data.employeeTx, span.monthISO).remaining;
  const salary = Number(emp.monthlySalary) || 0;
  const tx = data.employeeTx
    .filter((t) => t.employeeId === emp.id && String(t.date || '').slice(0, 10) >= span.from
      && String(t.date || '').slice(0, 10) <= span.to)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  printVoucher({
    title: `Salary Slip - ${emp.name} - ${span.label}`, heading: 'Salary Slip', settings,
    fields: [
      ['Employee', emp.name],
      ...(emp.role ? [['Role', emp.role]] : []),
      ['Month', span.label],
    ],
    entries: [
      { label: 'Monthly salary', value: money(salary) },
      ...tx.map((t) => ({
        label: `${fmtDate(t.date)} ${TYPE_LABEL[t.type] || 'Salary'}${t.method ? ` (${t.method})` : ''}`,
        value: money(t.amount), sub: true,
      })),
      { label: 'Salary paid', value: money(got.salary) },
      { label: 'Advance', value: money(got.advance) },
      { label: 'Bonus', value: money(got.bonus) },
    ],
    grand: { label: 'TOTAL PAID', value: money(got.total) },
    footer: rem > 0.004 ? `Salary still to pay: ${money(rem)}` : 'Salary fully paid',
    signatures: ['Received by', 'Authorised by'],
  });
}

/** One salary / advance / bonus payment as a slip. */
export function printEmployeePayment(settings, emp, t) {
  printVoucher({
    title: `${TYPE_LABEL[t.type] || 'Salary'} - ${emp.name}`,
    heading: `${TYPE_LABEL[t.type] || 'Salary'} payment`, settings,
    fields: [
      ['Date', fmtDate(t.date)],
      ['Employee', emp.name],
      ...(emp.role ? [['Role', emp.role]] : []),
      ['Paid from', t.method || 'Cash'],
      ...(t.note ? [['Note', t.note]] : []),
    ],
    grand: { label: 'AMOUNT', value: money(t.amount) },
    signatures: ['Received by'],
  });
}
