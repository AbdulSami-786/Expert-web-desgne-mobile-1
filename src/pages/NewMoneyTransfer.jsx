// New Easypaisa / JazzCash transfer — a full page, like New Bill.
//
// Money moves from one of the shop's accounts to another (e.g. Cash → Easypaisa). It is also a bill for the
// customer — the amount moved plus our profit — so it shows in their ledger. Charges paid to the vendor leave
// the "from" account as an expense and come off the profit.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, Printer, ArrowRightLeft, ArrowRight } from 'lucide-react';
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
import { accountBalances, transferServices, deriveBills, partyDue } from '../lib/calc';
import { money, todayISO, addDays, r2 } from '../lib/format';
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
    dueDate: addDays(todayISO(), settings.defaultCreditDays),
  }));
  const [busy, setBusy] = useState(false);
  const [newParty, setNewParty] = useState(null);   // name typed for a customer that does not exist yet

  // The page's latest data, so Save & Print can wait for the bill that was just made.
  const latest = useRef(data);
  useEffect(() => { latest.current = data; }, [data]);

  const balances = useMemo(() => accountBalances(methods, data), [methods, data]);
  const balanceOf = (m) => balances.find((b) => b.method === m)?.balance ?? 0;
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const put = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const swap = () => setF((x) => ({ ...x, from: x.to, to: x.from }));
  const amount = r2(f.amount);
  const profit = r2(f.profit);
  const fee = r2(f.fee);
  const total = r2(amount + profit);
  const received = r2(f.received);
  const party = activeParties.find((p) => p.id === f.partyId);

  // The due date of any credit follows the date of the transfer and the customer's own terms, until it is edited.
  const [dueTouched, setDueTouched] = useState(false);
  useEffect(() => {
    if (dueTouched) return;
    setF((x) => ({ ...x, dueDate: addDays(x.date || todayISO(), party?.defaultDueDays || settings.defaultCreditDays) }));
  }, [party, f.date, dueTouched, settings.defaultCreditDays]);
  const { credit, warning } = useMemo(
    () => creditOf({ party, total, received, data }), [party, total, received, data]);
  const owes = useMemo(
    () => (f.partyId ? partyDue(f.partyId, deriveBills(data.bills, data)) : 0), [f.partyId, data]);
  const available = balanceOf(f.from);
  // What the customer hands over in the same account is there to be sent on.
  const usable = r2(available + (received > 0 && f.method === f.from ? received : 0));
  const fromAfter = r2(available - amount - fee + (f.method === f.from ? received : 0));
  const toAfter = r2(balanceOf(f.to) + amount + (f.method === f.to ? received : 0));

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
        dueDate: credit > 0.004 ? f.dueDate : '',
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

  const accountTiles = (selected, other, key) => (
    <div className="svc-tiles one">
      {choices.map((m) => (
        <Tile key={m} on={selected === m} disabled={other === m} title={m} sub={key === 'from' ? 'Money leaves' : 'Money arrives'}
              bal={balanceOf(m)} low={balanceOf(m) <= 0} onClick={() => put(key)(m)} />
      ))}
    </div>
  );

  return (
    <>
      <SvcHero icon={ArrowRightLeft} title="New Transfer"
               subtitle="Move money between your accounts for a customer — a bill is made for them"
               onBack={() => nav('/money-transfer')} backLabel="Easypaisa / JazzCash" total={total} />

      {outdated && <OutdatedBackend what="money transfers for customers" onRecheck={support.recheck} />}

      <div className="svc-layout">
        <div className="svc-main">
          <SvcStep n="1" title="Customer" hint="Name and number are saved with the customer">
            <TypeAhead items={activeParties} value={f.partyId} autoFocus
                       onChange={(id) => setF((x) => ({ ...x, partyId: id || '' }))}
                       getSub={(p) => p.phone || ''}
                       placeholder="Search customer by name or number…"
                       onAddNew={(name) => setNewParty(name)} addNewLabel="Add new customer" />
            <CustomerCard party={party} due={owes} />
          </SvcStep>

          <SvcStep n="2" title="Move money" hint="Cut from one account, added to the other">
            <div className="svc-flow">
              <div>
                <span className="svc-lbl">From</span>
                {accountTiles(f.from, f.to, 'from')}
              </div>
              <button type="button" className="svc-flow-mid" onClick={swap} title="Swap accounts">
                <ArrowRight size={18} />
              </button>
              <div>
                <span className="svc-lbl">To</span>
                {accountTiles(f.to, f.from, 'to')}
              </div>
            </div>
          </SvcStep>

          <SvcStep n="3" title="Amount">
            <div className="svc-two">
              <div>
                <span className="svc-lbl">Amount to transfer</span>
                <AmountInput value={f.amount} onChange={set('amount')} />
                <QuickChips values={[500, 1000, 2000, 5000, 10000]} current={f.amount} onPick={put('amount')} />
              </div>
              <div>
                <span className="svc-lbl">Our profit — charged on top</span>
                <AmountInput value={f.profit} onChange={set('profit')} />
                <QuickChips values={[10, 20, 50, 100]} current={f.profit} onPick={put('profit')} />
              </div>
            </div>
            <div style={{ marginTop: 16, maxWidth: 320 }}>
              <span className="svc-lbl">Charges we pay (optional) — comes off our profit</span>
              <AmountInput small value={f.fee} onChange={set('fee')} />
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

          <SvcStep n="5" title="Date & other details">
            <div className="svc-two">
              <Field label="Date"><Input type="date" value={f.date} onChange={set('date')} /></Field>
              <Field label="Other details">
                <Textarea value={f.note} onChange={set('note')} rows={1}
                          placeholder="Optional — receiver's name or number, reference" />
              </Field>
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
              <SumRow label={`Moved ${f.from} → ${f.to}`} value={money(amount)} />
              <SumRow label="Our profit" value={money(profit)} tone="pos" />
              <SumRow label="Charges we pay" value={money(fee)} />
              <SumRow label="Profit after charges" value={money(r2(profit - fee))} tone={profit - fee < 0 ? 'neg' : 'pos'} />
              <SumRow hr label="Received now" value={money(received)} />
              <SumRow label="Left to collect" value={money(credit)} tone={credit > 0.004 ? 'neg' : ''} />
              <CreditBox credit={credit} dueDate={f.dueDate} warning={warning} party={party} />
              <SumRow hr label={`${f.from} after`} value={money(fromAfter)} tone={fromAfter < 0 ? 'neg' : ''} />
              <SumRow label={`${f.to} after`} value={money(toAfter)} />
            </div>
            <div className="svc-sum-foot">
              {problem && amount > 0 && <div className="svc-problem">{problem}</div>}
              <Button variant="primary" className="btn-lg btn-block" icon={Save} onClick={() => submit(false)}
                      loading={busy} disabled={!valid || outdated}>
                Transfer
              </Button>
              <Button className="btn-block" icon={Printer} onClick={() => submit(true)} loading={busy}
                      disabled={!valid || outdated}>
                Save &amp; Print
              </Button>
              <Button variant="ghost" className="btn-block" onClick={() => nav('/money-transfer')}>Cancel</Button>
            </div>
          </div>
        </aside>
      </div>

      <Modal open={newParty !== null} title="Add New Customer" onClose={() => setNewParty(null)}>
        <PartyForm initialName={newParty || ''}
                   onSaved={(p) => { setF((x) => ({ ...x, partyId: p.id })); setNewParty(null); }}
                   onCancel={() => setNewParty(null)} />
      </Modal>
    </>
  );
}
