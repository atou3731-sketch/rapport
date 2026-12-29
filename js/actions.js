'use strict';

/* ==========================================================================
   BudgetFocus v4.0 — Actions : Navigation, modales & formulaires
   ========================================================================== */

function changeMonth(delta) {
  const [y, m] = state.currentMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const bounds = getMonthBounds(state.currentMonth);
  state.periodStart = bounds.start;
  state.periodEnd = bounds.end;
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveState();
  renderAll();
}

function updateSynthesisPeriod(startVal, endVal) {
  if (startVal) state.periodStart = startVal;
  if (endVal) state.periodEnd = endVal;
  if (state.periodStart && state.periodEnd && state.periodStart > state.periodEnd) {
    const tmp = state.periodStart;
    state.periodStart = state.periodEnd;
    state.periodEnd = tmp;
  }
  saveState();
  renderAll();
}

function resetSynthesisPeriodToCurrentMonth() {
  const bounds = getMonthBounds(state.currentMonth);
  state.periodStart = bounds.start;
  state.periodEnd = bounds.end;
  saveState();
  renderAll();
}

function selectAccount(accountId) {
  state.selectedAccountId = accountId;
  if (accountId === 'all') reconcileModeActive = false;
  saveState();
  renderAll();
}

function toggleShowReconciled(val) {
  state.showReconciled = !!val;
  saveState();
  renderAll();
}

function toggleAutoInsertEnabled(val) {
  state.autoInsertEnabled = !!val;
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveState();
  renderAll();
}

function updateAutoInsertDays(val) {
  state.autoInsertDays = Math.max(0, Math.min(31, Number(val) || 0));
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveState();
  renderAll();
}

function runAutoInsertCheck() {
  if (!state.autoInsertEnabled) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const horizon = new Date(today);
  horizon.setDate(today.getDate() + (Number(state.autoInsertDays) || 3));
  const targetMonths = new Set([state.currentMonth, getCurrentYearMonth()]);
  let changed = false;

  targetMonths.forEach(ym => {
    state.recurring.forEach(rec => {
      if (!rec.integratedMonths) rec.integratedMonths = {};
      if (!rec.manuallyRemovedMonths) rec.manuallyRemovedMonths = {};
      if (rec.integratedMonths[ym] || rec.manuallyRemovedMonths[ym]) return;
      if (state.transactions.some(t => t.sourceRecId === rec.id && t.date && t.date.startsWith(ym))) return;
      const dueIso = buildMonthIsoDate(ym, rec.day);
      if (new Date(`${dueIso}T00:00:00`) <= horizon) { integrateRecurringIntoAccount(rec, ym, dueIso, true); changed = true; }
    });
    state.periodicTransfers.forEach(tr => {
      if (!tr.integratedMonths) tr.integratedMonths = {};
      if (!tr.manuallyRemovedMonths) tr.manuallyRemovedMonths = {};
      if (tr.integratedMonths[ym] || tr.manuallyRemovedMonths[ym]) return;
      if (state.transactions.some(t => t.sourceTrId === tr.id && t.date && t.date.startsWith(ym))) return;
      const dueIso = buildMonthIsoDate(ym, tr.day);
      if (new Date(`${dueIso}T00:00:00`) <= horizon) { integrateTransferIntoAccounts(tr, ym, dueIso, true); changed = true; }
    });
  });
  if (changed) saveState();
}

function integrateRecurringIntoAccount(rec, ym, dateIso, silent = false) {
  if (!rec.integratedMonths) rec.integratedMonths = {};
  const existingTx = state.transactions.find(t => (rec.integratedMonths[ym] && t.id === rec.integratedMonths[ym]) || (t.sourceRecId === rec.id && t.date && t.date.startsWith(ym)));
  if (existingTx) { rec.integratedMonths[ym] = existingTx.id; return; }
  const acc = state.accounts.find(a => a.id === rec.accountId);
  if (!acc) return;
  const signedAmount = rec.type === 'income' ? Math.abs(Number(rec.amount) || 0) : -Math.abs(Number(rec.amount) || 0);
  const txId = 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  state.transactions.push({
    id: txId, accountId: acc.id, date: dateIso, label: normalizeUpper(rec.label),
    amount: signedAmount, cleared: false, reconciled: false,
    isProExpense: isKnownProLabel(rec.label), isExceptional: false, sourceRecId: rec.id
  });
  acc.balance = Number(((Number(acc.balance) || 0) + signedAmount).toFixed(2));
  rec.integratedMonths[ym] = txId;
  if (!silent) showToast(`Opération intégrée dans ${acc.name}`, 'success');
}

function removeRecurringFromAccount(rec, ym) {
  if (!rec.integratedMonths) rec.integratedMonths = {};
  const linkedTxId = rec.integratedMonths[ym];
  const cleanLabel = normalizeUpper(rec.label).trim();
  const expectedSigned = rec.type === 'income' ? Math.abs(Number(rec.amount) || 0) : -Math.abs(Number(rec.amount) || 0);
  const matchingTxs = state.transactions.filter(t =>
    (linkedTxId && t.id === linkedTxId) ||
    (t.sourceRecId === rec.id && t.date && t.date.startsWith(ym)) ||
    (t.accountId === rec.accountId && t.date && t.date.startsWith(ym) && normalizeUpper(t.label).trim() === cleanLabel && Math.abs((Number(t.amount) || 0) - expectedSigned) < 0.01));
  matchingTxs.forEach(removed => {
    const acc = state.accounts.find(a => a.id === removed.accountId);
    if (acc) acc.balance = Number(((Number(acc.balance) || 0) - (Number(removed.amount) || 0)).toFixed(2));
  });
  state.transactions = state.transactions.filter(t => !matchingTxs.includes(t));
  delete rec.integratedMonths[ym];
  showToast('Opération retirée du compte.');
}

function toggleRecurringIntegration(recId, checked, targetYm = state.currentMonth) {
  const rec = state.recurring.find(r => r.id === recId);
  if (!rec) return;
  pushUndoSnapshot(`${checked ? 'Intégration' : 'Retrait'} ${rec.label}`);
  if (!rec.manuallyRemovedMonths) rec.manuallyRemovedMonths = {};
  if (checked) {
    delete rec.manuallyRemovedMonths[targetYm];
    integrateRecurringIntoAccount(rec, targetYm, buildMonthIsoDate(targetYm, rec.day), false);
  } else {
    rec.manuallyRemovedMonths[targetYm] = true;
    removeRecurringFromAccount(rec, targetYm);
  }
  saveState();
  renderAll();
}

function integrateTransferIntoAccounts(tr, ym, dateIso, silent = false) {
  if (!tr.integratedMonths) tr.integratedMonths = {};
  const existingTrTxs = state.transactions.filter(t => (tr.integratedMonths[ym] && t.transferGroupId === tr.integratedMonths[ym]) || (t.sourceTrId === tr.id && t.date && t.date.startsWith(ym)));
  if (existingTrTxs.length) { tr.integratedMonths[ym] = existingTrTxs[0].transferGroupId || existingTrTxs[0].id; return; }
  const fromAcc = state.accounts.find(a => a.id === tr.fromAccountId);
  const toAcc = state.accounts.find(a => a.id === tr.toAccountId);
  if (!fromAcc || !toAcc) return;
  const amt = Math.abs(Number(tr.amount) || 0);
  const groupId = 'trg_' + Date.now();
  const label = normalizeUpper(`VIR ${fromAcc.name} -> ${toAcc.name}`);
  state.transactions.push(
    { id: 'tx_' + Date.now() + '_a', accountId: fromAcc.id, date: dateIso, label, amount: -amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId, sourceTrId: tr.id },
    { id: 'tx_' + Date.now() + '_b', accountId: toAcc.id, date: dateIso, label, amount: amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId, sourceTrId: tr.id });
  fromAcc.balance = Number(((Number(fromAcc.balance) || 0) - amt).toFixed(2));
  toAcc.balance = Number(((Number(toAcc.balance) || 0) + amt).toFixed(2));
  tr.integratedMonths[ym] = groupId;
  if (!silent) showToast('Virement intégré dans les deux comptes.', 'success');
}

function removeTransferFromAccounts(tr, ym) {
  if (!tr.integratedMonths) tr.integratedMonths = {};
  const groupId = tr.integratedMonths[ym];
  const matching = state.transactions.filter(t => (groupId && t.transferGroupId === groupId) || (t.sourceTrId === tr.id && t.date && t.date.startsWith(ym)));
  matching.forEach(tx => {
    const acc = state.accounts.find(a => a.id === tx.accountId);
    if (acc) acc.balance = Number(((Number(acc.balance) || 0) - (Number(tx.amount) || 0)).toFixed(2));
  });
  state.transactions = state.transactions.filter(t => !matching.includes(t));
  delete tr.integratedMonths[ym];
  showToast('Virement retiré des comptes.');
}

function togglePeriodicTransfer(trId, checked, targetYm = state.currentMonth) {
  const tr = state.periodicTransfers.find(t => t.id === trId);
  if (!tr) return;
  pushUndoSnapshot(`${checked ? 'Intégration' : 'Retrait'} virement périodique`);
  if (!tr.manuallyRemovedMonths) tr.manuallyRemovedMonths = {};
  if (checked) {
    delete tr.manuallyRemovedMonths[targetYm];
    integrateTransferIntoAccounts(tr, targetYm, buildMonthIsoDate(targetYm, tr.day), false);
  } else {
    tr.manuallyRemovedMonths[targetYm] = true;
    removeTransferFromAccounts(tr, targetYm);
  }
  saveState();
  renderAll();
}

function updateReconcileDraft(accId, field, value) {
  const rec = state.reconciliationsDb[accId];
  if (!rec) return;
  if (field === 'statementBalance') {
    const parsed = parseFloat(String(value).replace(',', '.'));
    rec.statementBalance = isNaN(parsed) ? 0 : parsed;
  } else if (field === 'statementDate') {
    rec.statementDate = value;
  }
  saveState();
  renderReconcilePanel();
}

function toggleReconcileMode(active) {
  reconcileModeActive = !!active;
  renderAll();
}

function toggleTxCleared(txId, checked) {
  if (!reconcileModeActive) return;
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;
  tx.cleared = !!checked;
  saveState();
  renderAll();
}

function toggleAllTxCleared(checked) {
  if (!reconcileModeActive || state.selectedAccountId === 'all') return;
  const targetTxs = state.transactions.filter(t => t.accountId === state.selectedAccountId && !t.reconciled);
  if (!targetTxs.length) return;
  targetTxs.forEach(t => { t.cleared = !!checked; });
  saveState();
  renderAll();
  showToast(checked ? `${targetTxs.length} opération(s) pointée(s).` : 'Toutes les opérations ont été dépointées.');
}

function executeReconciliation() {
  const acc = state.accounts.find(a => a.id === state.selectedAccountId);
  if (!acc) return;
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  const recRecord = state.reconciliationsDb[acc.id];
  const dateVal = document.getElementById('recStatementDate')?.value || recRecord.statementDate || buildMonthIsoDate(state.currentMonth, 28);
  const targetBal = parseFloat(document.getElementById('recStatementBalance')?.value ?? recRecord.statementBalance);
  if (isNaN(targetBal)) { showToast('Veuillez saisir le solde du relevé.', 'error'); return; }
  const clearedTxs = state.transactions.filter(t => t.accountId === acc.id && !t.reconciled && t.cleared);
  if (!clearedTxs.length) { showToast('Cochez au moins une opération pointée avant de valider.', 'error'); return; }

  pushUndoSnapshot(`Rapprochement ${acc.name}`);
  clearedTxs.forEach(t => { t.reconciled = true; });
  recRecord.lastReconcileDate = dateVal;
  recRecord.lastReconcileBalance = Number(targetBal.toFixed(2));
  recRecord.statementDate = dateVal;
  recRecord.statementBalance = Number(targetBal.toFixed(2));
  recRecord.history.push({ date: dateVal, balance: Number(targetBal.toFixed(2)), txCount: clearedTxs.length });
  acc.lastReconcileDate = dateVal;
  acc.lastReconcileBalance = Number(targetBal.toFixed(2));
  reconcileModeActive = false;
  saveState();
  renderAll();
  showToast(`${clearedTxs.length} opération(s) rapprochée(s) et archivée(s).`, 'success');
}

function openEditLastReconcileModal(accId) {
  const acc = state.accounts.find(a => a.id === accId);
  if (!acc) return;
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  const recRecord = state.reconciliationsDb[acc.id];
  openModal(`
    <div class="flex items-center justify-between mb-3">
      <h3 class="text-base font-bold text-slate-900">Modifier le dernier rapprochement</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
    <p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 mb-3">Attention : modifier le solde de départ décale la base de calcul du pointage pour <strong>${escapeHtml(acc.name)}</strong>.</p>
    <form onsubmit="submitEditLastReconcile(event, '${acc.id}')" class="space-y-3 text-sm">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Solde dernier rapprochement (€)</label>
        <input type="number" step="0.01" id="editLastRecBal" value="${Number(recRecord.lastReconcileBalance) || 0}" required class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" /></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Date dernier rapprochement</label>
        <input type="date" id="editLastRecDate" value="${recRecord.lastReconcileDate || buildMonthIsoDate(state.currentMonth, 1)}" required class="w-full px-3 py-2 rounded-xl border border-slate-200" /></div>
      </div>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Confirmer</button>
      </div>
    </form>`);
}

function submitEditLastReconcile(event, accId) {
  event.preventDefault();
  const acc = state.accounts.find(a => a.id === accId);
  if (!acc) return;
  pushUndoSnapshot('Modification dernier rapprochement');
  const newBal = parseFloat(document.getElementById('editLastRecBal').value) || 0;
  const newDate = document.getElementById('editLastRecDate').value;
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  const recRecord = state.reconciliationsDb[acc.id];
  recRecord.lastReconcileBalance = Number(newBal.toFixed(2));
  recRecord.lastReconcileDate = newDate;
  acc.lastReconcileBalance = recRecord.lastReconcileBalance;
  acc.lastReconcileDate = newDate;
  saveState();
  renderAll();
  closeModal();
  showToast('Dernier rapprochement mis à jour.', 'success');
}

function toggleTxFlag(txId, field, checked) {
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;
  pushUndoSnapshot('Modification indicateur opération');
  tx[field] = !!checked;
  if (field === 'isProExpense') rememberProLabel(tx.label, tx.isProExpense);
  saveState();
  renderAll();
}

function deleteTx(txId) {
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;
  if (tx.reconciled) {
    const acc = state.accounts.find(a => a.id === tx.accountId);
    openModal(`
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-base font-bold text-slate-900">Suppression d'une opération rapprochée</h3>
        <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
      <p class="text-xs text-slate-600 mb-3">L'opération <strong>${escapeHtml(tx.label)}</strong> (${formatEuro(tx.amount)} du ${formatDateFR(tx.date)}) est déjà <strong>rapprochée</strong>.</p>
      <p class="text-xs text-slate-700 font-medium mb-4">Modifier le solde du compte en conséquence ?</p>
      <div class="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
        <button onclick="closeModal()" class="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
        <button onclick="executeDeleteTx('${tx.id}', false); closeModal();" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold">Sans modifier le solde</button>
        <button onclick="executeDeleteTx('${tx.id}', true); closeModal();" class="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Et réajuster le solde</button>
      </div>`);
    return;
  }
  executeDeleteTx(txId, true);
}

function executeDeleteTx(txId, adjustBalance = true) {
  const idx = state.transactions.findIndex(t => t.id === txId);
  if (idx === -1) return;
  pushUndoSnapshot('Suppression opération');
  const tx = state.transactions[idx];
  const acc = state.accounts.find(a => a.id === tx.accountId);
  if (acc && adjustBalance) acc.balance = Number(((Number(acc.balance) || 0) - (Number(tx.amount) || 0)).toFixed(2));
  if (tx.sourceRecId) {
    const rec = state.recurring.find(r => r.id === tx.sourceRecId);
    const ym = tx.date ? tx.date.slice(0, 7) : state.currentMonth;
    if (rec && rec.integratedMonths) delete rec.integratedMonths[ym];
  }
  state.transactions.splice(idx, 1);
  saveState();
  renderAll();
  showToast(adjustBalance ? 'Opération supprimée et solde réajusté.' : 'Opération supprimée sans modification du solde.');
}

function shiftTxModalDate(deltaDays) {
  const dateInput = document.getElementById('txDateInput');
  if (!dateInput || !dateInput.value) return;
  const d = new Date(`${dateInput.value}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  dateInput.value = d.toISOString().slice(0, 10);
}

function openAddTxModal(editTxId = null) {
  const editingTx = editTxId ? state.transactions.find(t => t.id === editTxId) : null;
  const defaultAccId = editingTx ? editingTx.accountId : (state.selectedAccountId !== 'all' ? state.selectedAccountId : (state.accounts[0]?.id || ''));
  const defaultDate = editingTx ? editingTx.date : (lastUsedTxDate || buildMonthIsoDate(state.currentMonth, new Date().getDate()));
  const isExpense = editingTx ? (Number(editingTx.amount) < 0) : true;
  const absAmount = editingTx ? Math.abs(Number(editingTx.amount)) : '';
  const accountOptions = state.accounts.map(a => `<option value="${a.id}" ${a.id === defaultAccId ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');

  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">${editingTx ? 'Modifier l’opération' : 'Nouvelle opération'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
    <form onsubmit="submitTxForm(event, ${editingTx ? `'${editingTx.id}'` : 'null'})" class="space-y-3 text-sm">
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte</label>
      <select id="txAccountInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${accountOptions}</select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Type</label>
        <select id="txSignInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">
          <option value="-1" ${isExpense ? 'selected' : ''}>Dépense (−)</option>
          <option value="1" ${!isExpense ? 'selected' : ''}>Recette (+)</option></select></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Date</label>
        <div class="flex items-center gap-1">
          <button type="button" onclick="shiftTxModalDate(-1)" class="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-100 font-bold">−</button>
          <input type="date" id="txDateInput" value="${defaultDate}" required class="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs" />
          <button type="button" onclick="shiftTxModalDate(1)" class="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-100 font-bold">+</button>
        </div></div>
      </div>
      <div class="relative"><label class="block text-xs font-semibold text-slate-600 mb-1">Libellé (MAJUSCULES)</label>
      <input type="text" id="txLabelInput" value="${editingTx ? escapeHtml(editingTx.label) : ''}" oninput="handleLabelInput(this, 'txLabelSuggestions', 'txProInput')" onkeydown="handleLabelKeydown(event, this, 'txLabelSuggestions', 'txProInput')" autocomplete="off" required placeholder="Ex: WERO, INDIGO..." class="w-full px-3 py-2 rounded-xl border border-slate-200 uppercase font-medium" />
      <div id="txLabelSuggestions" class="hidden absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 max-h-44 overflow-y-auto"></div></div>
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Montant (€)</label>
      <input type="number" step="0.01" min="0.01" id="txAmountInput" value="${absAmount}" required placeholder="0.00" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" /></div>
      <div class="flex flex-wrap items-center gap-4 pt-1">
        <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer"><input type="checkbox" id="txProInput" ${editingTx && editingTx.isProExpense ? 'checked' : ''} class="rounded border-slate-300 text-amber-600" /><span>Frais professionnels remboursés</span></label>
        <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer"><input type="checkbox" id="txExcepInput" ${editingTx && editingTx.isExceptional ? 'checked' : ''} class="rounded border-slate-300 text-rose-600" /><span>Dépense exceptionnelle</span></label>
      </div>
      <div class="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Fermer</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">${editingTx ? 'Enregistrer' : 'Ajouter'}</button>
      </div>
    </form>`);
  setTimeout(() => {
    if (editingTx) document.getElementById('txLabelInput')?.focus();
    else document.getElementById('txDateInput')?.focus();
  }, 40);
}

function submitTxForm(event, editTxId) {
  event.preventDefault();
  const accountId = document.getElementById('txAccountInput').value;
  const sign = Number(document.getElementById('txSignInput').value) || -1;
  const dateVal = document.getElementById('txDateInput').value;
  const labelVal = normalizeUpper(document.getElementById('txLabelInput').value).trim();
  const absAmt = Math.abs(parseFloat(document.getElementById('txAmountInput').value) || 0);
  const isPro = document.getElementById('txProInput').checked;
  const isExcep = document.getElementById('txExcepInput').checked;
  const signedAmt = Number((sign * absAmt).toFixed(2));

  pushUndoSnapshot(editTxId ? `Modification ${labelVal}` : `Ajout ${labelVal}`);
  rememberProLabel(labelVal, isPro);
  lastUsedTxDate = dateVal;

  if (editTxId) {
    const tx = state.transactions.find(t => t.id === editTxId);
    if (tx) {
      const oldAcc = state.accounts.find(a => a.id === tx.accountId);
      if (oldAcc) oldAcc.balance = Number(((Number(oldAcc.balance) || 0) - (Number(tx.amount) || 0)).toFixed(2));
      tx.accountId = accountId; tx.date = dateVal; tx.label = labelVal;
      tx.amount = signedAmt; tx.isProExpense = isPro; tx.isExceptional = isExcep;
      const newAcc = state.accounts.find(a => a.id === accountId);
      if (newAcc) newAcc.balance = Number(((Number(newAcc.balance) || 0) + signedAmt).toFixed(2));
    }
    saveState(); renderAll(); closeModal();
    showToast('Opération modifiée.', 'success');
  } else {
    const acc = state.accounts.find(a => a.id === accountId);
    state.transactions.push({
      id: 'tx_' + Date.now(), accountId, date: dateVal, label: labelVal, amount: signedAmt,
      cleared: false, reconciled: false, isProExpense: isPro, isExceptional: isExcep
    });
    if (acc) acc.balance = Number(((Number(acc.balance) || 0) + signedAmt).toFixed(2));
    saveState(); renderAll();
    showToast('Opération ajoutée.', 'success');
    openAddTxModal(null);
  }
}

function openAccountModal(editAccId = null) {
  const acc = editAccId ? state.accounts.find(a => a.id === editAccId) : null;
  const checkingParents = state.accounts.filter(a => a.type === 'checking' && a.id !== editAccId);
  const parentOpts = checkingParents.map(p => `<option value="${p.id}" ${acc && acc.parentAccountId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');

  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">${acc ? 'Modifier le compte' : 'Nouveau compte / Carte CB'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
    <form onsubmit="submitAccountForm(event, ${acc ? `'${acc.id}'` : 'null'})" class="space-y-3 text-sm">
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Nom du compte</label>
      <input type="text" id="accNameInput" value="${acc ? escapeHtml(acc.name) : ''}" required class="w-full px-3 py-2 rounded-xl border border-slate-200" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Type</label>
        <select id="accTypeInput" onchange="document.getElementById('cbFieldsWrap').classList.toggle('hidden', this.value !== 'card')" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">
          <option value="checking" ${!acc || acc.type === 'checking' ? 'selected' : ''}>Compte Courant</option>
          <option value="card" ${acc && acc.type === 'card' ? 'selected' : ''}>Carte CB (rattachée)</option>
          <option value="savings" ${acc && acc.type === 'savings' ? 'selected' : ''}>Épargne / Livret</option></select></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Solde actuel (€)</label>
        <input type="number" step="0.01" id="accBalanceInput" value="${acc ? acc.balance : 0}" required class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" /></div>
      </div>
      <div id="cbFieldsWrap" class="${acc && acc.type === 'card' ? '' : 'hidden'} grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte courant parent</label>
        <select id="accParentInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${parentOpts}</select></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Jour régul. mensuelle</label>
        <input type="number" min="1" max="31" id="accSettleDayInput" value="${acc ? (acc.settlementDay || 28) : 28}" class="w-full px-3 py-2 rounded-xl border border-slate-200" /></div>
      </div>
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Couleur repère</label>
      <div class="flex items-center gap-2 flex-wrap">
        ${ACCOUNT_COLORS.map(c => `<button type="button" onclick="document.getElementById('accColorInput').value='${c}'" class="w-7 h-7 rounded-full border-2 border-white shadow-sm ring-1 ring-slate-300 cursor-pointer transition hover:scale-110" style="background:${c}" title="${c}"></button>`).join('')}
        <input type="color" id="accColorInput" value="${acc ? (acc.color || '#0f172a') : ACCOUNT_COLORS[state.accounts.length % ACCOUNT_COLORS.length]}" class="h-8 w-14 rounded border border-slate-200 cursor-pointer ml-1" />
      </div></div>
      <div class="flex items-center justify-between pt-3 border-t border-slate-100">
        ${acc ? `<button type="button" onclick="deleteCurrentAccount('${acc.id}')" class="text-xs text-rose-600 hover:underline font-semibold">Supprimer le compte</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Enregistrer</button>
        </div>
      </div>
    </form>`);
}

function submitAccountForm(event, editAccId) {
  event.preventDefault();
  pushUndoSnapshot(editAccId ? 'Modification compte' : 'Création compte');
  const name = document.getElementById('accNameInput').value.trim();
  const type = document.getElementById('accTypeInput').value;
  const balance = parseFloat(document.getElementById('accBalanceInput').value) || 0;
  const parentAccountId = type === 'card' ? (document.getElementById('accParentInput')?.value || '') : '';
  const settlementDay = Number(document.getElementById('accSettleDayInput')?.value) || 28;
  const color = document.getElementById('accColorInput').value || '#0f172a';

  if (editAccId) {
    const acc = state.accounts.find(a => a.id === editAccId);
    if (acc) Object.assign(acc, { name, type, balance, parentAccountId, settlementDay, color });
  } else {
    const newId = 'acc_' + Date.now();
    state.accounts.push({ id: newId, name, type, balance, parentAccountId, settlementDay, color, lastReconcileDate: `${state.currentMonth}-01`, lastReconcileBalance: balance });
    state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
    state.reconciliationsDb[newId] = {
      accountId: newId, lastReconcileDate: `${state.currentMonth}-01`, lastReconcileBalance: balance,
      statementDate: buildMonthIsoDate(state.currentMonth, 28), statementBalance: balance, history: []
    };
  }
  saveState(); renderAll(); closeModal();
  showToast('Compte enregistré.', 'success');
}

function deleteCurrentAccount(accId) {
  if (state.accounts.length <= 1) { showToast('Impossible de supprimer le dernier compte.', 'error'); return; }
  pushUndoSnapshot('Suppression compte');
  state.accounts = state.accounts.filter(a => a.id !== accId);
  state.transactions = state.transactions.filter(t => t.accountId !== accId);
  if (state.reconciliationsDb) delete state.reconciliationsDb[accId];
  if (state.selectedAccountId === accId) state.selectedAccountId = 'all';
  saveState(); renderAll(); closeModal();
  showToast('Compte supprimé.');
}

function openRecurringModal(type, editRecId = null) {
  const rec = editRecId ? state.recurring.find(r => r.id === editRecId) : null;
  const accOpts = state.accounts.map(a => `<option value="${a.id}" ${rec && rec.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');
  const titles = { income: 'Revenu prévu', saving: 'Placement / Épargne', fixed: 'Prélèvement fixe' };

  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">${rec ? 'Modifier' : 'Ajouter'} — ${titles[type] || 'Échéance'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
    <form onsubmit="submitRecurringForm(event, '${type}', ${rec ? `'${rec.id}'` : 'null'})" class="space-y-3 text-sm">
      <div class="relative"><label class="block text-xs font-semibold text-slate-600 mb-1">Libellé (MAJUSCULES)</label>
      <input type="text" id="recLabelInput" value="${rec ? escapeHtml(rec.label) : ''}" oninput="handleLabelInput(this, 'recLabelSuggestions')" onkeydown="handleLabelKeydown(event, this, 'recLabelSuggestions')" autocomplete="off" required class="w-full px-3 py-2 rounded-xl border border-slate-200 uppercase font-medium" />
      <div id="recLabelSuggestions" class="hidden absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 max-h-40 overflow-y-auto"></div></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Montant (€)</label>
        <input type="number" step="0.01" min="0.01" id="recAmountInput" value="${rec ? rec.amount : ''}" required class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" /></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Jour du mois</label>
        <input type="number" min="1" max="31" id="recDayInput" value="${rec ? rec.day : 5}" required class="w-full px-3 py-2 rounded-xl border border-slate-200" /></div>
      </div>
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte concerné</label>
      <select id="recAccountInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${accOpts}</select></div>
      <div class="flex items-center justify-between pt-3 border-t border-slate-100">
        ${rec ? `<button type="button" onclick="deleteRecurring('${rec.id}')" class="text-xs text-rose-600 hover:underline font-semibold">Supprimer</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Enregistrer</button>
        </div>
      </div>
    </form>`);
}

function submitRecurringForm(event, type, editRecId, forceSave = false) {
  if (event) event.preventDefault();
  const label = normalizeUpper(document.getElementById('recLabelInput').value).trim();
  const amount = Math.abs(parseFloat(document.getElementById('recAmountInput').value) || 0);
  const day = Math.max(1, Math.min(31, Number(document.getElementById('recDayInput').value) || 1));
  const accountId = document.getElementById('recAccountInput').value;

  const duplicate = state.recurring.find(r =>
    r.id !== editRecId && r.type === type &&
    (normalizeUpper(r.label).trim() === label || (Math.abs((Number(r.amount) || 0) - amount) < 0.01 && Number(r.day) === day && r.accountId === accountId)));

  if (duplicate && !forceSave) {
    openModal(`
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-base font-bold text-amber-800">Doublon détecté</h3>
        <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
      <p class="text-xs text-slate-600 mb-4">Une ligne similaire existe déjà : <strong>${escapeHtml(duplicate.label)}</strong> (${formatEuro(duplicate.amount)}, le ${duplicate.day}). Enregistrer ce doublon ?</p>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button onclick="openRecurringModal('${type}', ${editRecId ? `'${editRecId}'` : 'null'})" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Modifier</button>
        <button onclick="confirmDuplicateRecurring('${type}', ${editRecId ? `'${editRecId}'` : 'null'}, '${escapeHtml(label)}', ${amount}, ${day}, '${accountId}')" class="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold">Confirmer</button>
      </div>`);
    return;
  }

  pushUndoSnapshot(editRecId ? `Modification ${label}` : `Ajout ${label}`);
  if (editRecId) {
    const rec = state.recurring.find(r => r.id === editRecId);
    if (rec) Object.assign(rec, { label, amount, day, accountId });
  } else {
    state.recurring.push({ id: 'rec_' + Date.now(), type, label, amount, day, accountId, integratedMonths: {}, manuallyRemovedMonths: {} });
  }
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveState(); renderAll(); closeModal();
  showToast('Échéance enregistrée dans la base.', 'success');
}

function confirmDuplicateRecurring(type, editRecId, label, amount, day, accountId) {
  pushUndoSnapshot(`Ajout doublon ${label}`);
  if (editRecId) {
    const rec = state.recurring.find(r => r.id === editRecId);
    if (rec) Object.assign(rec, { label, amount, day, accountId });
  } else {
    state.recurring.push({ id: 'rec_' + Date.now(), type, label, amount, day, accountId, integratedMonths: {}, manuallyRemovedMonths: {} });
  }
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveState(); renderAll(); closeModal();
  showToast('Échéance enregistrée.', 'success');
}

function deleteRecurring(recId) {
  pushUndoSnapshot('Suppression échéance');
  state.recurring = state.recurring.filter(r => r.id !== recId);
  saveState(); renderAll(); closeModal();
  showToast('Échéance supprimée de la base.');
}

function openTransferModal() {
  const accOpts = state.accounts.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('');
  const todayIso = lastUsedTxDate || buildMonthIsoDate(state.currentMonth, new Date().getDate());
  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">Virement ponctuel compte à compte</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
    <form onsubmit="submitOneTimeTransfer(event)" class="space-y-3 text-sm">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte source</label>
        <select id="trFromInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${accOpts}</select></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte destination</label>
        <select id="trToInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${accOpts}</select></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Date</label>
        <input type="date" id="trDateInput" value="${todayIso}" required class="w-full px-3 py-2 rounded-xl border border-slate-200" /></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Montant (€)</label>
        <input type="number" step="0.01" min="0.01" id="trAmountInput" required class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" /></div>
      </div>
      <p class="text-[11px] text-slate-500">Le libellé <strong>VIR SOURCE -&gt; DESTINATION</strong> sera généré automatiquement.</p>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Exécuter le virement</button>
      </div>
    </form>`);
}

function submitOneTimeTransfer(event) {
  event.preventDefault();
  const fromId = document.getElementById('trFromInput').value;
  const toId = document.getElementById('trToInput').value;
  if (fromId === toId) { showToast('Sélectionnez deux comptes différents.', 'error'); return; }
  const dateVal = document.getElementById('trDateInput').value;
  const amt = Math.abs(parseFloat(document.getElementById('trAmountInput').value) || 0);
  const fromAcc = state.accounts.find(a => a.id === fromId);
  const toAcc = state.accounts.find(a => a.id === toId);
  if (!fromAcc || !toAcc) return;

  pushUndoSnapshot('Virement compte à compte');
  const label = normalizeUpper(`VIR ${fromAcc.name} -> ${toAcc.name}`);
  const groupId = 'trg_' + Date.now();
  state.transactions.push(
    { id: 'tx_' + Date.now() + '_1', accountId: fromAcc.id, date: dateVal, label, amount: -amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId },
    { id: 'tx_' + Date.now() + '_2', accountId: toAcc.id, date: dateVal, label, amount: amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId });
  fromAcc.balance = Number(((Number(fromAcc.balance) || 0) - amt).toFixed(2));
  toAcc.balance = Number(((Number(toAcc.balance) || 0) + amt).toFixed(2));
  saveState(); renderAll(); closeModal();
  showToast('Virement effectué.', 'success');
}

function openPeriodicTransferModal(editTrId = null) {
  const tr = editTrId ? state.periodicTransfers.find(t => t.id === editTrId) : null;
  const accOptsFrom = state.accounts.map(a => `<option value="${a.id}" ${tr && tr.fromAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');
  const accOptsTo = state.accounts.map(a => `<option value="${a.id}" ${tr && tr.toAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');

  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">${tr ? 'Modifier le virement périodique' : 'Nouveau virement périodique'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
    <form onsubmit="submitPeriodicTransferForm(event, ${tr ? `'${tr.id}'` : 'null'})" class="space-y-3 text-sm">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte source</label>
        <select id="ptrFromInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${accOptsFrom}</select></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte destination</label>
        <select id="ptrToInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${accOptsTo}</select></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Montant (€)</label>
        <input type="number" step="0.01" min="0.01" id="ptrAmountInput" value="${tr ? tr.amount : ''}" required class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" /></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Jour du mois</label>
        <input type="number" min="1" max="31" id="ptrDayInput" value="${tr ? tr.day : 5}" required class="w-full px-3 py-2 rounded-xl border border-slate-200" /></div>
      </div>
      <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
        <input type="checkbox" id="ptrSavingInput" ${!tr || tr.isSaving ? 'checked' : ''} class="rounded border-slate-300 text-indigo-600" />
        <span>Compter comme Placement / Épargne dans la synthèse</span></label>
      <div class="flex items-center justify-between pt-3 border-t border-slate-100">
        ${tr ? `<button type="button" onclick="deletePeriodicTransfer('${tr.id}')" class="text-xs text-rose-600 hover:underline font-semibold">Supprimer</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Enregistrer</button>
        </div>
      </div>
    </form>`);
}

function submitPeriodicTransferForm(event, editTrId) {
  event.preventDefault();
  const fromAccountId = document.getElementById('ptrFromInput').value;
  const toAccountId = document.getElementById('ptrToInput').value;
  if (fromAccountId === toAccountId) { showToast('Sélectionnez deux comptes différents.', 'error'); return; }
  const amount = Math.abs(parseFloat(document.getElementById('ptrAmountInput').value) || 0);
  const day = Math.max(1, Math.min(31, Number(document.getElementById('ptrDayInput').value) || 1));
  const isSaving = document.getElementById('ptrSavingInput').checked;

  const dupTr = state.periodicTransfers.find(t =>
    t.id !== editTrId && t.fromAccountId === fromAccountId && t.toAccountId === toAccountId && Math.abs((Number(t.amount) || 0) - amount) < 0.01);

  if (dupTr) {
    openModal(`
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-base font-bold text-amber-800">Virement périodique en doublon</h3>
        <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button></div>
      <p class="text-xs text-slate-600 mb-4">Un virement identique de <strong>${formatEuro(dupTr.amount)}</strong> (le ${dupTr.day}) existe déjà. Confirmer ?</p>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button onclick="openPeriodicTransferModal(${editTrId ? `'${editTrId}'` : 'null'})" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Retour</button>
        <button onclick="confirmPeriodicTransferSave(${editTrId ? `'${editTrId}'` : 'null'}, '${fromAccountId}', '${toAccountId}', ${amount}, ${day}, ${isSaving})" class="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold">Confirmer</button>
      </div>`);
    return;
  }
  confirmPeriodicTransferSave(editTrId, fromAccountId, toAccountId, amount, day, isSaving);
}

function confirmPeriodicTransferSave(editTrId, fromAccountId, toAccountId, amount, day, isSaving) {
  pushUndoSnapshot('Enregistrement virement périodique');
  if (editTrId) {
    const tr = state.periodicTransfers.find(t => t.id === editTrId);
    if (tr) Object.assign(tr, { fromAccountId, toAccountId, amount, day, isSaving });
  } else {
    state.periodicTransfers.push({ id: 'tr_' + Date.now(), fromAccountId, toAccountId, amount, day, isSaving, integratedMonths: {}, manuallyRemovedMonths: {} });
  }
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveState(); renderAll(); closeModal();
  showToast('Virement périodique enregistré dans la base.', 'success');
}

function deletePeriodicTransfer(trId) {
  pushUndoSnapshot('Suppression virement périodique');
  state.periodicTransfers = state.periodicTransfers.filter(t => t.id !== trId);
  saveState(); renderAll(); closeModal();
  showToast('Virement périodique supprimé.');
}

function openUnplannedModal() {
  const sum = computePeriodSummary();
  const checkingIds = new Set(state.accounts.filter(a => a.type === 'checking').map(a => a.id));
  const excludedSet = new Set(state.excludedUnplannedIds || []);

  const list = sum.periodTxs
    .filter(t => !t.sourceRecId && !isTransferTransaction(t) && !t.isProExpense)
    .filter(t => checkingIds.has(t.accountId) || t.isExceptional)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const rowsHtml = list.length
    ? list.map(tx => {
        const acc = state.accounts.find(a => a.id === tx.accountId);
        const amt = Number(tx.amount) || 0;
        const isExcluded = excludedSet.has(tx.id);
        return `<div class="flex items-center justify-between gap-2 p-2.5 rounded-xl border ${isExcluded ? 'border-slate-200 bg-slate-100/70 opacity-60' : 'border-slate-200 bg-slate-50/70'} text-xs">
          <div class="min-w-0"><div class="flex items-center gap-1.5">
            <span class="font-bold text-slate-800 truncate ${isExcluded ? 'line-through' : ''}">${escapeHtml(tx.label)}</span>
            ${tx.isExceptional ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">Excep.</span>' : ''}
            ${isExcluded ? '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-semibold">Hors calcul</span>' : ''}
          </div><div class="text-[11px] text-slate-500 mt-0.5">${formatDateFR(tx.date)} · ${acc ? escapeHtml(acc.name) : ''}</div></div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-bold ${amt >= 0 ? 'text-emerald-700' : 'text-rose-600'}">${formatEuro(amt)}</span>
            <button onclick="openAddTxModal('${tx.id}')" class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 font-medium">Modifier</button>
            ${isExcluded
              ? `<button onclick="toggleUnplannedInclusion('${tx.id}', true)" class="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 font-medium">Inclure</button>`
              : `<button onclick="toggleUnplannedInclusion('${tx.id}', false)" class="px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 font-medium">Suppr.</button>`}
          </div></div>`;
      }).join('')
    : '<p class="text-xs text-slate-400 italic py-4 text-center">Aucune dépense ou rentrée imprévue sur cette période.</p>';

  openModal(`
    <div class="flex items-center justify-between mb-3">
      <div><h3 class="text-base font-bold text-slate-900">Imprévus &amp; Opérations exceptionnelles</h3>
      <p class="text-xs text-slate-500">Hors virements compte à compte</p></div>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
    <div class="space-y-2 max-h-80 overflow-y-auto custom-scroll pr-1">${rowsHtml}</div>
    <div class="flex justify-end pt-3 mt-3 border-t border-slate-100">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Fermer</button>
    </div>`);
}

function toggleUnplannedInclusion(txId, include) {
  pushUndoSnapshot(include ? 'Réintégration au calcul imprévus' : 'Retrait du calcul imprévus');
  if (!Array.isArray(state.excludedUnplannedIds)) state.excludedUnplannedIds = [];
  if (include) {
    state.excludedUnplannedIds = state.excludedUnplannedIds.filter(id => id !== txId);
    showToast('Opération réintégrée dans le calcul.');
  } else if (!state.excludedUnplannedIds.includes(txId)) {
    state.excludedUnplannedIds.push(txId);
    showToast('Opération retirée du calcul (conservée dans le compte).');
  }
  saveState(); renderAll(); openUnplannedModal();
}
