// Balance — the shop's SIMs and the mobile balance each one holds.
//
// Add a SIM, put balance on it (optionally taking the money out of an account), and open a SIM to
// see every credit and debit on it. Balance sold to customers is on the Balance Service page.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Smartphone, ChevronRight, ArrowDownLeft, ArrowUpRight, Wallet, PlusCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Card, Button, Empty, PageHead, Stat } from '../components/ui';
import { SimModal, AddBalanceModal } from '../components/forms/SimForms';
import { simSummaries } from '../lib/calc';
import { money, fmtDate, r2 } from '../lib/format';

export default function Balance() {
  const { data } = useApp();
  const nav = useNavigate();
  const [adding, setAdding] = useState(false);
  const [topUp, setTopUp] = useState(null);     // sim id to pre-select, '' for none

  const rows = useMemo(() => simSummaries(data.sims || [], data), [data]);
  const active = rows.filter((r) => r.sim.status !== 'archived');

  const totals = useMemo(() => ({
    balance: r2(active.reduce((s, r) => s + r.balance, 0)),
    credit: r2(active.reduce((s, r) => s + r.credit, 0)),
    debit: r2(active.reduce((s, r) => s + r.debit, 0)),
  }), [active]);

  return (
    <>
      <PageHead title="Balance"
                subtitle={`${active.length} ${active.length === 1 ? 'SIM' : 'SIMs'} · ${money(totals.balance)} available`}>
        <Button icon={PlusCircle} onClick={() => setTopUp('')} disabled={!active.length}>Add Balance</Button>
        <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add SIM</Button>
      </PageHead>

      <div className="stat-grid">
        <Stat label="Balance available" value={money(totals.balance)} icon={Wallet} tone="#16A34A" />
        <Stat label="Total added" value={money(totals.credit)} icon={ArrowDownLeft} tone="#2563EB" />
        <Stat label="Sold to customers" value={money(totals.debit)} icon={ArrowUpRight} tone="#D9390B" />
      </div>

      {!rows.length ? (
        <Card>
          <Empty icon={Smartphone} title="No SIMs yet"
                 message="Add the SIMs you sell balance from. Each one keeps its own balance and a credit / debit history."
                 action={<Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add your first SIM</Button>} />
        </Card>
      ) : (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))' }}>
          {rows.map((r) => (
            <section key={r.sim.id} className="card clickable" role="button" tabIndex={0}
                     style={{ cursor: 'pointer', opacity: r.sim.status === 'archived' ? 0.6 : 1 }}
                     onClick={() => nav(`/balance/${r.sim.id}`)}
                     onKeyDown={(e) => { if (e.key === 'Enter') nav(`/balance/${r.sim.id}`); }}>
              <div className="card-body">
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <span className="ico info" style={{ flex: 'none' }}><Smartphone size={16} /></span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{r.sim.name}</div>
                    <div className="small muted">
                      {r.sim.number || 'No number'}{r.sim.status === 'archived' ? ' · Archived' : ''}
                    </div>
                  </div>
                  <ChevronRight size={16} className="muted" />
                </div>
                <div style={{
                  fontSize: 24, fontWeight: 800, margin: '12px 0 4px',
                  color: r.balance < 0 ? 'var(--danger)' : undefined,
                }}>
                  {money(r.balance)}
                </div>
                <div className="small row" style={{ gap: 12 }}>
                  <span style={{ color: 'var(--success)' }}>In {money(r.credit)}</span>
                  <span style={{ color: 'var(--danger)' }}>Out {money(r.debit)}</span>
                  <span className="spacer" />
                  <span className="muted">{r.lastDate ? fmtDate(r.lastDate) : 'No activity'}</span>
                </div>
                {r.sim.status !== 'archived' && (
                  <div style={{ marginTop: 10 }}>
                    <Button size="sm" icon={PlusCircle}
                            onClick={(e) => { e.stopPropagation(); setTopUp(r.sim.id); }}>
                      Add balance
                    </Button>
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      <SimModal open={adding} onClose={() => setAdding(false)} onSaved={(s) => s?.id && nav(`/balance/${s.id}`)} />
      <AddBalanceModal open={topUp !== null} simId={topUp || ''} onClose={() => setTopUp(null)} />
    </>
  );
}
