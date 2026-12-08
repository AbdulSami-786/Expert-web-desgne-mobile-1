// One supplier's khata: what the shop owes them, every purchase bill, every
// payment and every return, with a running balance.

import { Fragment, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ShoppingCart, Wallet, Undo2, Pencil, Download, Printer, Trash2, Ban, Truck, Phone,
  HandCoins, ListChecks, Receipt, Link2, Unlink, Package, ChevronRight, ChevronDown,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  Card, Button, Modal, Empty, PageHead, Pill, Confirm, Stat, RangePicker, Money, Field, Input,
  SearchBar, Select,
} from '../components/ui';
import AccountPaymentModal from '../components/forms/AccountPaymentModal';
import PurchaseEditModal from '../components/forms/PurchaseEditModal';
import SupplierForm from '../components/forms/SupplierForm';
import PurchaseBillModal from '../components/forms/PurchaseBillModal';
import SupplierPaymentModal from '../components/forms/SupplierPaymentModal';
import SupplierReturnModal from '../components/forms/SupplierReturnModal';
import ClaimStockModal from '../components/forms/ClaimStockModal';
import LineDeliveryModal, { DeliveredCount } from '../components/forms/LineDeliveryModal';
import {
  supplierBalance, derivePurchaseBills, supplierCombinedStatement, purchaseBillLines, rangeFor,
  purchaseReceipt, lineReceivedQty, LEDGER_TABS, inLedgerTab, supplierNetBalance, deriveBills,
  supplierStockRows, supplierItemSales, supplierClaimRows,
} from '../lib/calc';
import { money, fmtDate, r2, norm } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';
import { printStatementEntrySlip } from '../lib/slipPrint';

export default function SupplierLedger() {
  usePrintShortcut(() => onPrint());
  const { id } = useParams();
  const nav = useNavigate();
  const { data, settings, mutate, toast } = useApp();

  const [preset, setPreset] = useState('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [dialog, setDialog] = useState(null);       // 'buy' | 'pay' | 'advance' | 'return' | 'edit'
  const [payBillId, setPayBillId] = useState('');
  const [openBillId, setOpenBillId] = useState(null); // purchase bill shown in detail
  const [q, setQ] = useState('');
  const [editLine, setEditLine] = useState(null);   // purchase line being corrected
  const [deleteLine, setDeleteLine] = useState(null);
  const [voiding, setVoiding] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const [deleting, setDeleting] = useState(null);   // statement row to delete
  const [receiving, setReceiving] = useState(false); // ticking off goods that arrived
  const [tab, setTab] = useState('all');             // which kind of entry the ledger shows
  const [linkTo, setLinkTo] = useState('');          // party chosen in the link bar
  const [busy, setBusy] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false); // money in from them as a customer

  const supplier = data.suppliers.find((s) => s.id === id);
  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);

  // `ownBalance` is purchases alone (what Pay Supplier works from); `balance`
  // is the whole account, with sales to a linked customer netted in.
  const ownBalance = supplierBalance(id, data);
  const balance = supplierNetBalance(id, data);
  const bills = useMemo(() => derivePurchaseBills(id, data), [id, data]);
  // Purchases, payments and returns — and, when this supplier is also a
  // customer, their sales too, so both ledgers hold the same entries.
  const allRows = useMemo(() => supplierCombinedStatement(id, data, range.from, range.to), [id, data, range]);
  const linkedParty = supplier?.partyId ? data.parties.find((p) => p.id === supplier.partyId) : null;
  const tabOpts = { supplierView: true };

  // Not linked yet: a party of the same name is almost certainly the same
  // business, so it is offered first.
  const key = (x) => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const sameNameParty = !linkedParty && supplier
    ? data.parties.find((p) => key(p.name) === key(supplier.name)
        && !data.suppliers.some((x) => x.partyId === p.id))
    : null;
  const freeParties = useMemo(() => data.parties
    .filter((p) => p.status !== 'archived' && !data.suppliers.some((x) => x.partyId === p.id))
    .sort((a, b) => String(a.name).localeCompare(String(b.name))), [data.parties, data.suppliers]);

  // Their sales bills, for receiving a payment from them right here.
  const partyBills = useMemo(() => (linkedParty
    ? deriveBills(data.bills, data).filter((b) => b.partyId === linkedParty.id)
    : []), [linkedParty, data]);

  // Looked up by id so the detail view shows fresh totals after a line is
  // edited, and closes by itself if deleting its last line removed the bill.
  const openBill = bills.find((b) => b.id === openBillId) || null;
  const setOpenBill = (b) => setOpenBillId(b ? b.id : null);

  // One search over both lists: a bill matches on its number, invoice, note,
  // date, amounts or any item on it; a ledger entry on its text or amounts.
  const term = norm(q);
  // Newest purchase first on screen (the list itself stays oldest-first for working out which
  // bill a payment settles).
  const shownBills = useMemo(() => {
    const newestFirst = [...bills].reverse();
    if (!term) return newestFirst;
    const nameOf = (itemId) => data.items.find((i) => i.id === itemId)?.name || '';
    return newestFirst.filter((b) => norm([
      b.purchaseNo, b.invoiceNo, b.note, b.voidReason, fmtDate(b.date), b.date, b.total, b.due,
      ...purchaseBillLines(b.id, data).map((l) => `${nameOf(l.itemId)} ${l.qty} ${l.costPrice}`),
    ].filter((v) => v !== undefined && v !== null).join(' ')).includes(term));
  }, [bills, term, data]);
  const tabRows = useMemo(() => allRows.filter((r) => inLedgerTab(r, tab, tabOpts)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allRows, tab]);
  const rows = useMemo(() => (!term ? tabRows : tabRows.filter((r) => norm([
    r.title, r.detail, r.debit, r.credit, r.date ? fmtDate(r.date) : '', r.date,
  ].filter(Boolean).join(' ')).includes(term))), [tabRows, term]);

  // Per item bought from this supplier: how much came, how much sold, how much is left.
  const salesByItem = useMemo(() => supplierItemSales(id, data), [id, data]);
  const [openItems, setOpenItems] = useState(() => new Set());   // items whose sales are shown
  const toggleItem = (itemId) => setOpenItems((s) => {
    const n = new Set(s);
    if (n.has(itemId)) n.delete(itemId); else n.add(itemId);
    return n;
  });
  const stockRows = useMemo(() => supplierStockRows(id, data)
    .map((r) => {
      const it = data.items.find((i) => i.id === r.itemId);
      const sales = salesByItem.get(r.itemId) || [];
      // When this supplier's stock of the item was bought (first buy) and last sold.
      const buys = data.purchases
        .filter((p) => p.supplierId === id && p.itemId === r.itemId && p.date)
        .map((p) => String(p.date).slice(0, 10)).sort();
      const soldDates = sales.map((x) => String(x.date || '').slice(0, 10)).filter(Boolean).sort();
      return {
        ...r, name: it?.name || 'Item', unit: it?.baseUnit || '',
        sales, saleAmount: r2(sales.reduce((s, x) => s + x.amount, 0)),
        buyDate: buys[0] || '', soldDate: soldDates[soldDates.length - 1] || '',
      };
    })
    .filter((r) => !term || norm(r.name).includes(term))
    .sort((a, b) => a.name.localeCompare(b.name)), [id, data, term, salesByItem]);
  // Four separate lists. Damaged is never mixed into Sold or Out of stock: an item that was only
  // written off as damaged shows under Damaged, not under Out of stock. The workflow is
  //   bought -> Available;  logged damaged -> Damaged;  moved to claim / sent back to the supplier -> Claim.
  // A claim changes no stock (the goods already left the shelf), it only moves them to the Claim tab.
  const [stockTab, setStockTab] = useState('available');
  const [claimFor, setClaimFor] = useState(null);      // stock row being moved to Claim
  const [unclaiming, setUnclaiming] = useState(null);  // claim entry being put back on Damaged
  const [openClaims, setOpenClaims] = useState(() => new Set());
  const toggleClaim = (itemId) => setOpenClaims((s) => {
    const n = new Set(s);
    if (n.has(itemId)) n.delete(itemId); else n.add(itemId);
    return n;
  });
  const inStockRows = stockRows.filter((r) => r.available > 0);
  // An item sent back to the supplier lives under Claim, not Out of stock (unless some of it was sold).
  const noStockRows = stockRows.filter((r) => !(r.available > 0)
    && (r.soldUnits > 0 || !(r.damaged > 0 || r.returned > 0)));
  // What is still damaged: everything already moved to Claim has left this list.
  const damagedRows = stockRows.filter((r) => r.damagedLeft > 0);
  const claimRows = useMemo(() => supplierClaimRows(id, data)
    .map((r) => {
      const it = data.items.find((i) => i.id === r.itemId);
      return { ...r, name: it?.name || 'Item', unit: it?.baseUnit || '' };
    })
    .filter((r) => !term || norm(r.name).includes(term))
    .sort((a, b) => a.name.localeCompare(b.name)), [id, data, term]);
  const stockLists = { available: inStockRows, out: noStockRows, damaged: damagedRows, claim: claimRows };
  const shownStock = stockLists[stockTab];
  const stockTotals = useMemo(() => ({
    value: r2(stockRows.reduce((s, r) => s + r.value, 0)),
    saleAmount: r2(stockRows.reduce((s, r) => s + r.saleAmount, 0)),
  }), [stockRows]);

  const totals = useMemo(() => ({
    bought: r2(bills.filter((b) => b.status !== 'voided').reduce((s, b) => s + b.total, 0)),
    paid: r2(data.supplierPayments.filter((p) => p.supplierId === id)
      .reduce((s, p) => s + (Number(p.amount) || 0), 0)),
    returned: r2(data.supplierReturns.filter((r) => r.supplierId === id)
      .reduce((s, r) => s + (Number(r.value) || 0), 0)),
  }), [bills, data, id]);

  if (!supplier) {
    return (
      <Card>
        <Empty icon={Truck} title="Supplier not found"
               action={<Button onClick={() => nav('/suppliers')}>Back to suppliers</Button>} />
      </Card>
    );
  }

  const balanceLabel = balance > 0.004 ? 'You owe'
    : balance < -0.004 ? (linkedParty ? 'They owe you' : 'Advance they hold') : 'Account clear';

  const headers = linkedParty
    ? ['Date', 'Entry', 'Detail', 'You owe more (+)', 'You owe less (−)', 'Balance']
    : ['Date', 'Entry', 'Detail', 'Purchased (+)', 'Paid / Returned (−)', 'Balance'];
  const exportRows = rows.map((r) => [
    r.type === 'opening' ? '' : fmtDate(r.date), r.title, r.detail || '',
    r.debit ? r.debit.toFixed(2) : '', r.credit ? r.credit.toFixed(2) : '', r.balance.toFixed(2),
  ]);

  const onExcel = () => {
    exportExcel(`Supplier ${supplier.name}`, headers, exportRows,
      [`${settings.shopName} — Supplier ledger: ${supplier.name}`, `${balanceLabel}: ${money(Math.abs(balance))}`]);
    toast('Ledger exported');
  };

  // Print one ledger line on the portable printer.
  const printEntry = (r) => printStatementEntrySlip(settings, {
    who: supplier.name, whoLabel: 'Supplier', e: r,
    debitLabel: linkedParty ? 'YOU OWE MORE (+)' : 'PURCHASED (+)',
    creditLabel: linkedParty ? 'YOU OWE LESS (-)' : 'PAID / RETURNED (-)',
  });

  const onPrint = () => printReport({
    title: `Supplier Ledger — ${supplier.name}`,
    subtitle: [supplier.phone, supplier.address].filter(Boolean).join(' · '),
    shopName: settings.shopName,
    headers: headers.map((h, i) => (i >= 3 ? { label: h, align: 'r' } : h)),
    rows: exportRows,
    meta: [`${balanceLabel}: ${money(Math.abs(balance))}`],
  });

  // Take a claim back: its goods return to the Damaged tab. No stock or money moves.
  const doUnclaim = async () => {
    const c = unclaiming;
    setUnclaiming(null);
    await mutate(() => api.deleteStockClaim(c.id), 'Back on the Damaged list').catch(() => {});
  };

  const doVoid = async () => {
    const b = voiding;
    setVoiding(null);
    await mutate(() => api.voidPurchaseBill(b.id, voidReason), `Purchase ${b.purchaseNo} cancelled`)
      .catch(() => {});
    setVoidReason('');
    setOpenBill(null);
  };

  const doDelete = async () => {
    const r = deleting;
    setDeleting(null);
    if (r.type === 'payment') {
      await mutate(() => api.deleteSupplierPayment(r.paymentId), 'Payment deleted').catch(() => {});
    } else if (r.type === 'return') {
      await mutate(() => api.deleteSupplierReturn(r.returnId), 'Return deleted').catch(() => {});
    }
  };

  const doDeleteLine = async () => {
    const l = deleteLine;
    setDeleteLine(null);
    await mutate(() => api.deletePurchase(l.id), 'Purchase line deleted').catch(() => {});
  };

  const linkParty = async (partyId) => {
    if (!partyId || busy) return null;
    setBusy(true);
    try {
      await mutate(() => api.linkPartySupplier(partyId, supplier.id), 'Linked — their sales now show here');
      setLinkTo('');
      return partyId;
    } catch { return null; } finally { setBusy(false); }
  };

  /**
   * Sell to this supplier. Selling needs a party, so the first sale links one:
   * the party of the same name if there is one, otherwise a new party made
   * from this supplier's details.
   */
  const onSell = async () => {
    if (linkedParty) return nav(`/bill/new?party=${linkedParty.id}`);
    if (busy) return;
    let partyId = sameNameParty?.id;
    if (!partyId) {
      setBusy(true);
      try {
        const p = await mutate(() => api.saveParty({
          name: supplier.name, phone: supplier.phone || '', address: supplier.address || '',
        }), null);
        partyId = p?.id;
      } catch { partyId = null; } finally { setBusy(false); }
    }
    if (partyId && await linkParty(partyId)) nav(`/bill/new?party=${partyId}`);
  };

  // Lines for an item deleted from the Items sheet are not shown; the bill's total is unchanged.
  const openLines = openBill ? purchaseBillLines(openBill.id, data) : [];
  const openLineCount = openBill ? data.purchases.filter((p) => p.purchaseBillId === openBill.id).length : 0;

  /** One purchase bill on paper: its lines, total, paid and due. */
  const printPurchase = (b) => {
    const ls = purchaseBillLines(b.id, data);
    const unitOf = (itemId) => data.items.find((i) => i.id === itemId)?.baseUnit || '';
    printReport({
      title: `Purchase ${b.purchaseNo}`,
      subtitle: [supplier.name, supplier.phone].filter(Boolean).join(' · '),
      shopName: settings.shopName,
      headers: ['Item', { label: 'Qty', align: 'r' }, { label: 'Cost', align: 'r' },
                { label: 'Total', align: 'r' }],
      rows: ls.map((l) => [
        data.items.find((i) => i.id === l.itemId)?.name || 'Item',
        `${l.qty} ${unitOf(l.itemId)}`.trim(), money(l.costPrice), money(r2(l.qty * l.costPrice)),
      ]),
      totals: ['Total', '', '', money(b.total)],
      meta: [
        `Date: ${fmtDate(b.date)}`,
        ...(b.invoiceNo ? [`Supplier invoice: ${b.invoiceNo}`] : []),
        `Paid: ${money(b.paid)}`, `Due: ${money(b.due)}`,
        ...(b.status === 'voided' ? ['CANCELLED'] : []),
        ...(b.note ? [`Note: ${b.note}`] : []),
      ],
    });
  };
  const itemName = (itemId) => data.items.find((i) => i.id === itemId)?.name || 'Item';

  return (
    <>
      <PageHead title={supplier.name}
                subtitle={[supplier.phone, supplier.address, supplier.status === 'archived' ? 'Archived' : '']
                  .filter(Boolean).join(' · ') || 'Supplier'}>
        <Button icon={ArrowLeft} onClick={() => nav('/suppliers')}>Suppliers</Button>
        {/* This supplier is also a customer: their full khata nets both sides. */}
        {supplier.partyId && data.parties.some((p) => p.id === supplier.partyId) && (
          <Button icon={HandCoins} onClick={() => nav(`/party/${supplier.partyId}`)}>
            Party Ledger (net)
          </Button>
        )}
        {linkedParty && (
          <Button icon={Unlink} onClick={() => setUnlinkOpen(true)}
                  title="Separate this supplier from their party account">Disconnect</Button>
        )}
        <Button icon={Pencil} onClick={() => setDialog('edit')}>Edit</Button>
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button icon={Printer} onClick={onPrint}>Print</Button>
      </PageHead>

      <div className="row mb-2" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Button variant="primary" icon={ShoppingCart} onClick={() => setDialog('buy')}>New Purchase</Button>
        <Button icon={Wallet} onClick={() => { setPayBillId(''); setDialog('pay'); }}>Pay Supplier</Button>
        <Button icon={HandCoins} onClick={() => setDialog('advance')}>Give Advance</Button>
        <Button icon={Undo2} onClick={() => setDialog('return')}>Return Goods</Button>
        <Button icon={Receipt} onClick={onSell} loading={busy}
                title="Sell goods to this supplier">New Sale</Button>
        {linkedParty && (
          <Button icon={Wallet} onClick={() => setReceiveOpen(true)}
                  title="Money received from them for goods you sold them">Receive Payment</Button>
        )}
        {supplier.phone && (
          <a className="btn" href={`tel:${supplier.phone}`}><Phone size={15} /> Call</a>
        )}
        <span className="spacer" />
        <SearchBar value={q} onChange={setQ} placeholder="Search item, PUR no, invoice, note…"
                   style={{ minWidth: 240 }} />
      </div>

      {/* Not linked to a party: offer it, so their sales show on this page. */}
      {!linkedParty && (
        <Card tight>
          <div className="row wrap" style={{ gap: 8, padding: '10px 12px', alignItems: 'center' }}>
            <Link2 size={16} />
            <span className="small" style={{ flex: '1 1 240px' }}>
              {sameNameParty
                ? <>Party <strong>{sameNameParty.name}</strong> has the same name. Link them to see sales and purchases together.</>
                : 'Do you also sell to this supplier? Link them to their party to see sales and purchases together.'}
            </span>
            {sameNameParty ? (
              <Button size="sm" variant="primary" icon={Link2} loading={busy}
                      onClick={() => linkParty(sameNameParty.id)}>Link</Button>
            ) : (
              <>
                <Select value={linkTo} onChange={(e) => setLinkTo(e.target.value)} style={{ width: 200 }}>
                  <option value="">Choose a party…</option>
                  {freeParties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
                <Button size="sm" variant="primary" icon={Link2} loading={busy} disabled={!linkTo}
                        onClick={() => linkParty(linkTo)}>Link</Button>
              </>
            )}
          </div>
        </Card>
      )}

      <div className="stat-grid">
        {/* One figure for the whole account. Also a customer: their sales are
            netted in, so this matches the Suppliers list, the party ledger's
            Net Balance and the last line of the ledger below. */}
        <Stat label={balanceLabel} value={money(Math.abs(balance))}
              icon={linkedParty ? HandCoins : Wallet}
              tone={balance > 0.004 ? '#DC2626' : '#16A34A'}
              note={linkedParty
                ? (balance > 0.004 ? `You owe ${linkedParty.name}`
                  : balance < -0.004 ? `${linkedParty.name} owes you` : 'Account is settled')
                  + (Math.abs(ownBalance - balance) > 0.004
                    ? ` · purchases alone: ${ownBalance > 0.004 ? `you owe ${money(ownBalance)}`
                      : ownBalance < -0.004 ? `advance ${money(-ownBalance)}` : 'clear'}`
                    : '')
                : undefined}
              onClick={linkedParty ? () => nav(`/party/${linkedParty.id}`) : undefined} />
        <Stat label="Total purchased" value={money(totals.bought)} icon={ShoppingCart} tone="#D9390B" />
        <Stat label="Total paid" value={money(totals.paid)} icon={Wallet} tone="#16A34A" />
        <Stat label="Returned to supplier" value={money(totals.returned)} icon={Undo2} tone="#F59E0B" />
      </div>

      <Card title="Stock from this supplier"
            subtitle={`${inStockRows.length} available · ${noStockRows.length} out of stock · ${damagedRows.length} damaged · ${claimRows.length} in claim · ${money(stockTotals.value)} stock left at cost · ${money(stockTotals.saleAmount)} sold so far — tap an item to see its sales`}
            tight>
        {!stockRows.length ? (
          <Empty icon={Package} title={term ? 'No matching items' : 'No stock bought yet'}
                 message={term ? `Nothing matches "${q}".` : 'Items you buy from this supplier will show here, with how much is sold and left.'} />
        ) : (
          <>
          <div className="seg" style={{ margin: '10px 12px', flexWrap: 'wrap' }}>
            {[['available', 'Available', inStockRows], ['out', 'Out of stock', noStockRows],
              ['damaged', 'Damaged', damagedRows], ['claim', 'Claim', claimRows]]
              .map(([value, label, list]) => (
                <button key={value} className={stockTab === value ? 'active' : ''} onClick={() => setStockTab(value)}>
                  {label} <span className="muted small">({list.length})</span>
                </button>
              ))}
          </div>
          {!stockLists[stockTab].length ? (
            <Empty icon={Package}
                   title={{ available: 'Nothing in stock', out: 'Nothing is out of stock', damaged: 'No damaged items',
                     claim: 'Nothing claimed yet' }[stockTab]}
                   message={{ available: 'Every item bought from this supplier is sold out or damaged.',
                     out: 'Items that sell out will be listed here.',
                     damaged: 'Damaged stock logged against this supplier will be listed here. Use Claim on a row to move it to the Claim tab.',
                     claim: 'Damaged goods you move to Claim, and goods you return to this supplier, are listed here.' }[stockTab]} />
          ) : stockTab === 'claim' ? (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Item</th><th className="r">Claimed (damaged)</th><th className="r">Returned to supplier</th>
                  <th className="r">Total</th><th className="r">Value at cost</th>
                </tr>
              </thead>
              <tbody>
                {claimRows.map((r) => {
                  const open = openClaims.has(r.itemId);
                  return (
                    <Fragment key={r.itemId}>
                      <tr className="clickable" onClick={() => toggleClaim(r.itemId)} title="Show each claim and return">
                        <td style={{ fontWeight: 600 }}>
                          {open ? <ChevronDown size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
                                : <ChevronRight size={14} style={{ verticalAlign: -2, marginRight: 4 }} />}
                          {r.name}
                        </td>
                        <td className="r num">{r.claimed > 0 ? `${r.claimed} ${r.unit}` : <span className="muted">—</span>}</td>
                        <td className="r num">{r.returned > 0 ? `${r.returned} ${r.unit}` : <span className="muted">—</span>}</td>
                        <td className="r strong"><span className="num">{r.qty} {r.unit}</span></td>
                        <td className="r strong"><Money value={r.value} /></td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={5} style={{ background: '#FAFAFB', padding: '4px 12px 10px 30px' }}>
                            <table className="tbl" style={{ margin: 0 }}>
                              <thead>
                                <tr><th>Date</th><th>What</th><th>Note</th><th className="r">Qty</th>
                                    <th className="r">Value</th><th style={{ width: 44 }}></th></tr>
                              </thead>
                              <tbody>
                                {r.entries.map((x) => (
                                  <tr key={`${x.kind}-${x.id}`}>
                                    <td className="nowrap">{x.date ? fmtDate(x.date) : '—'}</td>
                                    <td>
                                      <Pill status={x.kind === 'claim' ? 'partial' : 'neutral'}
                                            label={x.kind === 'claim' ? 'Claimed (damaged)' : 'Returned to supplier'} />
                                      {x.ref && <span className="small muted"> · {x.ref}</span>}
                                    </td>
                                    <td className="small">{x.note || <span className="muted">—</span>}</td>
                                    <td className="r num">{x.qty} {r.unit}</td>
                                    <td className="r"><Money value={x.value} /></td>
                                    <td>
                                      {x.kind === 'claim' && (
                                        <button className="btn btn-ghost btn-sm" title="Put these back on the Damaged list"
                                                onClick={() => setUnclaiming({ ...x, name: r.name, unit: r.unit })}>
                                          <Undo2 size={14} />
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>{claimRows.length} items</td>
                  <td className="r">{r2(claimRows.reduce((s, r) => s + r.claimed, 0))}</td>
                  <td className="r">{r2(claimRows.reduce((s, r) => s + r.returned, 0))}</td>
                  <td className="r">{r2(claimRows.reduce((s, r) => s + r.qty, 0))}</td>
                  <td className="r">{money(claimRows.reduce((s, r) => s + r.value, 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Item</th><th>Bought on</th><th>Sold on</th>
                  <th className="r">Bought</th><th className="r">Sold</th>
                  <th className="r">Sale amount</th>
                  {stockTab === 'damaged'
                    ? <><th className="r">Damaged</th><th className="r">Cost</th><th className="r">Loss at cost</th><th style={{ width: 96 }}></th></>
                    : <><th className="r">Available</th><th className="r">Cost</th><th className="r">Stock value</th></>}
                </tr>
              </thead>
              {[[stockTab, stockLists[stockTab], stockTab !== 'available']]
                .map(([label, list, out]) => (
                  <tbody key={label}>
                    {list.map((r) => {
                      const open = openItems.has(r.itemId);
                      return (
                        <Fragment key={r.itemId}>
                          <tr className="clickable" onClick={() => toggleItem(r.itemId)}
                              title="Show this item's previous sales">
                            <td style={{ fontWeight: 600 }}>
                              {open ? <ChevronDown size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
                                    : <ChevronRight size={14} style={{ verticalAlign: -2, marginRight: 4 }} />}
                              {r.name}
                            </td>
                            <td className="nowrap small">{r.buyDate ? fmtDate(r.buyDate) : <span className="muted">—</span>}</td>
                            <td className="nowrap small">{r.soldDate ? fmtDate(r.soldDate) : <span className="muted">—</span>}</td>
                            <td className="r num">{r.purchased} {r.unit}</td>
                            <td className="r num">{r.soldUnits} {r.unit}</td>
                            <td className="r">{r.saleAmount > 0 ? <Money value={r.saleAmount} /> : <span className="muted">—</span>}</td>
                            {stockTab === 'damaged' ? (
                              <>
                                <td className="r strong">
                                  <span className="num" style={{ color: 'var(--danger)' }}>{r.damagedLeft} {r.unit}</span>
                                </td>
                                <td className="r"><Money value={r.cost} /></td>
                                <td className="r strong"><Money value={r.damagedLeft * r.cost} /></td>
                                <td onClick={(e) => e.stopPropagation()}>
                                  <button className="btn btn-sm" title="Move these damaged goods to the Claim tab"
                                          onClick={() => setClaimFor(r)}>
                                    <HandCoins size={14} /> Claim
                                  </button>
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="r strong">
                                  <span className="num" style={{ color: out ? 'var(--danger)' : undefined }}>
                                    {r.available} {r.unit}
                                  </span>
                                </td>
                                <td className="r"><Money value={r.cost} /></td>
                                <td className="r strong"><Money value={r.value} /></td>
                              </>
                            )}
                          </tr>
                          {open && (
                            <tr>
                              <td colSpan={10} style={{ background: '#FAFAFB', padding: '4px 12px 10px 30px' }}>
                                {r.sales.length ? (
                                  <table className="tbl" style={{ margin: 0 }}>
                                    <thead>
                                      <tr><th>Date</th><th>Bill</th><th>Customer</th>
                                          <th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr>
                                    </thead>
                                    <tbody>
                                      {r.sales.map((x) => (
                                        <tr key={x.id} className={x.billId ? 'clickable' : ''}
                                            onClick={x.billId ? () => nav(`/bill/${x.billId}`) : undefined}>
                                          <td className="nowrap">{x.date ? fmtDate(x.date) : '—'}</td>
                                          <td>{x.billNo || <span className="muted">Old record</span>}</td>
                                          <td>{x.party || <span className="muted">—</span>}</td>
                                          <td className="r num">{x.qty} {x.unit}</td>
                                          <td className="r"><Money value={x.price} /></td>
                                          <td className="r strong"><Money value={x.amount} /></td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                ) : (
                                  <div className="small muted" style={{ padding: '8px 0' }}>
                                    {r.soldUnits > 0
                                      ? `${r.soldUnits} ${r.unit} sold, but those sales were not tied to this supplier when billed.`
                                      : 'Nothing sold from this supplier yet.'}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                ))}
              <tfoot>
                <tr>
                  <td colSpan={3}>{shownStock.length} items</td>
                  <td className="r">{r2(shownStock.reduce((s, r) => s + r.purchased, 0))}</td>
                  <td className="r">{r2(shownStock.reduce((s, r) => s + r.soldUnits, 0))}</td>
                  <td className="r">{money(shownStock.reduce((s, r) => s + r.saleAmount, 0))}</td>
                  {stockTab === 'damaged' ? (
                    <>
                      <td className="r">{r2(shownStock.reduce((s, r) => s + r.damagedLeft, 0))}</td>
                      <td></td>
                      <td className="r">{money(shownStock.reduce((s, r) => s + r.damagedLeft * r.cost, 0))}</td>
                      <td></td>
                    </>
                  ) : (
                    <>
                      <td className="r">{r2(shownStock.reduce((s, r) => s + r.available, 0))}</td>
                      <td></td>
                      <td className="r">{money(shownStock.reduce((s, r) => s + r.value, 0))}</td>
                    </>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
          )}
          </>
        )}
      </Card>

      <Card title="Purchase bills" subtitle="Payments made against a bill settle that bill; other payments settle the oldest first" tight>
        {bills.length > 0 && !shownBills.length ? (
          <Empty icon={ShoppingCart} title="No matching purchases" message={`Nothing matches "${q}".`} />
        ) : !bills.length ? (
          <Empty icon={ShoppingCart} title="No purchases yet"
                 message="Record stock bought from this supplier."
                 action={<Button variant="primary" icon={ShoppingCart} onClick={() => setDialog('buy')}>New Purchase</Button>} />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Purchase</th><th>Date</th><th>Invoice</th>
                  <th className="r">Total</th><th className="r">Paid</th><th className="r">Due</th>
                  <th>Status</th><th style={{ width: 90 }}></th>
                </tr>
              </thead>
              <tbody>
                {shownBills.map((b) => (
                  <tr key={b.id} className="clickable" onClick={() => nav(`/purchase/${b.id}`)}>
                    <td className="strong">{b.purchaseNo}</td>
                    <td className="nowrap">{fmtDate(b.date)}</td>
                    <td>{b.invoiceNo || <span className="muted">—</span>}</td>
                    <td className="r"><Money value={b.total} /></td>
                    <td className="r"><Money value={b.paid} /></td>
                    <td className="r strong">{b.due > 0 ? <span className="money neg">{money(b.due)}</span> : '—'}</td>
                    <td>
                      <Pill status={b.status} label={b.status === 'voided' ? 'Cancelled' : undefined} />
                      {b.status !== 'voided' && (() => {
                        const r = purchaseReceipt(purchaseBillLines(b.id, data)).state;
                        return r === 'received' ? null : (
                          <div style={{ marginTop: 3 }}>
                            <Pill status={r === 'partial' ? 'part-received' : 'not-received'} />
                          </div>
                        );
                      })()}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {b.status !== 'voided' && b.due > 0 && (
                        <Button size="sm" onClick={() => { setPayBillId(b.id); setDialog('pay'); }}>Pay</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-2 mb-2">
        <RangePicker value={preset} onChange={setPreset} custom={custom} onCustomChange={setCustom}
                     presets={[{ value: 'all', label: 'All time' }, { value: 'month', label: 'This month' },
                               { value: 'lastMonth', label: 'Last month' }]} />
      </div>

      <Card title="Ledger" tight
            subtitle={linkedParty
              ? `Purchases and sales to ${linkedParty.name} together — balance is what you owe them, net`
              : 'Purchases add to what you owe; payments and returns reduce it'}>
        <div className="seg" style={{ margin: '10px 12px', flexWrap: 'wrap' }}>
          {LEDGER_TABS
            .map((t) => (
              <button key={t.value} className={tab === t.value ? 'active' : ''}
                      onClick={() => setTab(t.value)}>
                {t.label} <span className="muted small">({allRows.filter((r) => inLedgerTab(r, t.value, tabOpts)).length})</span>
              </button>
            ))}
        </div>
        {!rows.length ? (
          <Empty icon={Truck} title="No entries"
                 message={(tab === 'sales' || tab === 'received') && !linkedParty
                   ? 'Nothing sold to this supplier yet. Use New Sale, or link their party above.'
                   : 'Nothing recorded in this period.'} />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th><th>Entry</th>
                  <th className="r">{headers[3]}</th><th className="r">{headers[4]}</th>
                  <th className="r">Balance</th><th style={{ width: 80 }}></th>
                </tr>
              </thead>
              <tbody>
                {/* newest entry first; each line keeps its running balance from date order */}
                {[...rows].reverse().map((r) => (
                  <tr key={r.id} style={r.voided ? { opacity: 0.55 } : undefined}
                      className={(r.side === 'sale' && r.billId) || r.purchaseBillId ? 'clickable' : ''}
                      onClick={() => {
                        if (r.side === 'sale' && r.billId) nav(`/bill/${r.billId}`);
                        else if (r.purchaseBillId) nav(`/purchase/${r.purchaseBillId}`);
                      }}>
                    <td className="nowrap">{r.type === 'opening' ? '—' : fmtDate(r.date)}</td>
                    <td>
                      <div style={{ fontWeight: 600, textDecoration: r.voided || r.struck ? 'line-through' : 'none' }}>
                        {r.side === 'sale' && <><Pill status="paid" label="Sale" />{' '}</>}
                        {r.title}
                      </div>
                      {r.detail && <div className="small muted">{r.detail}</div>}
                    </td>
                    <td className="r">
                      {r.debit ? <Money value={r.debit} />
                        // Cheque from them not yet cleared: shown, not counted.
                        : r.pending > 0 ? <span className="money" style={{ color: '#B45309' }}>({money(r.pending)})</span>
                        : ''}
                    </td>
                    <td className="r">{r.credit ? <Money value={r.credit} /> : ''}</td>
                    <td className="r strong">
                      <span className={`money ${r.balance > 0.004 ? 'neg' : r.balance < -0.004 ? 'pos' : ''}`}>
                        {money(Math.abs(r.balance))}{r.balance < -0.004 ? ' adv' : ''}
                      </span>
                    </td>
                    <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn btn-ghost btn-sm" title="Print this entry" aria-label="Print this entry"
                              onClick={() => printEntry(r)}>
                        <Printer size={14} />
                      </button>
                      {(r.type === 'payment' || r.type === 'return') && (
                        <button className="btn btn-ghost btn-sm" title="Delete this entry"
                                onClick={() => setDeleting(r)}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ---- Purchase bill detail ---- */}
      {/* Hidden, not closed, while one of its lines is being edited or deleted:
          stacking two dialogs would leave the outer one trapping Tab and Escape. */}
      <Modal open={Boolean(openBill) && !editLine && !deleteLine && !receiving}
             title={openBill ? `Purchase ${openBill.purchaseNo}` : ''}
             onClose={() => setOpenBill(null)}
             footer={openBill && openBill.status !== 'voided' ? (
               <>
                 <Button icon={Ban} variant="danger" onClick={() => setVoiding(openBill)}>Cancel purchase</Button>
                 <span className="spacer" />
                 <Button icon={Printer} onClick={() => printPurchase(openBill)}>Print</Button>
                 <Button icon={ListChecks} onClick={() => setReceiving(true)}>Receiving</Button>
                 {openBill.due > 0 && (
                   <Button variant="primary" icon={Wallet}
                           onClick={() => { setPayBillId(openBill.id); setOpenBill(null); setDialog('pay'); }}>
                     Pay {money(openBill.due)}
                   </Button>
                 )}
               </>
             ) : openBill ? (
               <Button icon={Printer} onClick={() => printPurchase(openBill)}>Print</Button>
             ) : null}>
        {openBill && (
          <>
            <div className="small muted mb-2">
              {fmtDate(openBill.date)}
              {openBill.invoiceNo ? ` · Supplier invoice ${openBill.invoiceNo}` : ''}
              {openBill.note ? ` · ${openBill.note}` : ''}
              {openBill.status === 'voided' ? ` · CANCELLED${openBill.voidReason ? ` — ${openBill.voidReason}` : ''}` : ''}
            </div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th><th className="r">Qty</th><th className="r">Cost</th><th className="r">Total</th>
                    {openBill.status !== 'voided' && <th className="r">Received</th>}
                    {openBill.status !== 'voided' && <th style={{ width: 76 }}></th>}
                  </tr>
                </thead>
                <tbody>
                  {openLines.map((l) => (
                    <tr key={l.id}>
                      <td>{itemName(l.itemId)}</td>
                      <td className="r">{l.qty}</td>
                      <td className="r"><Money value={l.costPrice} /></td>
                      <td className="r strong"><Money value={r2(l.qty * l.costPrice)} /></td>
                      {openBill.status !== 'voided' && (
                        <td className="r nowrap"><DeliveredCount done={lineReceivedQty(l)} qty={Number(l.qty) || 0} /></td>
                      )}
                      {openBill.status !== 'voided' && (
                        <td className="nowrap">
                          <button className="btn btn-ghost btn-sm" title="Edit this line"
                                  onClick={() => setEditLine(l)}>
                            <Pencil size={14} />
                          </button>
                          <button className="btn btn-ghost btn-sm" title="Delete this line"
                                  onClick={() => setDeleteLine(l)}>
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={3}>Total</td><td className="r">{money(openBill.total)}</td></tr>
                  <tr><td colSpan={3}>Paid</td><td className="r">{money(openBill.paid)}</td></tr>
                  {openBill.returned > 0 && (
                    <tr><td colSpan={3}>Returned</td><td className="r">{money(openBill.returned)}</td></tr>
                  )}
                  <tr><td colSpan={3}>Due</td><td className="r">{money(openBill.due)}</td></tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Modal>

      <Modal open={Boolean(voiding)} title="Cancel this purchase?" onClose={() => setVoiding(null)}
             footer={
               <>
                 <Button onClick={() => setVoiding(null)}>Keep it</Button>
                 <Button variant="danger" icon={Ban} onClick={doVoid}>Cancel purchase</Button>
               </>
             }>
        <p className="small">
          {voiding?.purchaseNo} will stop counting: its items come out of stock and its total comes
          off what you owe. It stays visible, struck through. Any payment made against it stays and
          counts toward this supplier's other bills, or as an advance.
        </p>
        <Field label="Reason">
          <Input value={voidReason} onChange={(e) => setVoidReason(e.target.value)}
                 placeholder="e.g. entered twice" autoFocus />
        </Field>
      </Modal>

      <PurchaseEditModal purchase={editLine} onClose={() => setEditLine(null)} />

      <LineDeliveryModal open={receiving && Boolean(openBill)} onClose={() => setReceiving(false)}
                         title={openBill ? `Goods received — ${openBill.purchaseNo}` : ''} verb="Received"
                         lines={openLines.map((l) => ({
                           id: l.id, name: itemName(l.itemId), qty: Number(l.qty) || 0,
                           unit: data.items.find((i) => i.id === l.itemId)?.baseUnit || '',
                           done: lineReceivedQty(l),
                         }))}
                         onSave={(changes) => mutate(
                           () => api.setPurchaseReceipt(openBill.id,
                             changes.map((c) => ({ id: c.id, receivedQty: c.qty }))),
                           'Receiving updated',
                         )} />
      <Confirm
        open={unlinkOpen}
        title="Disconnect from party?"
        confirmLabel="Disconnect"
        message={`${supplier.name} will no longer be linked to party "${linkedParty?.name || ''}". `
          + 'Nothing is deleted — all bills, purchases and payments stay. The two accounts '
          + 'just stop being netted together, and you can link them again any time.'}
        onCancel={() => setUnlinkOpen(false)}
        onConfirm={async () => {
          setUnlinkOpen(false);
          await mutate(() => api.unlinkPartySupplier(supplier.id), 'Disconnected').catch(() => {});
        }}
      />

      <Confirm
        open={Boolean(deleteLine)}
        danger
        title="Delete this line?"
        message={deleteLine && openBill
          ? `${itemName(deleteLine.itemId)} ${deleteLine.qty} @ ${money(deleteLine.costPrice)}. `
            + (openLineCount > 1
              ? `The stock comes back out and ${openBill.purchaseNo}'s total drops by ${money(r2(deleteLine.qty * deleteLine.costPrice))}.`
              : `This is the only line, so purchase ${openBill.purchaseNo} is removed. `
                + "Any payment made on it stays on this supplier's account.")
          : ''}
        confirmLabel="Delete"
        onConfirm={doDeleteLine}
        onCancel={() => setDeleteLine(null)}
      />

      <Confirm
        open={Boolean(deleting)}
        danger
        title={deleting?.type === 'payment'
          ? (deleting.isAdvance ? 'Delete this advance?' : 'Delete this payment?')
          : 'Delete this return?'}
        message={deleting ? `${deleting.title} — ${money(deleting.credit)}. `
          + (deleting.type === 'payment'
            ? 'The money goes back into your account balance and the supplier balance goes up again.'
            : 'The items go back into stock and the supplier balance goes up again.') : ''}
        confirmLabel="Delete"
        onConfirm={doDelete}
        onCancel={() => setDeleting(null)}
      />

      <Modal open={dialog === 'edit'} title={`Edit ${supplier.name}`} onClose={() => setDialog(null)}>
        {dialog === 'edit' && (
          <SupplierForm supplier={supplier} onSaved={() => setDialog(null)} onCancel={() => setDialog(null)} />
        )}
      </Modal>
      <PurchaseBillModal open={dialog === 'buy'} supplierId={id} onClose={() => setDialog(null)} />
      <SupplierPaymentModal open={dialog === 'pay'} supplierId={id} purchaseBillId={payBillId}
                            onClose={() => setDialog(null)} />
      <SupplierPaymentModal open={dialog === 'advance'} supplierId={id} advance
                            onClose={() => setDialog(null)} />
      <SupplierReturnModal open={dialog === 'return'} supplierId={id} onClose={() => setDialog(null)} />
      <ClaimStockModal open={Boolean(claimFor)} supplierId={id} row={claimFor} onClose={() => setClaimFor(null)} />
      <Confirm
        open={Boolean(unclaiming)}
        title="Put these back on the Damaged list?"
        message={unclaiming ? `${unclaiming.qty} ${unclaiming.unit} of ${unclaiming.name} will leave the Claim tab and show under Damaged again. Stock and money do not change.` : ''}
        confirmLabel="Put back"
        onConfirm={doUnclaim}
        onCancel={() => setUnclaiming(null)}
      />
      {linkedParty && (
        <AccountPaymentModal open={receiveOpen} party={linkedParty} bills={partyBills}
                             onClose={(msg) => { setReceiveOpen(false); if (msg) toast(msg); }} />
      )}
    </>
  );
}
