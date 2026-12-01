// Mobile-balance dialogs, shared by the Balance, SIM history and Balance Service pages:
//
//   SimModal             add a SIM (with an opening balance) or edit / archive one
//   AddBalanceModal      put balance on a SIM — optionally taking the money out of an account
//   BalanceServiceModal  sell balance to a customer: makes a bill and takes the balance off the SIM

import { useEffect, useMemo, useState } from 'react';
import { Save, Printer } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import api from '../../lib/api';
import {
  Button, Field, Input, Select, Textarea, Modal, TypeAhead,
} from '../ui';
import PartyForm from './PartyForm';
import OutdatedBackend from '../OutdatedBackend';
import { useBackendFeature } from '../../lib/useBackendFeature';
import { accountBalances, simSummaries } from '../../lib/calc';
import { money, todayISO, r2 } from '../../lib/format';
import { printBalanceBill } from '../../lib/balancePrint';

const simLabel = (s) => `${s.name}${s.number ? ` · ${s.number}` : ''}`;

/** A SIM's name, with what it holds — for dropdowns. */
function simOptions(rows) {
  return rows.map((r) => ({ value: r.sim.id, label: `${simLabel(r.sim)} — ${money(r.balance)}` }));
}

/* ------------------------------------------------------------------ */
/* Add / edit a SIM                                                    */
/* ------------------------------------------------------------------ */

export function SimModal({ open, onClose, sim = null, onSaved }) {
  const { mutate } = useApp();
  const support = useBackendFeature('saveSim', open);
  const blank = () => ({
    name: sim?.name || '', number: String(sim?.number || ''), openingBalance: '',
    status: sim?.status || 'active', date: todayISO(),
  });
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) setF(blank()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, sim?.id]);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const valid = f.name.trim().length > 0;
  const outdated = support.state === 'old';

  const submit = async () => {
    if (busy || !valid || outdated) return;
    setBusy(true);
    try {
      const saved = await mutate(() => api.saveSim({
        id: sim?.id, name: f.name.trim(), number: f.number.trim(), status: f.status,
        openingBalance: sim ? undefined : Number(f.openingBalance) || 0, date: f.date,
      }), sim ? 'SIM updated' : 'SIM added');
      onSaved?.(saved);
      onClose();
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title={sim ? 'Edit SIM' : 'Add SIM'} onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} loading={busy}
                       disabled={!valid || outdated}>
                 {sim ? 'Save' : 'Add SIM'}
               </Button>
             </>
           }>
      {outdated && <OutdatedBackend what="the mobile balance feature" onRecheck={support.recheck} />}
      <Field label="SIM name" hint="The network or what you call it — e.g. Jazz, Zong">
        <Input value={f.name} onChange={set('name')} autoFocus placeholder="e.g. Jazz" />
      </Field>
      <Field label="SIM number" hint="Optional">
        <Input value={f.number} onChange={set('number')} placeholder="e.g. 0300 1234567" />
      </Field>
      {!sim && (
        <div className="form-grid">
          <Field label="Balance on it now" hint="Optional — what the SIM holds today">
            <Input type="number" min="0" step="any" value={f.openingBalance}
                   onChange={set('openingBalance')} placeholder="0" />
          </Field>
          <Field label="As of">
            <Input type="date" value={f.date} onChange={set('date')} />
          </Field>
        </div>
      )}
      {sim && (
        <Field label="Status" hint="An archived SIM cannot be used for new balance, but keeps its history">
          <Select value={f.status} onChange={set('status')}
                  options={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]} />
        </Field>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Put balance on a SIM                                                */
/* ------------------------------------------------------------------ */

export function AddBalanceModal({ open, onClose, simId = '' }) {
  const { data, methods, mutate } = useApp();
  const support = useBackendFeature('saveSim', open);
  // Cheques are not an account money can be held in until they clear.
  const choices = methods.filter((m) => m !== 'Cheque');

  const sims = useMemo(
    () => simSummaries((data.sims || []).filter((s) => s.status !== 'archived'), data), [data]);
  const balances = useMemo(() => accountBalances(methods, data), [methods, data]);

  const blank = () => ({
    simId: simId || sims[0]?.sim.id || '', amount: '', cut: true, method: choices[0] || 'Cash',
    date: todayISO(), note: '',
  });
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) setF(blank()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, simId]);
  // The SIM list can arrive after the dialog opens: pick the first one then.
  useEffect(() => {
    if (open && !f.simId && sims[0]) setF((x) => ({ ...x, simId: sims[0].sim.id }));
  }, [open, sims, f.simId]);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const amount = Number(f.amount) || 0;
  const chosen = sims.find((r) => r.sim.id === f.simId);
  const available = balances.find((b) => b.method === f.method)?.balance ?? 0;
  const valid = amount > 0 && Boolean(chosen) && (!f.cut || Boolean(f.method));
  const outdated = support.state === 'old';

  const submit = async () => {
    if (busy || !valid || outdated) return;
    setBusy(true);
    try {
      await mutate(() => api.addSimBalance({
        simId: f.simId, amount, date: f.date, note: f.note.trim(),
        cutFromAccount: f.cut, method: f.cut ? f.method : '',
      }), f.cut
        ? `${money(amount)} added to ${chosen.sim.name} and taken from ${f.method}`
        : `${money(amount)} added to ${chosen.sim.name}`);
      onClose();
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Add Balance to SIM" onClose={onClose}
           footer={
             <>
               <Button onClick={onClose}>Cancel</Button>
               <Button variant="primary" icon={Save} onClick={submit} loading={busy}
                       disabled={!valid || outdated}>
                 Add Balance
               </Button>
             </>
           }>
      {outdated && <OutdatedBackend what="the mobile balance feature" onRecheck={support.recheck} />}
      {!sims.length ? (
        <div className="muted">Add a SIM first, then you can put balance on it.</div>
      ) : (
        <>
          <Field label="SIM">
            <Select value={f.simId} onChange={set('simId')} options={simOptions(sims)} />
          </Field>
          <div className="form-grid">
            <Field label="Balance to add">
              <Input type="number" min="0" step="any" value={f.amount} onChange={set('amount')}
                     autoFocus placeholder="0" />
            </Field>
            <Field label="Date">
              <Input type="date" value={f.date} onChange={set('date')} />
            </Field>
          </div>

          <Field label="Take this money from an account?"
                 hint={f.cut
                   ? 'The amount is taken out of the account you pick (it shows on that account’s statement).'
                   : 'No account is touched and nothing is put on anyone’s credit — it only goes onto the SIM.'}>
            <div className="seg">
              <button type="button" className={f.cut ? 'active' : ''}
                      onClick={() => setF((x) => ({ ...x, cut: true }))}>Cut from account</button>
              <button type="button" className={!f.cut ? 'active' : ''}
                      onClick={() => setF((x) => ({ ...x, cut: false }))}>Not from account</button>
            </div>
          </Field>

          {f.cut && (
            <Field label="Payment method"
                   hint={`${f.method} has ${money(available)}`}
                   error={amount > r2(available) ? `${f.method} only has ${money(available)}.` : ''}>
              <Select value={f.method} onChange={set('method')} options={choices} />
            </Field>
          )}

          <Field label="Note">
            <Textarea value={f.note} onChange={set('note')} rows={2} placeholder="Optional" />
          </Field>
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Sell balance to a customer                                          */
/* ------------------------------------------------------------------ */

export function BalanceServiceModal({ open, onClose }) {
  const { data, methods, activeParties, mutate, toast, settings } = useApp();
  const support = useBackendFeature('saveSim', open);
  const choices = methods.filter((m) => m !== 'Cheque');

  const sims = useMemo(
    () => simSummaries((data.sims || []).filter((s) => s.status !== 'archived'), data), [data]);

  const blank = () => ({
    partyId: '', amount: '', profit: '', simId: sims[0]?.sim.id || '', date: todayISO(), note: '',
    received: '', method: choices[0] || 'Cash',
  });
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [newParty, setNewParty] = useState(null);   // name typed for a customer that does not exist yet

  useEffect(() => { if (open) setF(blank()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);
  useEffect(() => {
    if (open && !f.simId && sims[0]) setF((x) => ({ ...x, simId: sims[0].sim.id }));
  }, [open, sims, f.simId]);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const amount = r2(f.amount);
  const profit = r2(f.profit);
  const total = r2(amount + profit);
  const received = r2(f.received);
  const chosen = sims.find((r) => r.sim.id === f.simId);
  const after = r2((chosen?.balance || 0) - amount);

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
      toast(`Balance service saved${bill?.billNo ? ` — Bill ${bill.billNo}` : ''}`, 'success');
      if (print && bill) {
        // Built from what was just entered: the screen's own data does not hold this bill yet.
        printBalanceBill({
          bill, party: activeParties.find((p) => p.id === f.partyId), settings,
          simLabel: `${chosen.sim.name}${chosen.sim.number ? ` · ${chosen.sim.number}` : ''}`,
          total, paid: received,
          payments: received > 0 ? [{ method: f.method, amount: received, note: 'Balance service' }] : [],
        });
      }
      onClose();
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <>
      <Modal open={open} title="Add Balance Service" onClose={onClose}
             footer={
               <>
                 <Button onClick={onClose}>Cancel</Button>
                 <Button icon={Printer} onClick={() => submit(true)} loading={busy}
                         disabled={!valid || outdated}>
                   Save &amp; Print
                 </Button>
                 <Button variant="primary" icon={Save} onClick={() => submit(false)} loading={busy}
                         disabled={!valid || outdated}>
                   Add Balance Service
                 </Button>
               </>
             }>
        {outdated && <OutdatedBackend what="the mobile balance feature" onRecheck={support.recheck} />}
        {!sims.length ? (
          <div className="muted">Add a SIM (on the Balance page) first — the balance is taken from it.</div>
        ) : (
          <>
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
                <Select value={f.simId} onChange={set('simId')} options={simOptions(sims)} />
              </Field>
              <Field label="Date">
                <Input type="date" value={f.date} onChange={set('date')} />
              </Field>
            </div>

            <div className="form-grid">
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
            </div>

            <Field label="Note">
              <Textarea value={f.note} onChange={set('note')} rows={2} placeholder="Optional" />
            </Field>

            {problem && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 10 }}>{problem}</div>}

            {amount > 0 && chosen && (
              <div style={{
                padding: '10px 13px', background: 'var(--neutral-bg)', borderRadius: 'var(--r)',
                fontSize: 13, display: 'grid', gap: 4,
              }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span>Customer bill (balance + profit)</span><strong>{money(total)}</strong>
                </div>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span>Left to collect</span><strong>{money(r2(total - received))}</strong>
                </div>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span>{chosen.sim.name} balance after</span>
                  <strong style={{ color: after < 0 ? 'var(--danger)' : undefined }}>{money(after)}</strong>
                </div>
              </div>
            )}
          </>
        )}
      </Modal>

      <Modal open={newParty !== null} title="Add New Customer" onClose={() => setNewParty(null)}>
        <PartyForm initialName={newParty || ''}
                   onSaved={(p) => { setF((x) => ({ ...x, partyId: p.id })); setNewParty(null); }}
                   onCancel={() => setNewParty(null)} />
      </Modal>
    </>
  );
}
