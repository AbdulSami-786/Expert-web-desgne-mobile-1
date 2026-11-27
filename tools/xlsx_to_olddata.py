#!/usr/bin/env python3
"""
Convert the shop's old Excel ("8 NOV.xlsx") into "old data/oldData.json", the file the app's
Settings -> "Old data import" reads.  Nothing leaves this computer; the output folder is git-ignored.

    python tools/xlsx_to_olddata.py                # reads "8 NOV.xlsx"
    python tools/xlsx_to_olddata.py other.xlsx

How the sheet is read (found by testing the numbers, see the report this prints):
  * MASTER SHEET is the main source.  Section heading rows ("RONIN: 550545", "BILAL MOBILE CENTER:" ...)
    start a supplier.  STOCK = pieces bought, PER PICE PRICE = cost of one piece,
    SOLD = pieces sold, SOLD PRICE = TOTAL money the sold pieces made (NOT per piece: in "PROFIT"
    the sheet subtracts only ONE piece's cost from it, so its PROFIT / TOTAL PROFIT columns are wrong
    and are ignored).
  * Dates typed as day/month in Excel were turned into month/day whenever the day was 12 or less, so
    every real date value is swapped back (2026-02-05 in the file really means 2 May 2026).  Text dates
    like "16/5/26" are already day/month.
  * Instalment sheet: the dates for a customer sit in the row ABOVE the amounts.
  * Supplier bills are left unpaid (no payments), as the change list says.
  * Money paid TO suppliers in "PURCHASING ITEM FOR SHOP SELL" is NOT an expense and is not imported.
"""
import datetime as dt
import json
import os
import re
import sys
import warnings

warnings.filterwarnings('ignore')
import openpyxl  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '8 NOV.xlsx')
OUT_DIR = os.path.join(ROOT, 'old data')
AS_OF = dt.date(2026, 11, 9)          # the change list: records up to 9 November
FALLBACK_BUY = dt.date(2026, 4, 22)   # earliest purchase date anywhere in the workbook

notes, flags = [], []


def tidy(s):
    return re.sub(r'\s+', ' ', str(s or '')).strip()


def num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def to_date(v):
    """A real date value or a d/m/y text -> date, else None.  Date VALUES are day/month swapped."""
    if isinstance(v, dt.datetime):
        try:
            return dt.date(v.year, v.day, v.month)
        except ValueError:
            return v.date()
    if isinstance(v, str):
        m = re.match(r'^\s*(\d{1,2})/(\d{1,2})/(\d{2,4})\s*$', v)
        if m:
            d, mo, y = int(m[1]), int(m[2]), int(m[3])
            y += 2000 if y < 100 else 0
            try:
                return dt.date(y, mo, d)
            except ValueError:
                return None
    return None


def iso(d):
    return d.isoformat() if d else ''


wb = openpyxl.load_workbook(SRC, data_only=True)
sheet = {ws.title.strip().replace('\t', ''): ws for ws in wb.worksheets}
find = lambda key: next(ws for t, ws in sheet.items() if t.upper().startswith(key.upper()))

# --------------------------------------------------------------------------- suppliers
SECTIONS = [
    ('RONIN', 'Ronin'), ('FASTER', 'Faster'), ('(LOCAL) AME', 'Local AME Shop'),
    ('GALAXY', 'Galaxy Corporation'), ('BEST MOBILE', 'Best Mobile Accessories'),
    ('ORIGNAL ZONE', 'Original Zone'), ('SAQIB', 'Saqib Accessories'),
    ('BILAL', 'Bilal Mobile Center'), ('ASGAR', 'Asgar Mobile'), ('COVERS', 'Covers'),
    ('IPHONE & GOOGLE', 'iPhone & Google Pixel'), ('ALPHA', 'Alpha Mobile Accessories'),
]
# words that find a supplier's name in the other sheets (first purchase / payment dates)
DATE_HINTS = {
    'Ronin': ['RONIN'], 'Faster': ['FASTER'], 'Local AME Shop': ['AME'], 'Galaxy Corporation': ['GALAXY'],
    'Best Mobile Accessories': ['BEST MOBILE'], 'Original Zone': ['ORIGNAL ZONE'],
    'Saqib Accessories': ['SAQIB'], 'Bilal Mobile Center': ['BILAL'], 'Asgar Mobile': ['ASGAR', 'ASGHAR'],
    'Covers': ['CASE'], 'iPhone & Google Pixel': ['IPHONE', 'GOOGLE PIXEL'], 'Alpha Mobile Accessories': ['ALPHA'],
}


def section_name(text):
    t = tidy(text).upper()
    for key, name in SECTIONS:
        if t.startswith(key):
            return name
    return None


master = find('MASTER')
suppliers = {}
order = []
cur = None
skipped = []
for r in master.iter_rows(min_row=2):
    row = {c.column_letter: c.value for c in r}
    item, stock = row.get('D'), num(row.get('E'))
    if isinstance(item, str) and stock is None:
        nm = section_name(item)
        if nm:
            cur = nm
            if nm not in suppliers:
                suppliers[nm] = {'name': nm, 'address': '', 'category': '', 'purchaseDate': '', 'rows': [], 'payments': []}
                order.append(nm)
        elif tidy(item):
            skipped.append(f'row {r[0].row}: "{tidy(item)}" has no stock figure')
        continue
    if stock is None or not isinstance(item, str) or cur is None:
        continue
    where = f'MASTER row {r[0].row} "{tidy(item)}"'
    per, tot = num(row.get('G')), num(row.get('F'))
    sold, price, bal = num(row.get('J')) or 0, num(row.get('H')) or 0, num(row.get('L'))
    if per is None:
        per = (tot / stock) if tot and stock else 0
    if stock <= 0:
        flags.append(f'{where}: stock is {stock}, skipped')
        continue
    if tot is not None and abs(tot - stock * per) > 1:
        flags.append(f'{where}: total price {tot} is not stock {stock} x per-piece {per}; per-piece used')
    if sold > stock:
        flags.append(f'{where}: sold {sold} is more than stock {stock}; sold set to {stock}')
        sold = stock
    if bal is not None and abs(bal - (stock - sold)) > 0.01:
        flags.append(f'{where}: BALANCE column says {bal}, stock - sold is {stock - sold}')
    if sold > 0 and price <= 0:
        flags.append(f'{where}: {sold:g} sold but NO sale price in the sheet; recorded with sale price 0 - please fill in')
    if sold == 0 and price > 0:
        flags.append(f'{where}: a sale price {price} but 0 sold; the price is ignored')
        price = 0
    suppliers[cur]['rows'].append({
        'item': tidy(item), 'qty': stock, 'cost': round(per, 2), 'sold': sold,
        'revenue': round(price, 2) if sold > 0 else 0,
    })

# --------------------------------------------------------------------------- other sheets
expense_dates = {}      # supplier -> [dates] from the "paid to supplier" rows (used as purchase date hint)
SUPPLIER_WORDS = ['BILAL', 'RONIN', 'SAQIB', 'ASGAR', 'ASGHAR', 'ALPHA', 'IPHONE & GOOGLE']
AMBIGUOUS = ['QADRI USE MOBILE', 'MOBILE BACK POUCHES', 'GOOGLE PIXEL MOBILE EXTRA', 'HAZIR SAIN']

expenses, salaries, assets, ambiguous, supplier_paid = [], [], [], [], []
last_date = None
for r in find('PURCHASING').iter_rows(min_row=3):
    row = {c.column_letter: c.value for c in r}
    name, amt = tidy(row.get('C')), num(row.get('D'))
    d = to_date(row.get('B')) or last_date
    if not name or amt is None:
        continue
    last_date = d
    up = name.upper()
    if not d or d > AS_OF:
        flags.append(f'PURCHASING row {r[0].row} "{name}": date {iso(d) or "missing"} is after 9 Nov or unreadable - skipped')
        continue
    if re.search(r'SALARY|SELLARY', up):
        who = re.sub(r'\s*(SALARY|SELLARY)\s*$', '', name, flags=re.I).title()
        salaries.append({'employee': who, 'amount': amt, 'date': iso(d), 'note': name})
    elif any(w in up for w in AMBIGUOUS):
        ambiguous.append(f'{iso(d)}  {name}  {amt:,.0f}')
    elif any(w in up for w in SUPPLIER_WORDS):
        supplier_paid.append((iso(d), name, amt))
        for sup, hints in DATE_HINTS.items():
            if any(h in up for h in hints):
                expense_dates.setdefault(sup, []).append(d)
    elif 'BIKE PARCH' in up:
        assets.append({'name': 'Bike', 'value': amt, 'date': iso(d), 'note': name})
    else:
        if 'INDRIVE' in up or 'PETROL' in up or 'BIKE' in up or 'CYCLE' in up or 'KHARCHA' in up and 'SHOP' not in up:
            cat = 'Transport'
        elif 'INTERNET' in up or 'SIM' in up:
            cat = 'Internet & phone'
        elif 'MANTAIN' in up or 'BATTERY' in up:
            cat = 'Shop maintenance & bills'
        elif 'POLI BAG' in up:
            cat = 'Packaging'
        elif 'SHOP 2' in up:
            cat = 'Shop 2'
        else:
            cat = 'Other expense'
        expenses.append({'category': cat, 'amount': amt, 'date': iso(d), 'note': name})

for r in find('Sheet1').iter_rows(min_row=2):
    row = {c.column_letter: c.value for c in r}
    name, amt, d = tidy(row.get('B')), num(row.get('C')), to_date(row.get('A'))
    if name and amt is not None and d and d <= AS_OF:
        expenses.append({'category': 'Shop 2', 'amount': amt, 'date': iso(d), 'note': name})

reno_date = None
for r in find('SHOP RENOVATION').iter_rows(min_row=3):
    row = {c.column_letter: c.value for c in r}
    name, val = tidy(row.get('C')), num(row.get('D'))
    reno_date = to_date(row.get('B')) or reno_date
    if name and val is not None and name.upper() != 'TOTAL':
        assets.append({'name': name.title(), 'value': val, 'date': iso(reno_date), 'note': 'Shop renovation'})
if reno_date:
    notes.append(f'SHOP RENOVATION: only the first row has a date ({iso(reno_date)}); the same date is used for all of them.')

# investment sheet: earliest purchase dates per supplier
for r in find('total pappa').iter_rows(min_row=3):
    row = {c.column_letter: c.value for c in r}
    name, d = tidy(row.get('B')).upper(), to_date(row.get('A'))
    if not name or not d:
        continue
    for sup, hints in DATE_HINTS.items():
        if any(h in name for h in hints):
            expense_dates.setdefault(sup, []).append(d)

for sup in suppliers.values():
    ds = [d for d in expense_dates.get(sup['name'], []) if d <= AS_OF]
    sup['purchaseDate'] = iso(min(ds)) if ds else iso(FALLBACK_BUY)
    if not ds:
        notes.append(f'{sup["name"]}: no buying date found anywhere in the workbook; {iso(FALLBACK_BUY)} (earliest in the workbook) used.')

# daily sales total
sales_total, sale_days, last_sale = 0, 0, None
for r in find('TOTAL SALE').iter_rows(min_row=3):
    row = {c.column_letter: c.value for c in r}
    d, amt = to_date(row.get('A')), num(row.get('B'))
    if d and amt is not None and d <= AS_OF:
        sales_total += amt
        sale_days += 1
        last_sale = max(last_sale, d) if last_sale else d

# --------------------------------------------------------------------------- instalments
ws = find('instulment')
header_dates_row = 1
installments, inst_flags = [], []
for r in range(3, ws.max_row + 1):
    name = tidy(ws.cell(r, 2).value)
    if not name:
        continue
    total = num(ws.cell(r, 4).value) or 0
    adv = num(ws.cell(r, 5).value) or 0
    stated_bal = num(ws.cell(r, 6).value)
    bought = to_date(ws.cell(r, 1).value)
    date_row = r - 1 if r - 1 > 2 else header_dates_row
    qists = []
    for c in range(7, 12):          # G..K
        v = ws.cell(r, c).value
        d = to_date(ws.cell(date_row, c).value)
        if num(v) is not None:
            qists.append({'amount': v, 'date': iso(d)})
        elif isinstance(v, str) and v.strip().lower() == 'clear':
            qists.append({'amount': 'clear', 'date': iso(d)})
    if not bought:
        inst_flags.append(f'{name}: no purchase date in the sheet; {iso(AS_OF)} used')
        bought = AS_OF
    paid = sum(q['amount'] for q in qists if q['amount'] != 'clear')
    cleared = any(q['amount'] == 'clear' for q in qists)
    left = 0 if cleared else max(0, total - adv - paid)
    if stated_bal is not None and not cleared and abs(stated_bal - left) > 1:
        inst_flags.append(f'{name}: sheet BALANCE {stated_bal:,.0f} but total - advance - instalments = {left:,.0f}; the calculated figure is used')
    for q in qists:
        if not q['date']:
            inst_flags.append(f'{name}: an instalment of {q["amount"]} has no date; {iso(AS_OF)} used')
            q['date'] = iso(AS_OF)
        elif dt.date.fromisoformat(q['date']) > AS_OF or dt.date.fromisoformat(q['date']) < bought:
            inst_flags.append(f'{name}: instalment date {q["date"]} looks wrong (purchase {iso(bought)})')
    installments.append({
        'name': name, 'item': tidy(ws.cell(r, 3).value), 'total': total, 'advance': adv,
        'purchaseDate': iso(bought), 'qists': qists,
    })

# --------------------------------------------------------------------------- write
out = {
    'asOf': iso(AS_OF),
    'suppliers': [suppliers[n] for n in order if suppliers[n]['rows']],
    'extras': {
        'assets': assets, 'expenses': expenses, 'salaries': salaries, 'installments': installments,
        'dailySalesTotal': sales_total, 'notes': notes + [f'Not imported (decide yourself): {a}' for a in ambiguous],
    },
}
os.makedirs(OUT_DIR, exist_ok=True)
with open(os.path.join(OUT_DIR, 'oldData.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)

money = lambda x: f'{x:,.0f}'
lines = ['OLD DATA CONVERSION REPORT', f'source: {os.path.basename(SRC)}   as of {iso(AS_OF)}', '']
tb = ts = 0
for s in out['suppliers']:
    b = sum(x['qty'] * x['cost'] for x in s['rows'])
    sv = sum(x['revenue'] for x in s['rows'])
    tb, ts = tb + b, ts + sv
    lines.append(f'{s["name"]:<26} {len(s["rows"]):>3} items  bought {money(b):>10}  sold-for {money(sv):>10}  (buy date {s["purchaseDate"]})')
lines += [
    '', f'Suppliers: {len(out["suppliers"])}   items rows: {sum(len(s["rows"]) for s in out["suppliers"])}',
    f'Total bought (cost x qty): {money(tb)}     Total sold for: {money(ts)}',
    f'Daily TOTAL SALE sheet total ({sale_days} days, to {iso(last_sale)}): {money(sales_total)}',
    f'Expenses: {len(expenses)} rows = {money(sum(e["amount"] for e in expenses))}',
    f'Salaries: {len(salaries)} rows = {money(sum(e["amount"] for e in salaries))}   ({", ".join(sorted({s["employee"] for s in salaries}))})',
    f'Assets: {len(assets)} = {money(sum(a["value"] for a in assets))}',
    f'Instalment customers: {len(installments)}',
    f'Paid to suppliers (NOT imported, supplier bills stay unpaid): {len(supplier_paid)} rows = {money(sum(x[2] for x in supplier_paid))}',
    '', 'NOT IMPORTED - you decide (could be expense, stock or supplier payment):'] + [f'  {a}' for a in ambiguous]
lines += ['', f'THINGS TO REVIEW ({len(flags) + len(inst_flags)}):'] + [f'  - {x}' for x in flags + inst_flags]
lines += ['', 'NOTES:'] + [f'  - {x}' for x in notes] + [f'  - skipped: {x}' for x in skipped]
text = '\n'.join(lines)
with open(os.path.join(OUT_DIR, 'conversion-report.txt'), 'w', encoding='utf-8') as f:
    f.write(text)
print(text)
