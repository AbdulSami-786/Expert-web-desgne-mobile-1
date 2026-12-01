// Printing a balance service bill, on the same receipt as every other bill (printBill).
//
// A balance service is one line — "Mobile Balance — Jazz" for the amount charged — so the receipt shows
// that, not an item with a quantity and a unit price. The money (paid / due / status) is passed in because
// the Add Balance Service dialog prints a bill the screen's data does not hold yet.

import { printBill } from './exporters';
import { r2 } from './format';

/**
 * bill: the bill record (billNo, date, dueDate …)      party: the customer
 * simLabel: e.g. "Jazz · 0300 1234567"                  total / paid: what was charged and received
 * payments: [{ method, amount, note }] already received
 */
export function printBalanceBill({ bill, party, settings, simLabel = '', total, paid = 0, payments = [] }) {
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
      id: 'balance-service', itemName: `Mobile Balance${simLabel ? ` — ${simLabel}` : ''}`,
      qty: 1, unit: 'service', price: charged, delivered: 1,
    }],
    state: {
      net: charged, paid: got, due, status, returned: 0, refunded: 0, overpaid: 0, delivery: 'delivered',
    },
  });
}

/** Print a balance service that is already saved, from the app's data (the Balance Service list). */
export function printSavedBalanceBill(data, settings, row) {
  const bill = data.bills.find((b) => b.id === row.billId);
  if (!bill) return false;
  const sim = (data.sims || []).find((s) => s.id === row.simId);
  const payments = data.payments.filter((p) => p.billId === bill.id && !p.reversed)
    .map((p) => ({ method: p.method, amount: p.amount, note: p.note }));
  printBalanceBill({
    bill,
    party: data.parties.find((p) => p.id === bill.partyId),
    settings,
    simLabel: sim ? `${sim.name}${sim.number ? ` · ${sim.number}` : ''}` : row.sim,
    total: row.total,
    paid: row.paid,
    payments,
  });
  return true;
}
