'use strict';

/* ==========================================================================
   BudgetFocus v5.0 — Storage : Persistance IndexedDB
   ========================================================================== */

async function loadStateFromDB() {
  const [accounts, recurring, transfers, transactions, reconciliations, settings] = await Promise.all([
    dbGetAll(STORE_NAMES.accounts),
    dbGetAll(STORE_NAMES.recurring),
    dbGetAll(STORE_NAMES.transfers),
    dbGetAll(STORE_NAMES.transactions),
    dbGetAll(STORE_NAMES.reconciliations),
    dbGet(STORE_NAMES.settings, 'app')
  ]);

  const def = createDefaultState();
  const settingsData = settings?.data || {};

  const loaded = {
    ...def,
    ...settingsData,
    accounts: accounts.length ? accounts : def.accounts,
    recurring: recurring || [],
    periodicTransfers: transfers || [],
    transactions: transactions || [],
    reconciliationsDb: normalizeReconciliationsDb(
      accounts.length ? accounts : def.accounts,
      reconciliations.reduce((acc, r) => { acc[r.accountId] = r; return acc; }, {})
    )
  };

  // Dédoublonnage strict : une seule opération par échéance par mois
  const seenRecMonth = new Set();
  const seenTrMonth = new Set();
  loaded.transactions = loaded.transactions.filter(tx => {
    const txYm = tx.date ? tx.date.slice(0, 7) : '';
    if (tx.sourceRecId && txYm) {
      const key = `${tx.sourceRecId}_${txYm}`;
      if (seenRecMonth.has(key)) return false;
      seenRecMonth.add(key);
    }
    if (tx.sourceTrId && txYm) {
      const key = `${tx.sourceTrId}_${txYm}_${tx.amount < 0 ? 'out' : 'in'}`;
      if (seenTrMonth.has(key)) return false;
      seenTrMonth.add(key);
    }
    return true;
  });

  // Reconstruction des liens integratedMonths
  loaded.recurring.forEach(rec => {
    if (!rec.integratedMonths) rec.integratedMonths = {};
    if (!rec.manuallyRemovedMonths) rec.manuallyRemovedMonths = {};
    loaded.transactions
      .filter(t => t.sourceRecId === rec.id && t.date)
      .forEach(t => { rec.integratedMonths[t.date.slice(0, 7)] = t.id; });
  });

  loaded.periodicTransfers.forEach(tr => {
    if (!tr.integratedMonths) tr.integratedMonths = {};
    if (!tr.manuallyRemovedMonths) tr.manuallyRemovedMonths = {};
    loaded.transactions
      .filter(t => t.sourceTrId === tr.id && t.date)
      .forEach(t => { tr.integratedMonths[t.date.slice(0, 7)] = t.transferGroupId || t.id; });
  });

  return loaded;
}

async function saveStateToDB() {
  try {
    state.lastUsedTxDate = lastUsedTxDate;
    state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);

    // Sauvegarder chaque collection
    await Promise.all([
      ...state.accounts.map(acc => dbPut(STORE_NAMES.accounts, acc)),
      ...state.recurring.map(rec => dbPut(STORE_NAMES.recurring, rec)),
      ...state.periodicTransfers.map(tr => dbPut(STORE_NAMES.transfers, tr)),
      ...state.transactions.map(tx => dbPut(STORE_NAMES.transactions, tx)),
      ...Object.values(state.reconciliationsDb).map(rec => dbPut(STORE_NAMES.reconciliations, rec)),
      dbPut(STORE_NAMES.settings, { key: 'app', data: {
        currentMonth: state.currentMonth,
        periodStart: state.periodStart,
        periodEnd: state.periodEnd,
        selectedAccountId: state.selectedAccountId,
        activeTab: state.activeTab || 'synthesis',
        autoInsertEnabled: Boolean(state.autoInsertEnabled),
        autoInsertDays: state.autoInsertDays,
        showReconciled: Boolean(state.showReconciled),
        excludedUnplannedIds: state.excludedUnplannedIds || [],
        proLabels: state.proLabels || [],
        lastUsedTxDate: lastUsedTxDate
      }})
    ]);

    // Supprimer les entrées orphelines
    const [dbAccounts, dbRecurring, dbTransfers, dbTransactions] = await Promise.all([
      dbGetAll(STORE_NAMES.accounts),
      dbGetAll(STORE_NAMES.recurring),
      dbGetAll(STORE_NAMES.transfers),
      dbGetAll(STORE_NAMES.transactions)
    ]);

    const accountIds = new Set(state.accounts.map(a => a.id));
    const recurringIds = new Set(state.recurring.map(r => r.id));
    const transferIds = new Set(state.periodicTransfers.map(t => t.id));
    const transactionIds = new Set(state.transactions.map(t => t.id));

    await Promise.all([
      ...dbAccounts.filter(a => !accountIds.has(a.id)).map(a => dbDelete(STORE_NAMES.accounts, a.id)),
      ...dbRecurring.filter(r => !recurringIds.has(r.id)).map(r => dbDelete(STORE_NAMES.recurring, r.id)),
      ...dbTransfers.filter(t => !transferIds.has(t.id)).map(t => dbDelete(STORE_NAMES.transfers, t.id)),
      ...dbTransactions.filter(t => !transactionIds.has(t.id)).map(t => dbDelete(STORE_NAMES.transactions, t.id))
    ]);

    updateSaveStatus();
    if (autosaveFileHandle) writeAutosaveFile();
  } catch (e) {
    console.error('Erreur sauvegarde IndexedDB:', e);
    showToast('Erreur de sauvegarde', 'error');
  }
}

function updateSaveStatus() {
  const statusEl = document.getElementById('autosaveStatus');
  if (statusEl) {
    const nowStr = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    statusEl.textContent = autosaveFileHandle
      ? `Fichier lié & bases sauvées (${nowStr})`
      : `Bases IndexedDB sauvegardées (${nowStr})`;
  }
}

function buildFullSnapshot() {
  state.lastUsedTxDate = lastUsedTxDate;
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  return { version: 'BudgetFocus_v5_DB', exportedAt: new Date().toISOString(), ...state };
}

function pushUndoSnapshot(actionLabel = 'Dernière action') {
  undoStack.push({ label: actionLabel, snapshot: JSON.stringify(state) });
  if (undoStack.length > 30) undoStack.shift();
  updateUndoButton();
}

function updateUndoButton() {
  const btn = document.getElementById('undoBtn');
  if (!btn) return;
  btn.disabled = undoStack.length === 0;
  btn.title = undoStack.length
    ? `Annuler : ${undoStack[undoStack.length - 1].label} (Ctrl+Z)`
    : 'Aucune opération à annuler';
}

function undoLastOperation() {
  if (!undoStack.length) { showToast('Aucune opération à annuler.'); return; }
  const prev = undoStack.pop();
  state = JSON.parse(prev.snapshot);
  saveStateToDB().then(() => { renderAll(); updateUndoButton(); });
  showToast(`Annulé : ${prev.label}`, 'success');
}

async function exportJsonBackup() {
  const snapshot = buildFullSnapshot();
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `budgetfocus_bases_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Export complet : ${snapshot.accounts.length} comptes, ${snapshot.recurring.length} échéances, ${snapshot.transactions.length} opérations`, 'success');
}

async function importJsonBackup(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      pushUndoSnapshot('Import sauvegarde JSON');
      const added = await mergeImportedPayload(parsed);
      if (parsed.currentMonth) state.currentMonth = parsed.currentMonth;
      if (parsed.periodStart) state.periodStart = parsed.periodStart;
      if (parsed.periodEnd) state.periodEnd = parsed.periodEnd;
      await saveStateToDB();
      renderAll();
      showToast(`Sauvegarde importée (+${added} élément(s) fusionné(s)).`, 'success');
    } catch (err) {
      showToast('Fichier de sauvegarde JSON invalide.', 'error');
    }
    event.target.value = '';
  };
  reader.readAsText(file);
}

async function mergeImportedPayload(parsed) {
  let added = 0;
  if (Array.isArray(parsed.accounts)) {
    for (const acc of parsed.accounts) {
      if (acc && acc.id && !state.accounts.some(a => a.id === acc.id)) {
        state.accounts.push(acc);
        await dbPut(STORE_NAMES.accounts, acc);
        added++;
      }
    }
  }
  if (Array.isArray(parsed.recurring)) {
    for (const rec of parsed.recurring) {
      if (rec && rec.id && !state.recurring.some(r => r.id === rec.id)) {
        state.recurring.push(rec);
        await dbPut(STORE_NAMES.recurring, rec);
        added++;
      }
    }
  }
  if (Array.isArray(parsed.periodicTransfers)) {
    for (const tr of parsed.periodicTransfers) {
      if (tr && tr.id && !state.periodicTransfers.some(t => t.id === tr.id)) {
        state.periodicTransfers.push(tr);
        await dbPut(STORE_NAMES.transfers, tr);
        added++;
      }
    }
  }
  if (Array.isArray(parsed.transactions)) {
    for (const tx of parsed.transactions) {
      if (tx && tx.id && !state.transactions.some(t => t.id === tx.id)) {
        state.transactions.push(tx);
        await dbPut(STORE_NAMES.transactions, tx);
        added++;
      }
    }
  }
  if (parsed.reconciliationsDb && typeof parsed.reconciliationsDb === 'object') {
    for (const [accId, recInfo] of Object.entries(parsed.reconciliationsDb)) {
      if (!state.reconciliationsDb[accId]) {
        state.reconciliationsDb[accId] = recInfo;
        await dbPut(STORE_NAMES.reconciliations, recInfo);
        added++;
      }
    }
  }
  if (Array.isArray(parsed.proLabels)) {
    parsed.proLabels.forEach(lbl => { if (lbl && !state.proLabels.includes(lbl)) state.proLabels.push(lbl); });
  }
  return added;
}

async function recoverFromLegacyStorage(silent = false) {
  // Migre les anciennes données localStorage vers IndexedDB
  const legacyKeys = ['budget_focus_state_v2', 'budget_focus_db_accounts_v2', 'budget_focus_db_fixed_v2',
    'budget_focus_db_incomes_v2', 'budget_focus_db_savings_v2', 'budget_focus_db_transfers_v2',
    'budget_focus_db_transactions_v2', 'budget_focus_db_reconciliations_v2', 'budget_focus_db_settings_v2'];

  let recovered = false;
  for (const key of legacyKeys) {
    const data = safeParseJson(localStorage.getItem(key));
    if (data) {
      recovered = true;
      if (key === 'budget_focus_state_v2' && data.accounts) {
        for (const acc of data.accounts) await dbPut(STORE_NAMES.accounts, acc);
        for (const rec of (data.recurring || [])) await dbPut(STORE_NAMES.recurring, rec);
        for (const tr of (data.periodicTransfers || [])) await dbPut(STORE_NAMES.transfers, tr);
        for (const tx of (data.transactions || [])) await dbPut(STORE_NAMES.transactions, tx);
      }
      localStorage.removeItem(key);
    }
  }

  if (recovered && !silent) {
    showToast('Données migrées de localStorage vers IndexedDB.', 'success');
  }
}

async function linkAutosaveFile() {
  if (!window.showSaveFilePicker) {
    showToast('Votre navigateur ne supporte pas la liaison directe de fichier.', 'error');
    return;
  }
  try {
    autosaveFileHandle = await window.showSaveFilePicker({
      suggestedName: 'budgetfocus_auto.json',
      types: [{ description: 'Sauvegarde JSON', accept: { 'application/json': ['.json'] } }]
    });
    await writeAutosaveFile();
    showToast('Fichier JSON lié pour sauvegarde automatique.', 'success');
  } catch (e) {
    if (e.name !== 'AbortError') showToast('Impossible de lier le fichier.', 'error');
  }
}

async function writeAutosaveFile() {
  if (!autosaveFileHandle) return;
  try {
    const writable = await autosaveFileHandle.createWritable();
    await writable.write(JSON.stringify(buildFullSnapshot(), null, 2));
    await writable.close();
  } catch (e) {
    console.error('Erreur écriture fichier lié:', e);
  }
}

async function confirmClearDemoData() {
  openModal(`
    <div class="flex items-center justify-between mb-3">
      <h3 class="text-base font-bold text-slate-900">Supprimer toutes les données</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
    <p class="text-xs text-slate-600 mb-4">Voulez-vous réinitialiser toutes les bases de données ? Cette action est irréversible.</p>
    <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
      <button onclick="executeClearDemoData()" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Oui, tout vider</button>
    </div>
  `);
}

async function executeClearDemoData() {
  pushUndoSnapshot('Suppression des données');
  await Promise.all([
    dbClear(STORE_NAMES.accounts),
    dbClear(STORE_NAMES.recurring),
    dbClear(STORE_NAMES.transfers),
    dbClear(STORE_NAMES.transactions),
    dbClear(STORE_NAMES.reconciliations),
    dbClear(STORE_NAMES.settings)
  ]);
  state = createDefaultState();
  lastUsedTxDate = null;
  reconcileModeActive = false;
  await saveStateToDB();
  renderAll();
  closeModal();
  showToast('Toutes les données ont été supprimées.', 'success');
}
