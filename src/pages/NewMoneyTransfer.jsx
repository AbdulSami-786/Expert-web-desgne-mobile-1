// New Easypaisa / JazzCash transfer — a full page, like New Bill.
//
// Money moves from one of the shop's accounts to another (e.g. Cash → Easypaisa). It is also a bill for the
// customer — the amount moved plus our profit — so it shows in their ledger. Charges paid to the vendor leave
// the "from" account as an expense and come off the profit.

import { useEffect, useMemo, useRef, useState } from 'react';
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
import { accountBalances, transferServices } from '../lib/calc';
import { money, todayISO, r2 } from '../lib/format';
import { printSavedTransferBill } from '../lib/balancePrint';

export default function NewMoneyTransfer() {
  const nav = useNavigate();
  const { data, methods, activeParties, mutate, toast, settings } = useApp();
  const support = useBackendFeature('saveTransferService', true);
  // Cheques are not an account money can be held in until they clear.
  const choices = methods.filter((m) => m !== 'Cheque');

  const [f, setF] = useState(() => ({
    partyId: '', from: choices[0] || 'Cash', to: choices.find((m) => m !== (choices[0] || 'Cash')) || '',
    amount: '', profit: '', fee: '', date: todayISO(), note: '',
    received: '', method: choices[0] || 'Cash',
  }));
  const [busy, setBusy] = useState(false);
  const [newParty, setNewParty] = useState(null);   // name typed for a customer that does not exist yet

  // The page's latest data, so Save & Print can wait for the bill that was just made.
  const latest = useRef(data);
  useEffect(() => { latest.current = data; }, [data]);

  const balances = useMemo(() => accountBalances(methods, data), [methods, data]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const amount = r2(f.amount);
  const profit = r2(f.profit);
  const fee = r2(f.fee);
  const total = r2(amount + profit);
  const received = r2(f.received);
  const party = activeParties.find((p) => p.id === f.partyId);
  const available = balances.find((b) => b.method === f.from)?.balance ?? 0;
  // What the customer hands over in the same account is there to be sent on.
  const usable = r2(available + (received > 0 && f.method === f.from ? received : 0));

  let problem = '';
  if (f.from === f.to) problem = 'Choose two different accounts.';
  else if (amount + fee > usable + 0.004) problem = `${f.from} only has ${money(usable)}.`;
  else if (received > total + 0.004) problem = `Amount received cannot be more than ${money(total)}.`;
  const valid = Boolean(f.partyId) && amount > 0 && profit >= 0 && fee >= 0 && Boolean(f.from) && Boolean(f.to) && !problem;
  const outdated = support.state === 'old';

  // print = true: also print the bill on the receipt once it is saved ("Save & Print").
  const submit = async (print = false) => {
    if (busy || !valid || outdated) return;
    setBusy(true);
    try {
      const rec = await mutate(() => api.saveTransferService({
        fromMethod: f.from, toMethod: f.to, amount, profit, vendorFee: fee, date: f.date, note: f.note.trim(),
        partyId: f.partyId, paidAmount: received, method: received > 0 ? f.method : '',
      }));
      toast(`${money(amount)} moved from ${f.from} to ${f.to}`, 'success');
      if (print && rec) {
        // The bill was just made: wait (briefly) for the refreshed data to hold it, then print the same
        // receipt the list prints.
        for (let i = 0; i < 20; i += 1) {
          if (latest.current.bills.some((b) => b.id === rec.billId)) break;
          await new Promise((r) => setTimeout(r, 50));
        }
        const row = transferServices(latest.current).find((r) => r.id === rec.id);
        if (!row || !printSavedTransferBill(latest.current, settings, row)) toast('Saved — print it from the list', 'info');
      }
      nav('/money-transfer');
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="New Transfer" subtitle="Move money between your accounts for a customer — a bill is made for them">
        <Button icon={ArrowLeft} onClick={() => nav('/money-transfer')}>Easypaisa / JazzCash</Button>
      </PageHead>

      {outdated && <OutdatedBackend what="money transfers for customers" onRecheck={support.recheck} />}

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <Card title="Transfer details">
          <Field label="Customer name" hint={party?.phone ? `Number: ${party.phone}` : 'Name and number are saved with the customer'}>
            <TypeAhead items={activeParties} value={f.partyId} autoFocus
                       onChange={(id) => setF((x) => ({ ...x, partyId: id || '' }))}
                       getSub={(p) => p.phone || ''}
                       placeholder="Search customer…"
                       onAddNew={(name) => setNewParty(name)} addNewLabel="Add new customer" />
          </Field>

          <div className="form-grid">
            <Field label="From account" hint={`Available: ${money(available)} — the money is cut from here`}>
              <Select value={f.from} onChange={set('from')} options={choices} />
            </Field>
            <Field label="To account" hint="The money arrives in this account">
              <Select value={f.to} onChange={set('to')} options={choices} />
            </Field>
          </div>

          <div className="form-grid">
            <Field label="Amount" hint="Moved between the two accounts">
              <Input type="number" min="0" step="any" value={f.amount} onChange={set('amount')} placeholder="0" />
            </Field>
            <Field label="Our profit" hint="Charged to the customer on top">
              <Input type="number" min="0" step="any" value={f.profit} onChange={set('profit')} placeholder="0" />
            </Field>
          </div>

          <div className="form-grid">
            <Field label="Charges we pay" hint="Optional — what the vendor takes; it comes off our profit">
              <Input type="number" min="0" step="any" value={f.fee} onChange={set('fee')} placeholder="0" />
            </Field>
            <Field label="Date">
              <Input type="date" value={f.date} onChange={set('date')} />
            </Field>
          </div>

          <Field label="Other details">
            <Textarea value={f.note} onChange={set('note')} rows={2}
                      placeholder="Optional — e.g. receiver's name or number, reference" />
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
            <Input type="number" min="0" step="any" value={f.received} onChange={set('received')} placeholder="0" />
          </Field>

          <div style={{
            padding: '10px 13px', background: 'var(--neutral-bg)', borderRadius: 'var(--r)',
            fontSize: 13, display: 'grid', gap: 6, marginBottom: 12,
          }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>Customer</span><strong>{party?.name || '—'}</strong>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>Customer bill (amount + profit)</span><strong>{money(total)}</strong>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>Left to collect</span><strong>{money(r2(Math.max(0, total - received)))}</strong>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>{f.from} after</span>
              <strong>{money(r2(available - amount - fee + (f.method === f.from ? received : 0)))}</strong>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>{f.to} after</span>
              <strong>{money(r2((balances.find((b) => b.method === f.to)?.balance ?? 0) + amount
                + (f.method === f.to ? received : 0)))}</strong>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>Profit after charges</span><strong>{money(r2(profit - fee))}</strong>
            </div>
          </div>

          {problem && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 10 }}>{problem}</div>}

          <div className="row wrap" style={{ justifyContent: 'flex-end' }}>
            <Button onClick={() => nav('/money-transfer')}>Cancel</Button>
            <Button icon={Printer} onClick={() => submit(true)} loading={busy} disabled={!valid || outdated}>
              Save &amp; Print
            </Button>
            <Button variant="primary" icon={Save} onClick={() => submit(false)} loading={busy}
                    disabled={!valid || outdated}>
              Transfer
            </Button>
          </div>
        </Card>
      </div>

      <Modal open={newParty !== null} title="Add New Customer" onClose={() => setNewParty(null)}>
        <PartyForm initialName={newParty || ''}
                   onSaved={(p) => { setF((x) => ({ ...x, partyId: p.id })); setNewParty(null); }}
                   onCancel={() => setNewParty(null)} />
      </Modal>
    </>
  );
}
