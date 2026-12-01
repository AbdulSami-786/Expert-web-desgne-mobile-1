// Mobile-balance dialogs, shared by the Balance, SIM history and Balance Service pages:
//
//   SimModal             add a SIM (with an opening balance) or edit / archive one
//   AddBalanceModal      put balance on a SIM — optionally taking the money out of an account
// (Selling balance to a customer is the New Easyload page, not a dialog.)

import { useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import api from '../../lib/api';
import {
  Button, Field, Input, Select, Textarea, Modal,
} from '../ui';
import OutdatedBackend from '../OutdatedBackend';
import { useBackendFeature } from '../../lib/useBackendFeature';
import { accountBalances, simSummaries } from '../../lib/calc';
import { money, todayISO, r2 } from '../../lib/format';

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
