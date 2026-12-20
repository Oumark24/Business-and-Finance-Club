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

const FINANCING_GROUPS = new Set(['contribution', 'retained', 'loan', 'payable']);
const INVESTING_GROUPS = new Set(['investment', 'inventory', 'receivable']);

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

  const entries = new Map();
  for (const line of periodLines) {
    if (!entries.has(line.entryId)) entries.set(line.entryId, []);
    entries.get(line.entryId).push(line);
  }

  const cashFlow = { operating: 0, investing: 0, financing: 0, receipts: 0, payments: 0, netChange: 0 };
  for (const lines of entries.values()) {
    for (const line of lines) {
      if (!ownerIds.has(line.accountId) || line.statementGroup !== 'cash') continue;
      // Asset cash: a debit is a receipt, a credit is a payment. The
      // counterparty line's statement group classifies the activity.
      const counterparty = lines.find(
        (other) => other.accountId !== line.accountId
      );
      const group = counterparty?.statementGroup ?? 'other';
      const bucket = FINANCING_GROUPS.has(group)
        ? 'financing'
        : INVESTING_GROUPS.has(group)
          ? 'investing'
          : 'operating';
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
