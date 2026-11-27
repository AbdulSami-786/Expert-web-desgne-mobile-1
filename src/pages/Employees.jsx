// Employees (FR-31 … FR-33) — salary, advances, bonuses, remaining month balance.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, UserCog, Pencil, Download, ChevronRight, Save, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  Card, Button, Modal, Empty, PageHead, SearchBar, Money, Pill, Field, Input, Stat,
} from '../components/ui';
import { employeePeriods, employeeRange, employeePaidIn } from '../lib/employeeFilter';
import { employeeMonthBalance } from '../lib/calc';
import { money, norm, fmtDate, todayISO, r2 } from '../lib/format';
import { exportExcel, printReport } from '../lib/exporters';

export default function Employees() {
  const { data, settings, toast } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [period, setPeriod] = useState('this');
  const range = useMemo(() => employeeRange(period), [period]);
  const periods = useMemo(() => employeePeriods(), []);

  const rows = useMemo(() => {
    const term = norm(q);
    return data.employees
      .filter((e) => e.status !== 'archived')
      .filter((e) => !term || norm(e.name).includes(term) || norm(e.role).includes(term))
      .map((e) => {
        const got = employeePaidIn(e.id, data.employeeTx, range);
        // "Remaining" only means something for one month; "All" has no month to measure against.
        const rem = range.single ? employeeMonthBalance(e, data.employeeTx, range.monthISO).remaining : 0;
        return { ...e, got, paid: got.total, remaining: rem };
      })
      .sort((a, b) => b.paid - a.paid || a.name.localeCompare(b.name));
  }, [data, q, range]);

  const totals = useMemo(() => ({
    payroll: r2(rows.reduce((s, e) => s + (Number(e.monthlySalary) || 0), 0)),
    paid: r2(rows.reduce((s, e) => s + e.paid, 0)),
    remaining: r2(rows.reduce((s, e) => s + e.remaining, 0)),
    salary: r2(rows.reduce((s, e) => s + e.got.salary, 0)),
    advance: r2(rows.reduce((s, e) => s + e.got.advance, 0)),
    bonus: r2(rows.reduce((s, e) => s + e.got.bonus, 0)),
  }), [rows]);

  const periodTitle = (periods.find((x) => x.value === period) || periods[0]).label;
  const single = range.single;

  const onExcel = () => {
    exportExcel(`Employees_${periodTitle}`,
      ['Name', 'Role', 'Phone', 'Join Date', 'Monthly Salary', 'Salary Paid', 'Advances', 'Bonus', 'Total Paid', ...(single ? ['Remaining'] : [])],
      rows.map((e) => [e.name, e.role, e.phone, fmtDate(e.joinDate), Number(e.monthlySalary).toFixed(2),
                       e.got.salary.toFixed(2), e.got.advance.toFixed(2), e.got.bonus.toFixed(2), e.paid.toFixed(2),
                       ...(single ? [e.remaining.toFixed(2)] : [])]),
      [`${settings.shopName} — Employees`, `${periodTitle} (${range.label})`, `Total paid: ${money(totals.paid)}`]);
    toast('Employees exported');
  };

  const onPrint = () => printReport({
    title: 'Employees', subtitle: `${periodTitle} (${range.label}) - what each person was paid`,
    shopName: settings.shopName,
    headers: ['Name', 'Role', { label: 'Monthly salary', align: 'r' }, { label: 'Salary', align: 'r' },
              { label: 'Advance', align: 'r' }, { label: 'Bonus', align: 'r' }, { label: 'Total paid', align: 'r' },
              ...(single ? [{ label: 'Remaining', align: 'r' }] : [])],
    rows: rows.map((e) => [e.name, e.role || '', money(e.monthlySalary), money(e.got.salary), money(e.got.advance),
                           money(e.got.bonus), money(e.paid), ...(single ? [money(e.remaining)] : [])]),
    totals: [`${rows.length} employees`, '', money(totals.payroll), money(totals.salary), money(totals.advance),
             money(totals.bonus), money(totals.paid), ...(single ? [money(totals.remaining)] : [])],
  });

  return (
    <>
      <PageHead title="Employees"
                subtitle={`${rows.length} staff · ${money(totals.payroll)} monthly payroll`}>
        <SearchBar value={q} onChange={setQ} placeholder="Search name or role…" />
        <Button icon={Download} onClick={onExcel}>Excel</Button>
        <Button icon={Printer} onClick={onPrint} disabled={!rows.length}>Print</Button>
        <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add Employee</Button>
      </PageHead>

      <div className="seg mb-2" style={{ flexWrap: 'wrap' }}>
        {periods.map((x) => (
          <button key={x.value} className={period === x.value ? 'active' : ''} onClick={() => setPeriod(x.value)}
                  title={x.sub}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="small muted mb-2">Showing payments made in: <strong>{range.label}</strong></div>

      <div className="stat-grid">
        <Stat label="Monthly Payroll" value={money(totals.payroll)} icon={UserCog} tone="#D9390B" />
        <Stat label={`Total Paid (${periodTitle})`} value={money(totals.paid)} icon={UserCog} tone="#16A34A"
              note={`Salary ${money(totals.salary)} · Advance ${money(totals.advance)} · Bonus ${money(totals.bonus)}`} />
        {single && <Stat label="Remaining To Pay" value={money(totals.remaining)} icon={UserCog} tone="#DC2626" />}
      </div>

      <Card tight>
        {!rows.length ? (
          <Empty icon={UserCog} title={q ? 'No matching employees' : 'No employees yet'}
                 message={q ? `Nothing matches "${q}".` : 'Add your staff to track salaries, advances and bonuses.'}
                 action={!q ? <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add your first employee</Button> : null} />
        ) : (
          <>
            <div className="table-wrap hide-mobile">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Name</th><th>Role</th><th>Phone</th><th>Joined</th>
                    <th className="r">Monthly salary</th><th className="r">Salary paid</th>
                    <th className="r">Advance / Bonus</th><th className="r">Total paid</th>
                    {single && <th className="r">Remaining</th>}<th style={{ width: 90 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id} className="clickable" onClick={() => nav(`/employee/${e.id}`)}>
                      <td style={{ fontWeight: 600 }}>{e.name}</td>
                      <td>{e.role || <span className="muted">—</span>}</td>
                      <td className="small">{e.phone || <span className="muted">—</span>}</td>
                      <td className="small nowrap">{fmtDate(e.joinDate)}</td>
                      <td className="r"><Money value={e.monthlySalary} /></td>
                      <td className="r"><Money value={e.got.salary} /></td>
                      <td className="r small">{money(e.got.advance)} / {money(e.got.bonus)}</td>
                      <td className="r strong"><Money value={e.paid} /></td>
                      {single && (
                        <td className="r strong">
                          {e.remaining > 0
                            ? <span className="money neg">{money(e.remaining)}</span>
                            : <Pill status="paid" label="Settled" />}
                        </td>
                      )}
                      <td onClick={(ev) => ev.stopPropagation()}>
                        <div className="row-actions">
                          <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => setEditing(e)}>
                            <Pencil size={14} />
                          </button>
                          <button className="btn btn-ghost btn-sm" title="Open ledger"
                                  onClick={() => nav(`/employee/${e.id}`)}>
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>{rows.length} employees</td>
                    <td className="r">{money(totals.payroll)}</td>
                    <td className="r">{money(totals.salary)}</td>
                    <td className="r small">{money(totals.advance)} / {money(totals.bonus)}</td>
                    <td className="r">{money(totals.paid)}</td>
                    {single && <td className="r" style={{ color: 'var(--danger)' }}>{money(totals.remaining)}</td>}
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mcards" style={{ padding: 12 }}>
              {rows.map((e) => (
                <div key={e.id} className="mcard" onClick={() => nav(`/employee/${e.id}`)}>
                  <div className="top">
                    <span className="name">{e.name}</span>
                    <span className="amt" style={{ color: 'var(--success)' }}>{money(e.paid)}</span>
                  </div>
                  <div className="meta">
                    {e.role && <span>{e.role}</span>}
                    <span>Salary {money(e.monthlySalary)}</span>
                    {single && <span style={{ color: e.remaining > 0 ? 'var(--danger)' : 'var(--success)' }}>
                      {e.remaining > 0 ? `${money(e.remaining)} left` : 'Settled'}
                    </span>}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <Modal open={adding} title="Add Employee" onClose={() => setAdding(false)}>
        <EmployeeForm onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />
      </Modal>

      <Modal open={Boolean(editing)} title={`Edit ${editing?.name || 'Employee'}`} onClose={() => setEditing(null)}>
        {editing && <EmployeeForm employee={editing} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />}
      </Modal>
    </>
  );
}

export function EmployeeForm({ employee = null, onSaved, onCancel }) {
  const { mutate } = useApp();
  const [f, setF] = useState({
    name: String(employee?.name ?? ''),
    phone: String(employee?.phone ?? ''),
    role: String(employee?.role ?? ''),
    monthlySalary: employee?.monthlySalary ?? '',
    joinDate: employee?.joinDate ?? todayISO(),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return; // guard: block a duplicate submit while saving
    if (!f.name.trim()) return setErr('Employee name is required');
    setErr('');
    setBusy(true);
    try {
      const saved = await mutate(() => api.saveEmployee({
        id: employee?.id, name: f.name.trim(), phone: f.phone.trim(),
        role: f.role.trim(), monthlySalary: Number(f.monthlySalary) || 0, joinDate: f.joinDate,
      }), employee ? 'Employee updated' : 'Employee added');
      onSaved?.(saved);
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit}>
      <div className="form-grid">
        <Field label="Full name" className="full" error={err}>
          <Input value={f.name} onChange={set('name')} autoFocus placeholder="e.g. Kashif Ali" />
        </Field>
        <Field label="Role">
          <Input value={f.role} onChange={set('role')} placeholder="e.g. Shop Assistant" />
        </Field>
        <Field label="Phone">
          <Input value={f.phone} onChange={set('phone')} placeholder="03xx-xxxxxxx" />
        </Field>
        <Field label="Monthly salary">
          <Input type="number" min="0" step="any" value={f.monthlySalary}
                 onChange={set('monthlySalary')} placeholder="0" />
        </Field>
        <Field label="Join date">
          <Input type="date" value={f.joinDate} onChange={set('joinDate')} />
        </Field>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 9 }}>
        {onCancel && <Button type="button" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" icon={Save} loading={busy}>
          {employee ? 'Update Employee' : 'Add Employee'}
        </Button>
      </div>
    </form>
  );
}
