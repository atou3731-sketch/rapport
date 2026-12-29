'use strict';

/* ==========================================================================
   BudgetFocus v4.0 — Storage : Chargement & sauvegarde de l'état
   ========================================================================== */

function loadState() {
  const def = createDefaultState();
  const main = safeParseJson(localStorage.getItem(STORAGE_KEY)) || {};
  const dbAccounts = safeParseJson(localStorage.getItem(DB_KEYS.accounts));
  const dbFixed = safeParseJson(localStorage.getItem(DB_KEYS.fixed));
  const dbIncomes = safeParseJson(localStorage.getItem(DB_KEYS.incomes));
  const dbSavings = safeParseJson(localStorage.getItem(DB_KEYS.savings));
  const dbTransfers = safeParseJson(localStorage.getItem(DB_KEYS.transfers));
  const dbTransactions = safeParseJson(localStorage.getItem(DB_KEYS.transactions));
  const dbReconciliations = safeParseJson(localStorage.getItem(DB_KEYS.reconciliations));
  const dbSettings = safeParseJson(localStorage.getItem(DB_KEYS.settings)) || {};

  let recurring = [];
  if (Array.isArray(dbFixed) || Array.isArray(dbIncomes) || Array.isArray(dbSavings)) {
    recurring = [
      ...(Array.isArray(dbIncomes) ? dbIncomes : []),
      ...(Array.isArray(dbFixed) ? dbFixed : []),
      ...(Array.isArray(dbSavings) ? dbSavings : [])
    ];
  } else if (Array.isArray(main.recurring)) {
    recurring = main.recurring;
  }

  const accounts = Array.isArray(dbAccounts) && dbAccounts.length
    ? dbAccounts
    : (Array.isArray(main.accounts) && main.accounts.length ? main.accounts : def.accounts);

  const periodicTransfers = Array.isArray(dbTransfers)
    ? dbTransfers
    : (Array.isArray(main.periodicTransfers) ? main.periodicTransfers : def.periodicTransfers);

  const transactions = Array.isArray(dbTransactions)
    ? dbTransactions
    : (Array.isArray(main.transactions) ? main.transactions : def.transactions);

  const ym = main.currentMonth || dbSettings.currentMonth || def.currentMonth;
  const bounds = getMonthBounds(ym);

  const loaded = {
    ...def, ...main, ...dbSettings,
    currentMonth: ym,
    periodStart: main.periodStart || dbSettings.periodStart || bounds.start,
    periodEnd: main.periodEnd || dbSettings.periodEnd || bounds.end,
    autoInsertEnabled: (dbSettings.autoInsertEnabled ?? main.autoInsertEnabled ?? true) === true,
    autoInsertDays: Number(dbSettings.autoInsertDays ?? main.autoInsertDays ?? 3),
    excludedUnplannedIds: Array.isArray(main.excludedUnplannedIds) ? main.excludedUnplannedIds : [],
    proLabels: Array.isArray(main.proLabels) ? main.proLabels : def.proLabels,
    reconciliationsDb: normalizeReconciliationsDb(accounts, dbReconciliations || main.reconciliationsDb),
    accounts, recurring, periodicTransfers, transactions
  };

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

function saveState() {
  try {
    state.lastUsedTxDate = lastUsedTxDate;
    state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);

    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    localStorage.setItem(DB_KEYS.accounts, JSON.stringify(state.accounts || []));
    localStorage.setItem(DB_KEYS.fixed, JSON.stringify((state.recurring || []).filter(r => r.type === 'fixed')));
    localStorage.setItem(DB_KEYS.incomes, JSON.stringify((state.recurring || []).filter(r => r.type === 'income')));
    localStorage.setItem(DB_KEYS.savings, JSON.stringify((state.recurring || []).filter(r => r.type === 'saving')));
    localStorage.setItem(DB_KEYS.transfers, JSON.stringify(state.periodicTransfers || []));
    localStorage.setItem(DB_KEYS.transactions, JSON.stringify(state.transactions || []));
    localStorage.setItem(DB_KEYS.reconciliations, JSON.stringify(state.reconciliationsDb || {}));
    localStorage.setItem(DB_KEYS.settings, JSON.stringify({
      currentMonth: state.currentMonth,
      periodStart: state.periodStart,
      periodEnd: state.periodEnd,
      selectedAccountId: state.selectedAccountId,
      autoInsertEnabled: Boolean(state.autoInsertEnabled),
      autoInsertDays: state.autoInsertDays,
      showReconciled: Boolean(state.showReconciled),
      excludedUnplannedIds: state.excludedUnplannedIds || [],
      proLabels: state.proLabels || []
    }));

    const statusEl = document.getElementById('autosaveStatus');
    if (statusEl) {
      const nowStr = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      statusEl.textContent = autosaveFileHandle
        ? `Fichier lié & bases locales sauvés (${nowStr})`
        : `Bases locales sauvegardées (${nowStr})`;
    }
    if (autosaveFileHandle) writeAutosaveFile();
  } catch (e) {
    console.error('Erreur sauvegarde bases locales:', e);
  }
}

function buildFullSnapshot() {
  state.lastUsedTxDate = lastUsedTxDate;
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  return { version: 'BudgetFocus_v4_DB', exportedAt: new Date().toISOString(), ...state };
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
  saveState();
  renderAll();
  updateUndoButton();
  showToast(`Annulé : ${prev.label}`, 'success');
}

function exportJsonBackup() {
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

function importJsonBackup(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      pushUndoSnapshot('Import sauvegarde JSON');
      const added = mergeImportedPayload(parsed);
      if (parsed.currentMonth) state.currentMonth = parsed.currentMonth;
      if (parsed.periodStart) state.periodStart = parsed.periodStart;
      if (parsed.periodEnd) state.periodEnd = parsed.periodEnd;
      saveState();
      renderAll();
      showToast(`Sauvegarde importée (+${added} élément(s) fusionné(s)).`, 'success');
    } catch (err) {
      showToast('Fichier de sauvegarde JSON invalide.', 'error');
    }
    event.target.value = '';
  };
  reader.readAsText(file);
}

function mergeImportedPayload(parsed) {
  let added = 0;
  if (Array.isArray(parsed.accounts)) {
    parsed.accounts.forEach(acc => {
      if (acc && acc.id && !state.accounts.some(a => a.id === acc.id)) { state.accounts.push(acc); added++; }
    });
  }
  if (Array.isArray(parsed.recurring)) {
    parsed.recurring.forEach(rec => {
      if (rec && rec.id && !state.recurring.some(r => r.id === rec.id)) { state.recurring.push(rec); added++; }
    });
  }
  if (Array.isArray(parsed.periodicTransfers)) {
    parsed.periodicTransfers.forEach(tr => {
      if (tr && tr.id && !state.periodicTransfers.some(t => t.id === tr.id)) { state.periodicTransfers.push(tr); added++; }
    });
  }
  if (Array.isArray(parsed.transactions)) {
    parsed.transactions.forEach(tx => {
      if (tx && tx.id && !state.transactions.some(t => t.id === tx.id)) { state.transactions.push(tx); added++; }
    });
  }
  if (parsed.reconciliationsDb && typeof parsed.reconciliationsDb === 'object') {
    Object.entries(parsed.reconciliationsDb).forEach(([accId, recInfo]) => {
      if (!state.reconciliationsDb[accId]) { state.reconciliationsDb[accId] = recInfo; added++; }
    });
  }
  if (Array.isArray(parsed.proLabels)) {
    parsed.proLabels.forEach(lbl => { if (lbl && !state.proLabels.includes(lbl)) state.proLabels.push(lbl); });
  }
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  return added;
}

function recoverFromLegacyStorage(silent = false) {
  let recoveredCount = 0;
  const candidateKeys = new Set(LEGACY_KEYS);
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && /budget/i.test(k) && k !== STORAGE_KEY && !Object.values(DB_KEYS).includes(k)) candidateKeys.add(k);
  }
  candidateKeys.forEach(key => {
    const data = safeParseJson(localStorage.getItem(key));
    if (!data || typeof data !== 'object') return;
    recoveredCount += mergeImportedPayload(data);
  });
  if (recoveredCount > 0) {
    saveState();
    renderAll();
    if (!silent) showToast(`${recoveredCount} élément(s) récupéré(s) depuis les versions précédentes.`, 'success');
  } else if (!silent) {
    showToast('Aucune nouvelle donnée à récupérer dans les anciennes sauvegardes.');
  }
}

async function linkAutosaveFile() {
  if (!window.showSaveFilePicker) {
    showToast('Votre navigateur ne supporte pas la liaison directe de fichier. Utilisez Exporter (.json).', 'error');
    return;
  }
  try {
    autosaveFileHandle = await window.showSaveFilePicker({
      suggestedName: 'budgetfocus_auto.json',
      types: [{ description: 'Sauvegarde JSON', accept: { 'application/json': ['.json'] } }]
    });
    await writeAutosaveFile();
    saveState();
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

function confirmClearDemoData() {
  openModal(`
    <div class="flex items-center justify-between mb-3">
      <h3 class="text-base font-bold text-slate-900">Supprimer les données de démonstration</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
    <p class="text-xs text-slate-600 mb-4">Voulez-vous réinitialiser toutes les bases locales afin de repartir sur une base vierge ?</p>
    <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
      <button onclick="executeClearDemoData()" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Oui, tout vider</button>
    </div>
  `);
}

function executeClearDemoData() {
  pushUndoSnapshot('Suppression des données de démonstration');
  LEGACY_KEYS.forEach(k => localStorage.removeItem(k));
  Object.values(DB_KEYS).forEach(k => localStorage.removeItem(k));
  localStorage.removeItem(STORAGE_KEY);
  state = createDefaultState();
  lastUsedTxDate = null;
  reconcileModeActive = false;
  saveState();
  renderAll();
  closeModal();
  showToast('Toutes les données de démonstration ont été supprimées.', 'success');
}
