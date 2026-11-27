// Period filter for the Employees pages: This Month, Last Month, the month before that, or All.

import { r2 } from './format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

/** First day of the month `back` months before this one, as a Date. */
function monthStart(back) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - back);
  return d;
}

export function employeePeriods() {
  const lab = (back) => { const d = monthStart(back); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  return [
    { value: 'this', label: 'This Month', sub: lab(0), back: 0 },
    { value: 'last', label: 'Last Month', sub: lab(1), back: 1 },
    { value: 'prev', label: 'Month Before Last', sub: lab(2), back: 2 },
    { value: 'all',  label: 'All (since start)', sub: 'All time', back: null },
  ];
}

/** { from, to, monthISO, label, single } for a period value; from/to are null for 'all'. */
export function employeeRange(period) {
  const p = employeePeriods().find((x) => x.value === period) || employeePeriods()[0];
  if (p.back === null) return { from: null, to: null, monthISO: null, label: p.sub, single: false };
  const s = monthStart(p.back);
  const y = s.getFullYear(), m = s.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return {
    from: `${y}-${pad(m + 1)}-01`, to: `${y}-${pad(m + 1)}-${pad(last)}`,
    monthISO: `${y}-${pad(m + 1)}-15`, label: p.sub, single: true,
  };
}

/** What one employee was paid within the range, by kind. */
export function employeePaidIn(empId, employeeTx = [], range = { from: null, to: null }) {
  const out = { salary: 0, advance: 0, bonus: 0, total: 0, count: 0 };
  employeeTx.forEach((t) => {
    if (t.employeeId !== empId) return;
    const d = String(t.date || '').slice(0, 10);
    if (range.from && d < range.from) return;
    if (range.to && d > range.to) return;
    const a = Number(t.amount) || 0;
    const k = t.type === 'bonus' ? 'bonus' : t.type === 'advance' ? 'advance' : 'salary';
    out[k] = r2(out[k] + a);
    out.total = r2(out.total + a);
    out.count += 1;
  });
  return out;
}
