// Printing a service bill (mobile balance, money transfer), on the same receipt as every other bill (printBill).
//
// A service is one line — "Mobile Balance — Jazz" or "Money Transfer — Cash to Easypaisa" — for the amount
// charged, so the receipt shows that, not an item with a quantity and a unit price. The money (paid / due /
// status) is passed in because the "new" pages print a bill the screen's data does not hold yet.

import { printBill } from './exporters';
import { r2 } from './format';

/**
 * bill: the bill record (billNo, date, dueDate …)      party: the customer
 * lineName: the one line on the receipt                  total / paid: what was charged and received
 * payments: [{ method, amount, note }] already received
 */
export function printServiceBill({ bill, party, settings, lineName, total, paid = 0, payments = [] }) {
  const charged = r2(total);
  const got = r2(paid);
  const due = r2(Math.max(0, charged - got));
  const status = due <= 0.004 ? 'paid' : got > 0.004 ? 'partial' : 'due';
  printBill({
    bill: { subtotal: charged, roundOff: 0, ...bill },
    party,
    settings,
    payments,
    delivery: null,
    lines: [{
      id: 'service-line', itemName: lineName, qty: 1, unit: 'service', price: charged, delivered: 1,
    }],
    state: {
      net: charged, paid: got, due, status, returned: 0, refunded: 0, overpaid: 0, delivery: 'delivered',
    },
  });
}

/** simLabel: e.g. "Jazz · 0300 1234567" */
export function printBalanceBill({ simLabel = '', ...rest }) {
  printServiceBill({ ...rest, lineName: `Mobile Balance${simLabel ? ` — ${simLabel}` : ''}` });
}

const paymentsOf = (data, billId) => data.payments.filter((p) => p.billId === billId && !p.reversed)
  .map((p) => ({ method: p.method, amount: p.amount, note: p.note }));

/** Print a balance service that is already saved, from the app's data (the Easyload list). */
export function printSavedBalanceBill(data, settings, row) {
  const bill = data.bills.find((b) => b.id === row.billId);
  if (!bill) return false;
  const sim = (data.sims || []).find((s) => s.id === row.simId);
  printBalanceBill({
    bill,
    party: data.parties.find((p) => p.id === bill.partyId),
    settings,
    simLabel: sim ? `${sim.name}${sim.number ? ` · ${sim.number}` : ''}` : row.sim,
    total: row.total,
    paid: row.paid,
    payments: paymentsOf(data, bill.id),
  });
  return true;
}

/** Print a money transfer already saved (a row of transferServices). */
export function printSavedTransferBill(data, settings, row) {
  const bill = data.bills.find((b) => b.id === row.billId);
  if (!bill) return false;
  printServiceBill({
    bill,
    party: data.parties.find((p) => p.id === bill.partyId),
    settings,
    lineName: `Money Transfer — ${row.from}${row.to ? ` to ${row.to}` : ''}`,
    total: row.total,
    paid: row.paid,
    payments: paymentsOf(data, bill.id),
  });
  return true;
}
