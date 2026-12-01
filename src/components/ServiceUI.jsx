// Shared look for the full-page service forms (New Easyload, New Transfer). Styles: .svc-* in global.css.

import { ArrowLeft, Check } from 'lucide-react';
import { money } from '../lib/format';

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
