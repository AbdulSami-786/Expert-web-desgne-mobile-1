// New Easyload (balance service) — a full page, like New Bill.
//
// Sell mobile balance to a customer: it makes a real bill for them and takes the balance off the chosen SIM.
// "Save & Print" also prints the bill on the shop receipt.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  Card, Button, Field, Input, Select, Textarea, Modal, TypeAhead, PageHead,
} from '../components/ui';
import PartyForm from '../components/forms/PartyForm';
import OutdatedBackend from '../components/OutdatedBackend';
import { useBackendFeature } from '../lib/useBackendFeature';
import { simSummaries } from '../lib/calc';
import { money, todayISO, r2 } from '../lib/format';
import { printBalanceBill } from '../lib/balancePrint';

const simLabel = (s) => `${s.name}${s.number ? ` · ${s.number}` : ''}`;

export default function NewEasyload() {
  const nav = useNavigate();
  const { data, methods, activeParties, mutate, toast, settings } = useApp();
  const support = useBackendFeature('saveSim', true);
  const choices = methods.filter((m) => m !== 'Cheque');

  const sims = useMemo(
    () => simSummaries((data.sims || []).filter((s) => s.status !== 'archived'), data), [data]);

  const [f, setF] = useState(() => ({
    partyId: '', amount: '', profit: '', simId: '', date: todayISO(), note: '',
    received: '', method: choices[0] || 'Cash',
  }));
  const [busy, setBusy] = useState(false);
  const [newParty, setNewParty] = useState(null);   // name typed for a customer that does not exist yet

  // Pick the first SIM once the data is there.
  useEffect(() => {
    if (!f.simId && sims[0]) setF((x) => ({ ...x, simId: sims[0].sim.id }));
  }, [sims, f.simId]);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const amount = r2(f.amount);
  const profit = r2(f.profit);
  const total = r2(amount + profit);
  const received = r2(f.received);
  const chosen = sims.find((r) => r.sim.id === f.simId);
  const after = r2((chosen?.balance || 0) - amount);
  const party = activeParties.find((p) => p.id === f.partyId);

  let problem = '';
  if (chosen && amount > chosen.balance + 0.004) {
    problem = `${chosen.sim.name} has only ${money(chosen.balance)}. Add balance to it first.`;
  } else if (received > total + 0.004) {
    problem = `Amount received cannot be more than ${money(total)}.`;
  }
  const valid = Boolean(f.partyId) && Boolean(chosen) && amount > 0 && profit >= 0 && !problem;
  const outdated = support.state === 'old';

  // print = true: also print the bill on the receipt once it is saved ("Save & Print").
  const submit = async (print = false) => {
    if (busy || !valid || outdated) return;
    setBusy(true);
    try {
      const bill = await mutate(() => api.saveBalanceService({
        partyId: f.partyId, simId: f.simId, amount, profit, date: f.date, note: f.note.trim(),
        paidAmount: received, method: received > 0 ? f.method : '',
      }));
      toast(`Easyload saved${bill?.billNo ? ` — Bill ${bill.billNo}` : ''}`, 'success');
      if (print && bill) {
        // Built from what was just entered: the screen's own data does not hold this bill yet.
        printBalanceBill({
          bill, party, settings, simLabel: simLabel(chosen.sim),
          total, paid: received,
          payments: received > 0 ? [{ method: f.method, amount: received, note: 'Balance service' }] : [],
        });
      }
      nav('/balance-service');
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="New Easyload" subtitle="Sell mobile balance to a customer — a bill is made for them">
        <Button icon={ArrowLeft} onClick={() => nav('/balance-service')}>Easyload</Button>
      </PageHead>

      {outdated && <OutdatedBackend what="the mobile balance feature" onRecheck={support.recheck} />}

      {!sims.length ? (
        <Card>
          <div className="muted">Add a SIM (on the Balance page) first — the balance is taken from it.</div>
          <div className="mt-2"><Button variant="primary" onClick={() => nav('/balance')}>Go to Balance</Button></div>
        </Card>
      ) : (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <Card title="Bill details">
            <Field label="Customer name">
              <TypeAhead items={activeParties} value={f.partyId} autoFocus
                         onChange={(id) => setF((x) => ({ ...x, partyId: id || '' }))}
                         getSub={(p) => p.phone || ''}
                         placeholder="Search customer…"
                         onAddNew={(name) => setNewParty(name)} addNewLabel="Add new customer" />
            </Field>

            <div className="form-grid">
              <Field label="Balance amount" hint="What goes off the SIM">
                <Input type="number" min="0" step="any" value={f.amount} onChange={set('amount')}
                       placeholder="0" />
              </Field>
              <Field label="Our profit" hint="Charged to the customer on top">
                <Input type="number" min="0" step="any" value={f.profit} onChange={set('profit')}
                       placeholder="0" />
              </Field>
            </div>

            <div className="form-grid">
              <Field label="SIM" hint="The balance is taken from this SIM">
                <Select value={f.simId} onChange={set('simId')}
                        options={sims.map((r) => ({ value: r.sim.id, label: `${simLabel(r.sim)} — ${money(r.balance)}` }))} />
              </Field>
              <Field label="Date">
                <Input type="date" value={f.date} onChange={set('date')} />
              </Field>
            </div>

            <Field label="Note">
              <Textarea value={f.note} onChange={set('note')} rows={2} placeholder="Optional" />
            </Field>
          </Card>

          <Card title="Payment">
            <Field label="Payment method" hint="How the customer pays — the money goes into this account">
              <Select value={f.method} onChange={set('method')} options={choices} />
            </Field>
            <Field label="Received now"
                   hint={total > 0
                     ? <>Leave empty to put it on the customer’s account.{' '}
                         <a href="#full" onClick={(e) => { e.preventDefault(); setF((x) => ({ ...x, received: String(total) })); }}>
                           Full {money(total)}
                         </a></>
                     : 'Leave empty to put it on the customer’s account'}>
              <Input type="number" min="0" step="any" value={f.received} onChange={set('received')}
                     placeholder="0" />
            </Field>

            <div style={{
              padding: '10px 13px', background: 'var(--neutral-bg)', borderRadius: 'var(--r)',
              fontSize: 13, display: 'grid', gap: 6, marginBottom: 12,
            }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span>Customer</span><strong>{party?.name || '—'}</strong>
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span>Customer bill (balance + profit)</span><strong>{money(total)}</strong>
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span>Left to collect</span><strong>{money(r2(Math.max(0, total - received)))}</strong>
              </div>
              {chosen && (
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span>{chosen.sim.name} balance after</span>
                  <strong style={{ color: after < 0 ? 'var(--danger)' : undefined }}>{money(after)}</strong>
                </div>
              )}
            </div>

            {problem && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 10 }}>{problem}</div>}

            <div className="row wrap" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => nav('/balance-service')}>Cancel</Button>
              <Button icon={Printer} onClick={() => submit(true)} loading={busy} disabled={!valid || outdated}>
                Save &amp; Print
              </Button>
              <Button variant="primary" icon={Save} onClick={() => submit(false)} loading={busy}
                      disabled={!valid || outdated}>
                Save Easyload
              </Button>
            </div>
          </Card>
        </div>
      )}

      <Modal open={newParty !== null} title="Add New Customer" onClose={() => setNewParty(null)}>
        <PartyForm initialName={newParty || ''}
                   onSaved={(p) => { setF((x) => ({ ...x, partyId: p.id })); setNewParty(null); }}
                   onCancel={() => setNewParty(null)} />
      </Modal>
    </>
  );
}
