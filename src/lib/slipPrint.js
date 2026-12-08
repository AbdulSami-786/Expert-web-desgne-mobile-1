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

/* ------------------------------------------------------------------------
   One-entry slips: the print button on every row of a ledger / list.
   Each is a small voucher on the same portable-printer paper as a bill.
   ------------------------------------------------------------------------ */

const ACCOUNT_KIND = {
  payment: 'Payment', expense: 'Expense', salary: 'Salary', supplier: 'Supplier payment',
  investment: 'Investment', refund: 'Refund', opening: 'Opening balance', sim: 'SIM balance',
  transfer: 'Transfer',
};

/** A Ledger Book line (a sale, a payment received, a return ...) as a slip. */
export function printLedgerEntrySlip(settings, r) {
  const credit = Number(r.credit) > 0;
  printVoucher({
    title: `Ledger - ${r.ref || ''}`, heading: 'Ledger Entry', settings,
    fields: [
      ['Date', fmtDate(r.date)],
      ...(r.ref ? [['Ref', String(r.ref)]] : []),
      ...(r.party ? [['Party', r.party]] : []),
      ['Entry', r.desc || ''],
      ...(r.kind === 'void' ? [['Status', 'Voided']] : r.kind === 'reversal' ? [['Status', 'Reversed']] : []),
    ],
    grand: credit ? { label: 'CREDIT (-)', value: money(r.credit) } : { label: 'DEBIT (+)', value: money(r.debit) },
    footer: r.balance != null ? `Balance after: ${money(r.balance)}` : '',
  });
}

/** A line of a party's or supplier's statement (bill, payment, return, refund ...) as a slip. */
export function printStatementEntrySlip(settings, {
  who, whoLabel = 'Party', e, debitLabel = 'DEBIT (+)', creditLabel = 'CREDIT (-)',
}) {
  const grand = Number(e.debit) > 0 ? { label: debitLabel, value: money(e.debit) }
    : Number(e.credit) > 0 ? { label: creditLabel, value: money(e.credit) }
    : Number(e.pending) > 0 ? { label: 'CHEQUE (NOT CLEARED)', value: money(e.pending) }
    : { label: 'AMOUNT', value: money(0) };
  printVoucher({
    title: `${e.title || 'Entry'} - ${who || ''}`, heading: 'Entry', settings,
    fields: [
      ['Date', e.type === 'opening' ? '—' : fmtDate(e.date)],
      [whoLabel, who || ''],
      ['Entry', e.title || ''],
      ...(e.detail ? [['Detail', e.detail]] : []),
      ...(e.method ? [['Method', e.method]] : []),
      ...(e.voided ? [['Status', 'Cancelled']] : e.reversed ? [['Status', 'Reversed']] : []),
    ],
    grand,
    footer: e.balance != null ? `Balance after: ${money(e.balance)}` : '',
  });
}

/** One return against a bill (and the refund paid for it, if any) as a slip. */
export function printReturnSlip(data, settings, ret) {
  const bill = data.bills.find((b) => b.id === ret.billId);
  const party = bill ? data.parties.find((p) => p.id === bill.partyId) : null;
  const item = data.items.find((i) => i.id === ret.itemId);
  const refund = Number(ret.refundAmount) || 0;
  printVoucher({
    title: `Return - ${bill?.billNo || ''}`, heading: 'Return', settings,
    fields: [
      ['Date', fmtDate(ret.date)],
      ['Bill', bill?.billNo || '—'],
      ['Party', party?.name || '—'],
      ['Item', item?.name || 'Item'],
      ['Qty', `${ret.qty}${item?.baseUnit ? ` ${item.baseUnit}` : ''}`],
      ['Restocked', ret.restock ? 'Yes' : 'No'],
      ...(ret.note ? [['Note', ret.note]] : []),
    ],
    entries: refund > 0
      ? [{ label: `Refund paid (${ret.refundMethod || 'Cash'})`, value: money(refund) }] : [],
    grand: { label: 'RETURN VALUE', value: money(ret.valueAdjusted) },
    signatures: ['Received by'],
  });
}

/** One line of an account's statement: money IN or money OUT on that payment method. */
export function printAccountEntrySlip(settings, method, r) {
  const isIn = r.direction === 'in';
  printVoucher({
    title: `${method} - ${isIn ? 'Money In' : 'Money Out'}`,
    heading: `${method} - ${isIn ? 'Money In' : 'Money Out'}`, settings,
    fields: [
      ['Date', fmtDate(r.date)],
      ['Account', method],
      ['Type', ACCOUNT_KIND[r.relatedType] || 'Entry'],
      ['Entry', r.desc || ''],
    ],
    grand: { label: isIn ? 'MONEY IN' : 'MONEY OUT', value: money(r.amount) },
    footer: r.runningBalance != null ? `${method} balance after: ${money(r.runningBalance)}` : '',
    signatures: isIn ? [] : ['Received by'],
  });
}

/** Money the owner put into the business, as a slip. */
export function printInvestmentSlip(settings, v) {
  printVoucher({
    title: `Investment${v.investor ? ` - ${v.investor}` : ''}`, heading: 'Investment', settings,
    fields: [
      ['Date', fmtDate(v.date)],
      ...(v.investor ? [['Investor', v.investor]] : []),
      ['Into', v.method || 'Cash'],
      ...(v.note ? [['Note', v.note]] : []),
    ],
    grand: { label: 'AMOUNT', value: money(v.amount) },
    signatures: ['Received by'],
  });
}

/** One credit / debit on a SIM as a slip. */
export function printSimEntrySlip(settings, sim, r) {
  const credit = r.type === 'credit';
  const kind = r.source === 'service' ? 'Sold' : r.source === 'opening' ? 'Opening' : 'Added';
  printVoucher({
    title: `SIM ${sim?.name || ''} - ${kind}`, heading: 'SIM Balance', settings,
    fields: [
      ['Date', fmtDate(r.date)],
      ['SIM', `${sim?.name || ''}${sim?.number ? ` ${sim.number}` : ''}`],
      ['Type', kind],
      ['Entry', r.desc || ''],
      ...(r.method ? [['Paid from', r.method]] : []),
    ],
    grand: { label: credit ? 'CREDIT (+)' : 'DEBIT (-)', value: money(r.amount) },
    footer: r.runningBalance != null ? `SIM balance after: ${money(r.runningBalance)}` : '',
  });
}

/** One cheque (number, bank, who it is from, when it clears, and its status) as a slip. */
export function printChequeSlip(settings, c) {
  const status = c.status === 'cleared' ? 'Cleared' : c.status === 'bounced' ? 'Bounced' : 'Pending';
  printVoucher({
    title: `Cheque ${c.chequeNo || ''}`, heading: 'Cheque', settings,
    fields: [
      ['Cheque No', c.chequeNo || '—'],
      ['Bank', c.bankName || '—'],
      ...(c.accountHolder ? [['Holder', c.accountHolder]] : []),
      ['Party', c.partyName || c.party?.name || '—'],
      ...(c.bill?.billNo ? [['Bill', c.bill.billNo]] : []),
      ['Issued', fmtDate(c.dateIssued)],
      ['Clears on', fmtDate(c.dateDue)],
      ['Status', status],
      ...(c.note ? [['Note', c.note]] : []),
    ],
    grand: { label: 'AMOUNT', value: money(c.amount) },
  });
}

/** One Notes entry (note text + payment in / out) as a slip. */
export function printNoteSlip(settings, n) {
  const out = n.type === 'out';
  printVoucher({
    title: 'Note', heading: 'Note', settings,
    fields: [
      ['Date', fmtDate(n.date)],
      ['Payment', out ? 'Out (-)' : 'In (+)'],
      ['Note', String(n.text ?? '') || '—'],
      ...(n.createdBy ? [['By', n.createdBy]] : []),
    ],
    grand: { label: out ? 'PAYMENT OUT (-)' : 'PAYMENT IN (+)', value: money(n.amount) },
  });
}

/** Every Notes entry on one slip, newest first, with the In / Out totals and the net total. */
export function printNotesList(settings, notes) {
  const sum = (isOut) => r2(notes.reduce(
    (s, n) => s + ((n.type === 'out') === isOut ? Number(n.amount) || 0 : 0), 0));
  const inTotal = sum(false);
  const outTotal = sum(true);
  const net = r2(inTotal - outTotal);
  printVoucher({
    title: 'Notes', heading: 'Notes', settings,
    fields: [['Entries', String(notes.length)]],
    entries: [
      ...notes.flatMap((n) => [
        { label: `${fmtDate(n.date)} ${String(n.text ?? '').trim() || 'Note'}`,
          value: `${n.type === 'out' ? '-' : '+'}${money(n.amount)}` },
      ]),
      { label: 'Payment In (+)', value: money(inTotal) },
      { label: 'Payment Out (-)', value: money(outTotal) },
    ],
    grand: { label: 'TOTAL', value: `${net < 0 ? '-' : ''}${money(Math.abs(net))}` },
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
