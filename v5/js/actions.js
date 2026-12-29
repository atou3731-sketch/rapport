'use strict';

/* ==========================================================================
   BudgetFocus v5.0 — Actions : Navigation, modales & formulaires
   ========================================================================== */

function changeMonth(delta) {
  const [y, m] = state.currentMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const bounds = getMonthBounds(state.currentMonth);
  state.periodStart = bounds.start;
  state.periodEnd = bounds.end;
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveStateToDB().then(() => renderAll());
}

function updateSynthesisPeriod(startVal, endVal) {
  if (startVal) state.periodStart = startVal;
  if (endVal) state.periodEnd = endVal;
  if (state.periodStart && state.periodEnd && state.periodStart > state.periodEnd) {
    const tmp = state.periodStart;
    state.periodStart = state.periodEnd;
    state.periodEnd = tmp;
  }
  saveStateToDB().then(() => renderAll());
}

function resetSynthesisPeriodToCurrentMonth() {
  const bounds = getMonthBounds(state.currentMonth);
  state.periodStart = bounds.start;
  state.periodEnd = bounds.end;
  saveStateToDB().then(() => renderAll());
}

function selectAccount(accountId) {
  state.selectedAccountId = accountId;
  if (accountId === 'all') reconcileModeActive = false;
  saveStateToDB().then(() => renderAll());
}

function toggleShowReconciled(val) {
  state.showReconciled = !!val;
  saveStateToDB().then(() => renderAll());
}

function toggleAutoInsertEnabled(val) {
  state.autoInsertEnabled = !!val;
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveStateToDB().then(() => renderAll());
}

function updateAutoInsertDays(val) {
  state.autoInsertDays = Math.max(0, Math.min(31, Number(val) || 0));
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveStateToDB().then(() => renderAll());
}

async function runAutoInsertCheck() {
  if (!state.autoInsertEnabled) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const horizon = new Date(today);
  horizon.setDate(today.getDate() + (Number(state.autoInsertDays) || 3));
  const targetMonths = new Set([state.currentMonth, getCurrentYearMonth()]);
  let changed = false;

  for (const ym of targetMonths) {
    for (const rec of state.recurring) {
      if (!rec.integratedMonths) rec.integratedMonths = {};
      if (!rec.manuallyRemovedMonths) rec.manuallyRemovedMonths = {};
      if (rec.integratedMonths[ym] || rec.manuallyRemovedMonths[ym]) continue;
      if (state.transactions.some(t => t.sourceRecId === rec.id && t.date && t.date.startsWith(ym))) continue;
      const dueIso = buildMonthIsoDate(ym, rec.day);
      if (new Date(`${dueIso}T00:00:00`) <= horizon) {
        await integrateRecurringIntoAccount(rec, ym, dueIso, true);
        changed = true;
      }
    }
    for (const tr of state.periodicTransfers) {
      if (!tr.integratedMonths) tr.integratedMonths = {};
      if (!tr.manuallyRemovedMonths) tr.manuallyRemovedMonths = {};
      if (tr.integratedMonths[ym] || tr.manuallyRemovedMonths[ym]) continue;
      if (state.transactions.some(t => t.sourceTrId === tr.id && t.date && t.date.startsWith(ym))) continue;
      const dueIso = buildMonthIsoDate(ym, tr.day);
      if (new Date(`${dueIso}T00:00:00`) <= horizon) {
        await integrateTransferIntoAccounts(tr, ym, dueIso, true);
        changed = true;
      }
    }
  }
  if (changed) await saveStateToDB();
}

async function integrateRecurringIntoAccount(rec, ym, dateIso, silent = false) {
  if (!rec.integratedMonths) rec.integratedMonths = {};
  const existingTx = state.transactions.find(t =>
    (rec.integratedMonths[ym] && t.id === rec.integratedMonths[ym]) ||
    (t.sourceRecId === rec.id && t.date && t.date.startsWith(ym)));
  if (existingTx) { rec.integratedMonths[ym] = existingTx.id; return; }
  const acc = state.accounts.find(a => a.id === rec.accountId);
  if (!acc) return;
  const signedAmount = rec.type === 'income' ? Math.abs(Number(rec.amount) || 0) : -Math.abs(Number(rec.amount) || 0);
  const txId = 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  const tx = {
    id: txId, accountId: acc.id, date: dateIso, label: normalizeUpper(rec.label),
    amount: signedAmount, cleared: false, reconciled: false,
    isProExpense: isKnownProLabel(rec.label), isExceptional: false, sourceRecId: rec.id
  };
  state.transactions.push(tx);
  await dbPut(STORE_NAMES.transactions, tx);
  acc.balance = Number(((Number(acc.balance) || 0) + signedAmount).toFixed(2));
  await dbPut(STORE_NAMES.accounts, acc);
  rec.integratedMonths[ym] = txId;
  await dbPut(STORE_NAMES.recurring, rec);
  if (!silent) showToast(`Opération intégrée dans ${acc.name}`, 'success');
}

async function removeRecurringFromAccount(rec, ym) {
  if (!rec.integratedMonths) rec.integratedMonths = {};
  const linkedTxId = rec.integratedMonths[ym];
  const cleanLabel = normalizeUpper(rec.label).trim();
  const expectedSigned = rec.type === 'income' ? Math.abs(Number(rec.amount) || 0) : -Math.abs(Number(rec.amount) || 0);
  const matchingTxs = state.transactions.filter(t =>
    (linkedTxId && t.id === linkedTxId) ||
    (t.sourceRecId === rec.id && t.date && t.date.startsWith(ym)) ||
    (t.accountId === rec.accountId && t.date && t.date.startsWith(ym) && normalizeUpper(t.label).trim() === cleanLabel && Math.abs((Number(t.amount) || 0) - expectedSigned) < 0.01));
  for (const removed of matchingTxs) {
    const acc = state.accounts.find(a => a.id === removed.accountId);
    if (acc) {
      acc.balance = Number(((Number(acc.balance) || 0) - (Number(removed.amount) || 0)).toFixed(2));
      await dbPut(STORE_NAMES.accounts, acc);
    }
    await dbDelete(STORE_NAMES.transactions, removed.id);
  }
  state.transactions = state.transactions.filter(t => !matchingTxs.includes(t));
  delete rec.integratedMonths[ym];
  await dbPut(STORE_NAMES.recurring, rec);
  showToast('Opération retirée du compte.');
}

async function toggleRecurringIntegration(recId, checked, targetYm = state.currentMonth) {
  const rec = state.recurring.find(r => r.id === recId);
  if (!rec) return;
  pushUndoSnapshot(`${checked ? 'Intégration' : 'Retrait'} ${rec.label}`);
  if (!rec.manuallyRemovedMonths) rec.manuallyRemovedMonths = {};
  if (checked) {
    delete rec.manuallyRemovedMonths[targetYm];
    await integrateRecurringIntoAccount(rec, targetYm, buildMonthIsoDate(targetYm, rec.day), false);
  } else {
    rec.manuallyRemovedMonths[targetYm] = true;
    await removeRecurringFromAccount(rec, targetYm);
  }
  await saveStateToDB();
  renderAll();
}

async function integrateTransferIntoAccounts(tr, ym, dateIso, silent = false) {
  if (!tr.integratedMonths) tr.integratedMonths = {};
  const existingTrTxs = state.transactions.filter(t =>
    (tr.integratedMonths[ym] && t.transferGroupId === tr.integratedMonths[ym]) ||
    (t.sourceTrId === tr.id && t.date && t.date.startsWith(ym)));
  if (existingTrTxs.length) { tr.integratedMonths[ym] = existingTrTxs[0].transferGroupId || existingTrTxs[0].id; return; }
  const fromAcc = state.accounts.find(a => a.id === tr.fromAccountId);
  const toAcc = state.accounts.find(a => a.id === tr.toAccountId);
  if (!fromAcc || !toAcc) return;
  const amt = Math.abs(Number(tr.amount) || 0);
  const groupId = 'trg_' + Date.now();
  const label = normalizeUpper(`VIR ${fromAcc.name} -> ${toAcc.name}`);
  const tx1 = { id: 'tx_' + Date.now() + '_a', accountId: fromAcc.id, date: dateIso, label, amount: -amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId, sourceTrId: tr.id };
  const tx2 = { id: 'tx_' + Date.now() + '_b', accountId: toAcc.id, date: dateIso, label, amount: amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId, sourceTrId: tr.id };
  state.transactions.push(tx1, tx2);
  await dbPut(STORE_NAMES.transactions, tx1);
  await dbPut(STORE_NAMES.transactions, tx2);
  fromAcc.balance = Number(((Number(fromAcc.balance) || 0) - amt).toFixed(2));
  toAcc.balance = Number(((Number(toAcc.balance) || 0) + amt).toFixed(2));
  await dbPut(STORE_NAMES.accounts, fromAcc);
  await dbPut(STORE_NAMES.accounts, toAcc);
  tr.integratedMonths[ym] = groupId;
  await dbPut(STORE_NAMES.transfers, tr);
  if (!silent) showToast('Virement intégré dans les deux comptes.', 'success');
}

async function removeTransferFromAccounts(tr, ym) {
  if (!tr.integratedMonths) tr.integratedMonths = {};
  const groupId = tr.integratedMonths[ym];
  const matching = state.transactions.filter(t =>
    (groupId && t.transferGroupId === groupId) ||
    (t.sourceTrId === tr.id && t.date && t.date.startsWith(ym)));
  for (const tx of matching) {
    const acc = state.accounts.find(a => a.id === tx.accountId);
    if (acc) {
      acc.balance = Number(((Number(acc.balance) || 0) - (Number(tx.amount) || 0)).toFixed(2));
      await dbPut(STORE_NAMES.accounts, acc);
    }
    await dbDelete(STORE_NAMES.transactions, tx.id);
  }
  state.transactions = state.transactions.filter(t => !matching.includes(t));
  delete tr.integratedMonths[ym];
  await dbPut(STORE_NAMES.transfers, tr);
  showToast('Virement retiré des comptes.');
}

async function togglePeriodicTransfer(trId, checked, targetYm = state.currentMonth) {
  const tr = state.periodicTransfers.find(t => t.id === trId);
  if (!tr) return;
  pushUndoSnapshot(`${checked ? 'Intégration' : 'Retrait'} virement périodique`);
  if (!tr.manuallyRemovedMonths) tr.manuallyRemovedMonths = {};
  if (checked) {
    delete tr.manuallyRemovedMonths[targetYm];
    await integrateTransferIntoAccounts(tr, targetYm, buildMonthIsoDate(targetYm, tr.day), false);
  } else {
    tr.manuallyRemovedMonths[targetYm] = true;
    await removeTransferFromAccounts(tr, targetYm);
  }
  await saveStateToDB();
  renderAll();
}

function isTransferTransaction(tx) {
  if (!tx) return false;
  if (tx.transferGroupId || tx.sourceTrId) return true;
  const lbl = normalizeUpper(tx.label).trim();
  return lbl.startsWith('VIR ') && lbl.includes('->');
}

function isTxInSynthesisPeriod(tx) {
  if (!tx || !tx.date) return false;
  const bounds = getMonthBounds(state.currentMonth);
  const start = state.periodStart || bounds.start;
  const end = state.periodEnd || bounds.end;
  return tx.date >= start && tx.date <= end;
}

function computePeriodSummary() {
  const ym = state.currentMonth;
  const bounds = getMonthBounds(ym);
  const start = state.periodStart || bounds.start;
  const end = state.periodEnd || bounds.end;
  const periodTxs = state.transactions.filter(isTxInSynthesisPeriod);
  const excludedSet = new Set(state.excludedUnplannedIds || []);

  const incomeRecs = state.recurring.filter(r => r.type === 'income');
  const plannedIncome = incomeRecs.reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
  const actualScheduledIncome = incomeRecs.reduce((s, r) => {
    const linkedTx = periodTxs.find(t => t.sourceRecId === r.id);
    if (linkedTx) return s + Math.abs(Number(linkedTx.amount) || 0);
    if (r.integratedMonths && r.integratedMonths[ym] && start <= buildMonthIsoDate(ym, r.day) && buildMonthIsoDate(ym, r.day) <= end) {
      return s + Math.abs(Number(r.amount) || 0);
    }
    return s;
  }, 0);

  const savingRecs = state.recurring.filter(r => r.type === 'saving');
  const savingTransfers = state.periodicTransfers.filter(tr => tr.isSaving);
  const plannedSavings = savingRecs.reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0)
    + savingTransfers.reduce((s, tr) => s + Math.abs(Number(tr.amount) || 0), 0);

  let actualSavings = 0;
  savingRecs.forEach(r => {
    const linkedTx = periodTxs.find(t => t.sourceRecId === r.id);
    actualSavings += linkedTx ? Math.abs(Number(linkedTx.amount) || 0) : Math.abs(Number(r.amount) || 0);
  });
  savingTransfers.forEach(tr => {
    const linkedTx = periodTxs.find(t => t.sourceTrId === tr.id && t.amount < 0);
    actualSavings += linkedTx ? Math.abs(Number(linkedTx.amount) || 0) : Math.abs(Number(tr.amount) || 0);
  });

  const fixedRecs = state.recurring.filter(r => r.type === 'fixed');
  const plannedFixed = fixedRecs.reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
  let actualFixed = 0;
  fixedRecs.forEach(r => {
    const linkedTx = periodTxs.find(t => t.sourceRecId === r.id);
    actualFixed += linkedTx ? Math.abs(Number(linkedTx.amount) || 0) : Math.abs(Number(r.amount) || 0);
  });

  const exceptionalExpenses = periodTxs
    .filter(t => t.amount < 0 && t.isExceptional && !t.isProExpense && !isTransferTransaction(t) && !excludedSet.has(t.id))
    .reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0);

  const checkingIds = new Set(state.accounts.filter(a => a.type === 'checking').map(a => a.id));
  const unplannedCandidates = periodTxs.filter(t =>
    !t.sourceRecId && !isTransferTransaction(t) && !t.isProExpense && !excludedSet.has(t.id)
    && (checkingIds.has(t.accountId) || t.isExceptional));
  const unplannedAndExcepNet = Number(unplannedCandidates.reduce((s, t) => s + (Number(t.amount) || 0), 0).toFixed(2));

  const cbAccounts = state.accounts.filter(a => a.type === 'card');
  const encoursCB = cbAccounts.reduce((s, a) => s + Math.max(0, -(Number(a.balance) || 0)), 0);
  const checkingAccounts = state.accounts.filter(a => a.type === 'checking');
  const checkingBalance = checkingAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);

  const totalLine1 = plannedIncome - plannedSavings - plannedFixed - exceptionalExpenses;
  const totalLine2 = actualScheduledIncome - actualSavings - actualFixed + unplannedAndExcepNet - encoursCB;
  const resteAVivre = checkingBalance - encoursCB;

  return { start, end, periodTxs, plannedIncome, plannedSavings, plannedFixed, exceptionalExpenses,
    totalLine1, actualScheduledIncome, actualSavings, actualFixed, unplannedAndExcepNet,
    encoursCB, totalLine2, checkingBalance, resteAVivre };
}

function buildBalanceEvolutionSvg(sum) {
  const start = sum.start;
  const end = sum.end;
  const relevantAccounts = state.selectedAccountId === 'all' ? state.accounts : state.accounts.filter(a => a.id === state.selectedAccountId);
  const accIds = new Set(relevantAccounts.map(a => a.id));
  const currentTotal = relevantAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);

  const txsAfterStart = state.transactions
    .filter(t => accIds.has(t.accountId) && t.date && t.date >= start)
    .sort((a, b) => a.date.localeCompare(b.date));
  const netSinceStart = txsAfterStart.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  let runningBalance = Number((currentTotal - netSinceStart).toFixed(2));

  const txsInPeriod = txsAfterStart.filter(t => t.date <= end);
  const dailyDelta = new Map();
  txsInPeriod.forEach(t => { dailyDelta.set(t.date, (dailyDelta.get(t.date) || 0) + (Number(t.amount) || 0)); });

  const points = [{ date: start, balance: runningBalance }];
  Array.from(dailyDelta.keys()).sort().forEach(d => {
    runningBalance = Number((runningBalance + dailyDelta.get(d)).toFixed(2));
    if (d === start) { points[0].balance = runningBalance; } else { points.push({ date: d, balance: runningBalance }); }
  });
  if (points[points.length - 1].date !== end) { points.push({ date: end, balance: runningBalance }); }

  const endBalance = points[points.length - 1].balance;
  const isPositive = endBalance >= 0;
  const strokeColor = isPositive ? '#059669' : '#e11d48';
  const fillColor = isPositive ? '#d1fae5' : '#ffe4e6';
  const textColor = isPositive ? 'text-emerald-700' : 'text-rose-600';

  const vals = points.map(p => p.balance);
  const minVal = Math.min(...vals, 0);
  const maxVal = Math.max(...vals, 1);
  const span = (maxVal - minVal) || 1;
  const w = 220, h = 58, padX = 6, padY = 8;

  const coords = points.map((pt, idx) => {
    const x = points.length === 1 ? w / 2 : padX + (idx / (points.length - 1)) * (w - padX * 2);
    const y = h - padY - ((pt.balance - minVal) / span) * (h - padY * 2);
    return { x: x.toFixed(1), y: y.toFixed(1) };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${h - padY} L ${coords[0].x} ${h - padY} Z`;
  const zeroY = (h - padY - ((0 - minVal) / span) * (h - padY * 2)).toFixed(1);

  return `
    <div class="flex flex-col gap-1">
      <div class="flex items-center justify-between text-[11px]">
        <span class="text-slate-500">Début : <strong>${formatEuro(points[0].balance)}</strong></span>
        <span class="font-bold ${textColor}">Fin : ${formatEuro(endBalance)}</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" class="w-full h-14 overflow-visible">
        <line x1="${padX}" y1="${zeroY}" x2="${w - padX}" y2="${zeroY}" stroke="#cbd5e1" stroke-dasharray="2 2" stroke-width="1" />
        <path d="${areaPath}" fill="${fillColor}" opacity="0.65" />
        <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        ${coords.map(c => `<circle cx="${c.x}" cy="${c.y}" r="2.3" fill="${strokeColor}" />`).join('')}
      </svg>
      <div class="flex items-center justify-between text-[10px] text-slate-400">
        <span>${formatDateFR(start)}</span><span>${formatDateFR(end)}</span>
      </div>
    </div>`;
}

/* ------------------------- Auto-complétion ------------------------- */

function rememberProLabel(label, isPro) {
  const clean = normalizeUpper(label).trim();
  if (!clean) return;
  if (!Array.isArray(state.proLabels)) state.proLabels = [];
  const idx = state.proLabels.indexOf(clean);
  if (isPro && idx === -1) state.proLabels.push(clean);
  else if (!isPro && idx !== -1) state.proLabels.splice(idx, 1);
}

function isKnownProLabel(label) {
  const clean = normalizeUpper(label).trim();
  return Array.isArray(state.proLabels) && state.proLabels.includes(clean);
}

function getKnownLabels() {
  const set = new Set();
  (state.proLabels || []).forEach(l => { if (l) set.add(normalizeUpper(l).trim()); });
  state.transactions.forEach(t => { if (t.label) set.add(normalizeUpper(t.label).trim()); });
  state.recurring.forEach(r => { if (r.label) set.add(normalizeUpper(r.label).trim()); });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
}

function getMatchingLabels(query) {
  const q = normalizeUpper(query).trim();
  if (!q) return [];
  const all = getKnownLabels();
  const startsWith = all.filter(l => l.startsWith(q));
  const contains = all.filter(l => !l.startsWith(q) && l.includes(q));
  return [...startsWith, ...contains].slice(0, 8);
}

function handleLabelInput(inputEl, listId, proCheckboxId = null) {
  const start = inputEl.selectionStart;
  const end = inputEl.selectionEnd;
  inputEl.value = normalizeUpper(inputEl.value);
  if (start !== null && end !== null) inputEl.setSelectionRange(start, end);
  if (proCheckboxId) {
    const cb = document.getElementById(proCheckboxId);
    if (cb && isKnownProLabel(inputEl.value)) cb.checked = true;
  }
  autocompleteActiveIndex = 0;
  renderAutocompleteDropdown(inputEl, listId, proCheckboxId);
}

function renderAutocompleteDropdown(inputEl, listId, proCheckboxId = null) {
  const listEl = document.getElementById(listId);
  if (!listEl) return;
  const q = normalizeUpper(inputEl.value).trim();
  const matches = getMatchingLabels(q);
  if (!matches.length) { listEl.classList.add('hidden'); listEl.innerHTML = ''; return; }
  if (autocompleteActiveIndex >= matches.length) autocompleteActiveIndex = 0;

  listEl.innerHTML = matches.map((lbl, idx) => {
    const isPro = isKnownProLabel(lbl);
    const activeCls = idx === autocompleteActiveIndex ? 'bg-indigo-50 text-indigo-900 font-semibold' : 'text-slate-700 hover:bg-slate-50';
    const highlighted = lbl.startsWith(q)
      ? `<span class="underline decoration-indigo-500 font-bold">${escapeHtml(lbl.slice(0, q.length))}</span>${escapeHtml(lbl.slice(q.length))}`
      : escapeHtml(lbl);
    return `<button type="button" onmousedown="event.preventDefault(); applyAutocompleteChoice('${inputEl.id}', '${listId}', '${escapeHtml(lbl)}', ${proCheckboxId ? `'${proCheckboxId}'` : 'null'})" class="w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 ${activeCls}">
      <span class="truncate">${highlighted}</span>
      ${isPro ? '<span class="shrink-0 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">Frais pro</span>' : ''}
    </button>`;
  }).join('');
  listEl.classList.remove('hidden');
}

function handleLabelKeydown(event, inputEl, listId, proCheckboxId = null) {
  const listEl = document.getElementById(listId);
  const matches = getMatchingLabels(inputEl.value);
  if (!listEl || listEl.classList.contains('hidden') || !matches.length) return;

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    autocompleteActiveIndex = (autocompleteActiveIndex + 1) % matches.length;
    renderAutocompleteDropdown(inputEl, listId, proCheckboxId);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    autocompleteActiveIndex = (autocompleteActiveIndex - 1 + matches.length) % matches.length;
    renderAutocompleteDropdown(inputEl, listId, proCheckboxId);
  } else if (event.key === 'Tab' || event.key === 'Enter') {
    const chosen = matches[autocompleteActiveIndex] || matches[0];
    if (chosen && normalizeUpper(inputEl.value).trim() !== chosen) {
      event.preventDefault();
      applyAutocompleteChoice(inputEl.id, listId, chosen, proCheckboxId);
    } else { listEl.classList.add('hidden'); }
  } else if (event.key === 'Escape') {
    listEl.classList.add('hidden');
  }
}

function applyAutocompleteChoice(inputId, listId, value, proCheckboxId = null) {
  const inputEl = document.getElementById(inputId);
  const listEl = document.getElementById(listId);
  if (inputEl) { inputEl.value = normalizeUpper(value); inputEl.focus(); }
  if (proCheckboxId) {
    const cb = document.getElementById(proCheckboxId);
    if (cb) cb.checked = isKnownProLabel(value);
  }
  if (listEl) listEl.classList.add('hidden');
}

/* ------------------------- Rapprochement ------------------------- */

async function updateReconcileDraft(accId, field, value) {
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  const rec = state.reconciliationsDb[accId];
  if (!rec) return;
  if (field === 'statementBalance') {
    const parsed = parseFloat(String(value).replace(',', '.'));
    rec.statementBalance = isNaN(parsed) ? 0 : parsed;
  } else if (field === 'statementDate') {
    rec.statementDate = value;
  }
  await dbPut(STORE_NAMES.reconciliations, rec);
  renderReconcileTab();
}

function toggleReconcileMode(active) {
  reconcileModeActive = !!active;
  renderAll();
}

async function toggleTxCleared(txId, checked) {
  if (!reconcileModeActive) return;
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;
  tx.cleared = !!checked;
  await dbPut(STORE_NAMES.transactions, tx);
  renderAll();
}

async function toggleAllTxCleared(checked) {
  if (!reconcileModeActive || state.selectedAccountId === 'all') return;
  const targetTxs = state.transactions.filter(t => t.accountId === state.selectedAccountId && !t.reconciled);
  if (!targetTxs.length) return;
  for (const t of targetTxs) {
    t.cleared = !!checked;
    await dbPut(STORE_NAMES.transactions, t);
  }
  renderAll();
  showToast(checked ? `${targetTxs.length} opération(s) pointée(s).` : 'Toutes dépointées.');
}

async function executeReconciliation() {
  const acc = state.accounts.find(a => a.id === state.selectedAccountId);
  if (!acc) return;
  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  const recRecord = state.reconciliationsDb[acc.id];
  const targetBal = parseFloat(document.getElementById('recStatementBalance')?.value ?? recRecord.statementBalance);
  if (isNaN(targetBal)) { showToast('Veuillez saisir le solde du relevé.', 'error'); return; }
  const clearedTxs = state.transactions.filter(t => t.accountId === acc.id && !t.reconciled && t.cleared);
  if (!clearedTxs.length) { showToast('Cochez au moins une opération pointée.', 'error'); return; }

  pushUndoSnapshot(`Rapprochement ${acc.name}`);
  const dateVal = new Date().toISOString().slice(0, 10);
  for (const t of clearedTxs) {
    t.reconciled = true;
    await dbPut(STORE_NAMES.transactions, t);
  }
  recRecord.lastReconcileDate = dateVal;
  recRecord.lastReconcileBalance = Number(targetBal.toFixed(2));
  recRecord.statementDate = dateVal;
  recRecord.statementBalance = Number(targetBal.toFixed(2));
  recRecord.history.push({ date: dateVal, balance: Number(targetBal.toFixed(2)), txCount: clearedTxs.length });
  await dbPut(STORE_NAMES.reconciliations, recRecord);
  acc.lastReconcileDate = dateVal;
  acc.lastReconcileBalance = Number(targetBal.toFixed(2));
  await dbPut(STORE_NAMES.accounts, acc);
  reconcileModeActive = false;
  await saveStateToDB();
  renderAll();
  showToast(`${clearedTxs.length} opération(s) rapprochée(s).`, 'success');
}

/* ------------------------- Opérations ------------------------- */

async function toggleTxFlag(txId, field, checked) {
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;
  pushUndoSnapshot('Modification indicateur');
  tx[field] = !!checked;
  if (field === 'isProExpense') rememberProLabel(tx.label, tx.isProExpense);
  await dbPut(STORE_NAMES.transactions, tx);
  renderAll();
}

async function deleteTx(txId) {
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;
  if (tx.reconciled) {
    openModal(`
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-base font-bold text-slate-900">Supprimer une opération rapprochée</h3>
        <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
      </div>
      <p class="text-xs text-slate-600 mb-4">L'opération <strong>${escapeHtml(tx.label)}</strong> est déjà rapprochée. Modifier le solde du compte ?</p>
      <div class="flex justify-end gap-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
        <button onclick="executeDeleteTx('${tx.id}', false); closeModal();" class="px-4 py-2 rounded-xl bg-slate-100 text-xs font-semibold">Sans modifier</button>
        <button onclick="executeDeleteTx('${tx.id}', true); closeModal();" class="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold">Et réajuster</button>
      </div>`);
    return;
  }
  await executeDeleteTx(txId, true);
}

async function executeDeleteTx(txId, adjustBalance = true) {
  const idx = state.transactions.findIndex(t => t.id === txId);
  if (idx === -1) return;
  pushUndoSnapshot('Suppression opération');
  const tx = state.transactions[idx];
  const acc = state.accounts.find(a => a.id === tx.accountId);
  if (acc && adjustBalance) {
    acc.balance = Number(((Number(acc.balance) || 0) - (Number(tx.amount) || 0)).toFixed(2));
    await dbPut(STORE_NAMES.accounts, acc);
  }
  if (tx.sourceRecId) {
    const rec = state.recurring.find(r => r.id === tx.sourceRecId);
    const ym = tx.date ? tx.date.slice(0, 7) : state.currentMonth;
    if (rec && rec.integratedMonths) {
      delete rec.integratedMonths[ym];
      await dbPut(STORE_NAMES.recurring, rec);
    }
  }
  state.transactions.splice(idx, 1);
  await dbDelete(STORE_NAMES.transactions, txId);
  renderAll();
  showToast(adjustBalance ? 'Opération supprimée et solde réajusté.' : 'Opération supprimée.');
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
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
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
          <button type="button" onclick="shiftTxModalDate(-1)" class="px-2.5 py-2 rounded-xl border border-slate-200 font-bold">−</button>
          <input type="date" id="txDateInput" value="${defaultDate}" required class="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs" />
          <button type="button" onclick="shiftTxModalDate(1)" class="px-2.5 py-2 rounded-xl border border-slate-200 font-bold">+</button>
        </div></div>
      </div>
      <div class="relative"><label class="block text-xs font-semibold text-slate-600 mb-1">Libellé (MAJUSCULES)</label>
      <input type="text" id="txLabelInput" value="${editingTx ? escapeHtml(editingTx.label) : ''}" oninput="handleLabelInput(this, 'txLabelSuggestions', 'txProInput')" onkeydown="handleLabelKeydown(event, this, 'txLabelSuggestions', 'txProInput')" autocomplete="off" required class="w-full px-3 py-2 rounded-xl border border-slate-200 uppercase font-medium" />
      <div id="txLabelSuggestions" class="hidden absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 max-h-44 overflow-y-auto"></div></div>
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Montant (€)</label>
      <input type="number" step="0.01" min="0.01" id="txAmountInput" value="${absAmount}" required class="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold" /></div>
      <div class="flex flex-wrap items-center gap-4">
        <label class="inline-flex items-center gap-2 text-xs cursor-pointer"><input type="checkbox" id="txProInput" ${editingTx && editingTx.isProExpense ? 'checked' : ''} class="rounded border-slate-300 text-amber-600" /><span>Frais pro remboursés</span></label>
        <label class="inline-flex items-center gap-2 text-xs cursor-pointer"><input type="checkbox" id="txExcepInput" ${editingTx && editingTx.isExceptional ? 'checked' : ''} class="rounded border-slate-300 text-rose-600" /><span>Dépense exceptionnelle</span></label>
      </div>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Fermer</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">${editingTx ? 'Enregistrer' : 'Ajouter'}</button>
      </div>
    </form>`);
  setTimeout(() => {
    if (editingTx) document.getElementById('txLabelInput')?.focus();
    else document.getElementById('txDateInput')?.focus();
  }, 40);
}

async function submitTxForm(event, editTxId) {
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
      if (oldAcc) {
        oldAcc.balance = Number(((Number(oldAcc.balance) || 0) - (Number(tx.amount) || 0)).toFixed(2));
        await dbPut(STORE_NAMES.accounts, oldAcc);
      }
      tx.accountId = accountId; tx.date = dateVal; tx.label = labelVal;
      tx.amount = signedAmt; tx.isProExpense = isPro; tx.isExceptional = isExcep;
      await dbPut(STORE_NAMES.transactions, tx);
      const newAcc = state.accounts.find(a => a.id === accountId);
      if (newAcc) {
        newAcc.balance = Number(((Number(newAcc.balance) || 0) + signedAmt).toFixed(2));
        await dbPut(STORE_NAMES.accounts, newAcc);
      }
    }
    closeModal();
    showToast('Opération modifiée.', 'success');
  } else {
    const tx = {
      id: 'tx_' + Date.now(), accountId, date: dateVal, label: labelVal, amount: signedAmt,
      cleared: false, reconciled: false, isProExpense: isPro, isExceptional: isExcep
    };
    state.transactions.push(tx);
    await dbPut(STORE_NAMES.transactions, tx);
    const acc = state.accounts.find(a => a.id === accountId);
    if (acc) {
      acc.balance = Number(((Number(acc.balance) || 0) + signedAmt).toFixed(2));
      await dbPut(STORE_NAMES.accounts, acc);
    }
    showToast('Opération ajoutée.', 'success');
    openAddTxModal(null);
  }
  await saveStateToDB();
  renderAll();
}

/* ------------------------- Comptes ------------------------- */

function openAccountModal(editAccId = null) {
  const acc = editAccId ? state.accounts.find(a => a.id === editAccId) : null;
  const checkingParents = state.accounts.filter(a => a.type === 'checking' && a.id !== editAccId);
  const parentOpts = checkingParents.map(p => `<option value="${p.id}" ${acc && acc.parentAccountId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');

  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">${acc ? 'Modifier le compte' : 'Nouveau compte / Carte CB'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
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
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte parent</label>
        <select id="accParentInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${parentOpts}</select></div>
        <div><label class="block text-xs font-semibold text-slate-600 mb-1">Jour régul.</label>
        <input type="number" min="1" max="31" id="accSettleDayInput" value="${acc ? (acc.settlementDay || 28) : 28}" class="w-full px-3 py-2 rounded-xl border border-slate-200" /></div>
      </div>
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Couleur</label>
      <div class="flex items-center gap-2 flex-wrap">
        ${ACCOUNT_COLORS.map(c => `<button type="button" onclick="document.getElementById('accColorInput').value='${c}'" class="w-7 h-7 rounded-full border-2 border-white shadow-sm ring-1 ring-slate-300 cursor-pointer" style="background:${c}"></button>`).join('')}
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

async function submitAccountForm(event, editAccId) {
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
    if (acc) {
      Object.assign(acc, { name, type, balance, parentAccountId, settlementDay, color });
      await dbPut(STORE_NAMES.accounts, acc);
    }
  } else {
    const newId = 'acc_' + Date.now();
    const newAcc = {
      id: newId, name, type, balance, parentAccountId, settlementDay, color,
      lastReconcileDate: `${state.currentMonth}-01`, lastReconcileBalance: balance
    };
    state.accounts.push(newAcc);
    await dbPut(STORE_NAMES.accounts, newAcc);
    state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
    const recRecord = state.reconciliationsDb[newId];
    await dbPut(STORE_NAMES.reconciliations, recRecord);
  }
  closeModal();
  await saveStateToDB();
  renderAll();
  showToast('Compte enregistré.', 'success');
}

async function deleteCurrentAccount(accId) {
  if (state.accounts.length <= 1) { showToast('Impossible de supprimer le dernier compte.', 'error'); return; }
  pushUndoSnapshot('Suppression compte');
  state.accounts = state.accounts.filter(a => a.id !== accId);
  state.transactions = state.transactions.filter(t => t.accountId !== accId);
  if (state.reconciliationsDb) delete state.reconciliationsDb[accId];
  if (state.selectedAccountId === accId) state.selectedAccountId = 'all';
  await dbDelete(STORE_NAMES.accounts, accId);
  await dbDelete(STORE_NAMES.reconciliations, accId);
  // Supprimer aussi les transactions de ce compte dans IndexedDB
  const accountTxs = await dbGetAll(STORE_NAMES.transactions);
  for (const tx of accountTxs) {
    if (tx.accountId === accId) await dbDelete(STORE_NAMES.transactions, tx.id);
  }
  closeModal();
  await saveStateToDB();
  renderAll();
  showToast('Compte supprimé.', 'success');
}

/* ------------------------- Échéances récurrentes ------------------------- */

function openRecurringModal(type, editRecId = null) {
  const rec = editRecId ? state.recurring.find(r => r.id === editRecId) : null;
  const accOpts = state.accounts.map(a => `<option value="${a.id}" ${rec && rec.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');
  const titles = { income: 'Revenu prévu', saving: 'Placement / Épargne', fixed: 'Prélèvement fixe' };

  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">${rec ? 'Modifier' : 'Ajouter'} — ${titles[type] || 'Échéance'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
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
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte</label>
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

async function submitRecurringForm(event, type, editRecId) {
  if (event) event.preventDefault();
  const label = normalizeUpper(document.getElementById('recLabelInput').value).trim();
  const amount = Math.abs(parseFloat(document.getElementById('recAmountInput').value) || 0);
  const day = Math.max(1, Math.min(31, Number(document.getElementById('recDayInput').value) || 1));
  const accountId = document.getElementById('recAccountInput').value;

  pushUndoSnapshot(editRecId ? `Modification ${label}` : `Ajout ${label}`);
  if (editRecId) {
    const rec = state.recurring.find(r => r.id === editRecId);
    if (rec) {
      Object.assign(rec, { label, amount, day, accountId });
      await dbPut(STORE_NAMES.recurring, rec);
    }
  } else {
    const rec = { id: 'rec_' + Date.now(), type, label, amount, day, accountId, integratedMonths: {}, manuallyRemovedMonths: {} };
    state.recurring.push(rec);
    await dbPut(STORE_NAMES.recurring, rec);
  }
  if (state.autoInsertEnabled) await runAutoInsertCheck();
  closeModal();
  await saveStateToDB();
  renderAll();
  showToast('Échéance enregistrée.', 'success');
}

async function deleteRecurring(recId) {
  pushUndoSnapshot('Suppression échéance');
  state.recurring = state.recurring.filter(r => r.id !== recId);
  await dbDelete(STORE_NAMES.recurring, recId);
  closeModal();
  await saveStateToDB();
  renderAll();
  showToast('Échéance supprimée.', 'success');
}

/* ------------------------- Virements ------------------------- */

function openTransferModal() {
  const accOpts = state.accounts.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('');
  const todayIso = lastUsedTxDate || buildMonthIsoDate(state.currentMonth, new Date().getDate());
  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">Virement ponctuel</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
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
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Exécuter</button>
      </div>
    </form>`);
}

async function submitOneTimeTransfer(event) {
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
  const tx1 = { id: 'tx_' + Date.now() + '_1', accountId: fromAcc.id, date: dateVal, label, amount: -amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId };
  const tx2 = { id: 'tx_' + Date.now() + '_2', accountId: toAcc.id, date: dateVal, label, amount: amt, cleared: false, reconciled: false, isProExpense: false, isExceptional: false, transferGroupId: groupId };
  state.transactions.push(tx1, tx2);
  await dbPut(STORE_NAMES.transactions, tx1);
  await dbPut(STORE_NAMES.transactions, tx2);
  fromAcc.balance = Number(((Number(fromAcc.balance) || 0) - amt).toFixed(2));
  toAcc.balance = Number(((Number(toAcc.balance) || 0) + amt).toFixed(2));
  await dbPut(STORE_NAMES.accounts, fromAcc);
  await dbPut(STORE_NAMES.accounts, toAcc);
  closeModal();
  await saveStateToDB();
  renderAll();
  showToast('Virement effectué.', 'success');
}

function openPeriodicTransferModal(editTrId = null) {
  const tr = editTrId ? state.periodicTransfers.find(t => t.id === editTrId) : null;
  const accOptsFrom = state.accounts.map(a => `<option value="${a.id}" ${tr && tr.fromAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');
  const accOptsTo = state.accounts.map(a => `<option value="${a.id}" ${tr && tr.toAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');

  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">${tr ? 'Modifier le virement périodique' : 'Nouveau virement périodique'}</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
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
      <label class="inline-flex items-center gap-2 text-xs cursor-pointer">
        <input type="checkbox" id="ptrSavingInput" ${!tr || tr.isSaving ? 'checked' : ''} class="rounded border-slate-300 text-indigo-600" />
        <span>Compter comme Placement / Épargne</span>
      </label>
      <div class="flex items-center justify-between pt-3 border-t border-slate-100">
        ${tr ? `<button type="button" onclick="deletePeriodicTransfer('${tr.id}')" class="text-xs text-rose-600 hover:underline font-semibold">Supprimer</button>` : '<span></span>'}
        <div class="flex gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Enregistrer</button>
        </div>
      </div>
    </form>`);
}

async function submitPeriodicTransferForm(event, editTrId) {
  event.preventDefault();
  const fromAccountId = document.getElementById('ptrFromInput').value;
  const toAccountId = document.getElementById('ptrToInput').value;
  if (fromAccountId === toAccountId) { showToast('Sélectionnez deux comptes différents.', 'error'); return; }
  const amount = Math.abs(parseFloat(document.getElementById('ptrAmountInput').value) || 0);
  const day = Math.max(1, Math.min(31, Number(document.getElementById('ptrDayInput').value) || 1));
  const isSaving = document.getElementById('ptrSavingInput').checked;

  pushUndoSnapshot('Enregistrement virement périodique');
  if (editTrId) {
    const tr = state.periodicTransfers.find(t => t.id === editTrId);
    if (tr) {
      Object.assign(tr, { fromAccountId, toAccountId, amount, day, isSaving });
      await dbPut(STORE_NAMES.transfers, tr);
    }
  } else {
    const tr = { id: 'tr_' + Date.now(), fromAccountId, toAccountId, amount, day, isSaving, integratedMonths: {}, manuallyRemovedMonths: {} };
    state.periodicTransfers.push(tr);
    await dbPut(STORE_NAMES.transfers, tr);
  }
  if (state.autoInsertEnabled) await runAutoInsertCheck();
  closeModal();
  await saveStateToDB();
  renderAll();
  showToast('Virement périodique enregistré.', 'success');
}

async function deletePeriodicTransfer(trId) {
  pushUndoSnapshot('Suppression virement périodique');
  state.periodicTransfers = state.periodicTransfers.filter(t => t.id !== trId);
  await dbDelete(STORE_NAMES.transfers, trId);
  closeModal();
  await saveStateToDB();
  renderAll();
  showToast('Virement périodique supprimé.', 'success');
}

/* ------------------------- Imprévus ------------------------- */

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
        return `<div class="flex items-center justify-between gap-2 p-2.5 rounded-xl border ${isExcluded ? 'opacity-60' : ''} text-xs">
          <div><div class="font-bold ${isExcluded ? 'line-through' : ''}">${escapeHtml(tx.label)}</div>
          <div class="text-[11px] text-slate-500">${formatDateFR(tx.date)} · ${acc ? escapeHtml(acc.name) : ''}</div></div>
          <div class="flex items-center gap-2">
            <span class="font-bold ${amt >= 0 ? 'text-emerald-700' : 'text-rose-600'}">${formatEuro(amt)}</span>
            <button onclick="openAddTxModal('${tx.id}')" class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-indigo-600">Modifier</button>
            <button onclick="toggleUnplannedInclusion('${tx.id}', ${!isExcluded})" class="px-2 py-1 rounded-lg bg-white border border-slate-200 ${isExcluded ? 'text-emerald-600' : 'text-rose-600'}">${isExcluded ? 'Inclure' : 'Suppr.'}</button>
          </div></div>`;
      }).join('')
    : '<p class="text-xs text-slate-400 italic py-4 text-center">Aucune opération imprévue.</p>';

  openModal(`
    <div class="flex items-center justify-between mb-3">
      <h3 class="text-base font-bold text-slate-900">Imprévus & Opérations exceptionnelles</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
    <div class="space-y-2 max-h-80 overflow-y-auto">${rowsHtml}</div>
    <div class="flex justify-end pt-3 mt-3 border-t border-slate-100">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Fermer</button>
    </div>`);
}

async function toggleUnplannedInclusion(txId, include) {
  pushUndoSnapshot(include ? 'Réintégration imprévus' : 'Retrait imprévus');
  if (!Array.isArray(state.excludedUnplannedIds)) state.excludedUnplannedIds = [];
  if (include) {
    state.excludedUnplannedIds = state.excludedUnplannedIds.filter(id => id !== txId);
  } else if (!state.excludedUnplannedIds.includes(txId)) {
    state.excludedUnplannedIds.push(txId);
  }
  await saveStateToDB();
  renderAll();
  openUnplannedModal();
}
