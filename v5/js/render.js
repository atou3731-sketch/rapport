'use strict';

/* ==========================================================================
   BudgetFocus v5.0 — Render : Interface avec onglets dynamiques par compte
   ========================================================================== */

function renderTabs() {
  const container = document.getElementById('tabsContainer');
  if (!container) return;
  const activeTab = state.activeTab || 'all';

  let tabsHtml = '';

  // Onglet "Tous les comptes"
  tabsHtml += `
    <button onclick="switchTab('all')"
      class="px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${activeTab === 'all' ? 'bg-slate-900 text-white shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-600 border border-slate-200'}">
      <span class="text-sm">🏠</span> Vue globale
    </button>`;

  // Un onglet par compte principal (non-CB)
  const primaryAccounts = state.accounts.filter(a => a.type !== 'card');
  primaryAccounts.forEach(acc => {
    const isActive = activeTab === acc.id;
    tabsHtml += `
      <button onclick="switchTab('${acc.id}')"
        class="px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${isActive ? 'bg-slate-900 text-white shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-600 border border-slate-200'}">
        <span class="w-2 h-2 rounded-full shrink-0" style="background:${acc.color || '#0f172a'}"></span>
        ${escapeHtml(acc.name)}
      </button>`;
  });

  // Onglets fixes
  tabsHtml += `
    <button onclick="switchTab('recurring')"
      class="px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${activeTab === 'recurring' ? 'bg-slate-900 text-white shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-600 border border-slate-200'}">
      <span class="text-sm">📅</span> Échéances
    </button>
    <button onclick="switchTab('reconcile')"
      class="px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${activeTab === 'reconcile' ? 'bg-slate-900 text-white shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-600 border border-slate-200'}">
      <span class="text-sm">✅</span> Rapprochement
    </button>`;

  container.innerHTML = tabsHtml;
}

function switchTab(tabId) {
  state.activeTab = tabId;
  if (tabId === 'all') {
    state.selectedAccountId = 'all';
  } else if (tabId !== 'recurring' && tabId !== 'reconcile') {
    state.selectedAccountId = tabId;
  }
  saveStateToDB();
  renderAll();
}

function renderTabContent() {
  const activeTab = state.activeTab || 'all';

  document.querySelectorAll('[data-tab-content]').forEach(el => el.classList.add('hidden'));

  if (activeTab === 'recurring') {
    const el = document.querySelector('[data-tab-content="recurring"]');
    if (el) { el.classList.remove('hidden'); renderRecurringTab(); }
  } else if (activeTab === 'reconcile') {
    const el = document.querySelector('[data-tab-content="reconcile"]');
    if (el) { el.classList.remove('hidden'); renderReconcileTab(); }
  } else {
    // Vue compte (all ou ID de compte)
    const el = document.querySelector('[data-tab-content="account"]');
    if (el) { el.classList.remove('hidden'); renderAccountView(activeTab); }
  }
}

function renderAccountView(tabId) {
  const el = document.getElementById('accountViewContent');
  if (!el) return;

  const isAll = tabId === 'all';
  const selectedAcc = isAll ? null : state.accounts.find(a => a.id === tabId);
  if (!isAll && !selectedAcc) return;

  const totalAll = state.accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);
  const currentBalance = isAll ? totalAll : (Number(selectedAcc.balance) || 0);

  // Opérations du compte (ou toutes si "all")
  const accountTxs = state.transactions
    .filter(t => isAll || t.accountId === tabId)
    .filter(t => state.showReconciled || !t.reconciled)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 30);

  // Calcul des échéances à venir (30 jours) pour ce compte
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcomingDays = 30;
  const upcomingEnd = new Date(today);
  upcomingEnd.setDate(today.getDate() + upcomingDays);

  const upcomingEvents = [];

  // Échéances récurrentes
  state.recurring.forEach(rec => {
    if (!isAll && rec.accountId !== tabId) return;
    for (let i = 0; i <= upcomingDays; i++) {
      const checkDate = new Date(today);
      checkDate.setDate(today.getDate() + i);
      const checkYm = `${checkDate.getFullYear()}-${String(checkDate.getMonth() + 1).padStart(2, '0')}`;
      const dueIso = buildMonthIsoDate(checkYm, rec.day);
      const dueDate = new Date(`${dueIso}T00:00:00`);
      if (dueDate >= today && dueDate <= upcomingEnd) {
        const isRemoved = rec.manuallyRemovedMonths && rec.manuallyRemovedMonths[checkYm];
        if (!isRemoved) {
          const acc = state.accounts.find(a => a.id === rec.accountId);
          upcomingEvents.push({
            date: dueIso,
            type: 'recurring',
            label: rec.label,
            amount: rec.type === 'income' ? Math.abs(Number(rec.amount) || 0) : -Math.abs(Number(rec.amount) || 0),
            accountId: rec.accountId,
            accountName: acc ? acc.name : '',
            recType: rec.type,
            integrated: rec.integratedMonths && rec.integratedMonths[checkYm]
          });
        }
        break;
      }
    }
  });

  // Virements périodiques
  state.periodicTransfers.forEach(tr => {
    if (!isAll && tr.fromAccountId !== tabId && tr.toAccountId !== tabId) return;
    for (let i = 0; i <= upcomingDays; i++) {
      const checkDate = new Date(today);
      checkDate.setDate(today.getDate() + i);
      const checkYm = `${checkDate.getFullYear()}-${String(checkDate.getMonth() + 1).padStart(2, '0')}`;
      const dueIso = buildMonthIsoDate(checkYm, tr.day);
      const dueDate = new Date(`${dueIso}T00:00:00`);
      if (dueDate >= today && dueDate <= upcomingEnd) {
        const isRemoved = tr.manuallyRemovedMonths && tr.manuallyRemovedMonths[checkYm];
        if (!isRemoved) {
          const fromAcc = state.accounts.find(a => a.id === tr.fromAccountId);
          const toAcc = state.accounts.find(a => a.id === tr.toAccountId);
          const isOut = tr.fromAccountId === tabId || isAll;
          upcomingEvents.push({
            date: dueIso,
            type: 'transfer',
            label: `VIR ${fromAcc?.name || '?'} → ${toAcc?.name || '?'}`,
            amount: isOut ? -Math.abs(Number(tr.amount) || 0) : Math.abs(Number(tr.amount) || 0),
            accountId: isOut ? tr.fromAccountId : tr.toAccountId,
            integrated: tr.integratedMonths && tr.integratedMonths[checkYm]
          });
        }
        break;
      }
    }
  });

  upcomingEvents.sort((a, b) => a.date.localeCompare(b.date));

  // Générer le calendrier (30 jours)
  const calendarDays = [];
  for (let i = 0; i <= upcomingDays; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const dateIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dayEvents = upcomingEvents.filter(e => e.date === dateIso);
    calendarDays.push({
      date: dateIso,
      day: d.getDate(),
      isToday: i === 0,
      events: dayEvents
    });
  }

  const accColor = selectedAcc ? selectedAcc.color : '#0f172a';
  const accName = isAll ? 'Vue globale' : selectedAcc.name;

  let html = `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-3">
      <!-- En-tête du compte -->
      <div class="xl:col-span-12 bg-white rounded-xl border border-slate-200 p-3 shadow-sm flex items-center justify-between" style="border-left: 4px solid ${accColor}">
        <div class="flex items-center gap-3">
          <span class="w-3 h-3 rounded-full" style="background:${accColor}"></span>
          <div>
            <h2 class="text-sm font-bold text-slate-900">${escapeHtml(accName)}</h2>
            <p class="text-[11px] text-slate-500">${isAll ? 'Tous les comptes consolidés' : 'Solde actuel'}</p>
          </div>
        </div>
        <div class="text-right">
          <div class="text-lg font-bold ${currentBalance >= 0 ? 'text-slate-900' : 'text-rose-600'}">${formatEuro(currentBalance)}</div>
          ${!isAll ? `<button onclick="openAccountModal('${selectedAcc.id}')" class="text-[11px] text-indigo-600 hover:underline">Modifier le compte</button>` : ''}
        </div>
      </div>

      <!-- Colonne gauche : Opérations -->
      <div class="xl:col-span-7 bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-800">Opérations récentes</h3>
          <div class="flex items-center gap-2">
            <label class="inline-flex items-center gap-1 text-[10px] text-slate-600 cursor-pointer">
              <input type="checkbox" ${state.showReconciled ? 'checked' : ''} onchange="toggleShowReconciled(this.checked)" class="rounded border-slate-300" />
              Rapprochées
            </label>
            <button onclick="openAddTxModal()" class="px-2 py-1 rounded-md bg-slate-900 text-white text-[10px] font-medium">+ Ajouter</button>
          </div>
        </div>
        <div class="space-y-1 max-h-[400px] overflow-y-auto custom-scroll pr-1">
  `;

  if (!accountTxs.length) {
    html += `<p class="text-xs text-slate-400 italic py-4 text-center">Aucune opération.</p>`;
  } else {
    html += accountTxs.map(tx => {
      const acc = state.accounts.find(a => a.id === tx.accountId);
      const amt = Number(tx.amount) || 0;
      const isFromDb = Boolean(tx.sourceRecId || tx.sourceTrId);
      return `
        <div class="flex items-center justify-between gap-2 p-2 rounded-lg ${tx.reconciled ? 'bg-slate-50 text-slate-400' : 'bg-slate-50/50 hover:bg-slate-100'} text-xs">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${isAll && acc ? `<span class="inline-flex items-center gap-1 px-1 py-0.5 rounded text-[9px] font-semibold bg-slate-100 text-slate-600"><span class="w-1 h-1 rounded-full" style="background:${acc.color}"></span>${escapeHtml(acc.name)}</span>` : ''}
              <span class="font-medium text-slate-800">${escapeHtml(tx.label)}</span>
              ${isFromDb ? '<span class="px-1 py-0.5 rounded text-[9px] bg-sky-50 text-sky-600">Base</span>' : ''}
              ${tx.reconciled ? '<span class="px-1 py-0.5 rounded text-[9px] bg-emerald-50 text-emerald-700">✓ Rapproché</span>' : ''}
            </div>
            <div class="text-[10px] text-slate-500 mt-0.5">${formatDateFR(tx.date)}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="font-bold ${amt >= 0 ? 'text-emerald-700' : 'text-slate-900'}">${formatEuro(amt)}</span>
            <button onclick="openAddTxModal('${tx.id}')" class="text-[10px] text-indigo-600 hover:underline px-1">✎</button>
            <button onclick="deleteTx('${tx.id}')" class="text-[10px] text-rose-600 hover:underline px-1">✕</button>
          </div>
        </div>`;
    }).join('');
  }

  html += `</div></div>`;

  // Colonne droite : Calendrier des échéances
  html += `
      <div class="xl:col-span-5 bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-800">Échéances à venir</h3>
          <span class="text-[10px] text-slate-500">30 jours · ${upcomingEvents.length} événement(s)</span>
        </div>

        <!-- Mini calendrier -->
        <div class="grid grid-cols-7 gap-0.5 text-center mb-3">
  `;

  const dayHeaders = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  dayHeaders.forEach(d => {
    html += `<div class="text-[9px] font-bold text-slate-400 uppercase py-0.5">${d}</div>`;
  });

  calendarDays.forEach(day => {
    const hasEvents = day.events.length > 0;
    const totalAmount = day.events.reduce((s, e) => s + e.amount, 0);
    html += `
      <div class="aspect-square rounded-md p-0.5 text-[9px] flex flex-col items-center justify-center ${day.isToday ? 'bg-slate-900 text-white font-bold' : hasEvents ? 'bg-amber-50 border border-amber-300' : 'bg-slate-50'}" title="${day.events.map(e => e.label).join(', ')}">
        <span class="font-semibold leading-none">${day.day}</span>
        ${hasEvents ? `<span class="text-[7px] leading-none ${totalAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${totalAmount >= 0 ? '+' : ''}${Math.abs(totalAmount).toFixed(0)}€</span>` : ''}
      </div>
    `;
  });

  html += `</div>`;

  // Liste détaillée des événements
  html += `
        <div class="pt-2 border-t border-slate-100">
          <h4 class="text-[10px] font-bold uppercase text-slate-500 mb-1.5">Détail (${upcomingEvents.length})</h4>
          <div class="space-y-1 max-h-64 overflow-y-auto custom-scroll pr-1">
  `;

  if (!upcomingEvents.length) {
    html += `<p class="text-[11px] text-slate-400 italic py-2 text-center">Aucune échéance à venir.</p>`;
  } else {
    html += upcomingEvents.map(event => {
      const eventColor = event.amount >= 0 ? 'text-emerald-700' : 'text-rose-600';
      let typeBadge, typeLabel;
      if (event.type === 'recurring') {
        if (event.recType === 'income') { typeBadge = 'bg-emerald-100 text-emerald-700'; typeLabel = 'Revenu'; }
        else if (event.recType === 'saving') { typeBadge = 'bg-indigo-100 text-indigo-700'; typeLabel = 'Placement'; }
        else { typeBadge = 'bg-rose-100 text-rose-700'; typeLabel = 'Prélèvement'; }
      } else {
        typeBadge = 'bg-sky-100 text-sky-700';
        typeLabel = 'Virement';
      }
      return `
        <div class="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-slate-50 text-[11px]">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1 flex-wrap">
              <span class="font-medium text-slate-800 truncate">${escapeHtml(event.label)}</span>
              <span class="px-1 py-0.5 rounded text-[9px] font-semibold ${typeBadge}">${typeLabel}</span>
              ${event.integrated ? '<span class="text-[9px] text-emerald-600">✓ intégré</span>' : ''}
            </div>
            <div class="text-[10px] text-slate-500">${formatDateFR(event.date)}${isAll && event.accountName ? ' · ' + escapeHtml(event.accountName) : ''}</div>
          </div>
          <span class="font-bold ${eventColor} shrink-0">${formatEuro(event.amount)}</span>
        </div>`;
    }).join('');
  }

  html += `</div></div></div></div>`;

  el.innerHTML = html;
}

function renderRecurringTab() {
  const el = document.getElementById('recurringContent');
  if (!el) return;

  const ym = state.currentMonth;
  const incomes = state.recurring.filter(r => r.type === 'income');
  const savings = state.recurring.filter(r => r.type === 'saving');
  const fixed = state.recurring.filter(r => r.type === 'fixed');
  const transfers = state.periodicTransfers;

  const renderRecItem = (rec) => {
    const acc = state.accounts.find(a => a.id === rec.accountId);
    const isIntegrated = rec.integratedMonths && rec.integratedMonths[ym];
    return `
      <div class="p-2.5 rounded-lg border ${isIntegrated ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'} flex items-center justify-between gap-2 text-xs">
        <label class="flex items-center gap-2 cursor-pointer flex-1">
          <input type="checkbox" ${isIntegrated ? 'checked' : ''} onchange="toggleRecurringIntegration('${rec.id}', this.checked)" class="rounded border-slate-300" />
          <div>
            <div class="font-semibold text-slate-800 ${isIntegrated ? 'line-through text-slate-400' : ''}">${escapeHtml(rec.label)}</div>
            <div class="text-[10px] text-slate-500">${acc ? escapeHtml(acc.name) : ''} · le ${rec.day}</div>
          </div>
        </label>
        <div class="flex items-center gap-2">
          <span class="font-bold ${rec.type === 'income' ? 'text-emerald-700' : 'text-slate-800'}">${formatEuro(rec.amount)}</span>
          <button onclick="openRecurringModal('${rec.type}', '${rec.id}')" class="text-slate-400 hover:text-slate-700">✎</button>
        </div>
      </div>`;
  };

  el.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <div class="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-emerald-700">Revenus prévus</h3>
          <button onclick="openRecurringModal('income')" class="text-[11px] font-semibold text-emerald-600">+ Ajouter</button>
        </div>
        <div class="space-y-1.5">${incomes.length ? incomes.map(renderRecItem).join('') : '<p class="text-xs text-slate-400 italic">Aucun revenu.</p>'}</div>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-700">Placements & Épargne</h3>
          <button onclick="openRecurringModal('saving')" class="text-[11px] font-semibold text-indigo-600">+ Ajouter</button>
        </div>
        <div class="space-y-1.5">${savings.length ? savings.map(renderRecItem).join('') : '<p class="text-xs text-slate-400 italic">Aucun placement.</p>'}</div>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-rose-700">Prélèvements fixes</h3>
          <button onclick="openRecurringModal('fixed')" class="text-[11px] font-semibold text-rose-600">+ Ajouter</button>
        </div>
        <div class="space-y-1.5">${fixed.length ? fixed.map(renderRecItem).join('') : '<p class="text-xs text-slate-400 italic">Aucun prélèvement.</p>'}</div>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-sky-700">Virements périodiques</h3>
          <button onclick="openPeriodicTransferModal()" class="text-[11px] font-semibold text-sky-600">+ Ajouter</button>
        </div>
        <div class="space-y-1.5">${transfers.length ? transfers.map(tr => {
          const fromAcc = state.accounts.find(a => a.id === tr.fromAccountId);
          const toAcc = state.accounts.find(a => a.id === tr.toAccountId);
          const isIntegrated = tr.integratedMonths && tr.integratedMonths[ym];
          return `
            <div class="p-2.5 rounded-lg border ${isIntegrated ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'} flex items-center justify-between gap-2 text-xs">
              <label class="flex items-center gap-2 cursor-pointer flex-1">
                <input type="checkbox" ${isIntegrated ? 'checked' : ''} onchange="togglePeriodicTransfer('${tr.id}', this.checked)" class="rounded border-slate-300" />
                <div>
                  <div class="font-semibold text-slate-800 ${isIntegrated ? 'line-through text-slate-400' : ''}">${fromAcc?.name || '?'} → ${toAcc?.name || '?'}</div>
                  <div class="text-[10px] text-slate-500">le ${tr.day} ${tr.isSaving ? '· Placement' : ''}</div>
                </div>
              </label>
              <div class="flex items-center gap-2">
                <span class="font-bold text-sky-700">${formatEuro(tr.amount)}</span>
                <button onclick="openPeriodicTransferModal('${tr.id}')" class="text-slate-400 hover:text-slate-700">✎</button>
              </div>
            </div>`;
        }).join('') : '<p class="text-xs text-slate-400 italic">Aucun virement.</p>'}</div>
      </div>
    </div>
  `;
}

function renderReconcileTab() {
  const el = document.getElementById('reconcileContent');
  if (!el) return;

  if (state.selectedAccountId === 'all') {
    el.innerHTML = '<div class="bg-white rounded-xl border border-slate-200 p-8 shadow-sm text-center"><p class="text-sm text-slate-500">Sélectionnez un compte dans les onglets pour effectuer le rapprochement.</p></div>';
    return;
  }

  const acc = state.accounts.find(a => a.id === state.selectedAccountId);
  if (!acc) {
    el.innerHTML = '<div class="bg-white rounded-xl border border-slate-200 p-8 shadow-sm text-center"><p class="text-sm text-slate-500">Compte introuvable.</p></div>';
    return;
  }

  state.reconciliationsDb = normalizeReconciliationsDb(state.accounts, state.reconciliationsDb);
  const recRecord = state.reconciliationsDb[acc.id];
  const prevBal = Number(recRecord.lastReconcileBalance) || 0;
  const statementBal = Number(recRecord.statementBalance) || 0;

  const clearedSum = state.transactions.filter(t => t.accountId === acc.id && !t.reconciled && t.cleared).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const remainingDiff = Number((statementBal - (prevBal + clearedSum)).toFixed(2));
  const isBalanced = Math.abs(remainingDiff) < 0.005;
  const unreconciledTxs = state.transactions.filter(t => t.accountId === acc.id && !t.reconciled);

  el.innerHTML = `
    <div class="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-4" style="border-left: 4px solid ${acc.color || '#0f172a'}">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-bold uppercase tracking-wider text-slate-800">Rapprochement — ${escapeHtml(acc.name)}</h2>
        <label class="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
          <input type="checkbox" ${reconcileModeActive ? 'checked' : ''} onchange="toggleReconcileMode(this.checked)" class="rounded border-slate-300 text-indigo-600" />
          Mode rapprochement
        </label>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span class="text-[10px] uppercase font-bold text-slate-500">Dernier rapprochement</span>
          <div class="text-base font-bold text-slate-900 mt-1">${formatEuro(prevBal)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5">${recRecord.lastReconcileDate ? formatDateFR(recRecord.lastReconcileDate) : 'Non définie'}</div>
        </div>
        <div class="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200">
          <span class="text-[10px] uppercase font-bold text-indigo-700">Solde relevé</span>
          <div class="mt-1 flex items-center gap-1.5">
            <input type="number" step="0.01" id="recStatementBalance" value="${statementBal}" onchange="updateReconcileDraft('${acc.id}', 'statementBalance', this.value)" class="w-full px-2.5 py-1 rounded-lg border border-indigo-300 bg-white font-bold text-sm" />
            <span class="font-bold text-indigo-800">€</span>
          </div>
        </div>
        <div class="p-3 rounded-xl ${isBalanced ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-200'} border">
          <span class="text-[10px] uppercase font-bold ${isBalanced ? 'text-emerald-800' : 'text-amber-800'}">Différence</span>
          <div class="text-base font-bold mt-1 ${isBalanced ? 'text-emerald-700' : 'text-amber-700'}">${remainingDiff >= 0 ? '+' : ''}${formatEuro(remainingDiff)}</div>
          ${isBalanced ? '<span class="text-[10px] text-emerald-600 font-semibold">✓ Équilibré</span>' : ''}
        </div>
      </div>
      <div class="flex items-center justify-between pt-3 border-t border-slate-100">
        <span class="text-xs text-slate-500">${unreconciledTxs.length} opération(s) non rapprochée(s)</span>
        <div class="flex gap-2">
          <button onclick="toggleAllTxCleared(true)" class="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium hover:bg-slate-50">Pointer tout</button>
          ${reconcileModeActive ? '<button onclick="executeReconciliation()" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Valider le rapprochement</button>' : ''}
        </div>
      </div>
    </div>
  `;
}

function renderAll() {
  renderTabs();
  renderTabContent();
  updateUndoButton();
  const [y, m] = state.currentMonth.split('-').map(Number);
  const labelDate = new Date(y, m - 1, 1);
  const monthLabel = document.getElementById('currentMonthLabel');
  if (monthLabel) monthLabel.textContent = labelDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const autoCb = document.getElementById('autoInsertEnabledInput');
  if (autoCb) autoCb.checked = Boolean(state.autoInsertEnabled);
  const daysInput = document.getElementById('autoInsertDaysInput');
  if (daysInput) daysInput.value = state.autoInsertDays;
  const hintEl = document.getElementById('autoDaysHint');
  if (hintEl) hintEl.textContent = state.autoInsertDays;
}
