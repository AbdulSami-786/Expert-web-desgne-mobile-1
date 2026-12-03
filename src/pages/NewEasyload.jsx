// New Easyload (balance service) — a full page, like New Bill.
//
// Sell mobile balance to a customer: it makes a real bill for them and takes the balance off the chosen SIM.
// "Save & Print" also prints the bill on the shop receipt.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, Printer, Send } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { Button, Field, Input, Textarea, Modal, TypeAhead } from '../components/ui';
import {
  SvcHero, SvcStep, Tile, AmountInput, QuickChips, SumRow, CustomerCard,
  CreditBox, CreditDueField, creditOf,
} from '../components/ServiceUI';
import PartyForm from '../components/forms/PartyForm';
import OutdatedBackend from '../components/OutdatedBackend';
import { useBackendFeature } from '../lib/useBackendFeature';
import { simSummaries, deriveBills, partyDue } from '../lib/calc';
import { money, todayISO, addDays, r2 } from '../lib/format';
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
    dueDate: addDays(todayISO(), settings.defaultCreditDays),
  }));
  const [busy, setBusy] = useState(false);
  const [newParty, setNewParty] = useState(null);   // name typed for a customer that does not exist yet

  // Pick the first SIM once the data is there.
  useEffect(() => {
    if (!f.simId && sims[0]) setF((x) => ({ ...x, simId: sims[0].sim.id }));
  }, [sims, f.simId]);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const put = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const amount = r2(f.amount);
  const profit = r2(f.profit);
  const total = r2(amount + profit);
  const received = r2(f.received);
  const chosen = sims.find((r) => r.sim.id === f.simId);
  const after = r2((chosen?.balance || 0) - amount);
  const party = activeParties.find((p) => p.id === f.partyId);

  // The due date of any credit follows the date of the service and the customer's own terms, until it is edited.
  const [dueTouched, setDueTouched] = useState(false);
  useEffect(() => {
    if (dueTouched) return;
    setF((x) => ({ ...x, dueDate: addDays(x.date || todayISO(), party?.defaultDueDays || settings.defaultCreditDays) }));
  }, [party, f.date, dueTouched, settings.defaultCreditDays]);
  const { credit, warning } = useMemo(
    () => creditOf({ party, total, received, data }), [party, total, received, data]);
  const owes = useMemo(
    () => (f.partyId ? partyDue(f.partyId, deriveBills(data.bills, data)) : 0), [f.partyId, data]);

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
        dueDate: credit > 0.004 ? f.dueDate : '',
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
      <SvcHero icon={Send} title="New Easyload" subtitle="Sell mobile balance — a bill is made for the customer"
               onBack={() => nav('/balance-service')} backLabel="Easyload" total={total} />

      {outdated && <OutdatedBackend what="the mobile balance feature" onRecheck={support.recheck} />}

      {!sims.length ? (
        <div className="svc-step">
          <div className="muted">Add a SIM (on the Balance page) first — the balance is taken from it.</div>
          <div className="mt-2"><Button variant="primary" onClick={() => nav('/balance')}>Go to Balance</Button></div>
        </div>
      ) : (
        <div className="svc-layout">
          <div className="svc-main">
            <SvcStep n="1" title="Customer">
              <TypeAhead items={activeParties} value={f.partyId} autoFocus
                         onChange={(id) => setF((x) => ({ ...x, partyId: id || '' }))}
                         getSub={(p) => p.phone || ''}
                         placeholder="Search customer by name or number…"
                         onAddNew={(name) => setNewParty(name)} addNewLabel="Add new customer" />
              <CustomerCard party={party} due={owes} />
            </SvcStep>

            <SvcStep n="2" title="Which SIM?" hint="The balance is taken from it">
              <div className="svc-tiles">
                {sims.map((r) => (
                  <Tile key={r.sim.id} on={f.simId === r.sim.id} title={r.sim.name}
                        sub={r.sim.number || 'No number'} bal={r.balance} low={r.balance <= 0}
                        onClick={() => put('simId')(r.sim.id)} />
                ))}
              </div>
            </SvcStep>

            <SvcStep n="3" title="Amount">
              <div className="svc-two">
                <div>
                  <span className="svc-lbl">Balance amount — goes off the SIM</span>
                  <AmountInput value={f.amount} onChange={set('amount')} />
                  <QuickChips values={[50, 100, 200, 500, 1000]} current={f.amount} onPick={put('amount')} />
                </div>
                <div>
                  <span className="svc-lbl">Our profit — charged on top</span>
                  <AmountInput value={f.profit} onChange={set('profit')} />
                  <QuickChips values={[5, 10, 20, 50]} current={f.profit} onPick={put('profit')} />
                </div>
              </div>
            </SvcStep>

            <SvcStep n="4" title="Payment" hint="How the customer pays">
              <div className="svc-tiles" style={{ marginBottom: 14 }}>
                {choices.map((m) => (
                  <Tile key={m} compact on={f.method === m} title={m} onClick={() => put('method')(m)} />
                ))}
              </div>
              <span className="svc-lbl">Received now</span>
              <AmountInput small value={f.received} onChange={set('received')} />
              <div className="svc-chips">
                {total > 0 && (
                  <button type="button" className="svc-chip" onClick={() => put('received')(String(total))}>
                    Full {money(total)}
                  </button>
                )}
                {f.received && (
                  <button type="button" className="svc-chip" onClick={() => put('received')('')}>Clear</button>
                )}
              </div>
              <div className="svc-note">Leave empty to put it on the customer’s account (credit).</div>
              <CreditDueField credit={credit} dueDate={f.dueDate}
                              onChange={(v) => { setDueTouched(true); put('dueDate')(v); }} />
            </SvcStep>

            <SvcStep n="5" title="Date & note">
              <div className="svc-two">
                <Field label="Date"><Input type="date" value={f.date} onChange={set('date')} /></Field>
                <Field label="Note"><Textarea value={f.note} onChange={set('note')} rows={1} placeholder="Optional" /></Field>
              </div>
            </SvcStep>
          </div>

          <aside className="svc-side">
            <div className="svc-sum">
              <div className="svc-sum-top">
                <div className="l">Customer bill</div>
                <div className="v">{money(total)}</div>
                <div className="s">{party ? party.name : 'Choose a customer'}</div>
              </div>
              <div className="svc-sum-body">
                <SumRow label="Balance sold" value={money(amount)} />
                <SumRow label="Our profit" value={money(profit)} tone="pos" />
                <SumRow label="Received now" value={money(received)} />
                <SumRow hr label="Left to collect" value={money(credit)} tone={credit > 0.004 ? 'neg' : ''} />
                <CreditBox credit={credit} dueDate={f.dueDate} warning={warning} party={party} />
                {chosen && (
                  <>
                    <SumRow hr label={`${chosen.sim.name} balance now`} value={money(chosen.balance)} />
                    <SumRow label={`${chosen.sim.name} balance after`} value={money(after)} tone={after < 0 ? 'neg' : ''} />
                  </>
                )}
              </div>
              <div className="svc-sum-foot">
                {problem && <div className="svc-problem">{problem}</div>}
                <Button variant="primary" className="btn-lg btn-block" icon={Save} onClick={() => submit(false)}
                        loading={busy} disabled={!valid || outdated}>
                  Save Easyload
                </Button>
                <Button className="btn-block" icon={Printer} onClick={() => submit(true)} loading={busy}
                        disabled={!valid || outdated}>
                  Save &amp; Print
                </Button>
                <Button variant="ghost" className="btn-block" onClick={() => nav('/balance-service')}>Cancel</Button>
              </div>
            </div>
          </aside>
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
