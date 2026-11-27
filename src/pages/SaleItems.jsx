// Sale Items — one entry for every item that was sold: product, customer, cost, sale price and the
// profit (sale price minus cost), with the dates it was bought and sold. Searchable and printable.
// Only live bills count; sales from before the cut-off are on the Old tabs of Sold Out / Profit Report.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ListChecks, Download, Printer, Receipt } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  Card, Button, Empty, PageHead, SearchBar, Money, Stat, RangePicker,
} from '../components/ui';
import { saleItemRows, rangeFor, inRange } from '../lib/calc';
import { money, norm, fmtDate, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';

export default function SaleItems() {
  usePrintShortcut(() => onPrint());
  const { data, settings, toast } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);

  const all = useMemo(() => saleItemRows(data), [data]);

  const rows = useMemo(() => {
    const term = norm(q);
    return all
      .filter((r) => inRange(r.soldDate, range.from, range.to))
      .filter((r) => !term || norm(r.itemName).includes(term) || norm(r.customer).includes(term)
        || norm(r.billNo).includes(term) || norm(r.supplier).includes(term));
  }, [all, q, range]);

  const tot = useMemo(() => ({
    qty: r2(rows.reduce((s, r) => s + r.qty, 0)),
    cost: r2(rows.reduce((s, r) => s + r.cost, 0)),
    revenue: r2(rows.reduce((s, r) => s + r.revenue, 0)),
    profit: r2(rows.reduce((s, r) => s + r.profit, 0)),
  }), [rows]);

  const onExcel = () => {
    exportExcel('Sale_Items',
      ['Product', 'Customer', 'Qty', 'Cost', 'Sale price', 'Profit', 'Sale date', 'Purchase date', 'Bill'],
      rows.map((r) => [r.itemName, r.customer, r.qty, r.cost.toFixed(2), r.revenue.toFixed(2), r.profit.toFixed(2),
                       r.soldDate ? fmtDate(r.soldDate) : '', r.buyDate ? fmtDate(r.buyDate) : '', r.billNo]),
      [`${settings.shopName} — Sale Items`, `${rows.length} entries`,
       `Sold for ${money(tot.revenue)} · cost ${money(tot.cost)} · profit ${money(tot.profit)}`]);
    toast('Sale items exported');
  };

  function onPrint() {
    printReport({
      title: 'Sale Items', shopName: settings.shopName,
      subtitle: `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}${range.from ? ` · ${fmtDate(range.from)} - ${fmtDate(range.to)}` : ''}`,
      headers: ['Product', 'Customer', { label: 'Qty', align: 'r' }, { label: 'Cost', align: 'r' },
                { label: 'Sale price', align: 'r' }, { label: 'Profit', align: 'r' }, 'Sold on', 'Bought on'],
      rows: rows.map((r) => [r.itemName, r.customer, r.qty, money(r.cost), money(r.revenue), money(r.profit),
                             r.soldDate ? fmtDate(r.soldDate) : '', r.buyDate ? fmtDate(r.buyDate) : '']),
      totals: [`${rows.length} entries`, '', tot.qty, money(tot.cost), money(tot.revenue), money(tot.profit), '', ''],
    });
  }

  return (
    <>
      <PageHead title="Sale Items"
                subtitle={`${rows.length} item${rows.length === 1 ? '' : 's'} sold · profit ${money(tot.profit)}`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search product, customer or bill…" />
        <Button icon={Download} onClick={onExcel} disabled={!rows.length}>Excel</Button>
        <Button icon={Printer} onClick={onPrint} disabled={!rows.length}>Print</Button>
      </PageHead>

      <div className="mb-2">
        <RangePicker value={preset} onChange={setPreset} custom={custom} onCustomChange={setCustom} />
      </div>

      <div className="stat-grid">
        <Stat label="Items Sold" value={tot.qty} icon={ListChecks} tone="#D9390B" />
        <Stat label="Cost" value={money(tot.cost)} icon={ListChecks} tone="#DC2626" />
        <Stat label="Sale Price" value={money(tot.revenue)} icon={ListChecks} tone="#16A34A" />
        <Stat label="Profit" value={money(tot.profit)} icon={ListChecks} tone={tot.profit >= 0 ? '#16A34A' : '#DC2626'} />
      </div>

      <Card tight>
        {!rows.length ? (
          <Empty icon={ListChecks} title={q ? 'No matching sales' : 'No items sold yet'}
                 message={q ? `Nothing matches "${q}".` : 'Every item you sell on a bill is listed here with its cost and profit.'} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Product</th><th>Customer</th><th className="r">Qty</th><th className="r">Cost</th>
                    <th className="r">Sale price</th><th className="r">Profit</th><th>Sold on</th><th>Bought on</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => nav(`/bill/${r.billId}`)} title={`Bill ${r.billNo}`}>
                      <td style={{ fontWeight: 600 }}>{r.itemName}</td>
                      <td>{r.customer}</td>
                      <td className="r num">{r.qty} {r.unit}</td>
                      <td className="r"><Money value={r.cost} /></td>
                      <td className="r strong"><Money value={r.revenue} /></td>
                      <td className="r">
                        <span className="money" style={{ color: r.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                          {money(r.profit)}
                        </span>
                      </td>
                      <td className="nowrap">{r.soldDate ? fmtDate(r.soldDate) : <span className="muted">—</span>}</td>
                      <td className="nowrap">{r.buyDate ? fmtDate(r.buyDate) : <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>{rows.length} entries</td>
                    <td className="r num">{tot.qty}</td>
                    <td className="r">{money(tot.cost)}</td>
                    <td className="r">{money(tot.revenue)}</td>
                    <td className="r" style={{ color: tot.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>{money(tot.profit)}</td>
                    <td colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((r) => (
                <div key={r.id} className="mcard" onClick={() => nav(`/bill/${r.billId}`)}>
                  <div className="top">
                    <span className="name">{r.itemName}</span>
                    <span className="amt" style={{ color: r.profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>{money(r.profit)}</span>
                  </div>
                  <div className="meta">
                    <span>{r.customer}</span>
                    <span>{r.qty} {r.unit}</span>
                    <span>cost {money(r.cost)}</span>
                    <span>sold {money(r.revenue)}</span>
                    {r.soldDate && <span>on {fmtDate(r.soldDate)}</span>}
                    {r.buyDate && <span>bought {fmtDate(r.buyDate)}</span>}
                    <span className="spacer" /><Receipt size={13} className="muted" />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
    </>
  );
}
