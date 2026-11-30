import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const url = text => `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`;
const utils = url(await readFile(new URL('./calculatorUtils.js', import.meta.url), 'utf8'));
const history = url((await readFile(new URL('./calculationHistory.js', import.meta.url), 'utf8')).replace("'./calculatorUtils'", JSON.stringify(utils)));
const { applyCalculationChange, getCalculationListResults } = await import(history);
const { debtNames, debtRows, groupDebtRows, monthDistance, selectedDebtRows } = await import(url((await readFile(new URL('./debtList.js', import.meta.url), 'utf8')).replace("'./calculationHistory'", JSON.stringify(history))));

test('merged names combine debt and invoice totals while retaining every dated entry', () => {
  const entries = [
    { id: 'a', title: 'Shop', cred: '25', fact: '10', createdAt: '2025-01-01' },
    { id: 'b', title: 'Alias', cred: '50', fact: '20', createdAt: '2026-10-01' },
    { id: 'c', title: 'Shop', cred: '0', paidOffAmount: '30', paidOffAt: '2026-09-01', createdAt: '2026-09-01' },
  ];
  const renamed = applyCalculationChange(entries, { type: 'renameName', fromNames: ['Alias'], toName: 'Shop', mergeConfirmed: true });
  const groups = groupDebtRows(debtRows(renamed));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].total, 75);
  assert.equal(groups[0].rows.length, 3);
  const invoices = groupDebtRows(debtRows(renamed, '', '', null, 'fact'), 'fact');
  assert.equal(invoices[0].total, 30);
  assert.equal(renamed.find(row => row.id === 'c').paidOffAmount, '30');
});
test('name groups sum filtered amounts and preserve separate dated records', () => {
  const entries = [
    { id: 'one', title: ' Alice ', cred: '1,000.10', fact: '20', savedAt: '2026-01-01' },
    { id: 'two', title: 'alice', cred: '0.20', fact: '30', savedAt: '2026-02-01' },
    { id: 'paid', title: 'Alice', cred: '0', paidOffAt: '2026-02-02', paidOffAmount: '50', savedAt: '2026-02-02' },
    { id: 'other', title: 'Bob', cred: '7', savedAt: '2026-02-03' },
    { id: 'deleted', title: 'Alice', cred: '500', deletedAt: '2026-03-01' },
  ];
  const groups = groupDebtRows(debtRows(entries));
  assert.equal(groups.length, 2);
  const alice = groups.find(group => group.key === 'alice');
  assert.equal(alice.total, 1000.3);
  assert.deepEqual(alice.rows.map(row => row.id), ['paid', 'two', 'one']);
  assert.equal(groupDebtRows(debtRows(entries, '2026-02', '2026-02', 'Alice'))[0].total, 0.2);
  assert.equal(groupDebtRows(debtRows(entries, '', '', 'Alice', 'fact'), 'fact')[0].total, 50);
  assert.deepEqual(groupDebtRows(debtRows(entries, '', '', 'Alice', 'cred', true))[0].rows.map(row => row.id), ['two', 'one']);
});

test('unnamed records remain separate cards', () => {
  assert.equal(groupDebtRows([{ id: 'a', cred: '1' }, { id: 'b', cred: '2' }]).length, 2);
});
test('name cards sort newest date first and show each group’s latest record first', () => {
  const cards = groupDebtRows([
    { id: 'old-shop', title: 'Shop', cred: '10', savedAt: '2026-09-01T10:00:00Z' },
    { id: 'new-client', title: 'Client', cred: '20', savedAt: '2026-11-02T10:00:00Z' },
    { id: 'new-shop', title: 'Shop', cred: '30', savedAt: '2026-11-01T10:00:00Z' },
  ]);
  assert.deepEqual(cards.map(group => group.title), ['Client', 'Shop']);
  assert.equal(cards[1].latestAt, '2026-11-01T10:00:00Z');
  assert.deepEqual(cards[1].rows.map(row => row.id), ['new-shop', 'old-shop']);
});
test('selected detail rows retain the newest-first order of their name card', () => {
  const entries = [
    { id: 'older', title: 'Market', cred: '10', savedAt: '2026-10-31T10:00:00Z' },
    { id: 'newer', title: 'Market', cred: '20', savedAt: '2026-11-03T10:00:00Z' },
  ];
  const group = groupDebtRows(debtRows(entries))[0];
  assert.deepEqual(selectedDebtRows(entries, group.rows.map(row => row.id)).map(row => row.id), ['newer', 'older']);
});
const rows = [
  { id: 'a', type: 'Cred', value: '20', createdAt: '2025-12-31T12:00:00', title: 'A' },
  { id: 'b', cred: '0', createdAt: '2026-01-01T12:00:00' },
  { id: 'c', cred: '30', createdAt: '2026-01-31T12:00:00' },
  { id: 'd', cred: '40', createdAt: '2026-02-01T12:00:00', deletedAt: '2026-03-01' },
  { id: 'e', fact: '50', createdAt: '2026-02-01T12:00:00' },
];
test('invoice list and payoff keep debt amounts and payoff records separate', () => {
  const entries = [{ id: 'invoice', title: 'Client', fact: '80', cred: '20', createdAt: '2026-01-01' }, ...rows];
  assert.deepEqual(debtNames(entries, '', 'fact'), ['Client']);
  assert.deepEqual(debtRows(entries, '2026-01', '2026-01', null, 'fact').map(row => row.id), ['invoice']);
  const at = '2026-03-01T12:00:00Z';
  const paid = applyCalculationChange(entries, { type: 'edit', id: 'invoice', amountField: 'fact', payOff: true, changes: {} }, at);
  assert.equal(paid[0].fact, '0');
  assert.equal(paid[0].cred, '20');
  assert.equal(paid[0].invoicePaidOffAmount, '80');
  assert.equal(paid[0].paidOffAt, undefined);
  const restored = applyCalculationChange(paid, { type: 'edit', id: 'invoice', amountField: 'fact', undoPayOff: true, paidOffAt: at, changes: {} });
  assert.equal(restored[0].fact, '80');
  assert.equal(restored[0].cred, '20');
  assert.equal(restored[0].invoicePaidOffAt, '');
});
test('name selection includes unpaid and paid debts across months but excludes partial matches', () => {
  const entries = [
    { id: 'a', title: 'Anna', cred: '20', createdAt: '2026-01-01T12:00:00' },
    { id: 'b', title: ' Anna ', cred: '0', paidOffAt: '2026-03-01', paidOffAmount: '30', createdAt: '2026-02-01T12:00:00' },
    { id: 'c', title: 'Annabelle', cred: '50', createdAt: '2026-02-01T12:00:00' },
    { id: 'd', title: 'Anna', cred: '40', deletedAt: '2026-03-01' },
    { id: 'e', title: 'Invoice only', fact: '60' },
  ];
  assert.deepEqual(debtNames(entries, ' ANN '), ['Anna', 'Annabelle']);
  assert.deepEqual(debtNames(entries, 'missing'), []);
  const selected = debtRows(entries, '', '', 'anna');
  assert.deepEqual(selected.map(row => row.id), ['b', 'a']);
  assert.equal(selected.reduce((sum, row) => sum + Number(row.cred), 0), 20);
  assert.deepEqual(debtRows(entries, '2026-02', '2026-02', 'Anna').map(row => row.id), ['b']);
  assert.equal(debtRows(entries).length, 3);
});
test('month filter includes whole boundary months, zero debts, and legacy debts', () => {
  assert.deepEqual(debtRows(rows, '2026-01', '2026-01').map(row => row.id), ['c', 'b']);
  assert.equal(debtRows(rows).length, 3);
  assert.equal(debtRows(rows, '', '2025-12').length, 1);
  assert.equal(debtRows(rows, '2026-02').length, 0);
});
test('unpaid filter combines with name and date filters and follows payoff and undo', () => {
  const entries = [
    { id: 'open', title: 'Anna', cred: '1,200', createdAt: '2026-01-10' },
    { id: 'paid', title: 'Anna', cred: '0', paidOffAt: '2026-01-11', createdAt: '2026-01-10' },
    { id: 'zero', title: 'Anna', cred: '0', createdAt: '2026-01-10' },
    { id: 'credit', title: 'Anna', cred: '-10', createdAt: '2026-01-10' },
    { id: 'other', title: 'Bob', cred: '20', createdAt: '2026-01-10' },
    { id: 'later', title: 'Anna', cred: '30', createdAt: '2026-02-10' },
  ];
  const filtered = data => debtRows(data, '2026-01', '2026-01', 'Anna', 'cred', true);
  assert.deepEqual(filtered(entries).map(row => row.id), ['open']);
  assert.equal(debtRows(entries, '2026-01', '2026-01', 'Anna').length, 4);
  const at = '2026-03-01T12:00:00Z';
  const paid = applyCalculationChange(entries, { type: 'edit', id: 'open', payOff: true, changes: {} }, at);
  assert.deepEqual(filtered(paid).map(row => [row.id, row.cred, row.paidOffAt]), [['open', '1200', '']]);
  const restored = applyCalculationChange(paid, { type: 'edit', id: 'open', undoPayOff: true, paidOffAt: at, changes: {} });
  assert.deepEqual(filtered(restored).map(row => row.id), ['open']);
});

test('a November payoff is not shown as paid in an October date-range snapshot', () => {
  const entry = {
    id: 'october-debt', title: 'Customer', cred: '0',
    savedAt: '2026-10-31T15:41:00+04:00',
    paidOffAt: '2026-11-03T10:44:39+04:00', paidOffAmount: '24750',
  };
  const historical = debtRows([entry], '2026-10-01', '2026-10-31');
  assert.equal(historical.length, 1);
  assert.equal(historical[0].cred, '24750');
  assert.equal(historical[0].paidOffAt, '');
  assert.equal(historical[0].paidOffAmount, '');
});
test('distance counts calendar months across years rather than days', () => {
  assert.equal(monthDistance('2025-12-31T12:00:00', new Date(2026, 0, 1)), 1);
  assert.equal(monthDistance('2026-01-01T12:00:00', new Date(2026, 0, 31)), 0);
  assert.equal(monthDistance('invalid'), null);
});
test('debt edits survive serialization and update shared results and totals', () => {
  const updated = JSON.parse(JSON.stringify(applyCalculationChange(rows, { type: 'edit', id: 'a', changes: { cred: '75', title: 'Updated', comment: 'Note' } })));
  assert.equal(debtRows(updated).reduce((sum, row) => sum + Number(row.cred), 0), 105);
  const row = updated.find(row => row.id === 'a');
  assert.deepEqual(getCalculationListResults(row), [{ label: 'Cred', value: '75' }]);
  assert.equal(row.history.length, 1);
  assert.equal(row.title, 'Updated');
});

test('payoff saves amount and exact timestamp, zeroes results, and supports undo', () => {
  const at = '2026-09-23T12:34:56.789Z';
  const paid = JSON.parse(JSON.stringify(applyCalculationChange(rows, { type: 'edit', id: 'a', payOff: true, changes: { comment: 'Paid today' } }, at)));
  const row = paid.find(item => item.id === 'a');
  assert.equal(row.cred, '0');
  assert.equal(row.paidOffAt, at);
  assert.equal(row.paidOffAmount, '20');
  assert.equal(row.createdAt, rows[0].createdAt);
  assert.deepEqual(getCalculationListResults(row), [{ label: 'Cred', value: '0' }]);
  assert.equal(debtRows(paid).length, 3);
  const edited = applyCalculationChange(paid, { type: 'edit', id: 'a', changes: { title: 'Renamed' } });
  assert.equal(edited.find(item => item.id === 'a').paidOffAt, at);
  const undone = applyCalculationChange(paid, { type: 'undo', id: 'a', eventId: row.history.at(-1).id });
  assert.equal(undone.find(item => item.id === 'a').cred, '20');
  assert.equal(undone.find(item => item.id === 'a').paidOffAt, '');
  assert.throws(() => applyCalculationChange(paid, { type: 'edit', id: 'a', payOff: true, changes: {} }));
  const reopened = applyCalculationChange(paid, { type: 'edit', id: 'a', changes: { cred: '10' } });
  assert.equal(reopened.find(item => item.id === 'a').paidOffAt, '');
  assert.equal(reopened.find(item => item.id === 'a').history[0].after.paidOffAt, at);
});

test('direct payoff undo retains later edits and rejects stale requests', () => {
  const paidAt = '2026-09-23T12:34:56.789Z';
  let changed = applyCalculationChange(rows, { type: 'edit', id: 'a', payOff: true, changes: {} }, paidAt);
  changed = applyCalculationChange(changed, { type: 'edit', id: 'a', changes: { title: 'Updated name', comment: 'Keep this' } });
  const request = { type: 'edit', id: 'a', undoPayOff: true, paidOffAt: paidAt, changes: {} };
  assert.throws(() => applyCalculationChange(changed, { ...request, paidOffAt: 'stale' }));
  const restored = applyCalculationChange(changed, request);
  const row = restored.find(item => item.id === 'a');
  assert.equal(row.cred, '20');
  assert.equal(row.title, 'Updated name');
  assert.equal(row.comment, 'Keep this');
  assert.equal(row.paidOffAt, '');
  assert.equal(debtRows(restored).length, 3);
  assert.throws(() => applyCalculationChange(restored, request));
});

test('day ranges include full boundary days for debts and invoices across years', () => {
  const entries = [
    { id: 'before', title: 'Client', cred: '1', fact: '2', savedAt: '2025-12-30T23:59:59' },
    { id: 'start', title: 'Client', cred: '3', fact: '4', savedAt: '2025-12-31T00:00:00' },
    { id: 'end', title: 'Client', cred: '5', fact: '6', createdAt: '2026-01-01T23:59:59' },
    { id: 'after', title: 'Client', cred: '7', fact: '8', savedAt: '2026-01-02T00:00:00' },
    { id: 'invalid', title: 'Client', cred: '9', fact: '10', savedAt: 'invalid' },
  ];
  for (const field of ['cred', 'fact']) {
    const ids = (from, to) => debtRows(entries, from, to, 'Client', field).map(row => row.id).sort();
    assert.deepEqual(ids('2025-12-31', '2026-01-01'), ['end', 'start']);
    assert.deepEqual(ids('2026-01-01', '2026-01-01'), ['end']);
    assert.equal(ids('', '').length, 5);
    assert.deepEqual(ids('2026-01-03', '2026-01-04'), []);
  }
});
