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

  // Un onglet par compte (y compris les cartes CB)
  state.accounts.forEach(acc => {
    const isActive = activeTab === acc.id;
    const isCard = acc.type === 'card';
    tabsHtml += `
      <button onclick="switchTab('${acc.id}')"
        class="px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${isActive ? 'bg-slate-900 text-white shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-600 border border-slate-200'}">
        <span class="w-2 h-2 rounded-full shrink-0" style="background:${acc.color || (isCard ? '#e11d48' : '#0f172a')}"></span>
        ${isCard ? '💳 ' : ''}${escapeHtml(acc.name)}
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
  const accType = selectedAcc ? (selectedAcc.type === 'card' ? 'Carte CB' : selectedAcc.type === 'savings' ? 'Épargne' : 'Courant') : '';

  let html = `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-3">
      <!-- En-tête compact -->
      <div class="xl:col-span-12 bg-white rounded-xl border border-slate-200 px-3 py-2 shadow-sm flex items-center justify-between" style="border-left: 4px solid ${accColor}">
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full" style="background:${accColor}"></span>
          <span class="text-sm font-bold text-slate-900">${escapeHtml(accName)}</span>
          ${accType ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">${accType}</span>` : ''}
        </div>
        <div class="flex items-center gap-3">
          <span class="text-base font-bold ${currentBalance >= 0 ? 'text-slate-900' : 'text-rose-600'}">${formatEuro(currentBalance)}</span>
          ${!isAll ? `<button onclick="openAccountModal('${selectedAcc.id}')" class="text-[11px] text-indigo-600 hover:underline">Éditer</button>` : ''}
        </div>
      </div>

      <!-- Colonne gauche : Opérations (5 cols) -->
      <div class="xl:col-span-5 bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-800">Opérations</h3>
          <div class="flex items-center gap-2">
            <label class="inline-flex items-center gap-1 text-[10px] text-slate-600 cursor-pointer">
              <input type="checkbox" ${state.showReconciled ? 'checked' : ''} onchange="toggleShowReconciled(this.checked)" class="rounded border-slate-300" />
              Rapprochées
            </label>
            <button onclick="openAddTxModal()" class="px-2 py-1 rounded-md bg-slate-900 text-white text-[10px] font-medium">+</button>
          </div>
        </div>
        <div class="space-y-0.5 max-h-[500px] overflow-y-auto custom-scroll pr-1">
  `;

  if (!accountTxs.length) {
    html += `<p class="text-xs text-slate-400 italic py-4 text-center">Aucune opération.</p>`;
  } else {
    html += accountTxs.map(tx => {
      const acc = state.accounts.find(a => a.id === tx.accountId);
      const amt = Number(tx.amount) || 0;
      const isFromDb = Boolean(tx.sourceRecId || tx.sourceTrId);
      return `
        <div class="flex items-center justify-between gap-2 px-2 py-1.5 rounded ${tx.reconciled ? 'bg-slate-50 text-slate-400' : 'hover:bg-slate-50'} text-xs">
          <div class="min-w-0 flex-1 flex items-center gap-2">
            <span class="text-[10px] text-slate-500 whitespace-nowrap">${formatDateFR(tx.date)}</span>
            ${isAll && acc ? `<span class="w-1.5 h-1.5 rounded-full shrink-0" style="background:${acc.color}"></span>` : ''}
            <span class="font-medium text-slate-800 truncate">${escapeHtml(tx.label)}</span>
            ${isFromDb ? '<span class="text-[9px] text-sky-600">◉</span>' : ''}
            ${tx.reconciled ? '<span class="text-[9px] text-emerald-600">✓</span>' : ''}
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span class="font-bold ${amt >= 0 ? 'text-emerald-700' : 'text-slate-900'}">${formatEuro(amt)}</span>
            <button onclick="openAddTxModal('${tx.id}')" class="text-[10px] text-indigo-600 hover:underline px-0.5">✎</button>
            <button onclick="deleteTx('${tx.id}')" class="text-[10px] text-rose-600 hover:underline px-0.5">✕</button>
          </div>
        </div>`;
    }).join('');
  }

  html += `</div></div>`;

  // Colonne droite : Calendrier détaillé (7 cols)
  html += `
      <div class="xl:col-span-7 bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-800">Échéances à venir (30 jours)</h3>
          <span class="text-[10px] text-slate-500">${upcomingEvents.length} événement(s)</span>
        </div>

        <!-- Calendrier détaillé avec libellés -->
        <div class="grid grid-cols-7 gap-1 text-center mb-3">
  `;

  const dayHeaders = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  dayHeaders.forEach(d => {
    html += `<div class="text-[9px] font-bold text-slate-400 uppercase py-1">${d}</div>`;
  });

  calendarDays.forEach(day => {
    const hasEvents = day.events.length > 0;
    const totalAmount = day.events.reduce((s, e) => s + e.amount, 0);
    html += `
      <div class="min-h-[60px] rounded-lg p-1.5 text-left ${day.isToday ? 'bg-slate-900 text-white' : hasEvents ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50/50'}">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] font-bold ${day.isToday ? 'text-white' : 'text-slate-700'}">${day.day}</span>
          ${hasEvents ? `<span class="text-[9px] font-bold ${totalAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${totalAmount >= 0 ? '+' : ''}${Math.abs(totalAmount).toFixed(0)}€</span>` : ''}
        </div>
        <div class="space-y-0.5">
          ${day.events.slice(0, 3).map(e => {
            const dotColor = e.amount >= 0 ? 'bg-emerald-500' : e.type === 'transfer' ? 'bg-sky-500' : e.recType === 'income' ? 'bg-emerald-500' : e.recType === 'saving' ? 'bg-indigo-500' : 'bg-rose-500';
            return `<div class="flex items-center gap-1 text-[9px] ${day.isToday ? 'text-slate-300' : 'text-slate-600'}">
              <span class="w-1 h-1 rounded-full shrink-0 ${dotColor}"></span>
              <span class="truncate">${escapeHtml(e.label.length > 12 ? e.label.slice(0, 12) + '…' : e.label)}</span>
            </div>`;
          }).join('')}
          ${day.events.length > 3 ? `<div class="text-[8px] text-slate-400 pl-2">+${day.events.length - 3} autre(s)</div>` : ''}
        </div>
      </div>
    `;
  });

  html += `</div>`;

  // Liste détaillée des événements
  html += `
        <div class="pt-2 border-t border-slate-100">
          <h4 class="text-[10px] font-bold uppercase text-slate-500 mb-1.5">Détail des échéances</h4>
          <div class="space-y-1 max-h-48 overflow-y-auto custom-scroll pr-1">
  `;

  if (!upcomingEvents.length) {
    html += `<p class="text-[11px] text-slate-400 italic py-2 text-center">Aucune échéance à venir.</p>`;
  } else {
    html += upcomingEvents.map(event => {
      const eventColor = event.amount >= 0 ? 'text-emerald-700' : 'text-rose-600';
      let dotColor, typeLabel;
      if (event.type === 'recurring') {
        if (event.recType === 'income') { dotColor = 'bg-emerald-500'; typeLabel = 'Revenu'; }
        else if (event.recType === 'saving') { dotColor = 'bg-indigo-500'; typeLabel = 'Placement'; }
        else { dotColor = 'bg-rose-500'; typeLabel = 'Prélèvement'; }
      } else {
        dotColor = 'bg-sky-500';
        typeLabel = 'Virement';
      }
      return `
        <div class="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-slate-50 text-[11px]">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}"></span>
              <span class="font-medium text-slate-800 truncate">${escapeHtml(event.label)}</span>
              <span class="text-[9px] text-slate-400">${typeLabel}</span>
              ${event.integrated ? '<span class="text-[9px] text-emerald-600">✓ intégré</span>' : ''}
            </div>
            <div class="text-[10px] text-slate-500 pl-3">${formatDateFR(event.date)}${isAll && event.accountName ? ' · ' + escapeHtml(event.accountName) : ''}</div>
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
