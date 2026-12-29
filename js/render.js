'use strict';

/* ==========================================================================
   BudgetFocus v4.0 — Render : Fonctions de rendu de l'interface
   ========================================================================== */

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
    return `
      <button type="button" onmousedown="event.preventDefault(); applyAutocompleteChoice('${inputEl.id}', '${listId}', '${escapeHtml(lbl)}', ${proCheckboxId ? `'${proCheckboxId}'` : 'null'})" class="w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 ${activeCls}">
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
  const totalAllAccounts = state.accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);

  const totalLine1 = plannedIncome - plannedSavings - plannedFixed - exceptionalExpenses;
  const totalLine2 = actualScheduledIncome - actualSavings - actualFixed + unplannedAndExcepNet - encoursCB;
  const resteAVivre = checkingBalance - encoursCB;

  return { start, end, periodTxs, plannedIncome, plannedSavings, plannedFixed, exceptionalExpenses,
    totalLine1, actualScheduledIncome, actualSavings, actualFixed, unplannedAndExcepNet,
    encoursCB, totalLine2, checkingBalance, totalAllAccounts, resteAVivre };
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

function renderResteAVivreBanner() {
  const el = document.getElementById('resteAVivreBanner');
  if (!el) return;
  const sum = computePeriodSummary();

  const accountsPills = state.accounts.map(acc => {
    const bal = Number(acc.balance) || 0;
    const balColor = bal >= 0 ? 'text-slate-800' : 'text-rose-600';
    return `<button onclick="selectAccount('${acc.id}')" class="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white text-xs transition">
      <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${acc.color || '#0f172a'}"></span>
      <span class="font-medium text-slate-700">${escapeHtml(acc.name)}</span>
      <span class="font-bold ${balColor}">${formatEuro(bal)}</span></button>`;
  }).join('');

  const unpSignedStr = `${sum.unplannedAndExcepNet >= 0 ? '+' : '−'} ${formatEuro(Math.abs(sum.unplannedAndExcepNet))}`;
  const unpColor = sum.unplannedAndExcepNet >= 0 ? 'text-emerald-700' : 'text-amber-700';

  el.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-100">
      <div class="flex flex-wrap items-center gap-2.5">
        <h2 class="text-sm font-bold uppercase tracking-wider text-slate-800">Synthèse</h2>
        <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold ${sum.resteAVivre >= 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}">Reste à vivre : ${formatEuro(sum.resteAVivre)}</span>
        <div class="flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-xl text-xs">
          <span class="text-slate-500 font-medium">Période du</span>
          <input type="date" value="${sum.start}" onchange="updateSynthesisPeriod(this.value, null)" class="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-xs font-semibold text-slate-700" />
          <span class="text-slate-500 font-medium">au</span>
          <input type="date" value="${sum.end}" onchange="updateSynthesisPeriod(null, this.value)" class="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-xs font-semibold text-slate-700" />
          <button type="button" onclick="resetSynthesisPeriodToCurrentMonth()" class="px-1.5 py-0.5 rounded bg-white hover:bg-slate-200 text-slate-600 text-[11px] font-medium border border-slate-200">Mois</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">${accountsPills}</div>
    </div>
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-3 items-center">
      <div class="xl:col-span-9 space-y-2.5 text-xs">
        <div class="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center bg-slate-50 rounded-xl p-2.5 border border-slate-200/70">
          <div><span class="block text-[10px] uppercase font-semibold text-slate-400">Revenus prévus</span><span class="font-bold text-emerald-700 text-sm">${formatEuro(sum.plannedIncome)}</span></div>
          <div><span class="block text-[10px] uppercase font-semibold text-slate-400">− Placements</span><span class="font-bold text-indigo-700 text-sm">− ${formatEuro(sum.plannedSavings)}</span></div>
          <div><span class="block text-[10px] uppercase font-semibold text-slate-400">− Prélèvements fixes</span><span class="font-bold text-rose-700 text-sm">− ${formatEuro(sum.plannedFixed)}</span></div>
          <div><span class="block text-[10px] uppercase font-semibold text-slate-400">− Dépenses excep.</span><span class="font-bold text-amber-700 text-sm">− ${formatEuro(sum.exceptionalExpenses)}</span></div>
          <div class="hidden sm:block text-slate-400 text-right pr-2 font-semibold">Prévisionnel</div>
          <div class="bg-white rounded-lg px-3 py-1.5 border border-slate-200 text-right"><span class="block text-[10px] uppercase font-semibold text-slate-400">Solde prévisionnel</span><span class="font-bold text-sm ${sum.totalLine1 >= 0 ? 'text-slate-700' : 'text-rose-600'}">${formatEuro(sum.totalLine1)}</span></div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center bg-sky-50/70 rounded-xl p-2.5 border border-sky-200/80">
          <div><span class="block text-[10px] uppercase font-semibold text-sky-700">Revenus actualisés</span><span class="font-bold text-emerald-700 text-sm">${formatEuro(sum.actualScheduledIncome)}</span></div>
          <div><span class="block text-[10px] uppercase font-semibold text-sky-700">− Placements (ajustés)</span><span class="font-bold text-indigo-600 text-sm">− ${formatEuro(sum.actualSavings)}</span></div>
          <div><span class="block text-[10px] uppercase font-semibold text-sky-700">− Prélèv. (ajustés)</span><span class="font-bold text-rose-600 text-sm">− ${formatEuro(sum.actualFixed)}</span></div>
          <button type="button" onclick="openUnplannedModal()" class="text-left rounded-lg px-2 py-1 -mx-1 bg-amber-50/90 hover:bg-amber-100/80 border border-amber-200/90 transition cursor-pointer">
            <span class="block text-[10px] uppercase font-semibold text-amber-800 underline decoration-dotted">± Imprévus &amp; Excep.</span>
            <span class="font-bold ${unpColor} text-sm">${unpSignedStr}</span></button>
          <div><span class="block text-[10px] uppercase font-semibold text-sky-700">− Encours CB</span><span class="font-bold text-rose-600 text-sm">− ${formatEuro(sum.encoursCB)}</span></div>
          <div class="bg-white rounded-lg px-3 py-1.5 border border-sky-300 text-right"><span class="block text-[10px] uppercase font-semibold text-sky-700">Solde réel</span><span class="font-bold text-sm ${sum.totalLine2 >= 0 ? 'text-emerald-700' : 'text-rose-600'}">${formatEuro(sum.totalLine2)}</span></div>
        </div>
      </div>
      <div class="xl:col-span-3 bg-slate-50/80 rounded-xl p-2.5 border border-slate-200/80">
        <div class="text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-1">Évolution du solde (période)</div>
        ${buildBalanceEvolutionSvg(sum)}
      </div>
    </div>`;
}

function renderAccountsBar() {
  const container = document.getElementById('accountsContainer');
  if (!container) return;
  const totalAll = state.accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);
  const isAllSelected = state.selectedAccountId === 'all';

  let html = `<div onclick="selectAccount('all')" class="md:col-span-2 cursor-pointer rounded-xl p-3 border transition flex items-center justify-between ${isAllSelected ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'}">
    <div class="flex items-center gap-2.5"><span class="w-3 h-3 rounded-full ${isAllSelected ? 'bg-emerald-400' : 'bg-slate-400'}"></span>
    <div><div class="text-sm font-bold">Reste à vivre (tous les comptes)</div><div class="text-[11px] ${isAllSelected ? 'text-slate-300' : 'text-slate-500'}">Vue consolidée</div></div></div>
    <div class="text-base font-bold">${formatEuro(totalAll)}</div></div>`;

  const primaryAccounts = state.accounts.filter(a => a.type !== 'card');
  const orphanCards = state.accounts.filter(a => a.type === 'card' && !primaryAccounts.some(p => p.id === a.parentAccountId));

  primaryAccounts.forEach(acc => {
    const selected = state.selectedAccountId === acc.id;
    const childrenCards = state.accounts.filter(c => c.type === 'card' && c.parentAccountId === acc.id);
    const childrenTotal = childrenCards.reduce((s, c) => s + (Number(c.balance) || 0), 0);
    const netAfterCb = (Number(acc.balance) || 0) + childrenTotal;

    const cardsHtml = childrenCards.map(cb => {
      const cbSel = state.selectedAccountId === cb.id;
      return `<div onclick="event.stopPropagation(); selectAccount('${cb.id}')" class="mt-2 ml-3 pl-3 border-l-2 border-slate-300 rounded-lg p-2 cursor-pointer transition flex items-center justify-between gap-2 ${cbSel ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-300' : 'bg-slate-50 hover:bg-slate-100'}">
        <div class="flex items-center gap-2 min-w-0"><span class="text-slate-400 text-xs">↳</span><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${cb.color || '#e11d48'}"></span>
        <div class="truncate"><div class="text-xs font-semibold text-slate-800 truncate">${escapeHtml(cb.name)}</div><div class="text-[10px] text-slate-500">CB · Régul. le ${cb.settlementDay || 28}</div></div></div>
        <div class="flex items-center gap-2 shrink-0"><span class="text-xs font-bold ${(Number(cb.balance) || 0) >= 0 ? 'text-slate-800' : 'text-rose-600'}">${formatEuro(cb.balance)}</span>
        <button onclick="event.stopPropagation(); openAccountModal('${cb.id}')" class="text-[11px] text-slate-500 hover:text-slate-900 px-1.5 py-0.5 rounded bg-white border border-slate-200">Éditer</button></div></div>`;
    }).join('');

    html += `<div onclick="selectAccount('${acc.id}')" class="cursor-pointer rounded-xl p-3 border transition flex flex-col justify-between ${selected ? 'bg-white border-slate-900 ring-2 ring-slate-900/10 shadow-sm' : 'bg-white hover:border-slate-300 border-slate-200'}" style="border-left: 4px solid ${acc.color || '#0f172a'}">
      <div class="flex items-start justify-between gap-2"><div><div class="flex items-center gap-2"><span class="text-sm font-bold text-slate-900">${escapeHtml(acc.name)}</span>
      <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">${acc.type === 'savings' ? 'Épargne' : 'Courant'}</span></div>
      ${childrenCards.length ? `<div class="text-[11px] text-slate-500 mt-0.5">Net après CB : <strong class="${netAfterCb >= 0 ? 'text-emerald-700' : 'text-rose-600'}">${formatEuro(netAfterCb)}</strong></div>` : ''}</div>
      <div class="text-right"><div class="text-sm font-bold ${(Number(acc.balance) || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'}">${formatEuro(acc.balance)}</div>
      <button onclick="event.stopPropagation(); openAccountModal('${acc.id}')" class="text-[11px] text-indigo-600 hover:underline mt-0.5">Éditer</button></div></div>${cardsHtml}</div>`;
  });

  orphanCards.forEach(cb => {
    const cbSel = state.selectedAccountId === cb.id;
    html += `<div onclick="selectAccount('${cb.id}')" class="cursor-pointer rounded-xl p-3 border transition ${cbSel ? 'border-slate-900 ring-2 ring-slate-900/10' : 'border-slate-200'}" style="border-left: 4px solid ${cb.color || '#e11d48'}">
      <div class="flex items-center justify-between"><div><div class="text-sm font-bold text-slate-900">${escapeHtml(cb.name)}</div><div class="text-[11px] text-slate-500">Carte CB · Régul. le ${cb.settlementDay || 28}</div></div>
      <div class="text-right"><div class="text-sm font-bold ${(Number(cb.balance) || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'}">${formatEuro(cb.balance)}</div>
      <button onclick="event.stopPropagation(); openAccountModal('${cb.id}')" class="text-[11px] text-indigo-600 hover:underline">Éditer</button></div></div></div>`;
  });

  container.innerHTML = html;
}

function renderSidebars() {
  const ym = state.currentMonth;
  const nextYm = getNextYearMonth(ym);

  const buildRecDisplayEntries = (rec) => {
    const linkedCur = state.transactions.find(t => (rec.integratedMonths && rec.integratedMonths[ym] === t.id) || (t.sourceRecId === rec.id && t.date && t.date.startsWith(ym)));
    const isCurIntegrated = Boolean(linkedCur || (rec.integratedMonths && rec.integratedMonths[ym]));
    const isCurReconciled = Boolean(linkedCur && linkedCur.reconciled);
    const entries = [];
    if (!isCurReconciled) entries.push({ rec, targetYm: ym, isNextOccurrence: false, checked: isCurIntegrated });
    if (isCurIntegrated) {
      const linkedNext = state.transactions.find(t => (rec.integratedMonths && rec.integratedMonths[nextYm] === t.id) || (t.sourceRecId === rec.id && t.date && t.date.startsWith(nextYm)));
      const isNextIntegrated = Boolean(linkedNext || (rec.integratedMonths && rec.integratedMonths[nextYm]));
      const isNextReconciled = Boolean(linkedNext && linkedNext.reconciled);
      if (!isNextReconciled) entries.push({ rec, targetYm: nextYm, isNextOccurrence: true, checked: isNextIntegrated });
    }
    return entries.map(e => ({ ...e, dueIso: buildMonthIsoDate(e.targetYm, e.rec.day) }));
  };

  const renderRecCard = ({ rec, targetYm, isNextOccurrence, checked, dueIso }) => {
    const acc = state.accounts.find(a => a.id === rec.accountId);
    const dueStr = formatDateFR(dueIso);
    return `<div class="p-2.5 rounded-xl border ${isNextOccurrence ? 'bg-indigo-50/40 border-indigo-200' : (checked ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200')} flex items-center justify-between gap-2 text-xs">
      <label class="flex items-start gap-2 cursor-pointer min-w-0 flex-1"><input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleRecurringIntegration('${rec.id}', this.checked, '${targetYm}')" class="mt-0.5 rounded border-slate-300 text-slate-900" />
      <div class="min-w-0"><div class="flex items-center gap-1.5"><span class="font-semibold text-slate-800 truncate ${checked ? 'line-through text-slate-400' : ''}">${escapeHtml(rec.label)}</span>
      ${isNextOccurrence ? '<span class="shrink-0 px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 text-[10px] font-semibold">Suivante</span>' : ''}</div>
      <div class="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5"><span>${dueStr}</span>
      ${acc ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-slate-100 text-slate-600"><span class="w-1.5 h-1.5 rounded-full" style="background:${acc.color || '#0f172a'}"></span>${escapeHtml(acc.name)}</span>` : ''}</div></div></label>
      <div class="flex items-center gap-1.5 shrink-0"><span class="font-bold ${rec.type === 'income' ? 'text-emerald-700' : 'text-slate-800'}">${formatEuro(rec.amount)}</span>
      <button onclick="openRecurringModal('${rec.type}', '${rec.id}')" class="text-slate-400 hover:text-slate-700 px-1">✎</button></div></div>`;
  };

  const byChrono = (a, b) => a.dueIso.localeCompare(b.dueIso) || (Number(a.rec?.day ?? a.tr?.day) - Number(b.rec?.day ?? b.tr?.day));

  const incomesEntries = state.recurring.filter(r => r.type === 'income').flatMap(buildRecDisplayEntries).sort(byChrono);
  const savingsEntries = state.recurring.filter(r => r.type === 'saving').flatMap(buildRecDisplayEntries).sort(byChrono);
  const fixedEntries = state.recurring.filter(r => r.type === 'fixed').flatMap(buildRecDisplayEntries).sort(byChrono);

  const buildTransferDisplayEntries = (tr) => {
    const linkedCurTxs = state.transactions.filter(t => (tr.integratedMonths && tr.integratedMonths[ym] === t.transferGroupId) || (t.sourceTrId === tr.id && t.date && t.date.startsWith(ym)));
    const isCurIntegrated = Boolean(linkedCurTxs.length || (tr.integratedMonths && tr.integratedMonths[ym]));
    const isCurReconciled = linkedCurTxs.length > 0 && linkedCurTxs.every(t => t.reconciled);
    const entries = [];
    if (!isCurReconciled) entries.push({ tr, targetYm: ym, isNextOccurrence: false, checked: isCurIntegrated });
    if (isCurIntegrated) {
      const linkedNextTxs = state.transactions.filter(t => (tr.integratedMonths && tr.integratedMonths[nextYm] === t.transferGroupId) || (t.sourceTrId === tr.id && t.date && t.date.startsWith(nextYm)));
      const isNextIntegrated = Boolean(linkedNextTxs.length || (tr.integratedMonths && tr.integratedMonths[nextYm]));
      const isNextReconciled = linkedNextTxs.length > 0 && linkedNextTxs.every(t => t.reconciled);
      if (!isNextReconciled) entries.push({ tr, targetYm: nextYm, isNextOccurrence: true, checked: isNextIntegrated });
    }
    return entries.map(e => ({ ...e, dueIso: buildMonthIsoDate(e.targetYm, e.tr.day) }));
  };

  const transferEntries = state.periodicTransfers.flatMap(buildTransferDisplayEntries).sort(byChrono);

  document.getElementById('leftIncomesList').innerHTML = incomesEntries.length ? incomesEntries.map(renderRecCard).join('') : '<p class="text-xs text-slate-400 italic">Aucun revenu prévu en attente.</p>';
  document.getElementById('leftSavingsList').innerHTML = savingsEntries.length ? savingsEntries.map(renderRecCard).join('') : '<p class="text-xs text-slate-400 italic">Aucun placement prévu en attente.</p>';
  document.getElementById('rightFixedList').innerHTML = fixedEntries.length ? fixedEntries.map(renderRecCard).join('') : '<p class="text-xs text-slate-400 italic">Aucun prélèvement fixe en attente.</p>';

  document.getElementById('leftTransfersList').innerHTML = transferEntries.length
    ? transferEntries.map(({ tr, targetYm, isNextOccurrence, checked, dueIso }) => {
        const fromAcc = state.accounts.find(a => a.id === tr.fromAccountId);
        const toAcc = state.accounts.find(a => a.id === tr.toAccountId);
        const dueStr = formatDateFR(dueIso);
        const title = `VIR ${fromAcc ? fromAcc.name.toUpperCase() : '?'} -> ${toAcc ? toAcc.name.toUpperCase() : '?'}`;
        return `<div class="p-2.5 rounded-xl border ${isNextOccurrence ? 'bg-sky-50/50 border-sky-200' : (checked ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200')} flex items-center justify-between gap-2 text-xs">
          <label class="flex items-start gap-2 cursor-pointer min-w-0 flex-1"><input type="checkbox" ${checked ? 'checked' : ''} onchange="togglePeriodicTransfer('${tr.id}', this.checked, '${targetYm}')" class="mt-0.5 rounded border-slate-300 text-slate-900" />
          <div class="min-w-0"><div class="flex items-center gap-1.5"><span class="font-semibold text-slate-800 truncate ${checked ? 'line-through text-slate-400' : ''}">${escapeHtml(title)}</span>
          ${isNextOccurrence ? '<span class="shrink-0 px-1.5 py-0.2 rounded bg-sky-100 text-sky-700 text-[10px] font-semibold">Suivant</span>' : ''}</div>
          <div class="text-[11px] text-slate-500 mt-0.5">${dueStr} ${tr.isSaving ? '· Placement' : ''}</div></div></label>
          <div class="flex items-center gap-1.5 shrink-0"><span class="font-bold text-sky-700">${formatEuro(tr.amount)}</span>
          <button onclick="openPeriodicTransferModal('${tr.id}')" class="text-slate-400 hover:text-slate-700 px-1">✎</button></div></div>`;
      }).join('')
    : '<p class="text-xs text-slate-400 italic">Aucun virement périodique en attente.</p>';
}

function renderReconcilePanel() {
  const panel = document.getElementById('reconcilePanel');
  if (!panel) return;
  if (state.selectedAccountId === 'all') { panel.classList.add('hidden'); panel.innerHTML = ''; return; }

  const acc = state.accounts.find(a => a.id === state.selectedAccountId);
  if (!acc) { panel.classList.add('hidden'); return; }

  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  const recRecord = state.reconciliationsDb[acc.id];
  const prevBal = Number(recRecord.lastReconcileBalance) || 0;
  const prevDateStr = recRecord.lastReconcileDate ? formatDateFR(recRecord.lastReconcileDate) : 'Non définie';
  const statementBal = Number(recRecord.statementBalance) || 0;
  const statementDate = recRecord.statementDate || buildMonthIsoDate(state.currentMonth, 28);

  const clearedSum = state.transactions.filter(t => t.accountId === acc.id && !t.reconciled && t.cleared).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const expectedFromStatement = Number((statementBal - prevBal).toFixed(2));
  const remainingDiff = Number((statementBal - (prevBal + clearedSum)).toFixed(2));
  const isBalanced = Math.abs(remainingDiff) < 0.005;
  const unreconciledTxs = state.transactions.filter(t => t.accountId === acc.id && !t.reconciled);
  const allCleared = unreconciledTxs.length > 0 && unreconciledTxs.every(t => t.cleared);

  panel.classList.remove('hidden');
  panel.innerHTML = `
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-4">
          <label class="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
            <input type="checkbox" ${reconcileModeActive ? 'checked' : ''} onchange="toggleReconcileMode(this.checked)" class="rounded border-slate-300 text-indigo-600" />
            <span>Rapprochement bancaire</span></label>
          <label class="inline-flex items-center gap-1.5 text-xs font-semibold ${reconcileModeActive ? 'text-indigo-700 cursor-pointer' : 'text-slate-400 cursor-not-allowed'} select-none">
            <input type="checkbox" ${allCleared ? 'checked' : ''} ${!reconcileModeActive || !unreconciledTxs.length ? 'disabled' : ''} onchange="toggleAllTxCleared(this.checked)" class="rounded border-slate-300 text-indigo-600 disabled:opacity-40" />
            <span>Pointer tout (${unreconciledTxs.length})</span></label>
        </div>
        <span class="inline-flex items-center gap-1.5 text-[11px] text-slate-600"><span class="w-2.5 h-2.5 rounded-full" style="background:${acc.color || '#0f172a'}"></span>Compte : <strong>${escapeHtml(acc.name)}</strong></span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
          <div class="flex items-center justify-between"><span class="text-[10px] uppercase font-bold text-slate-500">Dernier rapprochement</span>
          <button type="button" onclick="openEditLastReconcileModal('${acc.id}')" class="text-[11px] text-indigo-600 hover:underline font-medium">Modifier</button></div>
          <div class="text-base font-bold text-slate-900 mt-1">${formatEuro(prevBal)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5">Date : <strong>${prevDateStr}</strong></div></div>
        <div class="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-col justify-between">
          <span class="text-[10px] uppercase font-bold text-indigo-700">Nouveau en cours (solde relevé)</span>
          <div class="mt-1 flex items-center gap-1.5"><input type="number" step="0.01" id="recStatementBalance" value="${statementBal}" onchange="updateReconcileDraft('${acc.id}', 'statementBalance', this.value)" class="w-full px-2.5 py-1 rounded-lg border border-indigo-300 bg-white font-bold text-sm text-slate-900" /><span class="font-bold text-indigo-800">€</span></div>
          <div class="mt-1.5 flex items-center justify-between gap-1 text-[11px] text-indigo-800"><span>Date :</span>
          <input type="date" id="recStatementDate" value="${statementDate}" onchange="updateReconcileDraft('${acc.id}', 'statementDate', this.value)" class="px-2 py-0.5 rounded border border-indigo-200 bg-white text-slate-700 font-medium" /></div></div>
        <div class="p-3 rounded-xl ${isBalanced ? 'bg-emerald-50/90 border-emerald-300' : 'bg-sky-50/70 border-sky-200'} border flex flex-col justify-between">
          <div class="flex items-center justify-between"><span class="text-[10px] uppercase font-bold ${isBalanced ? 'text-emerald-800' : 'text-sky-700'}">Différence (reste à pointer)</span>
          ${isBalanced ? '<span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">OK 0,00 €</span>' : ''}</div>
          <div class="text-base font-bold mt-1 ${isBalanced ? 'text-emerald-700' : 'text-amber-700'}">${remainingDiff >= 0 ? '+' : ''}${formatEuro(remainingDiff)}</div>
          <div class="flex items-center justify-between gap-2 mt-1"><span class="text-[11px] text-slate-600">Pointées : <strong>${formatEuro(clearedSum)}</strong> / ${formatEuro(expectedFromStatement)}</span>
          ${reconcileModeActive ? `<button type="button" onclick="executeReconciliation()" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px]">Valider</button>` : ''}</div></div>
      </div>
    </div>`;
}

function renderTransactionsTable() {
  const tbody = document.getElementById('txTableBody');
  const titleEl = document.getElementById('txTableTitle');
  const subEl = document.getElementById('txTableSubtitle');
  const thRecCol = document.getElementById('thReconcileCol');
  if (!tbody) return;

  const isAll = state.selectedAccountId === 'all';
  const selectedAcc = isAll ? null : state.accounts.find(a => a.id === state.selectedAccountId);
  if (thRecCol) thRecCol.classList.toggle('hidden', isAll);
  const selectAllTh = document.getElementById('selectAllClearedTh');
  if (selectAllTh) {
    const accUnrec = isAll ? [] : state.transactions.filter(t => t.accountId === state.selectedAccountId && !t.reconciled);
    selectAllTh.disabled = isAll || !reconcileModeActive || !accUnrec.length;
    selectAllTh.checked = !isAll && accUnrec.length > 0 && accUnrec.every(t => t.cleared);
  }

  titleEl.textContent = isAll ? 'Toutes les opérations (Reste à vivre)' : `Opérations — ${selectedAcc ? selectedAcc.name : ''}`;

  const filtered = state.transactions
    .filter(t => isAll || t.accountId === state.selectedAccountId)
    .filter(t => state.showReconciled || !t.reconciled)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  subEl.textContent = `${filtered.length} opération(s) affichée(s)`;

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-xs text-slate-400">Aucune opération à afficher.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(tx => {
    const acc = state.accounts.find(a => a.id === tx.accountId);
    const amt = Number(tx.amount) || 0;
    const amtCls = amt >= 0 ? 'text-emerald-700 font-bold' : 'text-slate-900 font-semibold';
    const rowBg = tx.reconciled ? 'bg-slate-50/80 text-slate-400' : 'hover:bg-slate-50/70';
    const isFromDb = Boolean(tx.sourceRecId || tx.sourceTrId);

    return `<tr class="${rowBg} transition">
      ${isAll ? '' : `<td class="py-2.5 px-3 text-center"><input type="checkbox" ${tx.cleared || tx.reconciled ? 'checked' : ''} ${!reconcileModeActive || tx.reconciled ? 'disabled' : ''} onchange="toggleTxCleared('${tx.id}', this.checked)" class="rounded border-slate-300 text-indigo-600 disabled:opacity-40" /></td>`}
      <td class="py-2.5 px-3 whitespace-nowrap text-xs font-medium text-slate-600">${formatDateFR(tx.date)}</td>
      <td class="py-2.5 px-3"><div class="flex items-center gap-2 flex-wrap">
        ${isAll && acc ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 shrink-0"><span class="w-1.5 h-1.5 rounded-full" style="background:${acc.color || '#0f172a'}"></span>${escapeHtml(acc.name)}</span>` : ''}
        <span class="font-medium text-slate-800">${escapeHtml(tx.label)}</span>
        <span class="px-1.5 py-0.2 rounded text-[9px] font-medium border ${isFromDb ? 'bg-sky-50/70 text-sky-600 border-sky-200/70' : 'bg-slate-50 text-slate-400 border-slate-200/70'}">${isFromDb ? 'Base' : 'Saisie'}</span>
        ${tx.reconciled ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">Rapproché</span>' : ''}</div></td>
      <td class="py-2.5 px-3 text-center"><input type="checkbox" ${tx.isProExpense ? 'checked' : ''} onchange="toggleTxFlag('${tx.id}', 'isProExpense', this.checked)" class="rounded border-slate-300 text-amber-600" /></td>
      <td class="py-2.5 px-3 text-center"><input type="checkbox" ${tx.isExceptional ? 'checked' : ''} onchange="toggleTxFlag('${tx.id}', 'isExceptional', this.checked)" class="rounded border-slate-300 text-rose-600" /></td>
      <td class="py-2.5 px-3 text-right whitespace-nowrap ${amtCls}">${formatEuro(amt)}</td>
      <td class="py-2.5 px-3 text-right whitespace-nowrap"><button onclick="openAddTxModal('${tx.id}')" class="text-xs text-indigo-600 hover:underline mr-2">Modifier</button><button onclick="deleteTx('${tx.id}')" class="text-xs text-rose-600 hover:underline">Suppr.</button></td>
    </tr>`;
  }).join('');
}

function renderAll() {
  const [y, m] = state.currentMonth.split('-').map(Number);
  const labelDate = new Date(y, m - 1, 1);
  document.getElementById('currentMonthLabel').textContent = labelDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const autoCb = document.getElementById('autoInsertEnabledInput');
  if (autoCb) autoCb.checked = Boolean(state.autoInsertEnabled);
  document.getElementById('autoInsertDaysInput').value = state.autoInsertDays;
  const hintEl = document.getElementById('autoDaysHint');
  if (hintEl) hintEl.textContent = state.autoInsertDays;
  document.getElementById('toggleShowReconciled').checked = Boolean(state.showReconciled);

  renderResteAVivreBanner();
  renderAccountsBar();
  renderSidebars();
  renderReconcilePanel();
  renderTransactionsTable();
  updateUndoButton();
}
