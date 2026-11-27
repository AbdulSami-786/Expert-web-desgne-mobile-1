// One-time import of the shop's old Excel records ("8 NOV.xlsx") into the app's
// Suppliers module: each supplier's purchase bill, what was already sold from
// it, and (when nothing is there yet) what was paid.
//
// The Excel was converted to "old data/oldData.json", which stays on the shop's
// own computer: it holds supplier names, costs and payments, so it is never
// bundled into the app or committed to git. Settings asks for that file.
//
// It works with what the app ALREADY holds, so nothing is counted twice:
//
//   * Purchases already entered on the Purchases page (supplier typed as text)
//     are MOVED into their supplier's purchase bill — the same rows, so stock
//     does not change. Their supplier names are kept as the supplier names.
//   * Only what the Excel says was bought beyond those rows is added.
//   * What the Excel says was sold is recorded as OLD SOLD ITEMS (not bills), each naming the
//     supplier it came out of, so Sold / Available are right per supplier. They show on the Old
//     tabs of Sold Out and Profit Report and in no ledger, bill list or account.
//   * An existing item is reused by name; a missing one is created.
//
// The same file also carries the shop's other records, imported when ticked: shop expenses,
// salaries paid and assets (renovation, bike). Installment customers are imported too (when ticked): each
// becomes a party with ONE instalment bill (advance + every instalment paid, each on its own date, and
// the balance still to pay as the last part of the plan). Their phone is already counted as sold in the
// old sold items above, so the bill uses a stock-neutral placeholder item (INST_ITEM, opening stock
// = number of customers) and names the phone in the bill note — the phone is never sold twice.
//
// Money is recorded under the method "Old Data" — not Cash or Bank — so the
// Accounts screen (cash and bank balances) is not changed by history.
//
// Safe to run again, also after a failure half-way: suppliers, items and the
// customer are reused by name, the purchase bill carries IMPORT_TAG and the sales
// bill its own note, and each is created only if it is not there yet.

import { billTotals, supplierStockRows, deriveBills, partyDue } from './calc';
import { r2 } from './format';

export const IMPORT_TAG = 'Imported from old Excel (8 NOV)';
export const IMPORT_METHOD = 'Old Data';
export const OLD_SALES_PARTY = 'Old Data Sales';
export const INST_ITEM = 'Instalment sale (old record)';

/** Extra spaces collapsed, capitals kept: what a name is shown as. */
const tidy = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
/** What two names are compared on: same words, any capitals or spacing. */
const key = (s) => tidy(s).toLowerCase();

/** Read the chosen file's text, or throw a message fit for the person choosing it. */
export function parseOldData(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  const ok = d && Array.isArray(d.suppliers) && d.suppliers.length
    && d.suppliers.every((s) => s && s.name && Array.isArray(s.rows) && Array.isArray(s.payments));
  if (!ok) throw new Error('That is not the old-data file (expected oldData.json with suppliers).');
  return d;
}

/**
 * Work out, without writing anything, what the import would do with the app's
 * current data. Returns { groups, summary, warnings }.
 */
export function planOldData({ data, oldData }) {
  const itemByName = new Map((data.items || []).map((i) => [key(i.name), i]));
  const supByName = new Map((data.suppliers || []).map((s) => [key(s.name), s]));

  // Purchases still outside the Suppliers module, by item.
  const standalone = (data.purchases || []).filter((p) => !p.purchaseBillId && !p.supplierId);
  const byItem = new Map();
  standalone.forEach((p) => {
    if (!byItem.has(p.itemId)) byItem.set(p.itemId, []);
    byItem.get(p.itemId).push(p);
  });
  // Every purchase that names a supplier, moved or not: after a first run the rows
  // are linked, and their names must still decide what the supplier is called.
  const namedByItem = new Map();
  (data.purchases || []).filter((p) => tidy(p.supplierName)).forEach((p) => {
    if (!namedByItem.has(p.itemId)) namedByItem.set(p.itemId, []);
    namedByItem.get(p.itemId).push(p);
  });

  /* ---- 1) One group per supplier, named the way the shop already names them. ----
     Each Excel section takes the supplier name most often typed on the shop's
     existing purchases of the same items; only a section with none keeps its own. */
  const groups = new Map();
  const groupFor = (name, seed = {}) => {
    const k = key(name);
    if (!groups.has(k)) {
      groups.set(k, {
        name: tidy(name), existing: supByName.get(k) || null, address: seed.address || '',
        category: seed.category || '', rows: [], payments: [], adopt: [], date: '',
        newLines: [], sales: [], createItems: [], excel: [],
      });
    }
    return groups.get(k);
  };

  oldData.suppliers.forEach((s) => {
    const votes = new Map();
    s.rows.forEach((r) => {
      const it = itemByName.get(key(r.item));
      (namedByItem.get(it?.id) || []).forEach((p) => {
        if (p.supplierName) votes.set(tidy(p.supplierName), (votes.get(tidy(p.supplierName)) || 0) + 1);
      });
    });
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || s.name;
    const g = groupFor(best, { address: s.address, category: s.category });
    g.rows.push(...s.rows.map((r) => ({ ...r, category: s.category })));
    g.payments.push(...s.payments);
    g.excel.push(s.name);
    if (!g.date || String(s.purchaseDate) < g.date) g.date = s.purchaseDate;
  });

  /* ---- 2) Per group: what to move in, what to add, what was sold. ---- */
  const claimed = new Set();
  const warnings = [];
  let openingItems = 0;

  groups.forEach((g) => {
    const perItem = new Map();
    g.rows.forEach((r) => {
      const k = key(r.item);
      if (!perItem.has(k)) perItem.set(k, { name: tidy(r.item), category: r.category, rows: [] });
      perItem.get(k).rows.push(r);
    });

    perItem.forEach((e, k) => {
      const item = itemByName.get(k);
      if (!item) g.createItems.push({ name: e.name, category: e.category, costPrice: e.rows[e.rows.length - 1].cost });
      else if (Number(item.openingStock) > 0) openingItems += 1;

      // This supplier's existing purchase rows of the item move in as they are.
      const mine = (item ? byItem.get(item.id) || [] : [])
        .filter((p) => key(p.supplierName || '') === key(g.name) && !claimed.has(p.id));
      mine.forEach((p) => { claimed.add(p.id); g.adopt.push(p); });
      const have = r2(mine.reduce((s, p) => s + (Number(p.qty) || 0), 0));

      // Only what the Excel says was bought beyond those rows is new.
      const bought = r2(e.rows.reduce((s, r) => s + r.qty, 0));
      const spent = e.rows.reduce((s, r) => s + r.qty * r.cost, 0);
      const more = r2(Math.max(0, bought - have));
      if (more > 0) g.newLines.push({ itemKey: k, name: e.name, qty: more, costPrice: r2(spent / bought) });
      if (have > bought + 0.0001) warnings.push(`${e.name}: the app already has ${have} bought, the sheet says ${bought}`);

      e.rows.filter((r) => r.sold > 0).forEach((r) => g.sales.push({
        itemKey: k, name: e.name, qty: r.sold,
        price: r2(r.revenue / r.sold), costPrice: r.cost,
      }));
    });
  });

  /* ---- 3) Purchases left over (items not in the Excel) go to their own supplier. ---- */
  let loose = 0;
  let noSupplier = 0;
  standalone.forEach((p) => {
    if (claimed.has(p.id)) return;
    if (!tidy(p.supplierName)) { noSupplier += 1; return; }
    groupFor(p.supplierName).adopt.push(p);
    loose += 1;
  });

  // A group that moves existing rows in is already "paid" through them; one
  // starting from nothing keeps the payments the Excel lists.
  const allGroups = [...groups.values()];
  const list = allGroups.filter((g) => g.adopt.length || g.newLines.length || g.sales.length);
  list.forEach((g) => { if (g.adopt.length) g.payments = []; });

  const sum = (f) => r2(list.reduce((s, g) => s + f(g), 0));
  const summary = {
    suppliers: list.length,
    newSuppliers: list.filter((g) => !g.existing).length,
    moved: list.reduce((s, g) => s + g.adopt.length, 0),
    movedLoose: loose,
    added: list.reduce((s, g) => s + g.newLines.length, 0),
    newItems: list.reduce((s, g) => s + g.createItems.length, 0),
    sales: list.reduce((s, g) => s + g.sales.length, 0),
    payments: list.reduce((s, g) => s + g.payments.length, 0),
    paid: sum((g) => g.payments.reduce((t, p) => t + p.amount, 0)),
    soldValue: sum((g) => g.sales.reduce((t, x) => t + x.qty * x.price, 0)),
    addedValue: sum((g) => g.newLines.reduce((t, x) => t + x.qty * x.costPrice, 0)),
    noSupplier,
    asOf: oldData.asOf,
  };
  if (openingItems) {
    warnings.push(`${openingItems} item${openingItems === 1 ? ' has' : 's have'} opening stock typed in, `
      + 'which is counted in addition to the purchases — their stock will read higher than the sheet.');
  }
  if (noSupplier) {
    warnings.push(`${noSupplier} purchase row${noSupplier === 1 ? ' has' : 's have'} no supplier name and stay${noSupplier === 1 ? 's' : ''} on the Purchases page.`);
  }
  const extras = planExtras({ data, oldData });
  Object.assign(summary, {
    assets: extras.assets.length, expenses: extras.expenses.length, salaries: extras.salaries.length,
    newEmployees: extras.newEmployees.length,
    expenseTotal: r2(extras.expenses.reduce((t, x) => t + x.amount, 0)),
    salaryTotal: r2(extras.salaries.reduce((t, x) => t + x.amount, 0)),
    assetTotal: r2(extras.assets.reduce((t, x) => t + x.value, 0)),
    installments: extras.installments.length,
    installTotal: r2(extras.installments.reduce((t, c) => t + c.total, 0)),
    installLeft: r2(extras.installments.reduce((t, c) => t + installmentBill(c, oldData.asOf).left, 0)),
  });
  return { groups: list, allGroups, summary, warnings, extras };
}

/** The sheet's own day, whatever shape the app stored the date in. */
const day = (v) => String(v || '').slice(0, 10);

/**
 * Shop expenses, salaries and assets from the sheet that the app does not have yet. An expense is
 * "already there" when the app has one on the same day for the same amount; a salary when that
 * employee already has one that day for that amount; an asset when one has the same name and value.
 */
export function planExtras({ data, oldData }) {
  const ex = oldData.extras || {};
  const haveExp = new Set((data.expenses || []).map((e) => `${day(e.date)}|${r2(e.amount)}`));
  const haveAsset = new Set((data.assets || []).map((a) => `${key(a.name)}|${r2(a.value)}`));

  // An employee matches on the same name, or one name inside the other ("Faizan" / "Faizan Ali").
  const emps = data.employees || [];
  const empFor = (name) => emps.find((e) => key(e.name) === key(name))
    || emps.find((e) => key(e.name).includes(key(name)) || key(name).includes(key(e.name)));
  const haveTx = new Set((data.employeeTx || []).map((t) => `${t.employeeId}|${day(t.date)}|${r2(t.amount)}`));

  const newEmployees = [];
  const salaries = [];
  (ex.salaries || []).forEach((t) => {
    const e = empFor(t.employee);
    if (!e && !newEmployees.includes(t.employee)) newEmployees.push(t.employee);
    if (e && haveTx.has(`${e.id}|${day(t.date)}|${r2(t.amount)}`)) return;
    salaries.push({ ...t, employeeId: e?.id || '' });
  });
  const haveInst = new Set((data.bills || []).map((b) => String(b.note || '')));
  return {
    assets: (ex.assets || []).filter((a) => !haveAsset.has(`${key(a.name)}|${r2(a.value)}`)),
    expenses: (ex.expenses || []).filter((x) => !haveExp.has(`${day(x.date)}|${r2(x.amount)}`)),
    salaries, newEmployees,
    installments: (ex.installments || []).filter((c) => !haveInst.has(installNote(c))),
  };
}

/** The note that marks an imported instalment bill, so a second run recognises it. */
export const installNote = (c) => `${IMPORT_TAG} — instalment: ${tidy(c.name)} / ${tidy(c.item)} / ${day(c.purchaseDate)}`;

/** A name typed in capitals or lower case only is shown with capitals; mixed case is left as typed. */
const nice = (s) => {
  const t = tidy(s);
  return t === t.toLowerCase() || t === t.toUpperCase()
    ? t.toLowerCase().replace(/(^|[\s.])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : t;
};

const addDaysISO = (iso, n) => {
  const d = new Date(`${day(iso)}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * One customer's instalment bill from the sheet: what was paid and when, and the plan (paid parts on
 * their dates, then what is still owed as one last part due 30 days after the sheet's date).
 */
export function installmentBill(c, asOf) {
  const adv = r2(c.advance || 0);
  const payments = [];
  if (adv > 0) payments.push({ method: IMPORT_METHOD, amount: adv, date: day(c.purchaseDate), note: 'Advance (old record)' });
  let paid = adv;
  const parts = [];
  c.qists.forEach((q) => {
    const amount = q.amount === 'clear' ? r2(c.total - paid) : r2(q.amount);
    if (!(amount > 0)) return;
    paid = r2(paid + amount);
    payments.push({ method: IMPORT_METHOD, amount, date: day(q.date) || day(asOf), note: 'Instalment (old record)' });
    parts.push({ due: day(q.date) || day(asOf), amount });
  });
  const left = r2(c.total - paid);
  if (left > 0.004) parts.push({ due: addDaysISO(asOf, 30), amount: left });
  return { payments, plan: { base: adv, parts }, left: Math.max(0, left) };
}

/**
 * Read-only comparison of the sheet with what the app holds right now, so nothing is left
 * missing: per supplier (bought / sold / available), items, shop records, and the installment
 * customers (who owes what).
 */
export function checkOldData({ data, oldData }) {
  const { allGroups, extras } = planOldData({ data, oldData });
  const supByName = new Map((data.suppliers || []).map((s) => [key(s.name), s]));
  const itemNames = new Set((data.items || []).map((i) => key(i.name)));
  const ex = oldData.extras || {};

  const suppliers = allGroups.filter((g) => g.rows.length).map((g) => {
    const bought = r2(g.rows.reduce((t, r) => t + r.qty, 0));
    const sold = r2(g.rows.reduce((t, r) => t + r.sold, 0));
    const sheet = { bought, sold, available: r2(bought - sold) };
    const sup = supByName.get(key(g.name));
    let app = null;
    if (sup) {
      const rows = supplierStockRows(sup.id, data);
      const sum = (f) => r2(rows.reduce((t, r) => t + r[f], 0));
      app = { bought: sum('purchased'), sold: sum('sold'), available: sum('available') };
    }
    const ok = Boolean(app) && ['bought', 'sold', 'available'].every((f) => Math.abs(app[f] - sheet[f]) < 0.01);
    return { name: g.name, sheet, app, ok };
  });

  const sheetItems = new Set();
  oldData.suppliers.forEach((s) => s.rows.forEach((r) => sheetItems.add(key(r.item))));
  const missingItems = [...sheetItems].filter((k) => !itemNames.has(k));

  // Installment customers: one row per person (they can have several bills), found as a party, and does
  // the app agree on what they still owe?
  const derived = deriveBills(data.bills || [], data);
  const parties = data.parties || [];
  const byPerson = new Map();
  (ex.installments || []).forEach((c) => {
    const k = key(c.name);
    if (!byPerson.has(k)) byPerson.set(k, { name: nice(c.name), items: [], total: 0, left: 0 });
    const e = byPerson.get(k);
    e.items.push(tidy(c.item));
    e.total = r2(e.total + c.total);
    e.left = r2(e.left + installmentBill(c, oldData.asOf).left);
  });
  const customers = [...byPerson.entries()].map(([k, e]) => {
    const party = parties.find((p) => key(p.name) === k);
    const appLeft = party ? r2(partyDue(party.id, derived)) : null;
    return {
      name: e.name, item: e.items.join(', '), total: e.total, left: e.left, appLeft, found: Boolean(party),
      ok: Boolean(party) && Math.abs(appLeft - e.left) < 1,
    };
  });

  const exp = oldData.extras?.expenses || [];
  const sal = oldData.extras?.salaries || [];
  const ast = oldData.extras?.assets || [];
  return {
    suppliers,
    items: { sheet: sheetItems.size, missing: missingItems },
    records: {
      expenses: { sheet: exp.length, missing: extras.expenses.length },
      salaries: { sheet: sal.length, missing: extras.salaries.length },
      assets: { sheet: ast.length, missing: extras.assets.length },
    },
    customers,
    salesCross: {
      dailySheet: r2(ex.dailySalesTotal || 0),
      itemSold: r2(oldData.suppliers.reduce((t, s) => t + s.rows.reduce((u, r) => u + r.revenue, 0), 0)),
    },
    notes: ex.notes || [],
  };
}

/**
 * Run the import.
 * @param api       the app's api object
 * @param data      current app data (to reuse what already exists)
 * @param settings  app settings (rounding rule for the old sales bills)
 * @param oldData   the parsed oldData.json (see parseOldData)
 * @param onStep    (text) => void, for progress
 */
export async function importOldData({ api, data, settings, oldData, onStep = () => {}, extras: withExtras = true }) {
  const { groups, extras } = planOldData({ data, oldData });
  const supByName = new Map((data.suppliers || []).map((s) => [key(s.name), s]));
  const itemByName = new Map((data.items || []).map((i) => [key(i.name), i]));
  const billDone = new Set((data.purchaseBills || [])
    .filter((b) => b.note === IMPORT_TAG).map((b) => b.supplierId));
  const payDone = new Set((data.supplierPayments || [])
    .map((p) => `${p.supplierId}|${p.date}|${r2(p.amount)}|${p.note}`));
  // Done before, either as old sold items (now) or as an old-sales bill (the earlier way of importing).
  const salesDone = new Set([
    ...(data.oldSales || []).filter((o) => String(o.note || '').startsWith(IMPORT_TAG)).map((o) => o.note),
    ...(data.bills || []).filter((b) => String(b.note || '').startsWith(IMPORT_TAG)).map((b) => b.note),
  ]);

  const result = {
    suppliers: 0, moved: 0, items: 0, purchases: 0, payments: 0, sales: 0, skipped: [],
    expenses: 0, salaries: 0, assets: 0, employees: 0, installments: 0,
  };
  let n = 0;

  const ensureItem = async (name, category, costPrice) => {
    const k = key(name);
    let item = itemByName.get(k);
    if (!item) {
      item = await api.saveItem({
        name: tidy(name), baseUnit: 'Piece', category: category || '',
        costPrice, openingStock: 0, lowStockAlert: 0,
      });
      itemByName.set(k, item);
      result.items += 1;
    }
    return item;
  };

  for (const g of groups) {
    n += 1;
    const at = `(${n}/${groups.length}) ${g.name}`;

    onStep(`${at}: supplier`);
    let sup = supByName.get(key(g.name));
    if (!sup) {
      sup = await api.saveSupplier({ name: g.name, address: g.address || '', phone: '', openingBalance: 0 });
      supByName.set(key(g.name), sup);
      result.suppliers += 1;
    }

    // Items the sheet has and the app does not yet.
    let made = 0;
    for (const it of g.createItems) {
      made += 1;
      onStep(`${at}: item ${made}/${g.createItems.length}`);
      await ensureItem(it.name, it.category, it.costPrice);
    }

    // Purchase bill. A bill already tagged for this supplier means the sheet's
    // extra lines went in on an earlier run, so they are not added again.
    const again = billDone.has(sup.id);
    const newLines = [];
    if (!again) {
      for (const l of g.newLines) {
        newLines.push({ itemId: (await ensureItem(l.name, '', l.costPrice)).id, qty: l.qty, costPrice: l.costPrice });
      }
    }
    const date = g.date || (g.adopt[0] ? String(g.adopt[0].date).slice(0, 10) : undefined);

    if (g.adopt.length) {
      onStep(`${at}: moving ${g.adopt.length} purchase rows`);
      await api.adoptPurchases({
        supplierId: sup.id, purchaseIds: g.adopt.map((p) => p.id), newLines,
        note: IMPORT_TAG, method: IMPORT_METHOD, date,
      });
      result.moved += g.adopt.length;
      result.purchases += 1;
    } else if (newLines.length) {
      onStep(`${at}: purchase bill`);
      await api.savePurchaseBill({
        supplierId: sup.id, date: g.date, invoiceNo: '', note: IMPORT_TAG,
        lines: newLines, paidNow: 0, received: true,
      });
      result.purchases += 1;
    } else if (again) {
      result.skipped.push(g.name);
    }

    // Payments from the sheet — only for a supplier that had nothing in the app. One whose
    // purchases were moved in before is already recorded as paid, so it gets none.
    const movedBefore = (data.supplierPayments || []).some((x) => x.supplierId === sup.id
      && String(x.note || '').startsWith('Paid - recorded before'));
    for (const p of movedBefore ? [] : g.payments) {
      const pay = { date: p.date || g.date, amount: p.amount, note: p.note };
      if (payDone.has(`${sup.id}|${pay.date}|${r2(pay.amount)}|${pay.note}`)) continue;
      onStep(`${at}: payment ${pay.amount}`);
      await api.addSupplierPayment({ supplierId: sup.id, ...pay, method: IMPORT_METHOD });
      result.payments += 1;
    }

    // What was already sold, as OLD SOLD ITEMS drawn from this supplier: they count against stock and
    // show on the Old tabs, but they are not bills, so no ledger, bill list or account sees them.
    const salesNote = `${IMPORT_TAG} — ${g.name}`;
    if (g.sales.length && !salesDone.has(salesNote)) {
      onStep(`${at}: old sold items`);
      const rows = [];
      for (const x of g.sales) {
        const item = itemByName.get(x.itemKey) || await ensureItem(x.name, '', x.costPrice);
        rows.push({
          itemId: item.id, itemName: item.name, supplierId: sup.id, supplierName: sup.name,
          customerName: '', qty: x.qty, unit: item.baseUnit || 'Piece',
          costPrice: x.costPrice, salePrice: x.price,
          buyDate: g.date || '', soldDate: oldData.asOf, note: salesNote,
        });
      }
      await api.addOldSales(rows);
      result.sales += 1;
    }
  }

  /* ---- Shop records, when ticked: each created only if the app does not already have it. ---- */
  if (withExtras) {
    let i = 0;
    for (const a of extras.assets) {
      i += 1;
      onStep(`Assets ${i}/${extras.assets.length}`);
      await api.saveAsset({ name: a.name, value: a.value, date: a.date, note: a.note });
      result.assets += 1;
    }

    const empId = new Map();
    for (const name of extras.newEmployees) {
      onStep(`Employee: ${name}`);
      const sal = extras.salaries.filter((t) => t.employee === name);
      const rec = await api.saveEmployee({
        name, role: 'Staff', phone: '', monthlySalary: sal[sal.length - 1]?.amount || 0,
        joinDate: sal[0]?.date,
      });
      empId.set(name, rec.id);
      result.employees += 1;
    }
    i = 0;
    for (const t of extras.salaries) {
      i += 1;
      onStep(`Salaries ${i}/${extras.salaries.length}`);
      await api.addEmployeeTx({
        employeeId: t.employeeId || empId.get(t.employee), type: 'salary', amount: t.amount,
        date: t.date, method: IMPORT_METHOD, note: t.note,
      });
      result.salaries += 1;
    }
    i = 0;
    for (const x of extras.expenses) {
      i += 1;
      onStep(`Expenses ${i}/${extras.expenses.length}`);
      await api.saveExpense({ category: x.category, amount: x.amount, date: x.date, method: IMPORT_METHOD, note: x.note });
      result.expenses += 1;
    }
  }

  /* ---- Installment customers, when ticked: a party and one instalment bill each. ---- */
  if (withExtras && extras.installments.length) {
    const parties = new Map((data.parties || []).map((p) => [key(p.name), p]));
    let inst = itemByName.get(key(INST_ITEM));
    if (!inst) {
      onStep('Instalment placeholder item');
      inst = await api.saveItem({
        name: INST_ITEM, baseUnit: 'Piece', category: '', costPrice: 0,
        openingStock: (oldData.extras?.installments || []).length, lowStockAlert: 0,
      });
      itemByName.set(key(INST_ITEM), inst);
    }
    let i = 0;
    for (const c of extras.installments) {
      i += 1;
      onStep(`Installment customers ${i}/${extras.installments.length}`);
      let party = parties.get(key(c.name));
      if (!party) {
        party = await api.saveParty({ name: nice(c.name), phone: '' });
        parties.set(key(c.name), party);
      }
      const b = installmentBill(c, oldData.asOf);
      await api.saveBill({
        partyId: party.id, date: day(c.purchaseDate), dueDate: b.plan.parts[b.plan.parts.length - 1].due,
        note: installNote(c), delivery: 'delivered',
        lines: [{ itemId: inst.id, qty: 1, price: c.total, costPriceAtSale: 0 }],
        payments: b.payments, installPlan: JSON.stringify(b.plan),
      });
      result.installments += 1;
    }
  }
  return result;
}
