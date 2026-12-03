// Shared look for the full-page service forms (New Easyload, New Transfer). Styles: .svc-* in global.css.

import { ArrowLeft, Check, CreditCard, AlertTriangle } from 'lucide-react';
import { money, fmtDate, r2 } from '../lib/format';
import { Field, Input } from './ui';
import { partyDue, deriveBills } from '../lib/calc';

/**
 * What is left unpaid on a service becomes Credit, like on a bill: how much, a due date, and a warning when it
 * takes the customer over their credit limit. Returns the credit amount and the limit warning for the page.
 */
export function creditOf({ party, total, received, data }) {
  const credit = r2(Math.max(0, total - received));
  let warning = null;
  if (party && credit > 0.004 && Number(party.creditLimit) > 0) {
    const after = r2(partyDue(party.id, deriveBills(data.bills, data)) + credit);
    if (after > Number(party.creditLimit)) warning = { after, limit: Number(party.creditLimit) };
  }
  return { credit, warning };
}

/** Step content: the due date of the credit, shown only when something is left on credit. */
export function CreditDueField({ credit, dueDate, onChange }) {
  if (credit <= 0.004) return null;
  return (
    <div style={{ marginTop: 16, maxWidth: 320 }}>
      <Field label="Credit due date" hint="Editable — defaults from this customer's terms">
        <Input type="date" value={dueDate} onChange={(e) => onChange(e.target.value)} />
      </Field>
    </div>
  );
}

/** Summary box: "On Credit" (red) with the due date, or "Fully paid" (green) — same as New Bill. */
export function CreditBox({ credit, dueDate, warning, party }) {
  if (credit > 0.004) {
    return (
      <>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, marginTop: 4,
          padding: '10px 12px', background: 'var(--danger-bg)',
          border: '1px solid #FECACA', borderRadius: 'var(--r-sm)',
        }}>
          <CreditCard size={16} color="#B91C1C" style={{ flex: 'none' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, color: '#B91C1C' }}>On Credit</div>
            {dueDate && <div className="small" style={{ color: '#B91C1C' }}>Due {fmtDate(dueDate)}</div>}
          </div>
          <span className="money" style={{ color: '#B91C1C', fontSize: 16 }}>{money(credit)}</span>
        </div>
        {warning && party && (
          <div style={{
            display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8,
            padding: '10px 12px', background: 'var(--warning-bg)',
            border: '1px solid #FDE68A', borderRadius: 'var(--r-sm)', fontSize: 13, color: '#B45309',
          }}>
            <AlertTriangle size={15} style={{ flex: 'none', marginTop: 1 }} />
            <span>
              This credit takes {party.name} to <strong>{money(warning.after)}</strong> owing,
              above their {money(warning.limit)} credit limit.
            </span>
          </div>
        )}
      </>
    );
  }
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, marginTop: 4,
      padding: '10px 12px', background: 'var(--success-bg)',
      border: '1px solid #BBF7D0', borderRadius: 'var(--r-sm)', color: '#15803D', fontWeight: 700,
    }}>
      Fully paid
    </div>
  );
}

/** Dark banner: icon, title, a back button and the live bill total on the right. */
export function SvcHero({ icon: Icon, title, subtitle, onBack, backLabel, total, totalLabel = 'Customer bill' }) {
  return (
    <div className="svc-hero">
      <button type="button" className="svc-back" onClick={onBack}><ArrowLeft size={14} /> {backLabel}</button>
      <div className="svc-hero-ico"><Icon size={22} color="#fff" /></div>
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="svc-hero-total">
        <div className="l">{totalLabel}</div>
        <div className="v">{money(total)}</div>
      </div>
    </div>
  );
}

/** A numbered section of the form. */
export function SvcStep({ n, title, hint, children }) {
  return (
    <section className="svc-step">
      <div className="svc-step-h">
        <span className="svc-n">{n}</span>
        <span>{title}</span>
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </section>
  );
}

/** A tap-to-select card (a SIM, an account, a payment method). */
export function Tile({ on, disabled, title, sub, bal, low, compact, onClick }) {
  return (
    <button type="button" className={`svc-tile${on ? ' on' : ''}${compact ? ' compact' : ''}`}
            disabled={disabled} onClick={onClick} aria-pressed={Boolean(on)}>
      <span className="tick"><Check size={12} strokeWidth={3} /></span>
      <span className="t">{title}</span>
      {sub ? <span className="s">{sub}</span> : null}
      {bal !== undefined && bal !== null ? <span className={`b${low ? ' low' : ''}`}>{money(bal)}</span> : null}
    </button>
  );
}

/** A big money box with an "Rs" prefix. */
export function AmountInput({ value, onChange, small, autoFocus, placeholder = '0' }) {
  return (
    <label className={`svc-amt${small ? ' sm' : ''}`}>
      <span>Rs</span>
      <input type="number" inputMode="decimal" min="0" step="any" value={value} onChange={onChange}
             autoFocus={autoFocus} placeholder={placeholder} />
    </label>
  );
}

/** Quick-pick amounts under an input. */
export function QuickChips({ values, onPick, current }) {
  return (
    <div className="svc-chips">
      {values.map((v) => (
        <button key={v} type="button" className="svc-chip" onClick={() => onPick(String(v))}
                style={String(current) === String(v) ? { borderColor: 'var(--accent)', color: 'var(--accent)', background: '#fff' } : undefined}>
          {typeof v === 'number' ? v.toLocaleString() : v}
        </button>
      ))}
    </div>
  );
}

/** One line of the summary. tone: 'neg' | 'pos' */
export function SumRow({ label, value, tone, hr }) {
  return (
    <div className={`svc-row${hr ? ' hr' : ''}`}>
      <span>{label}</span>
      <strong className={tone || ''}>{value}</strong>
    </div>
  );
}

/** The customer once chosen: initial, name, number and what they already owe. */
export function CustomerCard({ party, due = 0 }) {
  if (!party) return null;
  return (
    <div className="svc-cust">
      <div className="svc-av">{String(party.name || '?').trim().charAt(0).toUpperCase()}</div>
      <div>
        <div className="n">{party.name}</div>
        <div className="p">{party.phone || 'No number saved'}</div>
      </div>
      {due > 0.004 && (
        <div className="due">Already owes<strong>{money(due)}</strong></div>
      )}
    </div>
  );
}
