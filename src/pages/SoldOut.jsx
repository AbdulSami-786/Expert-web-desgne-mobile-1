// Sold Out — only what is sold out from a supplier: the same entries that show under "Out of stock"
// on each supplier's page. One row per supplier + item: when it was bought, when it was sold, what it
// cost and what it sold for, with the grand total at the bottom.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PackageX, ShoppingCart, Download, Printer, CheckCircle2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Card, Button, Empty, PageHead, SearchBar, Money, Pill, Select,
} from '../components/ui';
import { supplierStockRows, supplierItemSales, soldOutUnassigned } from '../lib/calc';
import { money, norm, fmtDate, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';

export default function SoldOut() {
  usePrintShortcut(() => onPrint());
  const { data, settings, toast } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [supplier, setSupplier] = useState('all');

  const itemById = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);

  // One row per (supplier, item) that shows under "Out of stock" on that supplier's page:
  // everything bought from the supplier has gone, so nothing of theirs is left.
  const source = useMemo(() => {
    const out = [];
    (data.suppliers || []).filter((s) => s.status !== 'archived').forEach((sup) => {
      const sales = supplierItemSales(sup.id, data);
      supplierStockRows(sup.id, data)
        .filter((r) => r.purchased > 0 && !(r.available > 0))
        .forEach((r) => {
          const it = itemById.get(r.itemId);
          const list = sales.get(r.itemId) || [];
          const revenue = r2(list.reduce((t, x) => t + x.amount, 0));
          const qty = r.sold;
          const cost = r2(qty * r.cost);
          const buys = data.purchases
            .filter((p) => p.supplierId === sup.id && p.itemId === r.itemId && p.date)
            .map((p) => String(p.date).slice(0, 10)).sort();
          const soldDates = list.map((x) => String(x.date || '').slice(0, 10)).filter(Boolean).sort();
          out.push({
            key: `${sup.id}|${r.itemId}`, itemId: r.itemId, itemName: it?.name || 'Item', unit: it?.baseUnit || '',
            supplierId: sup.id, supplier: sup.name,
            qty, cost, revenue, profit: r2(revenue - cost),
            buyDate: buys[0] || '', soldDate: soldDates[soldDates.length - 1] || '',
            customers: [...new Set(list.map((x) => x.party).filter(Boolean))],
            // Units of this item written off as damaged / expired (they count against the stock too).
            damaged: r2((data.stockLoss || []).filter((l) => l.itemId === r.itemId)
              .reduce((t, l) => t + (Number(l.qty) || 0), 0)),
          });
        });
    });
    // Items never bought from a supplier that have sold out too (they would otherwise vanish).
    soldOutUnassigned(data).forEach((r) => out.push(r));
    return out.sort((x, y) => String(y.soldDate).localeCompare(String(x.soldDate)) || x.itemName.localeCompare(y.itemName));
  }, [data, itemById]);

  const supplierList = useMemo(
    () => (data.suppliers || []).filter((s) => s.status !== 'archived')
      .sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data.suppliers]);

  const rows = useMemo(() => {
    const term = norm(q);
    return source
      .filter((g) => supplier === 'all' || (supplier === 'none' ? !g.supplierId : g.supplierId === supplier))
      .filter((g) => !term || norm(g.itemName).includes(term)
        || norm(g.supplier).includes(term) || g.customers.some((c) => norm(c).includes(term)));
  }, [source, q, supplier]);

  const tot = useMemo(() => ({
    qty: r2(rows.reduce((s, g) => s + g.qty, 0)),
    cost: r2(rows.reduce((s, g) => s + g.cost, 0)),
    revenue: r2(rows.reduce((s, g) => s + g.revenue, 0)),
    profit: r2(rows.reduce((s, g) => s + g.profit, 0)),
  }), [rows]);

  const title = 'Sold Out';
  const unitOf = (g) => g.unit || '';

  const onExcel = () => {
    exportExcel(title.replace(/\s+/g, '_'),
      ['Item', 'Supplier', 'Bought on', 'Sold on', 'Qty', 'Cost price (total)', 'Sale price (total)', 'Profit'],
      rows.map((g) => [g.itemName, g.supplier, g.buyDate ? fmtDate(g.buyDate) : '',
                       g.soldDate ? fmtDate(g.soldDate) : '', g.qty, g.cost.toFixed(2), g.revenue.toFixed(2), g.profit.toFixed(2)]),
      [`${settings.shopName} — ${title}`, `${rows.length} items`,
       `Total sold for ${money(tot.revenue)} · cost ${money(tot.cost)} · profit ${money(tot.profit)}`]);
    toast(`${title} exported`);
  };

  function onPrint() {
    printReport({
      title, shopName: settings.shopName,
      subtitle: `${rows.length} item${rows.length === 1 ? '' : 's'} sold out`,
      headers: ['Item', 'Supplier', 'Bought on', 'Sold on', { label: 'Qty', align: 'r' },
                { label: 'Cost price', align: 'r' }, { label: 'Sale price', align: 'r' }, { label: 'Profit', align: 'r' }],
      rows: rows.map((g) => [g.itemName, g.supplier || '', g.buyDate ? fmtDate(g.buyDate) : '',
                             g.soldDate ? fmtDate(g.soldDate) : '', g.qty, money(g.cost), money(g.revenue), money(g.profit)]),
      totals: [`${rows.length} items`, '', '', '', tot.qty, money(tot.cost), money(tot.revenue), money(tot.profit)],
    });
  }

  // A supplier's page to order again; with no supplier, the Purchases page.
  const reorder = (g) => nav(g.supplierId ? `/supplier/${g.supplierId}` : '/purchases');

  return (
    <>
      <PageHead title={title}
                subtitle={`${rows.length} item${rows.length === 1 ? '' : 's'} sold out`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search item, supplier or customer…" />
        <Select value={supplier} onChange={(e) => setSupplier(e.target.value)} style={{ width: 160 }}>
          <option value="all">All suppliers</option>
          <option value="none">No supplier</option>
          {supplierList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Button icon={Download} onClick={onExcel} disabled={!rows.length}>Excel</Button>
        <Button icon={Printer} onClick={onPrint} disabled={!rows.length}>Print</Button>
      </PageHead>

      <Card tight>
        {!rows.length ? (
          q || supplier !== 'all'
            ? <Empty icon={PackageX} title="No matching items" message="Nothing matches your search." />
            : <Empty icon={CheckCircle2} title="Nothing is sold out yet"
                     message="An item appears here once everything bought from a supplier has been sold."
                     action={<Button onClick={() => nav('/items')}>Back to Items</Button>} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th><th>Supplier</th><th>Bought on</th><th>Sold on</th>
                    <th className="r">Qty</th><th className="r">Cost price</th><th className="r">Sale price</th>
                    <th className="r">Profit</th><th style={{ width: 110 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((g) => (
                    <tr key={g.key}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{g.itemName}</div>
                        <Pill status="due" label="Sold out" />
                        {g.damaged > 0 && <> <Pill status="partial" label={`${g.damaged} damaged`} /></>}
                        {g.customers.length > 0 && (
                          <div className="small muted">{g.customers.slice(0, 3).join(', ')}{g.customers.length > 3 ? '…' : ''}</div>
                        )}
                      </td>
                      <td className="small">{g.supplier || <span className="muted">No supplier</span>}</td>
                      <td className="nowrap">{g.buyDate ? fmtDate(g.buyDate) : <span className="muted">—</span>}</td>
                      <td className="nowrap">{g.soldDate ? fmtDate(g.soldDate) : <span className="muted">—</span>}</td>
                      <td className="r num">{g.qty} {unitOf(g)}</td>
                      <td className="r"><Money value={g.cost} /></td>
                      <td className="r strong"><Money value={g.revenue} /></td>
                      <td className="r">
                        <span className="money" style={{ color: g.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                          {money(g.profit)}
                        </span>
                      </td>
                      <td>
                          <Button size="sm" icon={ShoppingCart} onClick={() => reorder(g)}
                                  title={g.supplierId ? 'Open the supplier you bought it from' : 'Record a new purchase'}>
                            Reorder
                          </Button>
                        </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>Total · {rows.length} item{rows.length === 1 ? '' : 's'}</td>
                    <td className="r num">{tot.qty}</td>
                    <td className="r">{money(tot.cost)}</td>
                    <td className="r">{money(tot.revenue)}</td>
                    <td className="r" style={{ color: tot.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>{money(tot.profit)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((g) => (
                <div key={g.key} className="mcard" onClick={() => reorder(g)}>
                  <div className="top">
                    <span className="name">{g.itemName}</span>
                    <span className="amt">{money(g.revenue)}</span>
                  </div>
                  <div className="meta">
                    <Pill status="due" label="Sold out" />
                    {g.damaged > 0 && <Pill status="partial" label={`${g.damaged} damaged`} />}
                    <span>{g.qty} {unitOf(g)} · cost {money(g.cost)}</span>
                    <span style={{ color: g.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>profit {money(g.profit)}</span>
                    {g.buyDate && <span>bought {fmtDate(g.buyDate)}</span>}
                    {g.soldDate && <span>sold {fmtDate(g.soldDate)}</span>}
                  </div>
                </div>
              ))}
              <div className="mcard" style={{ fontWeight: 700 }}>
                <div className="top"><span className="name">Total · {rows.length}</span><span className="amt">{money(tot.revenue)}</span></div>
                <div className="meta"><span>cost {money(tot.cost)}</span><span>profit {money(tot.profit)}</span></div>
              </div>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
