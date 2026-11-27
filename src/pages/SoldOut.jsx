// Sold Out — items that have been sold right through (no stock left).
//
// Each sold-out item is ONE row: when it was bought, when it was sold, what it cost and what it sold
// for. Three pieces that sold as three sales show as one row with the combined cost and the combined
// sale amount, and the grand total is at the bottom.
//
// "Old Sold Items" is a separate tab with the sales from before the cut-off. It is for looking at
// only: those sales are not bills, so they appear in no ledger, bill list or account.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PackageX, ShoppingCart, Download, Printer, CheckCircle2, History } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Card, Button, Empty, PageHead, SearchBar, Money, Pill, Select,
} from '../components/ui';
import { itemStock, saleItemRows, oldSaleRows, groupSalesByItem } from '../lib/calc';
import { money, norm, fmtDate, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';

export default function SoldOut() {
  usePrintShortcut(() => onPrint());
  const { data, settings, toast } = useApp();
  const nav = useNavigate();
  const [tab, setTab] = useState('new');           // 'new' | 'old'
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const old = tab === 'old';

  const itemById = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);

  // New: items with nothing left that have been sold on a live bill.
  const newRows = useMemo(() => {
    const sales = saleItemRows(data);
    const soldOut = new Set(data.items
      .filter((i) => i.status !== 'archived' && !(itemStock(i.id, data) > 0))
      .map((i) => i.id));
    const lastSupplier = new Map();
    sales.forEach((s) => { if (s.supplierId && !lastSupplier.has(s.itemId)) lastSupplier.set(s.itemId, s.supplierId); });
    const rows = groupSalesByItem(sales.filter((s) => soldOut.has(s.itemId)))
      .map((g) => ({ ...g, lastSupplierId: lastSupplier.get(g.itemId) || '' }));
    // An item with nothing left that was never sold at all (written off, say) still must not vanish:
    // it is not on the Items page, so it is listed here too, unless the Old tab already explains it.
    const accounted = new Set([...rows.map((g) => g.itemId), ...(data.oldSales || []).map((o) => o.itemId)]);
    data.items.filter((i) => soldOut.has(i.id) && !accounted.has(i.id)).forEach((i) => rows.push({
      itemId: i.id, itemName: i.name, qty: 0, cost: 0, revenue: 0, profit: 0, buyDate: i.lastPurchaseDate || '',
      soldDate: '', customers: [], suppliers: [], sales: 0, unit: i.baseUnit, lastSupplierId: '',
    }));
    return rows;
  }, [data]);

  const oldRows = useMemo(() => groupSalesByItem(oldSaleRows(data)), [data]);

  const source = old ? oldRows : newRows;

  const categories = useMemo(
    () => [...new Set(source.map((g) => itemById.get(g.itemId)?.category).filter(Boolean))].sort(),
    [source, itemById]
  );

  const rows = useMemo(() => {
    const term = norm(q);
    return source
      .filter((g) => category === 'all' || itemById.get(g.itemId)?.category === category)
      .filter((g) => !term || norm(g.itemName).includes(term)
        || g.suppliers.some((s) => norm(s).includes(term)) || g.customers.some((c) => norm(c).includes(term)));
  }, [source, q, category, itemById]);

  const tot = useMemo(() => ({
    qty: r2(rows.reduce((s, g) => s + g.qty, 0)),
    cost: r2(rows.reduce((s, g) => s + g.cost, 0)),
    revenue: r2(rows.reduce((s, g) => s + g.revenue, 0)),
    profit: r2(rows.reduce((s, g) => s + g.profit, 0)),
  }), [rows]);

  const title = old ? 'Old Sold Items' : 'Sold Out';
  const unitOf = (g) => itemById.get(g.itemId)?.baseUnit || g.unit || '';

  const onExcel = () => {
    exportExcel(title.replace(/\s+/g, '_'),
      ['Item', 'Supplier', 'Bought on', 'Sold on', 'Qty', 'Cost price (total)', 'Sale price (total)', 'Profit'],
      rows.map((g) => [g.itemName, g.suppliers.join(', '), g.buyDate ? fmtDate(g.buyDate) : '',
                       g.soldDate ? fmtDate(g.soldDate) : '', g.qty, g.cost.toFixed(2), g.revenue.toFixed(2), g.profit.toFixed(2)]),
      [`${settings.shopName} — ${title}`, `${rows.length} items`,
       `Total sold for ${money(tot.revenue)} · cost ${money(tot.cost)} · profit ${money(tot.profit)}`]);
    toast(`${title} exported`);
  };

  function onPrint() {
    printReport({
      title, shopName: settings.shopName,
      subtitle: `${rows.length} item${rows.length === 1 ? '' : 's'}${old ? ' - sales from before the cut-off (view only)' : ' sold out'}`,
      headers: ['Item', 'Supplier', 'Bought on', 'Sold on', { label: 'Qty', align: 'r' },
                { label: 'Cost price', align: 'r' }, { label: 'Sale price', align: 'r' }, { label: 'Profit', align: 'r' }],
      rows: rows.map((g) => [g.itemName, g.suppliers.join(', ') || '', g.buyDate ? fmtDate(g.buyDate) : '',
                             g.soldDate ? fmtDate(g.soldDate) : '', g.qty, money(g.cost), money(g.revenue), money(g.profit)]),
      totals: [`${rows.length} items`, '', '', '', tot.qty, money(tot.cost), money(tot.revenue), money(tot.profit)],
    });
  }

  const reorder = (g) => (g.lastSupplierId ? nav(`/supplier/${g.lastSupplierId}`) : nav('/suppliers'));

  return (
    <>
      <PageHead title={title}
                subtitle={old
                  ? `${rows.length} item${rows.length === 1 ? '' : 's'} sold before the cut-off · for viewing only`
                  : `${rows.length} item${rows.length === 1 ? '' : 's'} sold out`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search item, supplier or customer…" />
        <Select value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: 150 }}>
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Button icon={Download} onClick={onExcel} disabled={!rows.length}>Excel</Button>
        <Button icon={Printer} onClick={onPrint} disabled={!rows.length}>Print</Button>
      </PageHead>

      <div className="seg mb-2">
        <button className={!old ? 'active' : ''} onClick={() => { setTab('new'); setCategory('all'); }}>Sold Out ({newRows.length})</button>
        <button className={old ? 'active' : ''} onClick={() => { setTab('old'); setCategory('all'); }}>
          <History size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Old Sold Items ({oldRows.length})
        </button>
      </div>

      {old && (
        <div className="small muted mb-2" style={{
          padding: '9px 12px', background: 'var(--info-bg)', border: '1px solid #BFDBFE', borderRadius: 'var(--r-sm)', color: '#1D4ED8',
        }}>
          These are the old records, kept only so you can look them up. They are not part of Ledger, Bills,
          Accounts or the new Profit Report.
        </div>
      )}

      <Card tight>
        {!rows.length ? (
          q || category !== 'all'
            ? <Empty icon={PackageX} title="No matching items" message="Nothing matches your search." />
            : old
              ? <Empty icon={History} title="No old sold items" message="No sales from before the cut-off have been recorded." />
              : <Empty icon={CheckCircle2} title="Nothing is sold out yet"
                       message="An item appears here once every piece of it has been sold."
                       action={<Button onClick={() => nav('/items')}>Back to Items</Button>} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th><th>Supplier</th><th>Bought on</th><th>Sold on</th>
                    <th className="r">Qty</th><th className="r">Cost price</th><th className="r">Sale price</th>
                    <th className="r">Profit</th>{!old && <th style={{ width: 110 }}></th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((g) => (
                    <tr key={`${g.itemId}-${g.itemName}`}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{g.itemName}</div>
                        {!old && <Pill status="due" label="Sold out" />}
                        {g.customers.length > 0 && (
                          <div className="small muted">{g.customers.slice(0, 3).join(', ')}{g.customers.length > 3 ? '…' : ''}</div>
                        )}
                      </td>
                      <td className="small">{g.suppliers.length ? g.suppliers.join(', ') : <span className="muted">—</span>}</td>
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
                      {!old && (
                        <td>
                          <Button size="sm" icon={ShoppingCart} onClick={() => reorder(g)}
                                  title={g.lastSupplierId ? 'Open the supplier you bought it from' : 'Open suppliers'}>
                            Reorder
                          </Button>
                        </td>
                      )}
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
                    {!old && <td></td>}
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((g) => (
                <div key={`${g.itemId}-${g.itemName}`} className="mcard" onClick={old ? undefined : () => reorder(g)}>
                  <div className="top">
                    <span className="name">{g.itemName}</span>
                    <span className="amt">{money(g.revenue)}</span>
                  </div>
                  <div className="meta">
                    {!old && <Pill status="due" label="Sold out" />}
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
