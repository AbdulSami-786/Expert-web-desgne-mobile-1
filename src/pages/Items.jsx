// Items (FR-2 / Plan 3.3) — units, conversion, cost price, stock, low-stock alerts.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Package, PackageX, Pencil, Archive, ArchiveRestore, AlertTriangle, Download, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  Card, Button, Modal, Empty, PageHead, SearchBar, Money, Pill, Confirm, Select,
} from '../components/ui';
import ItemForm from '../components/forms/ItemForm';
import { itemStockBreakdown, itemListTotals, supplierStockRows, isServiceItem, soldOutUnassigned } from '../lib/calc';
import { money, norm, fmtDate, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';
import { usePrintShortcut } from '../lib/usePrintShortcut';

export default function Items() {
  const { data, settings, mutate, toast } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [supplier, setSupplier] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirmArchive, setConfirmArchive] = useState(null);

  const suppliers = useMemo(
    () => (data.suppliers || []).filter((s) => s.status !== 'archived')
      .sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [data.suppliers]
  );

  // When a supplier is picked, every figure comes from that supplier's own stock
  // (same calculation as the Supplier page), so the two pages always agree.
  const supplierRows = useMemo(() => {
    if (supplier === 'all') return null;
    return new Map(supplierStockRows(supplier, data).map((r) => [r.itemId, r]));
  }, [supplier, data]);

  const rows = useMemo(() => {
    const term = norm(q);
    return data.items
      .filter((i) => !isServiceItem(i.id))   // the hidden service items (Mobile Balance, Money Transfer)
      .filter((i) => (showArchived ? i.status === 'archived' : i.status !== 'archived'))
      .filter((i) => !supplierRows || supplierRows.has(i.id))
      .filter((i) => !term || norm(i.name).includes(term) || norm(i.category).includes(term))
      .map((i) => {
        const sr = supplierRows?.get(i.id);
        const bd = itemStockBreakdown(i.id, data);
        const stock = sr ? sr.available : bd.stock;
        const costPrice = sr ? sr.cost : i.costPrice;
        // For one supplier: the damaged goods that were cut from THEIR stock (named on the entry; or any
        // unnamed ones when they are the only supplier). Their "sold" figure counts damaged units too.
        const lossFor = (data.stockLoss || []).filter((l) => l.itemId === i.id);
        const onlySupplier = new Set((data.purchases || []).filter((p) => p.itemId === i.id && p.supplierId)
          .map((p) => p.supplierId)).size <= 1;
        const supDamaged = sr
          ? r2(lossFor.filter((l) => (l.supplierId ? l.supplierId === supplier : onlySupplier))
              .reduce((s, l) => s + (Number(l.qty) || 0), 0))
          : 0;
        return {
          ...i,
          costPrice,
          stock,
          damaged: sr ? supDamaged : bd.damaged,
          sold: sr ? r2(Math.max(0, sr.sold - supDamaged)) : bd.sold,
          received: sr ? sr.purchased : bd.received,
          low: Number(i.lowStockAlert) > 0 && stock <= Number(i.lowStockAlert),
          value: sr ? sr.value : r2(stock * (Number(costPrice) || 0)),
        };
      })
      .sort((a, b) => (b.low ? 1 : 0) - (a.low ? 1 : 0) || a.name.localeCompare(b.name));
  }, [data, q, showArchived, supplierRows]);


  // Items with no stock live on their own page (Sold Out). This page lists what
  // is in stock; the archived view still lists every archived item.
  const available = useMemo(
    () => (showArchived ? rows : rows.filter((r) => Number(r.stock) > 0)), [rows, showArchived]);
  const availableValue = useMemo(() => r2(available.reduce((s, r) => s + r.value, 0)), [available]);
  // All-time figures count every item bought, including the ones now sold out or fully damaged:
  // "total received" is what was ever bought, not only what is still on the shelf.
  const allTime = useMemo(() => itemListTotals(rows), [rows]);
  // Same entries as the Sold Out page: supplier + item pairs with nothing of that supplier left.
  // Plus the items that sold out without ever being bought from a supplier.
  const soldOutCount = useMemo(
    () => (data.suppliers || []).filter((s) => s.status !== 'archived').reduce(
      (n, s) => n + supplierStockRows(s.id, data).filter((r) => r.purchased > 0 && !(r.available > 0)).length, 0)
      + soldOutUnassigned(data).length,
    [data]);

  const doArchive = async () => {
    const it = confirmArchive;
    setConfirmArchive(null);
    await mutate(() => api.archiveItem(it.id),
      it.status === 'archived' ? 'Item restored' : 'Item archived').catch(() => {});
  };

  usePrintShortcut(() => onPrint());
  const onPrint = () => printReport({
    title: 'Items', subtitle: `${available.length} items - stock value ${money(availableValue)}`, shopName: settings.shopName,
    headers: ['Item', 'Category', { label: 'Received', align: 'r' }, { label: 'Sold', align: 'r' },
              { label: 'Damaged', align: 'r' }, { label: 'Available', align: 'r' },
              { label: 'Cost price', align: 'r' }, { label: 'Stock value', align: 'r' }],
    rows: available.map((i) => [i.name, i.category || '', `${i.received} ${i.baseUnit}`, `${i.sold} ${i.baseUnit}`,
                                `${i.damaged} ${i.baseUnit}`, `${i.stock} ${i.baseUnit}`,
                                money(i.costPrice), money(i.value)]),
    totals: [`${available.length} items`, '', `${allTime.received} (all time)`, '', '', '', '', money(availableValue)],
  });

  const onExcel = () => {
    exportExcel('Items',
      ['Item', 'Category', 'Base Unit', 'Alt Unit', 'Conversion', 'Cost Price', 'Total Received', 'Sold', 'Damaged', 'Available', 'Low Alert', 'Stock Value'],
      available.map((i) => [i.name, i.category, i.baseUnit, i.altUnit || '', i.conversionRate || '',
                       Number(i.costPrice).toFixed(2), i.received, i.sold, i.damaged, i.stock, i.lowStockAlert, i.value.toFixed(2)]),
      [`${settings.shopName} — Items`, `Total stock value: ${money(availableValue)}`]);
    toast('Items exported');
  };

  const renderSection = (title, list, listValue, tone) => {
    const tot = itemListTotals(list);
    return (
    <div key={title}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px',
        fontWeight: 700, borderBottom: '1px solid var(--border)',
        color: tone === 'danger' ? 'var(--danger)' : undefined,
      }}>
        {title}
        <span className="muted small" style={{ fontWeight: 500 }}>({list.length})</span>
      </div>
      {!list.length ? (
        <div className="muted small" style={{ padding: 16 }}>No items.</div>
      ) : (
        <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th><th>Category</th><th>Units</th>
                    <th className="r">Cost price</th><th className="r">Total received</th>
                    <th className="r">Sold</th><th className="r">Damaged</th>
                    <th className="r">Available now</th>
                    <th className="r">Low alert</th><th className="r">Stock value</th>
                    <th style={{ width: 90 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{i.name}</div>
                        {i.lastPurchaseDate && (
                          <div className="small muted">Last purchased {fmtDate(i.lastPurchaseDate)}</div>
                        )}
                      </td>
                      <td>{i.category || <span className="muted">—</span>}</td>
                      <td className="small">
                        {i.baseUnit}
                        {i.altUnit && Number(i.conversionRate) > 0 && (
                          <div className="muted">1 {i.altUnit} = {i.conversionRate} {i.baseUnit}</div>
                        )}
                      </td>
                      <td className="r"><Money value={i.costPrice} /></td>
                      <td className="r">
                        <span className="num">{i.received} {i.baseUnit}</span>
                      </td>
                      <td className="r muted"><span className="num">{i.sold} {i.baseUnit}</span></td>
                      <td className="r">
                        {i.damaged > 0
                          ? <span className="num" style={{ color: 'var(--danger)' }}>−{i.damaged} {i.baseUnit}</span>
                          : <span className="muted">—</span>}
                      </td>
                      <td className="r strong">
                        <span className="num" style={{ color: i.low ? 'var(--danger)' : undefined }}>
                          {i.stock} {i.baseUnit}
                        </span>
                        {i.low && (
                          <div>
                            <Pill status="due" label="Low stock" />
                          </div>
                        )}
                      </td>
                      <td className="r muted">{Number(i.lowStockAlert) > 0 ? i.lowStockAlert : '—'}</td>
                      <td className="r strong"><Money value={i.value} /></td>
                      <td>
                        <div className="row-actions">
                          <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => setEditing(i)}>
                            <Pencil size={14} />
                          </button>
                          <button className="btn btn-ghost btn-sm"
                                  title={i.status === 'archived' ? 'Restore' : 'Archive'}
                                  onClick={() => setConfirmArchive(i)}>
                            {i.status === 'archived' ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>{list.length} in stock · {rows.length} items bought in all</td>
                    <td className="r">
                      {money(allTime.bought)}
                      <div className="small muted" style={{ fontWeight: 400 }}>total bought, all time</div>
                    </td>
                    <td className="r num">
                      {allTime.received} {allTime.unit}
                      <div className="small muted" style={{ fontWeight: 400 }}>received, all time</div>
                    </td>
                    <td className="r num">{allTime.sold} {allTime.unit}</td>
                    <td className="r num">{allTime.damaged > 0 ? `−${allTime.damaged}` : '—'} {allTime.damaged > 0 ? allTime.unit : ''}</td>
                    <td className="r num">
                      {tot.stock} {tot.unit}
                      <div className="small muted" style={{ fontWeight: 400 }}>available now</div>
                    </td>
                    <td></td>
                    <td className="r">{money(listValue)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {list.map((i) => (
                <div key={i.id} className="mcard" onClick={() => setEditing(i)}>
                  <div className="top">
                    <span className="name">{i.name}</span>
                    <span className="amt">{money(i.costPrice)}</span>
                  </div>
                  <div className="meta">
                    {i.low && <Pill status="due" label="Low stock" />}
                    <span className="muted">Received {i.received} {i.baseUnit}</span>
                    {i.damaged > 0 && <span style={{ color: 'var(--danger)' }}>Damaged {i.damaged} {i.baseUnit}</span>}
                    <span style={{ color: i.low ? 'var(--danger)' : undefined, fontWeight: 600 }}>
                      Available {i.stock} {i.baseUnit}
                    </span>
                    {i.category && <span>{i.category}</span>}
                  </div>
                </div>
              ))}
            </div>
        </>
      )}
    </div>
    );
  };

  return (
    <>
      <PageHead title="Items"
                subtitle={`${available.length} ${showArchived ? 'archived' : 'in stock'} · ${money(availableValue)} stock value at cost`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search items…" />
        <Select value={supplier} onChange={(e) => setSupplier(e.target.value)} style={{ width: 160 }}>
          <option value="all">All suppliers</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Button onClick={() => setShowArchived((s) => !s)}>
          {showArchived ? 'Show active' : 'Show archived'}
        </Button>
        <Button icon={PackageX} onClick={() => nav('/sold-out')}
                title="What is sold out from each supplier — see the Sold Out page">
          Sold Out ({soldOutCount})
        </Button>
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button icon={Printer} onClick={onPrint}>Print</Button>
        <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add Item</Button>
      </PageHead>

      <Card tight>
        {!available.length && supplier !== 'all' ? (
          <Empty icon={Package}
                 title={q ? 'No matching items' : 'No stock from this supplier'}
                 message={q ? `Nothing matches "${q}".`
                   : `${suppliers.find((s) => s.id === supplier)?.name || 'This supplier'} has no items in stock yet. Items appear here once you record a purchase from them.`}
                 action={<Button onClick={() => nav(`/supplier/${supplier}`)}>Open supplier</Button>} />
        ) : !available.length ? (
          <Empty icon={Package} title={q ? 'No matching items' : (soldOutCount && !showArchived ? 'Nothing in stock' : 'No items yet')}
                 message={q ? `Nothing matches "${q}".` : (soldOutCount && !showArchived ? 'Nothing is in stock — see the Sold Out page for what has sold out.' : 'Add items to start building bills.')}
                 action={!q ? <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add your first item</Button> : null} />
        ) : (
          <>
            {renderSection(showArchived ? 'Archived' : 'In stock', available, availableValue)}
          </>
        )}
      </Card>

      <Modal open={adding} title="Add New Item" onClose={() => setAdding(false)}>
        <ItemForm onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />
      </Modal>

      <Modal open={Boolean(editing)} title={`Edit ${editing?.name || 'Item'}`} onClose={() => setEditing(null)}>
        {editing && <ItemForm item={editing} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />}
      </Modal>

      <Confirm
        open={Boolean(confirmArchive)}
        title={confirmArchive?.status === 'archived' ? 'Restore item?' : 'Archive item?'}
        message={confirmArchive?.status === 'archived'
          ? `"${confirmArchive?.name}" will appear in billing dropdowns again.`
          : `"${confirmArchive?.name}" will be hidden from billing dropdowns. Its sales history stays intact — nothing is deleted.`}
        confirmLabel={confirmArchive?.status === 'archived' ? 'Restore' : 'Archive'}
        onConfirm={doArchive}
        onCancel={() => setConfirmArchive(null)}
      />
    </>
  );
}
