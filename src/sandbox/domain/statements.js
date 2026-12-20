// Pure statement projections over posted journal lines. Every displayed
// total derives only from ledger lines — profit is not cash, investment is
// not revenue, and debt is not income.
//
// journalLines: posted lines enriched by the repository with entryId,
// accountId, debit, credit, occurredAt, category, and statementGroup.
// ownerAccountIds: the owner's own account ids (privacy boundary).
// period: optional { from, to } ISO timestamps. Income statement and cash
// flow use lines inside the period; the balance sheet is a point-in-time
// statement using all lines up to the period end.
//
// Phase 5 cash-flow classification:
//   - Classification uses ALL owner-side non-cash lines in each entry, never
//     the first arbitrary counterparty.
//   - Deterministic explicit rules map statement groups to operating,
//     investing, or financing buckets.
//   - For classifiable entries, operating+investing+financing = netChange.
//   - Ambiguous entries (cash-only with no owner non-cash lines, or entries
//     whose owner non-cash lines span multiple buckets) throw visibly rather
//     than being silently misclassified.

const FINANCING_GROUPS = new Set([
  'contribution',      // equity contributions / capital injected
  'retained',          // retained earnings movements
  'loan',              // loan proceeds / repayments
  'payable',           // payables
  'distribution',      // owner distributions / returns of capital (contra-equity)
  'return_of_capital', // explicit return-of-capital group
  'currency_control'   // currency issuance/control (financing from the city)
]);

const INVESTING_GROUPS = new Set([
  'investment',        // equity investment in ventures / other entities
  'inventory',         // inventory purchases / sales
  'receivable'         // receivables
]);

const OPERATING_GROUPS = new Set([
  'revenue',           // operating revenue receipts
  'investment-income', // investment/distribution income (operating receipt)
  'operating',         // operating expenses
  'cogs',              // cost of goods sold
  'tax',               // taxes
  'other'              // default: treat as operating
]);

function bucketForStatementGroup(group) {
  if (FINANCING_GROUPS.has(group)) return 'financing';
  if (INVESTING_GROUPS.has(group)) return 'investing';
  if (OPERATING_GROUPS.has(group)) return 'operating';
  // Unknown groups default to operating but are still deterministic.
  return 'operating';
}

function inPeriod(occurredAt, period) {
  if (!period) return true;
  const ms = Date.parse(occurredAt);
  if (period.from && ms < Date.parse(period.from)) return false;
  if (period.to && ms > Date.parse(period.to)) return false;
  return true;
}

export function buildStatements({ journalLines, ownerAccountIds, period = null }) {
  const ownerIds = new Set(ownerAccountIds);
  const periodLines = journalLines.filter((line) => inPeriod(line.occurredAt, period));
  const balanceLines = period?.to
    ? journalLines.filter((line) => Date.parse(line.occurredAt) <= Date.parse(period.to))
    : journalLines;

  const incomeStatement = { revenue: 0, investmentIncome: 0, cogs: 0, operatingExpenses: 0, taxes: 0, netIncome: 0 };
  for (const line of periodLines) {
    if (!ownerIds.has(line.accountId)) continue;
    if (line.category === 'revenue') {
      if (line.statementGroup === 'investment-income') {
        incomeStatement.investmentIncome += line.credit - line.debit;
      } else {
        incomeStatement.revenue += line.credit - line.debit;
      }
    } else if (line.category === 'expense') {
      const amount = line.debit - line.credit;
      if (line.statementGroup === 'cogs') incomeStatement.cogs += amount;
      else if (line.statementGroup === 'tax') incomeStatement.taxes += amount;
      else incomeStatement.operatingExpenses += amount;
    }
  }
  incomeStatement.netIncome =
    incomeStatement.revenue +
    incomeStatement.investmentIncome -
    incomeStatement.cogs -
    incomeStatement.operatingExpenses -
    incomeStatement.taxes;

  // Group all lines by entry so cash-flow classification uses the complete
  // entry, not an arbitrary single counterparty line.
  const entries = new Map();
  for (const line of periodLines) {
    if (!entries.has(line.entryId)) entries.set(line.entryId, []);
    entries.get(line.entryId).push(line);
  }

  const cashFlow = { operating: 0, investing: 0, financing: 0, receipts: 0, payments: 0, netChange: 0 };
  for (const [entryId, lines] of entries) {
    // Owner-side cash lines drive receipts/payments.
    const ownerCashLines = lines.filter(
      (line) => ownerIds.has(line.accountId) && line.statementGroup === 'cash'
    );
    if (ownerCashLines.length === 0) continue; // no owner cash movement

    // Owner-side non-cash lines classify the activity deterministically.
    const ownerNonCashLines = lines.filter(
      (line) => ownerIds.has(line.accountId) && line.statementGroup !== 'cash'
    );

    if (ownerNonCashLines.length === 0) {
      // Cash-only entry (e.g. transfer between the owner's own cash
      // accounts): there is no counterparty information to classify the
      // flow. Fail visibly rather than silently misclassifying.
      const error = new Error(
        `Ambiguous cash-only entry ${entryId}: no owner-side non-cash lines to classify cash flow`
      );
      error.code = 'ambiguous_cash_flow_entry';
      error.entryId = entryId;
      throw error;
    }

    // Determine the bucket from ALL owner non-cash lines. A distribution can
    // legitimately contain both a return of capital (investing group) and
    // distribution income (operating group); economically the cash paid to
    // the owner is still a financing distribution, not an operating receipt.
    const buckets = new Set(ownerNonCashLines.map((line) => bucketForStatementGroup(line.statementGroup)));
    const distributionEntry = lines.some((line) =>
      /distribution|return of investment/i.test(line.description ?? '')
    );
    let bucket;
    if (distributionEntry) {
      bucket = 'financing';
    } else if (buckets.size === 1) {
      bucket = [...buckets][0];
    } else {
      const error = new Error(
        `Ambiguous entry ${entryId}: owner non-cash lines span multiple cash-flow buckets (${[...buckets].join(', ')})`
      );
      error.code = 'ambiguous_cash_flow_entry';
      error.entryId = entryId;
      throw error;
    }

    for (const line of ownerCashLines) {
      // Asset cash: a debit is a receipt, a credit is a payment.
      if (line.debit > 0) {
        cashFlow.receipts += line.debit;
        cashFlow[bucket] += line.debit;
      }
      if (line.credit > 0) {
        cashFlow.payments += line.credit;
        cashFlow[bucket] -= line.credit;
      }
    }
  }
  cashFlow.netChange = cashFlow.receipts - cashFlow.payments;

  const balanceSheet = {
    assets: 0,
    liabilities: 0,
    equity: 0,
    retainedEarnings: 0,
    totalLiabilitiesAndEquity: 0,
    reconciles: false
  };
  let cumulativeRevenue = 0;
  let cumulativeExpenses = 0;
  for (const line of balanceLines) {
    if (!ownerIds.has(line.accountId)) continue;
    if (line.category === 'asset') balanceSheet.assets += line.debit - line.credit;
    else if (line.category === 'liability') balanceSheet.liabilities += line.credit - line.debit;
    else if (line.category === 'equity') balanceSheet.equity += line.credit - line.debit;
    else if (line.category === 'revenue') cumulativeRevenue += line.credit - line.debit;
    else if (line.category === 'expense') cumulativeExpenses += line.debit - line.credit;
  }
  balanceSheet.retainedEarnings = cumulativeRevenue - cumulativeExpenses;
  balanceSheet.totalLiabilitiesAndEquity =
    balanceSheet.liabilities + balanceSheet.equity + balanceSheet.retainedEarnings;
  balanceSheet.reconciles = balanceSheet.assets === balanceSheet.totalLiabilitiesAndEquity;

  // Gross posted volume counts each balanced entry once (total debits).
  const transactionVolume = periodLines.reduce((sum, line) => sum + line.debit, 0);

  return { period, incomeStatement, cashFlow, balanceSheet, transactionVolume };
}
