import assert from 'node:assert/strict';
import test from 'node:test';

import { buildStatements } from '../src/sandbox/domain/statements.js';

// Fixture: one member's posted journal lines (already enriched with account
// category/statement group by the repository). All amounts are whole Orbs.
const OWNER = [
  'acc-member-cash',
  'acc-member-investment',
  'acc-member-contributed',
  'acc-member-revenue',
  'acc-member-expenses',
  'acc-member-loan'
];

const line = (entryId, accountId, debit, credit, occurredAt, extra = {}) => ({
  entryId,
  accountId,
  debit,
  credit,
  occurredAt,
  ...extra
});

const ACCOUNT_META = {
  'acc-member-cash': { category: 'asset', statementGroup: 'cash' },
  'acc-member-investment': { category: 'asset', statementGroup: 'investment' },
  'acc-member-contributed': { category: 'equity', statementGroup: 'contribution' },
  'acc-member-revenue': { category: 'revenue', statementGroup: 'revenue' },
  'acc-member-expenses': { category: 'expense', statementGroup: 'operating' },
  'acc-venture-cash': { category: 'asset', statementGroup: 'cash' },
  'acc-venture-capital': { category: 'equity', statementGroup: 'contribution' },
  'acc-member-loan': { category: 'liability', statementGroup: 'loan' }
};

function enrich(lines) {
  return lines.map((entry) => ({
    ...entry,
    ...ACCOUNT_META[entry.accountId]
  }));
}

const fixtureLines = () =>
  enrich([
    // Owner contribution: cash in, contributed capital (financing, not revenue)
    line('e1', 'acc-member-cash', 500, 0, '2026-12-19T00:00:00.000Z'),
    line('e1', 'acc-member-contributed', 0, 500, '2026-12-19T00:00:00.000Z'),
    // Venture sale revenue: cash in, revenue
    line('e2', 'acc-member-cash', 200, 0, '2026-12-20T00:00:00.000Z'),
    line('e2', 'acc-member-revenue', 0, 200, '2026-12-20T00:00:00.000Z'),
    // Operating expense paid in cash
    line('e3', 'acc-member-expenses', 80, 0, '2026-12-21T00:00:00.000Z'),
    line('e3', 'acc-member-cash', 0, 80, '2026-12-21T00:00:00.000Z'),
    // Investment in a venture: investment asset bought with cash, never revenue
    line('e4', 'acc-member-investment', 150, 0, '2026-12-22T00:00:00.000Z'),
    line('e4', 'acc-member-cash', 0, 150, '2026-12-22T00:00:00.000Z'),
    // Loan received: cash in, liability (financing, not income)
    line('e5', 'acc-member-cash', 300, 0, '2026-12-23T00:00:00.000Z'),
    line('e5', 'acc-member-loan', 0, 300, '2026-12-23T00:00:00.000Z')
  ]);

test('income statement distinguishes revenue expenses and net income', () => {
  const statements = buildStatements({
    journalLines: fixtureLines(),
    ownerAccountIds: OWNER,
    period: null
  });
  assert.equal(statements.incomeStatement.revenue, 200);
  assert.equal(statements.incomeStatement.operatingExpenses, 80);
  assert.equal(statements.incomeStatement.cogs, 0);
  assert.equal(statements.incomeStatement.taxes, 0);
  assert.equal(statements.incomeStatement.netIncome, 120);
});

test('cash flow uses actual receipts and payments', () => {
  const statements = buildStatements({
    journalLines: fixtureLines(),
    ownerAccountIds: OWNER,
    period: null
  });
  // Cash receipts: 500 contribution + 200 revenue + 300 loan = 1000
  // Cash payments: 80 expense + 150 investment = 230
  assert.equal(statements.cashFlow.receipts, 1000);
  assert.equal(statements.cashFlow.payments, 230);
  assert.equal(statements.cashFlow.netChange, 770);
  assert.equal(statements.cashFlow.operating, 120, 'revenue minus operating expense');
  assert.equal(statements.cashFlow.investing, -150, 'venture investment outflow');
  assert.equal(statements.cashFlow.financing, 800, 'contribution 500 + loan 300');
  assert.equal(
    statements.cashFlow.operating + statements.cashFlow.investing + statements.cashFlow.financing,
    statements.cashFlow.netChange
  );
});

test('balance sheet reconciles assets liabilities and equity', () => {
  const statements = buildStatements({
    journalLines: fixtureLines(),
    ownerAccountIds: OWNER,
    period: null
  });
  const { balanceSheet } = statements;
  assert.equal(balanceSheet.assets, 920, 'cash 770 + investment 150');
  assert.equal(balanceSheet.liabilities, 300);
  assert.equal(balanceSheet.equity, 500, 'contributed capital');
  assert.equal(balanceSheet.retainedEarnings, 120, 'cumulative net income');
  assert.equal(balanceSheet.totalLiabilitiesAndEquity, 920);
  assert.equal(balanceSheet.assets, balanceSheet.totalLiabilitiesAndEquity);
  assert.equal(balanceSheet.reconciles, true);
});

test('investment is not revenue and debt is not income', () => {
  const statements = buildStatements({
    journalLines: fixtureLines(),
    ownerAccountIds: OWNER,
    period: null
  });
  assert.equal(statements.incomeStatement.revenue, 200, 'investment and loan proceeds are not revenue');
  assert.equal(statements.incomeStatement.netIncome, 120);
  assert.equal(statements.cashFlow.financing, 800, 'loan proceeds are financing cash flow');
  assert.equal(statements.cashFlow.investing, -150, 'venture investment is investing cash flow');
});

test('statement period filters posted journal lines', () => {
  const statements = buildStatements({
    journalLines: fixtureLines(),
    ownerAccountIds: OWNER,
    period: { from: '2026-12-20T00:00:00.000Z', to: '2026-12-21T23:59:59.000Z' }
  });
  // Only e2 (revenue 200) and e3 (expense 80) fall in the period.
  assert.equal(statements.incomeStatement.revenue, 200);
  assert.equal(statements.incomeStatement.operatingExpenses, 80);
  assert.equal(statements.incomeStatement.netIncome, 120);
  assert.equal(statements.cashFlow.receipts, 200);
  assert.equal(statements.cashFlow.payments, 80);
  // Balance sheet is a point-in-time statement: it uses all lines up to
  // the period end, not only lines inside the period.
  assert.equal(statements.balanceSheet.assets, 620, 'cash 500 + 200 - 80 at period end');
});

test('owner distributions with capital return and earnings are financing', () => {
  const lines = [
    { entryId: 'distribution', accountId: 'acc-member-cash', debit: 100, credit: 0, occurredAt: '2026-12-20T00:00:00.000Z', category: 'asset', statementGroup: 'cash', description: 'Distribution to owner' },
    { entryId: 'distribution', accountId: 'acc-venture-cash', debit: 0, credit: 100, occurredAt: '2026-12-20T00:00:00.000Z', category: 'asset', statementGroup: 'cash', description: 'Distribution paid to owners' },
    { entryId: 'distribution', accountId: 'acc-member-investment', debit: 0, credit: 60, occurredAt: '2026-12-20T00:00:00.000Z', category: 'asset', statementGroup: 'investment', description: 'Return of investment to owner' },
    { entryId: 'distribution', accountId: 'acc-member-revenue', debit: 0, credit: 40, occurredAt: '2026-12-20T00:00:00.000Z', category: 'revenue', statementGroup: 'investment-income', description: 'Investment distribution income to owner' },
    { entryId: 'distribution', accountId: 'acc-venture-capital', debit: 60, credit: 0, occurredAt: '2026-12-20T00:00:00.000Z', category: 'equity', statementGroup: 'contribution', description: 'Distribution reduces contributed capital' }
  ];
  const statements = buildStatements({
    journalLines: lines,
    ownerAccountIds: ['acc-member-cash', 'acc-member-investment', 'acc-member-revenue']
  });
  assert.equal(statements.cashFlow.financing, 100);
  assert.equal(statements.cashFlow.operating, 0);
  assert.equal(statements.cashFlow.investing, 0);
  assert.equal(statements.cashFlow.netChange, 100);
  assert.equal(statements.incomeStatement.investmentIncome, 40);
});

test('every displayed total traces to the fixture journal lines', () => {
  const lines = fixtureLines();
  const statements = buildStatements({ journalLines: lines, ownerAccountIds: OWNER, period: null });
  const ownerDebits = lines
    .filter((entry) => OWNER.includes(entry.accountId))
    .reduce((sum, entry) => sum + entry.debit, 0);
  const ownerCredits = lines
    .filter((entry) => OWNER.includes(entry.accountId))
    .reduce((sum, entry) => sum + entry.credit, 0);
  // Net owner book balance: assets - liabilities - equity - retained = 0
  const { balanceSheet } = statements;
  assert.equal(
    balanceSheet.assets - balanceSheet.liabilities - balanceSheet.equity - balanceSheet.retainedEarnings,
    0
  );
  assert.ok(ownerDebits > 0 && ownerCredits > 0);
  assert.equal(statements.transactionVolume, 1230, 'sum of all posted line amounts in period');
});
