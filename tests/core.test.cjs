const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function loadApp() {
  const match = html.match(/<script id="app-script">([\s\S]*?)<\/script>/);
  assert.ok(match, 'Le script de l’application doit être présent');
  const module = { exports: {} };
  new Function('module', 'exports', match[1])(module, module.exports);
  return module.exports;
}

function loadSheetJS() {
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, 'SheetJS doit être intégré');
  const module = { exports: {} };
  new Function('module', 'exports', match[1])(module, module.exports);
  return module.exports;
}

const api = loadApp();

function makeAccount(id, type = 'bank', initialBalance = 1000) {
  return {
    id,
    name: id,
    type,
    initialBalance,
    initialDate: '2025-01-01',
    linkedAccountId: null,
    debitDate: null
  };
}

function makeOperation(values) {
  return {
    id: api.uid(),
    date: '2025-06-01',
    dueDate: null,
    label: 'Opération',
    amount: 100,
    fromAccountId: null,
    toAccountId: null,
    category: '',
    status: 'reelle',
    source: 'manuelle',
    professional: false,
    reimbursement: null,
    recurrenceId: null,
    cardAccountId: null,
    sourceKey: null,
    externalId: null,
    importBatchId: null,
    reconciled: true,
    ...values
  };
}

test('les calculs de dates gèrent les fins de mois et les années bissextiles', () => {
  assert.equal(api.addDays('2025-01-31', 1), '2025-02-01');
  assert.equal(api.addMonths('2025-01-31', 1), '2025-02-28');
  assert.equal(api.addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(api.addMonths('2025-06-10', 1), '2025-07-10');
  assert.equal(api.diffDays('2025-06-07', '2025-06-10'), 3);
  assert.equal(api.formatDate('2025-06-05'), '05/06/2025');
  assert.equal(api.parseQIFDate('05/06/2025'), '2025-06-05');
});

test('les suggestions de libellés sont en majuscules et filtrées par initiale', () => {
  const items = [{ label: 'loyer' }, { label: 'Dépense carte' }, { label: 'Salaire' }, { label: 'dépenses' }];
  assert.deepEqual(api.labelSuggestions(items, 'd'), ['DÉPENSE CARTE', 'DÉPENSES']);
  assert.deepEqual(api.labelSuggestions(items, ''), []);
  assert.equal(api.automaticTransferLabel({ accounts: [{ id: 'a', name: 'CRCA' }, { id: 'b', name: 'BPVF' }] }, 'a', 'b'), 'VIREMENT DU CRCA VERS BPVF');
  assert.equal(api.automaticTransferLabel({ accounts: [{ id: 'a', name: 'Courant' }, { id: 'b', name: 'Épargne' }] }, 'a', 'b'), 'VIREMENT DU COURANT VERS ÉPARGNE');
  assert.equal(api.automaticTransferLabel({ accounts: [] }, 'a', 'b'), 'VIREMENT DE COMPTE VERS COMPTE');
  assert.equal(api.operationSign({ fromAccountId: 'a', toAccountId: 'b' }, 'a'), '−');
  assert.equal(api.operationSign({ fromAccountId: 'a', toAccountId: 'b' }, 'b'), '+');
});

test('les échéances sont anticipées, générées une seule fois et exclues du réel', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.recurrences.push({
    id: 'rent',
    label: 'Loyer',
    kind: 'prelevement',
    amount: 700,
    frequency: 'mensuelle',
    nextDate: '2025-06-10',
    anticipationDays: 3,
    fromAccountId: 'bank',
    toAccountId: null,
    active: true
  });
  assert.equal(api.generateRecurringOperations(state, '2025-08-31'), 3);
  assert.equal(state.operations.length, 3);
  assert.equal(state.operations[0].date, '2025-06-07');
  assert.equal(state.operations[0].dueDate, '2025-06-10');
  assert.equal(state.recurrences[0].nextDate, '2025-09-10');
  assert.equal(api.balanceAt(state, 'bank', '2025-06-07', 'reelle'), 1000);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-07', 'projectee'), 300);
  assert.equal(api.generateRecurringOperations(state, '2025-08-31'), 0);
  assert.equal(state.operations.length, 3);
});

test('la génération automatique respecte la fenêtre d’anticipation de chaque règle', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.recurrences.push({
    id: 'rent-window',
    label: 'Loyer',
    kind: 'prelevement',
    amount: 700,
    frequency: 'mensuelle',
    nextDate: '2025-06-10',
    anticipationDays: 3,
    fromAccountId: 'bank',
    toAccountId: null,
    active: true
  });
  assert.equal(api.generateRecurringOperations(state, '2025-12-31', '2025-06-01'), 0);
  assert.equal(state.operations.length, 0);
  assert.equal(api.generateRecurringOperations(state, '2025-12-31', '2025-06-07'), 1);
  assert.equal(state.operations[0].date, '2025-06-07');
  assert.equal(state.operations[0].dueDate, '2025-06-10');
});

test('tous les types d’échéances utilisent 3 jours par défaut si l’anticipation est vide', () => {
  for (const anticipationDays of [null, '']) {
    for (const [kind, fromAccountId, toAccountId] of [['prelevement', 'bank', null], ['revenu', null, 'bank'], ['placement', 'bank', 'placement'], ['virement', 'bank', 'placement']]) {
      const state = api.createEmptyState();
      state.accounts.push(makeAccount('bank'));
      state.accounts.push(makeAccount('placement', 'placement', 0));
      state.recurrences.push({ id: kind, label: kind, kind, amount: 100, frequency: 'mensuelle', nextDate: '2025-06-10', anticipationDays, fromAccountId, toAccountId, active: true });
      assert.equal(api.generateRecurringOperations(state, '2025-06-10'), 1, `${kind} ${anticipationDays}`);
      assert.equal(state.operations[0].date, '2025-06-07', kind);
      assert.equal(state.operations[0].dueDate, '2025-06-10', kind);
    }
  }
});

test('les revenus prévus créditent le compte choisi', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.recurrences.push({
    id: 'salary',
    label: 'Salaire',
    kind: 'revenu',
    amount: 2000,
    frequency: 'mensuelle',
    nextDate: '2025-06-30',
    anticipationDays: 3,
    fromAccountId: null,
    toAccountId: 'bank',
    active: true
  });
  assert.equal(api.generateRecurringOperations(state, '2025-06-30'), 1);
  assert.equal(state.operations[0].fromAccountId, null);
  assert.equal(state.operations[0].toAccountId, 'bank');
  assert.equal(api.balanceAt(state, 'bank', '2025-06-27', 'projectee'), 3000);
});

test('les remboursements professionnels sont comptés à leur propre date', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({
    date: '2025-02-01',
    label: 'Frais professionnels',
    amount: 100,
    fromAccountId: 'bank',
    professional: true,
    reimbursement: { amount: 60, date: '2025-02-10' }
  }));
  state.operations.push(makeOperation({
    id: 'forecast-income',
    date: '2025-03-01',
    label: 'Revenu prévu',
    amount: 500,
    toAccountId: 'bank',
    status: 'prevue',
    source: 'echeancier',
    reconciled: false
  }));
  assert.equal(api.balanceAt(state, 'bank', '2025-02-05', 'reelle'), 900);
  assert.equal(api.balanceAt(state, 'bank', '2025-02-10', 'reelle'), 960);
  assert.equal(api.balanceAt(state, 'bank', '2025-03-01', 'reelle'), 960);
  assert.equal(api.balanceAt(state, 'bank', '2025-03-01', 'projectee'), 1460);
});

test('un débit carte relie le compte bancaire au compte carte pour le montant dépensé', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push({
    ...makeAccount('card', 'card', 0),
    linkedAccountId: 'bank',
    debitDate: '2025-06-15'
  });
  state.operations.push(makeOperation({ date: '2025-06-01', amount: 120, fromAccountId: 'card' }));
  state.operations.push(makeOperation({ date: '2025-06-10', amount: 30, fromAccountId: 'card' }));
  const result = api.generateCardDebit(state, 'card');
  assert.equal(result.ok, true);
  assert.equal(result.amount, 150);
  assert.equal(state.accounts.find(account => account.id === 'card').debitDate, '2025-07-15');
  const debit = state.operations.find(operation => operation.source === 'carte');
  assert.equal(debit.fromAccountId, 'bank');
  assert.equal(debit.toAccountId, 'card');
  assert.equal(debit.status, 'prevue');
  assert.equal(api.balanceAt(state, 'card', '2025-06-20', 'reelle'), -150);
  assert.equal(api.balanceAt(state, 'card', '2025-06-20', 'projectee'), 0);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-20', 'projectee'), 850);
});

test('le transfert du solde CB crée une ligne de dépense réelle datée', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push({
    ...makeAccount('card', 'card', 0),
    linkedAccountId: 'bank',
    debitDate: '2025-07-15'
  });
  state.operations.push(makeOperation({ date: '2025-06-01', amount: 120, fromAccountId: 'card' }));
  state.operations.push(makeOperation({ date: '2025-06-10', amount: 30, fromAccountId: 'card' }));
  const result = api.transferCardBalance(state, 'card', '2025-06-20');
  assert.equal(result.ok, true);
  assert.equal(result.amount, 150);
  assert.equal(result.operation.label, 'solde de CB au 20/06/2025');
  assert.equal(result.operation.status, 'reelle');
  assert.equal(result.operation.fromAccountId, 'bank');
  assert.equal(result.operation.toAccountId, 'card');
  assert.equal(api.balanceAt(state, 'card', '2025-06-20', 'reelle'), 0);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-20', 'reelle'), 850);
  assert.equal(api.transferCardBalance(state, 'card', '2025-06-21').ok, false);
});

test('le transfert du solde CB réutilise une prévision de débit existante', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push({
    ...makeAccount('card', 'card', 0),
    linkedAccountId: 'bank',
    debitDate: '2025-07-15'
  });
  state.operations.push(makeOperation({ date: '2025-06-01', amount: 150, fromAccountId: 'card' }));
  state.operations.push(makeOperation({
    id: 'debit-forecast',
    date: '2025-06-10',
    dueDate: '2025-06-15',
    amount: 150,
    fromAccountId: 'bank',
    toAccountId: 'card',
    status: 'prevue',
    source: 'carte',
    cardAccountId: 'card',
    sourceKey: 'card:card:2025-06-15',
    reconciled: false
  }));
  const result = api.transferCardBalance(state, 'card', '2025-06-20');
  assert.equal(result.ok, true);
  assert.equal(result.operation.id, 'debit-forecast');
  assert.equal(result.operation.status, 'reelle');
  assert.equal(result.operation.label, 'solde de CB au 20/06/2025');
  assert.equal(state.operations.filter(operation => operation.cardAccountId === 'card' && operation.source === 'carte').length, 1);
  assert.equal(api.balanceAt(state, 'card', '2025-06-20', 'reelle'), 0);
});

test('l’import de relevés lit les montants signés et les colonnes débit/crédit', () => {
  const signed = api.rowsToOperations([
    ['Date', 'Libellé', 'Montant'],
    ['05/06/2025', 'Loyer', '-700,50'],
    ['06/06/2025', 'Salaire', '1 200,00']
  ], 'bank', 'batch');
  assert.equal(signed.length, 2);
  assert.equal(signed[0].date, '2025-06-05');
  assert.equal(signed[0].fromAccountId, 'bank');
  assert.equal(signed[0].amount, 700.5);
  assert.equal(signed[1].toAccountId, 'bank');
  assert.equal(signed[1].amount, 1200);
  const separated = api.rowsToOperations([
    ['Date', 'Libellé', 'Débit', 'Crédit'],
    ['08/06/2025', 'Achats', '25,00', ''],
    ['09/06/2025', 'Virement', '', '100,00']
  ], 'bank', 'batch');
  assert.equal(separated[0].fromAccountId, 'bank');
  assert.equal(separated[1].toAccountId, 'bank');
  assert.equal(api.parseAmountValue('(1 234,56 €)'), -1234.56);
  assert.equal(api.parseDateValue('05/06/2025'), '2025-06-05');
});

test('le calendrier affiche les operations et les echeances sans doublon', () => {
  const days = api.calendarDays('2025-06-01');
  assert.equal(days.length, 42);
  assert.equal(days[0], '2025-05-26');
  assert.equal(days[days.length - 1], '2025-07-06');
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({
    id: 'forecast',
    date: '2025-06-07',
    dueDate: '2025-06-10',
    label: 'Loyer',
    amount: 700,
    fromAccountId: 'bank',
    status: 'prevue',
    source: 'echeancier',
    recurrenceId: 'rent',
    reconciled: false
  }));
  state.recurrences.push({
    id: 'rent',
    label: 'Loyer',
    kind: 'prelevement',
    amount: 700,
    frequency: 'mensuelle',
    nextDate: '2025-07-10',
    anticipationDays: 3,
    fromAccountId: 'bank',
    toAccountId: null,
    active: true
  });
  const june = api.calendarEntries(state, 'bank', '2025-06-01');
  assert.ok(june.some(entry => entry.date === '2025-06-07' && entry.type === 'operation' && entry.recurrenceId === 'rent'));
  assert.ok(june.some(entry => entry.date === '2025-06-10' && entry.type === 'due' && entry.recurrenceId === 'rent'));
  const july = api.calendarEntries(state, 'bank', '2025-07-01');
  assert.ok(!july.some(entry => entry.type === 'recurrence'));
  state.recurrences[0].nextDate = '2025-06-10';
  const withoutDuplicate = api.calendarEntries(state, 'bank', '2025-06-01');
  assert.ok(!withoutDuplicate.some(entry => entry.type === 'recurrence' && entry.date === '2025-06-10'));
});

test('les soldes partent du dernier rapprochement ou du solde initial', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank', 'bank', 1000));
  state.accounts.push(makeAccount('other', 'bank', 500));
  state.operations.push(
    makeOperation({ id: 'before', date: '2025-06-01', amount: 100, fromAccountId: 'bank' }),
    makeOperation({ id: 'after', date: '2025-06-15', amount: 50, fromAccountId: 'bank' }),
    makeOperation({ id: 'forecast', date: '2025-06-16', amount: 25, fromAccountId: 'bank', status: 'prevue' })
  );
  assert.equal(api.balanceAt(state, 'bank', '2025-06-05', 'reelle'), 900);
  state.reconciliations.push(
    { id: 'recon-1', accountId: 'bank', date: '2025-06-10', initialBalance: 900, finalBalance: 850, checkedOperationIds: [], difference: 0 },
    { id: 'recon-other', accountId: 'other', date: '2025-06-10', initialBalance: 500, finalBalance: 450, checkedOperationIds: [], difference: 0 }
  );
  assert.equal(api.balanceAt(state, 'bank', '2025-06-05', 'reelle'), 900);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-10', 'reelle'), 850);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-20', 'reelle'), 800);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-20', 'projectee'), 775);
  assert.equal(api.balanceAt(state, 'other', '2025-06-20', 'reelle'), 450);
  state.reconciliations.push({ id: 'recon-2', accountId: 'bank', date: '2025-07-01', initialBalance: 800, finalBalance: 900, checkedOperationIds: [], difference: 0 });
  assert.equal(api.balanceAt(state, 'bank', '2025-06-20', 'reelle'), 800);
  assert.equal(api.balanceAt(state, 'bank', '2025-07-05', 'reelle'), 900);
});

test('les opérations antérieures à une date initiale future restent dans le solde', () => {
  const state = api.createEmptyState();
  const account = makeAccount('bank', 'bank', 666.62);
  account.initialDate = '2025-12-30';
  state.accounts.push(account);
  state.operations.push(
    makeOperation({ id: 'expense', date: '2025-12-05', amount: 252, fromAccountId: 'bank' }),
    makeOperation({ id: 'income', date: '2025-12-07', amount: 800, toAccountId: 'bank' })
  );
  assert.equal(api.accountInitialDate(state, account), '2025-12-04');
  assert.equal(api.balanceAt(state, 'bank', '2025-12-03', 'reelle'), 0);
  assert.equal(api.balanceAt(state, 'bank', '2025-12-04', 'reelle'), 666.62);
  assert.equal(api.balanceAt(state, 'bank', '2025-12-29', 'reelle'), 1214.62);
});

test('les statuts exceptionnel et remboursé sont modifiables depuis les opérations', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push(makeAccount('placement', 'placement', 0));
  state.accounts.push(makeAccount('other-bank'));
  const expense = makeOperation({ id: 'expense', fromAccountId: 'bank', status: 'reelle' });
  state.operations.push(expense);
  assert.equal(api.toggleOperationStatus(state, 'expense', 'exceptional'), true);
  assert.equal(expense.exceptional, true);
  assert.equal(api.toggleOperationStatus(state, 'expense', 'exceptional'), true);
  assert.equal(expense.exceptional, false);
  assert.equal(api.toggleOperationStatus(state, 'expense', 'reimbursed'), true);
  assert.equal(expense.professional, true);
  assert.deepEqual(expense.reimbursement, { amount: 100, date: '2025-06-01' });
  assert.equal(api.toggleOperationStatus(state, 'expense', 'reimbursed'), true);
  assert.equal(expense.reimbursement, null);
  const transfer = makeOperation({ id: 'transfer', fromAccountId: 'bank', toAccountId: 'other-bank', status: 'reelle' });
  state.operations.push(transfer);
  assert.equal(api.toggleOperationStatus(state, 'transfer', 'exceptional'), false);
  assert.equal(api.toggleOperationStatus(state, 'transfer', 'reimbursed'), false);
  const placement = makeOperation({ id: 'placement', fromAccountId: 'bank', toAccountId: 'placement', status: 'reelle' });
  state.operations.push(placement);
  assert.equal(api.toggleOperationStatus(state, 'placement', 'exceptional'), true);
  const forecast = makeOperation({ id: 'forecast', fromAccountId: 'bank', status: 'prevue' });
  state.operations.push(forecast);
  assert.equal(api.toggleOperationStatus(state, 'forecast', 'exceptional'), false);
});

test('le statut programmé est identifiable et modifiable pour les opérations manuelles', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  const operation = makeOperation({ id: 'manual', fromAccountId: 'bank', status: 'reelle' });
  state.operations.push(operation);
  assert.equal(api.isProgrammedOperation(operation), false);
  assert.equal(api.toggleOperationStatus(state, 'manual', 'programmed'), true);
  assert.equal(operation.programmed, true);
  assert.equal(operation.programmedAmount, 100);
  assert.equal(operation.programmedDate, '2025-06-01');
  assert.equal(api.isProgrammedOperation(operation), true);
  assert.equal(api.toggleOperationStatus(state, 'manual', 'programmed'), true);
  assert.equal(operation.programmed, false);
  assert.equal(operation.programmedAmount, null);
  const forecast = makeOperation({ id: 'forecast', fromAccountId: 'bank', status: 'prevue' });
  state.operations.push(forecast);
  assert.equal(api.isProgrammedOperation(forecast), true);
  assert.equal(api.toggleOperationStatus(state, 'forecast', 'programmed'), false);
  const integrated = makeOperation({ id: 'integrated', fromAccountId: 'bank', source: 'echeancier', recurrenceId: 'recurrence', programmedAmount: 100 });
  state.operations.push(integrated);
  assert.equal(api.isProgrammedOperation(integrated), true);
  assert.equal(api.toggleOperationStatus(state, 'integrated', 'programmed'), false);
});

test('une opération manuelle programmée participe au comparatif de trésorerie', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({
    id: 'programmed',
    fromAccountId: 'bank',
    date: '2025-06-01',
    amount: 100,
    programmed: true,
    programmedAmount: 80,
    programmedDate: '2025-05-30',
    programmedDueDate: '2025-05-30'
  }));
  const rows = api.treasuryComparison(state, '2025-01-01', '2025-12-31');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'rapprochee');
  assert.equal(rows[0].amountDifference, 20);
  assert.equal(rows[0].dateChanged, true);
});

test('le solde du compte est recalculé après chaque ligne d’opération', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank', 'bank', 1000));
  state.operations.push(
    makeOperation({ id: 'expense', date: '2025-06-01', amount: 100, fromAccountId: 'bank', status: 'reelle' }),
    makeOperation({ id: 'income', date: '2025-06-01', amount: 200, toAccountId: 'bank', status: 'reelle' }),
    makeOperation({ id: 'forecast', date: '2025-06-02', amount: 50, fromAccountId: 'bank', status: 'prevue' })
  );
  const realBalances = api.runningAccountBalances(state, 'bank', 'reelle');
  const projectedBalances = api.runningAccountBalances(state, 'bank', 'projectee');
  assert.equal(realBalances.get('expense'), 900);
  assert.equal(realBalances.get('income'), 1100);
  assert.equal(projectedBalances.get('forecast'), 1050);
  assert.equal(realBalances.has('forecast'), false);
});

test('une prévision peut être forcée dans le livre de compte à son échéance', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({
    id: 'forecast',
    date: '2025-06-07',
    dueDate: '2025-06-10',
    label: 'Loyer',
    amount: 700,
    programmedAmount: 700,
    programmedDate: '2025-06-07',
    programmedDueDate: '2025-06-10',
    fromAccountId: 'bank',
    status: 'prevue',
    source: 'echeancier',
    recurrenceId: 'rent',
    reconciled: false
  }));
  const entries = api.calendarEntries(state, 'bank', '2025-06-01');
  assert.ok(entries.length >= 2);
  assert.ok(entries.every(entry => entry.id === 'forecast'));
  assert.equal(api.balanceAt(state, 'bank', '2025-06-10', 'reelle'), 1000);
  assert.equal(api.integrateOperation(state, 'forecast'), true);
  const integrated = state.operations.find(operation => operation.id === 'forecast');
  assert.equal(integrated.status, 'reelle');
  assert.equal(integrated.date, '2025-06-10');
  assert.equal(integrated.dueDate, '2025-06-10');
  assert.equal(integrated.programmedDate, '2025-06-07');
  assert.equal(integrated.programmedDueDate, '2025-06-10');
  assert.equal(integrated.reconciled, true);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-09', 'reelle'), 1000);
  assert.equal(api.balanceAt(state, 'bank', '2025-06-10', 'reelle'), 300);
  const comparison = api.treasuryComparison(state, '2025-06-01', '2025-06-30').find(row => row.id === 'forecast');
  assert.equal(comparison.programmedDate, '2025-06-10');
  assert.equal(comparison.actualDate, '2025-06-10');
  assert.equal(comparison.dateChanged, false);
  assert.equal(api.integrateOperation(state, 'forecast'), false);
});

test('l’intégration utilise l’échéance programmée si dueDate est absent', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({
    id: 'forecast',
    date: '2025-06-07',
    dueDate: null,
    programmedDueDate: '2025-06-10',
    fromAccountId: 'bank',
    status: 'prevue',
    source: 'echeancier'
  }));
  assert.equal(api.integrateOperation(state, 'forecast'), true);
  const integrated = state.operations.find(operation => operation.id === 'forecast');
  assert.equal(integrated.date, '2025-06-10');
  assert.equal(integrated.dueDate, '2025-06-10');
  assert.equal(integrated.programmedDueDate, '2025-06-10');
});

test('une opération peut être transformée en échéance récurrente', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({ id: 'real-expense', date: '2025-06-01', label: 'Loyer', amount: 700, fromAccountId: 'bank' }));
  const recurrence = api.convertOperationToRecurrence(state, 'real-expense');
  assert.equal(recurrence.kind, 'prelevement');
  assert.equal(recurrence.nextDate, '2025-07-01');
  assert.equal(recurrence.fromAccountId, 'bank');
  assert.equal(state.operations.length, 1);
  state.operations.push(makeOperation({ id: 'forecast', date: '2025-06-07', dueDate: '2025-06-10', label: 'Assurance', amount: 100, fromAccountId: 'bank', status: 'prevue', source: 'manuelle', reconciled: false }));
  const forecastRecurrence = api.convertOperationToRecurrence(state, 'forecast');
  assert.equal(forecastRecurrence.nextDate, '2025-06-10');
  assert.equal(forecastRecurrence.anticipationDays, 3);
  assert.ok(!state.operations.some(operation => operation.id === 'forecast'));
});

test('la synthèse exclut les soldes initiaux des comptes', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank', 'bank', 1000));
  state.accounts.push(makeAccount('card', 'card', -200));
  state.accounts.push(makeAccount('placement', 'placement', 500));
  assert.equal(api.balanceAtForSynthesis(state, 'bank', '2025-06-30'), 0);
  assert.equal(api.balanceAtForSynthesis(state, 'card', '2025-06-30'), 0);
  assert.equal(api.balanceAtForSynthesis(state, 'placement', '2025-06-30'), 0);
  state.operations.push(makeOperation({ id: 'income', date: '2025-06-01', amount: 100, toAccountId: 'bank' }));
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.actualAccountBalances, 100);
  assert.equal(synthesis.actualCardBalances, 0);
  assert.equal(synthesis.actualPlacementBalances, 0);
  assert.equal(synthesis.realBalance, 100);
});

test('la synthèse calcule les soldes prévisionnel et réel par catégorie', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push(makeAccount('placement', 'placement', 0));
  state.recurrences.push(
    { id: 'income', label: 'Salaire', kind: 'revenu', amount: 2000, frequency: 'mensuelle', nextDate: '2025-06-30', anticipationDays: 3, fromAccountId: null, toAccountId: 'bank', active: true },
    { id: 'debit', label: 'Loyer', kind: 'prelevement', amount: 700, frequency: 'mensuelle', nextDate: '2025-06-10', anticipationDays: 3, fromAccountId: 'bank', toAccountId: null, active: true },
    { id: 'placement', label: 'Investissement', kind: 'placement', amount: 300, frequency: 'mensuelle', nextDate: '2025-06-15', anticipationDays: 3, fromAccountId: 'bank', toAccountId: 'placement', active: true }
  );
  state.operations.push(
    makeOperation({ id: 'p-income', date: '2025-06-27', dueDate: '2025-06-30', amount: 2000, toAccountId: 'bank', source: 'echeancier', status: 'prevue', recurrenceId: 'income', programmedAmount: 2000, programmedDueDate: '2025-06-30', reconciled: false }),
    makeOperation({ id: 'p-debit', date: '2025-06-07', dueDate: '2025-06-10', amount: 700, fromAccountId: 'bank', source: 'echeancier', status: 'prevue', recurrenceId: 'debit', programmedAmount: 700, programmedDueDate: '2025-06-10', reconciled: false }),
    makeOperation({ id: 'p-placement', date: '2025-06-12', dueDate: '2025-06-15', amount: 300, fromAccountId: 'bank', toAccountId: 'placement', source: 'echeancier', status: 'prevue', recurrenceId: 'placement', programmedAmount: 300, programmedDueDate: '2025-06-15', reconciled: false }),
    makeOperation({ id: 'a-income', date: '2025-06-30', amount: 1900, toAccountId: 'bank', source: 'reconciliee', recurrenceId: 'income', programmedAmount: 2000, programmedDueDate: '2025-06-30' }),
    makeOperation({ id: 'a-debit', date: '2025-06-12', amount: 720, fromAccountId: 'bank', source: 'reconciliee', recurrenceId: 'debit', programmedAmount: 700, programmedDueDate: '2025-06-10' }),
    makeOperation({ id: 'a-placement', date: '2025-06-15', amount: 300, fromAccountId: 'bank', toAccountId: 'placement', source: 'reconciliee', recurrenceId: 'placement', programmedAmount: 300, programmedDueDate: '2025-06-15' }),
    makeOperation({ id: 'exception', date: '2025-06-23', amount: 50, fromAccountId: 'bank', toAccountId: 'placement', exceptional: true })
  );
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 2000);
  assert.equal(synthesis.predictedDebits, 700);
  assert.equal(synthesis.predictedPlacements, 300);
  assert.equal(synthesis.projectedBalance, 1000);
  assert.equal(synthesis.actualIncome, 1900);
  assert.equal(synthesis.actualDebits, 720);
  assert.equal(synthesis.actualPlacements, 300);
  assert.equal(synthesis.exceptional, 50);
  assert.equal(synthesis.actualAccountBalances, 880);
  assert.equal(synthesis.actualCardBalances, 0);
  assert.equal(synthesis.actualPlacementBalances, 300);
  assert.equal(synthesis.realBalance, 1180);
});

test('la synthèse conserve les valeurs programmées des opérations déjà réelles', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push(makeAccount('placement', 'placement', 0));
  state.recurrences.push(
    { id: 'income', kind: 'revenu' },
    { id: 'debit', kind: 'prelevement' },
    { id: 'placement', kind: 'placement' }
  );
  state.operations.push(
    makeOperation({ id: 'actual-income', date: '2025-06-30', amount: 1900, toAccountId: 'bank', source: 'reconciliee', recurrenceId: 'income', programmedAmount: 2000, programmedDueDate: '2025-06-30' }),
    makeOperation({ id: 'actual-debit', date: '2025-06-12', amount: 720, fromAccountId: 'bank', source: 'reconciliee', recurrenceId: 'debit', programmedAmount: 700, programmedDueDate: '2025-06-10' }),
    makeOperation({ id: 'actual-placement', date: '2025-06-15', amount: 300, fromAccountId: 'bank', toAccountId: 'placement', source: 'reconciliee', recurrenceId: 'placement', programmedAmount: 300, programmedDueDate: '2025-06-15' })
  );
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 2000);
  assert.equal(synthesis.predictedDebits, 700);
  assert.equal(synthesis.predictedPlacements, 300);
  assert.equal(synthesis.projectedBalance, 1000);
  assert.equal(synthesis.actualIncome, 1900);
  assert.equal(synthesis.actualDebits, 720);
  assert.equal(synthesis.actualPlacements, 300);
  assert.equal(synthesis.actualAccountBalances, 880);
  assert.equal(synthesis.actualCardBalances, 0);
  assert.equal(synthesis.actualPlacementBalances, 300);
  assert.equal(synthesis.realBalance, 1180);
});

test('la synthèse utilise les soldes autorisés sans doubler les virements', () => {
  const state = api.createEmptyState();
  const bank = makeAccount('bank', 'bank', 1000);
  const other = makeAccount('other', 'bank', 500);
  other.includeInSynthesis = false;
  const card = makeAccount('card', 'card', 0);
  card.linkedAccountId = 'bank';
  const placement = makeAccount('placement', 'placement', 200);
  state.accounts.push(bank, other, card, placement);
  state.operations.push(
    makeOperation({ id: 'income', date: '2025-06-10', amount: 100, toAccountId: 'bank' }),
    makeOperation({ id: 'expense', date: '2025-06-11', amount: 40, fromAccountId: 'bank' }),
    makeOperation({ id: 'to-other', date: '2025-06-12', amount: 60, fromAccountId: 'bank', toAccountId: 'other' }),
    makeOperation({ id: 'card-debit', date: '2025-06-13', amount: 30, fromAccountId: 'bank', toAccountId: 'card' }),
    makeOperation({ id: 'card-expense', date: '2025-06-14', amount: 20, fromAccountId: 'card' }),
    makeOperation({ id: 'to-placement', date: '2025-06-15', amount: 50, fromAccountId: 'bank', toAccountId: 'placement' }),
    makeOperation({ id: 'exception', date: '2025-06-16', amount: 25, fromAccountId: 'bank', exceptional: true })
  );
  let synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.actualIncome, 100);
  assert.equal(synthesis.actualDebits, 70);
  assert.equal(synthesis.exceptional, 25);
  assert.equal(synthesis.actualAccountBalances, -20);
  assert.equal(synthesis.actualCardBalances, 10);
  assert.equal(synthesis.actualPlacementBalances, 50);
  assert.equal(synthesis.realBalance, 40);
  other.includeInSynthesis = true;
  synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.actualAccountBalances, -20);
  assert.equal(synthesis.actualIncome, 160);
  assert.equal(synthesis.actualDebits, 130);
  assert.equal(synthesis.realBalance, 40);
  state.operations.push(makeOperation({ id: 'internal-transfer', date: '2025-06-20', amount: 10, fromAccountId: 'bank', toAccountId: 'other' }));
  const afterInternalTransfer = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(afterInternalTransfer.actualIncome, 170);
  assert.equal(afterInternalTransfer.actualDebits, 140);
  assert.equal(afterInternalTransfer.realBalance, synthesis.realBalance);
});

test('la synthèse ignore les opérations des comptes non autorisés', () => {
  const state = api.createEmptyState();
  const bank = makeAccount('bank', 'bank', 1000);
  const other = makeAccount('other', 'bank', 500);
  other.includeInSynthesis = false;
  state.accounts.push(bank, other);
  state.operations.push(
    makeOperation({ id: 'allowed-income', date: '2025-06-10', amount: 100, toAccountId: 'bank' }),
    makeOperation({ id: 'blocked-income', date: '2025-06-11', amount: 999, toAccountId: 'other' }),
    makeOperation({ id: 'blocked-transfer', date: '2025-06-12', amount: 60, fromAccountId: 'bank', toAccountId: 'other' })
  );
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.actualIncome, 100);
  assert.equal(synthesis.actualDebits, 0);
  assert.equal(synthesis.actualAccountBalances, 100);
  assert.equal(synthesis.realBalance, 100);
});

test('la synthèse conserve les rapprochements sans réintroduire les comptes exclus', () => {
  const state = api.createEmptyState();
  const bank = makeAccount('bank', 'bank', 1000);
  const other = makeAccount('other', 'bank', 500);
  other.includeInSynthesis = false;
  state.accounts.push(bank, other);
  state.operations.push(
    makeOperation({ id: 'allowed', date: '2025-06-01', amount: 100, toAccountId: 'bank' }),
    makeOperation({ id: 'blocked', date: '2025-06-02', amount: 60, fromAccountId: 'bank', toAccountId: 'other' }),
    makeOperation({ id: 'exception', date: '2025-06-03', amount: 25, fromAccountId: 'bank', exceptional: true })
  );
  state.reconciliations.push({ id: 'recon', accountId: 'bank', date: '2025-06-10', initialBalance: 1000, finalBalance: 1115, checkedOperationIds: [], difference: 0 });
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.actualAccountBalances, 200);
  assert.equal(synthesis.realBalance, 200);
});

test('les échéances et comptes autorisés filtrent la prévision et les totaux par catégorie', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push(makeAccount('placement', 'placement', 0));
  state.recurrences.push(
    { id: 'income', kind: 'revenu', amount: 100, active: true, includeInSynthesis: true, fromAccountId: null, toAccountId: 'bank' },
    { id: 'debit', kind: 'prelevement', amount: 50, active: true, includeInSynthesis: false, fromAccountId: 'bank', toAccountId: null },
    { id: 'placement', kind: 'placement', amount: 25, active: true, includeInSynthesis: true, fromAccountId: 'bank', toAccountId: 'placement' },
    { id: 'inactive', kind: 'revenu', amount: 999, active: false, includeInSynthesis: true, fromAccountId: null, toAccountId: 'bank' }
  );
  const forecast = (id, recurrenceId, amount, fromAccountId, toAccountId) => makeOperation({
    id, recurrenceId, amount, programmedAmount: amount, date: '2025-06-07', dueDate: '2025-06-10', programmedDueDate: '2025-06-10', fromAccountId, toAccountId, status: 'prevue', source: 'echeancier'
  });
  state.operations.push(
    forecast('p-income', 'income', 100, null, 'bank'),
    forecast('p-debit', 'debit', 50, 'bank', null),
    forecast('p-placement', 'placement', 25, 'bank', 'placement'),
    forecast('p-inactive', 'inactive', 999, null, 'bank')
  );
  let synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 100);
  assert.equal(synthesis.predictedDebits, 0);
  assert.equal(synthesis.predictedPlacements, 25);
  assert.equal(synthesis.projectedBalance, 75);
  assert.deepEqual(api.recurrenceCategoryTotals(state.recurrences, state), { total: 175, included: 125 });
  state.accounts.find(account => account.id === 'placement').includeInSynthesis = false;
  assert.deepEqual(api.recurrenceCategoryTotals(state.recurrences, state), { total: 175, included: 100 });
  synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 100);
  assert.equal(synthesis.predictedPlacements, 0);
  assert.equal(synthesis.projectedBalance, 100);
});

test('la synthèse ne duplique pas une échéance existante avec une prochaine date éloignée', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.recurrences.push({ id: 'income', kind: 'revenu', amount: 100, frequency: 'mensuelle', nextDate: '2099-01-01', anticipationDays: 3, fromAccountId: null, toAccountId: 'bank', active: true, includeInSynthesis: true });
  state.operations.push(makeOperation({ id: 'forecast-income', date: '2025-06-27', dueDate: '2025-06-30', programmedDueDate: '2025-06-30', programmedAmount: 100, amount: 100, toAccountId: 'bank', status: 'prevue', source: 'echeancier', recurrenceId: 'income' }));
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 100);
});

test('les virements récurrents cochés sont inclus sans double comptage', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'), makeAccount('other'));
  state.recurrences.push({ id: 'transfer', kind: 'virement', amount: 100, frequency: 'mensuelle', nextDate: '2025-07-10', anticipationDays: 3, fromAccountId: 'bank', toAccountId: 'other', active: true, includeInSynthesis: true });
  let synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 100);
  assert.equal(synthesis.predictedDebits, 100);
  assert.equal(synthesis.projectedBalance, 0);
  state.operations.push(makeOperation({ id: 'actual-transfer', date: '2025-06-12', amount: 120, programmedAmount: 100, programmedDueDate: '2025-06-10', fromAccountId: 'bank', toAccountId: 'other', status: 'reelle', source: 'reconciliee', recurrenceId: 'transfer' }));
  synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 100);
  assert.equal(synthesis.predictedDebits, 100);
  assert.equal(synthesis.actualIncome, 120);
  assert.equal(synthesis.actualDebits, 120);
  assert.equal(synthesis.realBalance, 0);
  state.recurrences[0].includeInSynthesis = false;
  synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 0);
  assert.equal(synthesis.predictedDebits, 0);
  assert.equal(synthesis.actualIncome, 0);
  assert.equal(synthesis.actualDebits, 0);
});

test('la synthèse calcule tous les prévisionnels depuis les échéances récurrentes', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'), makeAccount('placement', 'placement', 0));
  state.recurrences.push(
    { id: 'income', kind: 'revenu', amount: 2080, frequency: 'mensuelle', nextDate: '2027-01-27', anticipationDays: 3, fromAccountId: null, toAccountId: 'bank', active: true, includeInSynthesis: true },
    { id: 'debit', kind: 'prelevement', amount: 700, frequency: 'mensuelle', nextDate: '2027-01-10', anticipationDays: 3, fromAccountId: 'bank', toAccountId: null, active: true, includeInSynthesis: true },
    { id: 'placement', kind: 'placement', amount: 300, frequency: 'mensuelle', nextDate: '2027-01-15', anticipationDays: 3, fromAccountId: 'bank', toAccountId: 'placement', active: true, includeInSynthesis: true },
    { id: 'transfer', kind: 'virement', amount: 500, frequency: 'mensuelle', nextDate: '2027-01-31', anticipationDays: 3, fromAccountId: 'bank', toAccountId: 'placement', active: true, includeInSynthesis: true }
  );
  const synthesis = api.treasurySynthesis(state, '2026-12-01', '2026-12-31');
  assert.equal(synthesis.predictedIncome, 2080);
  assert.equal(synthesis.predictedDebits, 700);
  assert.equal(synthesis.predictedPlacements, 800);
  assert.equal(synthesis.projectedBalance, 580);
});

test('les virements périodiques entrants autorisés s’ajoutent aux revenus prévus', () => {
  const state = api.createEmptyState();
  const excluded = makeAccount('excluded');
  excluded.includeInSynthesis = false;
  state.accounts.push(makeAccount('bank'), excluded);
  state.recurrences.push(
    { id: 'income-a', kind: 'revenu', amount: 400, frequency: 'mensuelle', nextDate: '2027-01-05', anticipationDays: 3, fromAccountId: null, toAccountId: 'bank', active: true, includeInSynthesis: true },
    { id: 'income-b', kind: 'revenu', amount: 2080, frequency: 'mensuelle', nextDate: '2027-01-27', anticipationDays: 3, fromAccountId: null, toAccountId: 'bank', active: true, includeInSynthesis: true },
    { id: 'transfer', kind: 'virement', amount: 350, frequency: 'mensuelle', nextDate: '2027-01-07', anticipationDays: 3, fromAccountId: 'excluded', toAccountId: 'bank', active: true, includeInSynthesis: true }
  );
  state.operations.push(makeOperation({ id: 'actual-transfer', date: '2026-12-07', amount: 350, programmedAmount: 350, programmedDueDate: '2026-12-07', fromAccountId: 'excluded', toAccountId: 'bank', status: 'reelle', source: 'reconciliee', recurrenceId: 'transfer' }));
  const synthesis = api.treasurySynthesis(state, '2026-12-01', '2026-12-31');
  assert.equal(synthesis.predictedIncome, 2830);
  assert.equal(synthesis.predictedDebits, 0);
  assert.equal(synthesis.actualIncome, 350);
  assert.equal(synthesis.actualDebits, 0);
  assert.equal(synthesis.realBalance, 350);
  state.recurrences.find(recurrence => recurrence.id === 'transfer').includeInSynthesis = false;
  const excludedSynthesis = api.treasurySynthesis(state, '2026-12-01', '2026-12-31');
  assert.equal(excludedSynthesis.predictedIncome, 2480);
  assert.equal(excludedSynthesis.actualIncome, 0);
  assert.equal(excludedSynthesis.realBalance, 0);
});

test('la synthèse utilise les échéances sans reprendre les opérations réelles manuelles', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.recurrences.push(
    { id: 'frais', label: 'REVENU A', kind: 'revenu', amount: 400, frequency: 'mensuelle', nextDate: '2027-01-05', anticipationDays: 3, fromAccountId: null, toAccountId: 'bank', active: true, includeInSynthesis: true },
    { id: 'salaire', label: 'REVENU B', kind: 'revenu', amount: 2080, frequency: 'mensuelle', nextDate: '2027-01-27', anticipationDays: 3, fromAccountId: null, toAccountId: 'bank', active: true, includeInSynthesis: true }
  );
  state.operations.push(
    makeOperation({ id: 'actual-frais', date: '2026-12-10', label: 'REVENU A', amount: 631.81, programmed: true, programmedAmount: 631.81, programmedDate: '2026-12-06', programmedDueDate: '2026-12-06', toAccountId: 'bank', source: 'manuelle' }),
    makeOperation({ id: 'actual-salary', date: '2026-12-24', label: 'REVENU B', amount: 1995.31, programmed: true, programmedAmount: 1995.31, programmedDate: '2026-12-24', programmedDueDate: '2026-12-24', toAccountId: 'bank', source: 'manuelle' })
  );
  const synthesis = api.treasurySynthesis(state, '2026-12-01', '2026-12-31');
  assert.equal(synthesis.predictedIncome, 2480);
  assert.equal(synthesis.actualIncome, 2627.12);
  const rows = api.treasuryComparison(state, '2026-12-01', '2026-12-31');
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => row.kind === 'rapprochee'));
});

test('les opérations rapprochées sont incluses dans les calculs de synthèse', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(
    makeOperation({ id: 'reconciled-income', date: '2025-06-10', amount: 120, programmedAmount: 100, programmedDueDate: '2025-06-10', toAccountId: 'bank', source: 'reconciliee' }),
    makeOperation({ id: 'reconciled-debit', date: '2025-06-11', amount: 30, fromAccountId: 'bank', source: 'reconciliee' }),
    makeOperation({ id: 'manual-income', date: '2025-06-12', amount: 999, programmed: true, programmedAmount: 999, toAccountId: 'bank', source: 'manuelle' })
  );
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.predictedIncome, 100);
  assert.equal(synthesis.predictedDebits, 30);
  assert.equal(synthesis.actualIncome, 1119);
  assert.equal(synthesis.actualDebits, 30);
});

test('le camembert utilise le réel en rouge, les placements en jaune et la prévision en vert', () => {
  const values = api.synthesisPieValues({ realBalance: -100, actualPlacements: 300, projectedBalance: 1000 });
  assert.deepEqual(values.map(item => item.value), [100, 300, 1000]);
  assert.deepEqual(values.map(item => item.color), ['#dc2626', '#eab308', '#16a34a']);
});

test('la synthèse compare les opérations programmées, réelles et exceptionnelles', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push(makeAccount('placement', 'placement', 0));
  state.operations.push(makeOperation({
    id: 'reconciled',
    date: '2025-06-12',
    dueDate: '2025-06-10',
    label: 'Loyer',
    amount: 720,
    fromAccountId: 'bank',
    source: 'reconciliee',
    recurrenceId: 'rent',
    programmedAmount: 700,
    programmedDate: '2025-06-07',
    programmedDueDate: '2025-06-10'
  }));
  state.operations.push(makeOperation({ id: 'exception', date: '2025-06-15', label: 'Réparation', amount: 50, fromAccountId: 'bank', toAccountId: 'placement', exceptional: true }));
  const rows = api.treasuryComparison(state, '2025-06-01', '2025-06-30');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].amountDifference, 20);
  assert.equal(rows[0].dateChanged, true);
  assert.equal(rows[1].kind, 'exceptionnelle');
});

test('les dépenses et recettes peuvent être exceptionnelles, avec restriction pour les virements', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.accounts.push(makeAccount('placement', 'placement', 0));
  state.accounts.push(makeAccount('other-bank'));
  const expense = makeOperation({ id: 'exception-expense', date: '2025-06-15', amount: 25, fromAccountId: 'bank', exceptional: true });
  const income = makeOperation({ id: 'exception-income', date: '2025-06-16', amount: 50, toAccountId: 'bank', exceptional: true });
  const placement = makeOperation({ fromAccountId: 'bank', toAccountId: 'placement', exceptional: true });
  const transfer = makeOperation({ id: 'invalid-exception', date: '2025-06-17', amount: 25, fromAccountId: 'bank', toAccountId: 'other-bank', exceptional: true });
  assert.equal(api.isExceptionalOperation(state, expense), true);
  assert.equal(api.isExceptionalOperation(state, income), true);
  assert.equal(api.isExceptionalOperation(state, placement), true);
  assert.equal(api.isExceptionalOperation(state, transfer), false);
  state.operations.push(expense, income, transfer);
  const synthesis = api.treasurySynthesis(state, '2025-06-01', '2025-06-30');
  assert.equal(synthesis.actualDebits, 0);
  assert.equal(synthesis.actualIncome, 0);
  assert.equal(synthesis.exceptional, 75);
  assert.equal(synthesis.realBalance, 0);
  const rows = api.treasuryComparison(state, '2025-06-01', '2025-06-30');
  assert.ok(rows.some(row => row.id === 'exception-expense' && row.kind === 'exceptionnelle'));
  assert.ok(rows.some(row => row.id === 'exception-income' && row.kind === 'exceptionnelle'));
});

test('l’import QIF lit les transactions, les catégories et les formats de dates', () => {
  const operations = api.qifToOperations(`!Type:Bank
D05/06/2025
T-700,50
PLoyer
MLoyer juin
LLogement
^
D12/31/24
T1200
PSalaire
^
D31/12/2024
T-25
PAchat
^
`, 'bank', 'qif-batch', 'auto');
  assert.equal(operations.length, 3);
  assert.equal(operations[0].date, '2025-06-05');
  assert.equal(operations[0].label, 'Loyer — Loyer juin');
  assert.equal(operations[0].category, 'Logement');
  assert.equal(operations[0].fromAccountId, 'bank');
  assert.equal(operations[0].amount, 700.5);
  assert.equal(operations[1].date, '2024-12-31');
  assert.equal(operations[1].toAccountId, 'bank');
  assert.equal(operations[2].date, '2024-12-31');
  const american = api.qifToOperations('!Type:Bank\nD06/05/25\nT-10\nPAchat\n^\n', 'bank', 'qif-american', 'mdy');
  assert.equal(american[0].date, '2025-06-05');
  const french = api.qifToOperations('!Type:Bank\nD06/05/25\nT-10\nPAchat\n^\n', 'bank', 'qif-french', 'dmy');
  assert.equal(french[0].date, '2025-05-06');
  const alternateAmount = api.qifToOperations('!Type:Bank\nD01/01/2025\nT\nU-5,00\nPFrais\n^\n', 'bank', 'qif-alternate', 'auto');
  assert.equal(alternateAmount[0].amount, 5);
});

test('les fichiers XLS et XLSX binaires sont lus avec le classeur intégré', () => {
  const XLSX = loadSheetJS();
  for (const bookType of ['xls', 'xlsx']) {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Date', 'Libellé', 'Montant'],
      ['05/06/2025', 'Loyer', '-700,50']
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Relevé');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType });
    const read = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const rows = XLSX.utils.sheet_to_json(read.Sheets[read.SheetNames[0]], { header: 1, raw: true, defval: '' });
    const operations = api.rowsToOperations(rows, 'bank', `batch-${bookType}`);
    assert.equal(operations.length, 1, bookType);
    assert.equal(operations[0].label, 'Loyer', bookType);
    assert.equal(operations[0].amount, 700.5, bookType);
    assert.equal(operations[0].fromAccountId, 'bank', bookType);
  }
});

test('le rapprochement propose puis fusionne une prévision avec le relevé', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({
    id: 'forecast',
    date: '2025-06-07',
    dueDate: '2025-06-10',
    label: 'Loyer',
    amount: 700,
    fromAccountId: 'bank',
    status: 'prevue',
    source: 'echeancier',
    reconciled: false
  }));
  state.operations.push(makeOperation({
    id: 'imported',
    date: '2025-06-10',
    label: 'LOYER JUIN',
    amount: 700,
    fromAccountId: 'bank',
    source: 'import',
    reconciled: false
  }));
  const matches = api.findMatches(state, 7);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].importedId, 'imported');
  assert.equal(matches[0].forecastId, 'forecast');
  assert.equal(api.applyMatches(state, matches), 1);
  assert.equal(state.operations.length, 1);
  assert.equal(state.operations[0].id, 'forecast');
  assert.equal(state.operations[0].status, 'reelle');
  assert.equal(state.operations[0].date, '2025-06-10');
  assert.equal(api.balanceAt(state, 'bank', '2025-06-10', 'reelle'), 300);
});

test('l’import Money QIF recree les comptes et leurs operations', () => {
  const imported = api.moneyQIFToState(`!Account
NCompte courant
TBank
!
!Type:Bank
D05/06/2025
T-700,50
PLoyer
LLogement
^
D06/06/2025
T1200
PSalaire
^
!Account
NCarte bleue
TCCard
!
!Type:CCard
D07/06/2025
T-25,00
PCourses
^
`, 'auto');
  assert.equal(imported.accounts.length, 2);
  assert.equal(imported.operations.length, 3);
  const bank = imported.accounts.find(account => account.name === 'Compte courant');
  const card = imported.accounts.find(account => account.name === 'Carte bleue');
  assert.equal(bank.type, 'bank');
  assert.equal(card.type, 'card');
  assert.equal(imported.operations.filter(operation => operation.fromAccountId === bank.id || operation.toAccountId === bank.id).length, 2);
  assert.equal(imported.operations.filter(operation => operation.fromAccountId === card.id).length, 1);
  assert.equal(api.balanceAt(imported, bank.id, '2025-06-10', 'reelle'), 499.5);
  assert.equal(api.balanceAt(imported, card.id, '2025-06-10', 'reelle'), -25);
  assert.ok(imported.operations.every(operation => operation.source === 'money' && operation.reconciled));
  const withoutHeaders = api.moneyQIFToState('!Type:Bank\nD01/01/2025\nT-10\nPAchat\n^\n', 'auto');
  assert.equal(withoutHeaders.accounts.length, 1);
  assert.equal(withoutHeaders.operations.length, 1);
  const withoutTerminator = api.moneyQIFToState('!Account\nNCompte sans separateur\nTBank\n!Type:Bank\nD01/01/2025\nT-10\nPAchat\n^\n', 'auto');
  assert.equal(withoutTerminator.accounts[0].name, 'Compte sans separateur');
  assert.equal(withoutTerminator.operations.length, 1);
});

test('le rapprochement bancaire fait évoluer l’écart avec les opérations pointées', () => {
  const state = api.createEmptyState();
  state.accounts.push(makeAccount('bank'));
  state.operations.push(makeOperation({ id: 'old', date: '2025-05-01', amount: 100, fromAccountId: 'bank' }));
  state.operations.push(makeOperation({ id: 'expense', date: '2025-06-15', amount: 700, fromAccountId: 'bank' }));
  state.operations.push(makeOperation({ id: 'income', date: '2025-06-20', amount: 200, toAccountId: 'bank' }));
  state.operations.push(makeOperation({ id: 'forecast', date: '2025-06-25', amount: 50, fromAccountId: 'bank', status: 'prevue', reconciled: false }));
  const operations = api.reconciliationOperations(state, 'bank', '2025-06-30', '2025-06-01');
  assert.deepEqual(operations.map(operation => operation.id), ['expense', 'income']);
  const effects = operations.map(operation => api.reconciliationEffect(operation, 'bank'));
  assert.equal(api.calculateReconciliationDifference(1000, 500, []), -500);
  assert.equal(api.calculateReconciliationDifference(1000, 500, effects), 0);
});

test('l’import Money mappe les comptes, les signes et les remboursements', () => {
  const imported = api.moneyToState({
    comptes: [{ id: 'c1', nom: 'Courant', type: 'bank', soldeInitial: '1 000,00', dateSoldeInitial: '01/01/2025' }],
    operations: [
      { date: '05/01/2025', libelle: 'Loyer', montant: '-700', compte: 'c1', professionnel: true, rembourse: true, montantRembourse: '700', dateRemboursement: '10/01/2025' },
      { date: '06/01/2025', libelle: 'Salaire', montant: '2000', compte: 'c1' }
    ]
  });
  assert.equal(imported.accounts.length, 1);
  assert.equal(imported.accounts[0].initialBalance, 1000);
  assert.equal(imported.operations.length, 2);
  const accountId = imported.accounts[0].id;
  assert.equal(imported.operations[0].fromAccountId, accountId);
  assert.equal(imported.operations[0].reimbursement.amount, 700);
  assert.equal(imported.operations[0].reimbursement.date, '2025-01-10');
  assert.equal(imported.operations[1].toAccountId, accountId);
});
