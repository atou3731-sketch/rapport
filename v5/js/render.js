'use strict';

/* ==========================================================================
   BudgetFocus v5.0 — Render : Interface à onglets
   ========================================================================== */

const TABS = [
  { id: 'accounts', label: 'Comptes', icon: '🏦' },
  { id: 'transactions', label: 'Opérations', icon: '📝' },
  { id: 'recurring', label: 'Échéances', icon: '📅' },
  { id: 'reconcile', label: 'Rapprochement', icon: '✅' }
];

function renderTabs() {
  const container = document.getElementById('tabsContainer');
  if (!container) return;
  const activeTab = state.activeTab || 'synthesis';
  container.innerHTML = TABS.map(tab => `
    <button onclick="switchTab('${tab.id}')"
      class="px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${activeTab === tab.id ? 'bg-slate-900 text-white shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-600 border border-slate-200'}">
      <span class="text-sm">${tab.icon}</span> ${tab.label}
    </button>
  `).join('');
}

function switchTab(tabId) {
  state.activeTab = tabId;
  saveStateToDB();
  renderAll();
}

function renderTabContent() {
  const activeTab = state.activeTab || 'accounts';
  const contentContainer = document.getElementById('tabContent');
  if (!contentContainer) return;

  // Masquer tous les contenus d'onglets
  document.querySelectorAll('[data-tab-content]').forEach(el => el.classList.add('hidden'));

  // Afficher le contenu de l'onglet actif
  const activeContent = document.querySelector(`[data-tab-content="${activeTab}"]`);
  if (activeContent) activeContent.classList.remove('hidden');

  // Rendre le contenu spécifique
  if (activeTab === 'accounts') renderAccountsTab();
  else if (activeTab === 'transactions') renderTransactionsTab();
  else if (activeTab === 'recurring') renderRecurringTab();
  else if (activeTab === 'reconcile') renderReconcileTab();
}

function renderSynthesisTab() {
  const el = document.getElementById('synthesisContent');
  if (!el) return;
  const sum = computePeriodSummary();

  const accountsPills = state.accounts.map(acc => {
    const bal = Number(acc.balance) || 0;
    const balColor = bal >= 0 ? 'text-slate-800' : 'text-rose-600';
    return `<button onclick="selectAccount('${acc.id}')" class="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white text-xs transition">
      <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${acc.color || '#0f172a'}"></span>
      <span class="font-medium text-slate-700">${escapeHtml(acc.name)}</span>
      <span class="font-bold ${balColor}">${formatEuro(bal)}</span>
    </button>`;
  }).join('');

  const unpSignedStr = `${sum.unplannedAndExcepNet >= 0 ? '+' : '−'} ${formatEuro(Math.abs(sum.unplannedAndExcepNet))}`;
  const unpColor = sum.unplannedAndExcepNet >= 0 ? 'text-emerald-700' : 'text-amber-700';

  el.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-2 pb-2 border-b border-slate-100">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-xs font-bold uppercase tracking-wider text-slate-800">Synthèse</h2>
        <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${sum.resteAVivre >= 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}">
          Reste à vivre : ${formatEuro(sum.resteAVivre)}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-1">${accountsPills}</div>
    </div>

    <div class="grid grid-cols-1 xl:grid-cols-12 gap-2">
      <div class="xl:col-span-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 text-[11px]">
        <div class="bg-slate-50 rounded-lg p-1.5 border border-slate-200/70">
          <span class="block text-[9px] uppercase font-semibold text-slate-400">Revenus prévus</span>
          <span class="font-bold text-emerald-700 text-xs">${formatEuro(sum.plannedIncome)}</span>
        </div>
        <div class="bg-slate-50 rounded-lg p-1.5 border border-slate-200/70">
          <span class="block text-[9px] uppercase font-semibold text-slate-400">− Placements</span>
          <span class="font-bold text-indigo-700 text-xs">− ${formatEuro(sum.plannedSavings)}</span>
        </div>
        <div class="bg-slate-50 rounded-lg p-1.5 border border-slate-200/70">
          <span class="block text-[9px] uppercase font-semibold text-slate-400">− Prélèvements</span>
          <span class="font-bold text-rose-700 text-xs">− ${formatEuro(sum.plannedFixed)}</span>
        </div>
        <div class="bg-slate-50 rounded-lg p-1.5 border border-slate-200/70">
          <span class="block text-[9px] uppercase font-semibold text-slate-400">− Dépenses excep.</span>
          <span class="font-bold text-amber-700 text-xs">− ${formatEuro(sum.exceptionalExpenses)}</span>
        </div>
        <div class="bg-white rounded-lg p-1.5 border border-slate-200 text-right">
          <span class="block text-[9px] uppercase font-semibold text-slate-400">Solde prévisionnel</span>
          <span class="font-bold text-xs">${formatEuro(sum.totalLine1)}</span>
        </div>
        <button type="button" onclick="openUnplannedModal()" class="text-left rounded-lg p-1.5 bg-amber-50/90 hover:bg-amber-100/80 border border-amber-200/90 transition cursor-pointer">
          <span class="block text-[9px] uppercase font-semibold text-amber-800 underline decoration-dotted">± Imprévus</span>
          <span class="font-bold ${unpColor} text-xs">${unpSignedStr}</span>
        </button>
        <div class="bg-sky-50/70 rounded-lg p-1.5 border border-sky-200/80">
          <span class="block text-[9px] uppercase font-semibold text-sky-700">Revenus actualisés</span>
          <span class="font-bold text-emerald-700 text-xs">${formatEuro(sum.actualScheduledIncome)}</span>
        </div>
        <div class="bg-sky-50/70 rounded-lg p-1.5 border border-sky-200/80">
          <span class="block text-[9px] uppercase font-semibold text-sky-700">− Placements</span>
          <span class="font-bold text-indigo-600 text-xs">− ${formatEuro(sum.actualSavings)}</span>
        </div>
        <div class="bg-sky-50/70 rounded-lg p-1.5 border border-sky-200/80">
          <span class="block text-[9px] uppercase font-semibold text-sky-700">− Prélèv.</span>
          <span class="font-bold text-rose-600 text-xs">− ${formatEuro(sum.actualFixed)}</span>
        </div>
        <div class="bg-sky-50/70 rounded-lg p-1.5 border border-sky-200/80">
          <span class="block text-[9px] uppercase font-semibold text-sky-700">− Encours CB</span>
          <span class="font-bold text-rose-600 text-xs">− ${formatEuro(sum.encoursCB)}</span>
        </div>
        <div class="bg-white rounded-lg p-1.5 border border-sky-300 text-right">
          <span class="block text-[9px] uppercase font-semibold text-sky-700">Solde réel</span>
          <span class="font-bold text-xs">${formatEuro(sum.totalLine2)}</span>
        </div>
      </div>
      <div class="xl:col-span-2 bg-slate-50/80 rounded-lg p-1.5 border border-slate-200/80">
        <div class="text-[9px] uppercase font-bold tracking-wider text-slate-600 mb-0.5">Évolution</div>
        ${buildBalanceEvolutionSvg(sum)}
      </div>
    </div>
  `;
}

function renderAccountsTab() {
  const el = document.getElementById('accountsContent');
  if (!el) return;
  const totalAll = state.accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);
  const selectedAcc = state.selectedAccountId === 'all' ? null : state.accounts.find(a => a.id === state.selectedAccountId);

  // Opérations du compte sélectionné
  const accountTxs = state.transactions
    .filter(t => state.selectedAccountId === 'all' || t.accountId === state.selectedAccountId)
    .filter(t => state.showReconciled || !t.reconciled)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 20);

  // Échéances à venir (30 prochains jours)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcomingDays = 30;
  const upcomingEnd = new Date(today);
  upcomingEnd.setDate(today.getDate() + upcomingDays);

  const upcomingEvents = [];
  state.recurring.forEach(rec => {
    for (let i = 0; i <= upcomingDays; i++) {
      const checkDate = new Date(today);
      checkDate.setDate(today.getDate() + i);
      const checkYm = `${checkDate.getFullYear()}-${String(checkDate.getMonth() + 1).padStart(2, '0')}`;
      const dueIso = buildMonthIsoDate(checkYm, rec.day);
      const dueDate = new Date(`${dueIso}T00:00:00`);
      if (dueDate >= today && dueDate <= upcomingEnd) {
        const isIntegrated = rec.integratedMonths && rec.integratedMonths[checkYm];
        const isRemoved = rec.manuallyRemovedMonths && rec.manuallyRemovedMonths[checkYm];
        if (!isRemoved) {
          upcomingEvents.push({
            date: dueIso,
            type: 'recurring',
            label: rec.label,
            amount: rec.type === 'income' ? Math.abs(Number(rec.amount) || 0) : -Math.abs(Number(rec.amount) || 0),
            accountId: rec.accountId,
            recType: rec.type,
            integrated: isIntegrated
          });
        }
        break; // Une seule occurrence par mois
      }
    }
  });

  state.periodicTransfers.forEach(tr => {
    for (let i = 0; i <= upcomingDays; i++) {
      const checkDate = new Date(today);
      checkDate.setDate(today.getDate() + i);
      const checkYm = `${checkDate.getFullYear()}-${String(checkDate.getMonth() + 1).padStart(2, '0')}`;
      const dueIso = buildMonthIsoDate(checkYm, tr.day);
      const dueDate = new Date(`${dueIso}T00:00:00`);
      if (dueDate >= today && dueDate <= upcomingEnd) {
        const isRemoved = tr.manuallyRemovedMonths && tr.manuallyRemovedMonths[checkYm];
        if (!isRemoved) {
          upcomingEvents.push({
            date: dueIso,
            type: 'transfer',
            label: `VIR ${tr.fromAccountId} → ${tr.toAccountId}`,
            amount: -Math.abs(Number(tr.amount) || 0),
            accountId: tr.fromAccountId,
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
      month: d.getMonth() + 1,
      isToday: i === 0,
      events: dayEvents
    });
  }

  let html = `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-3">
      <!-- Colonne gauche : Comptes -->
      <div class="xl:col-span-3 space-y-3">
        <div class="bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
          <div class="flex items-center justify-between mb-2">
            <h2 class="text-xs font-bold uppercase tracking-wider text-slate-800">Comptes</h2>
            <button onclick="openAccountModal()" class="text-[11px] font-medium text-indigo-600">+ Ajouter</button>
          </div>
          <div class="space-y-1.5">
            <div onclick="selectAccount('all')" class="cursor-pointer rounded-lg p-2 border transition flex items-center justify-between ${state.selectedAccountId === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 hover:bg-slate-100 border-slate-200'}">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full ${state.selectedAccountId === 'all' ? 'bg-emerald-400' : 'bg-slate-400'}"></span>
                <span class="text-xs font-bold">Tous les comptes</span>
              </div>
              <span class="text-xs font-bold">${formatEuro(totalAll)}</span>
            </div>
  `;

  const primaryAccounts = state.accounts.filter(a => a.type !== 'card');
  primaryAccounts.forEach(acc => {
    const selected = state.selectedAccountId === acc.id;
    const childrenCards = state.accounts.filter(c => c.type === 'card' && c.parentAccountId === acc.id);
    html += `
      <div onclick="selectAccount('${acc.id}')" class="cursor-pointer rounded-lg p-2 border transition ${selected ? 'bg-white border-slate-900 ring-1 ring-slate-900/10' : 'bg-white hover:border-slate-300 border-slate-200'}" style="border-left: 3px solid ${acc.color || '#0f172a'}">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs font-bold text-slate-900">${escapeHtml(acc.name)}</div>
            <div class="text-[10px] text-slate-500">${acc.type === 'savings' ? 'Épargne' : 'Courant'}</div>
          </div>
          <div class="text-right">
            <div class="text-xs font-bold">${formatEuro(acc.balance)}</div>
            <button onclick="event.stopPropagation(); openAccountModal('${acc.id}')" class="text-[10px] text-indigo-600 hover:underline">Éditer</button>
          </div>
        </div>
        ${childrenCards.map(cb => `
          <div onclick="event.stopPropagation(); selectAccount('${cb.id}')" class="mt-1 ml-2 pl-2 border-l-2 border-slate-300 rounded p-1.5 cursor-pointer ${state.selectedAccountId === cb.id ? 'bg-indigo-50' : 'bg-slate-50'}">
            <div class="flex items-center justify-between">
              <span class="text-[10px] text-slate-600">↳ ${escapeHtml(cb.name)}</span>
              <span class="text-[10px] font-bold">${formatEuro(cb.balance)}</span>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  });

  html += `</div></div>`;

  // Colonne centrale : Opérations du compte
  html += `
      <div class="xl:col-span-5 bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h2 class="text-xs font-bold uppercase tracking-wider text-slate-800">
            ${selectedAcc ? escapeHtml(selectedAcc.name) : 'Toutes les opérations'}
          </h2>
          <label class="inline-flex items-center gap-1 text-[10px] text-slate-600 cursor-pointer">
            <input type="checkbox" ${state.showReconciled ? 'checked' : ''} onchange="toggleShowReconciled(this.checked)" class="rounded border-slate-300" />
            Rapprochées
          </label>
        </div>
        <div class="space-y-1 max-h-96 overflow-y-auto custom-scroll pr-1">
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
            <div class="flex items-center gap-1.5">
              <span class="font-medium text-slate-800 truncate">${escapeHtml(tx.label)}</span>
              ${isFromDb ? '<span class="px-1 py-0.5 rounded text-[9px] bg-sky-50 text-sky-600">Base</span>' : ''}
              ${tx.reconciled ? '<span class="px-1 py-0.5 rounded text-[9px] bg-emerald-50 text-emerald-700">✓</span>' : ''}
            </div>
            <div class="text-[10px] text-slate-500">${formatDateFR(tx.date)} ${state.selectedAccountId === 'all' && acc ? '· ' + escapeHtml(acc.name) : ''}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="font-bold ${amt >= 0 ? 'text-emerald-700' : 'text-slate-900'}">${formatEuro(amt)}</span>
            <button onclick="openAddTxModal('${tx.id}')" class="text-[10px] text-indigo-600 hover:underline">✎</button>
            <button onclick="deleteTx('${tx.id}')" class="text-[10px] text-rose-600 hover:underline">✕</button>
          </div>
        </div>`;
    }).join('');
  }

  html += `</div></div>`;

  // Colonne droite : Calendrier des échéances
  html += `
      <div class="xl:col-span-4 bg-white rounded-xl border border-slate-200 p-3 shadow-sm">
        <div class="flex items-center justify-between mb-2">
          <h2 class="text-xs font-bold uppercase tracking-wider text-slate-800">Échéances à venir (30j)</h2>
          <span class="text-[10px] text-slate-500">${upcomingEvents.length} événement(s)</span>
        </div>
        <div class="grid grid-cols-7 gap-1 text-center">
  `;

  // En-têtes des jours
  const dayHeaders = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  dayHeaders.forEach(d => {
    html += `<div class="text-[9px] font-bold text-slate-400 uppercase py-1">${d}</div>`;
  });

  // Jours du calendrier
  calendarDays.forEach(day => {
    const hasEvents = day.events.length > 0;
    const totalAmount = day.events.reduce((s, e) => s + e.amount, 0);
    html += `
      <div class="aspect-square rounded-lg p-1 text-[10px] flex flex-col items-center justify-center ${day.isToday ? 'bg-slate-900 text-white font-bold' : hasEvents ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50'}">
        <span class="font-semibold">${day.day}</span>
        ${hasEvents ? `<span class="text-[8px] ${totalAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${totalAmount >= 0 ? '+' : ''}${Math.abs(totalAmount).toFixed(0)}€</span>` : ''}
      </div>
    `;
  });

  html += `</div>`;

  // Liste détaillée des événements à venir
  html += `
        <div class="mt-3 pt-2 border-t border-slate-100">
          <h3 class="text-[10px] font-bold uppercase text-slate-500 mb-1.5">Détail des échéances</h3>
          <div class="space-y-1 max-h-48 overflow-y-auto custom-scroll pr-1">
  `;

  if (!upcomingEvents.length) {
    html += `<p class="text-[11px] text-slate-400 italic py-2 text-center">Aucune échéance à venir.</p>`;
  } else {
    html += upcomingEvents.slice(0, 15).map(event => {
      const acc = state.accounts.find(a => a.id === event.accountId);
      const eventColor = event.amount >= 0 ? 'text-emerald-700' : 'text-rose-600';
      const typeBadge = event.type === 'recurring'
        ? (event.recType === 'income' ? 'bg-emerald-100 text-emerald-700' : event.recType === 'saving' ? 'bg-indigo-100 text-indigo-700' : 'bg-rose-100 text-rose-700')
        : 'bg-sky-100 text-sky-700';
      const typeLabel = event.type === 'recurring'
        ? (event.recType === 'income' ? 'Revenu' : event.recType === 'saving' ? 'Placement' : 'Prélèvement')
        : 'Virement';
      return `
        <div class="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-slate-50 text-[11px]">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="font-medium text-slate-800 truncate">${escapeHtml(event.label)}</span>
              <span class="px-1 py-0.5 rounded text-[9px] font-semibold ${typeBadge}">${typeLabel}</span>
              ${event.integrated ? '<span class="text-[9px] text-emerald-600">✓</span>' : ''}
            </div>
            <div class="text-[10px] text-slate-500">${formatDateFR(event.date)} ${acc ? '· ' + escapeHtml(acc.name) : ''}</div>
          </div>
          <span class="font-bold ${eventColor} shrink-0">${formatEuro(event.amount)}</span>
        </div>`;
    }).join('');
  }

  html += `</div></div></div></div>`;

  el.innerHTML = html;
}

function renderTransactionsTab() {
  const el = document.getElementById('transactionsContent');
  if (!el) return;

  const isAll = state.selectedAccountId === 'all';
  const selectedAcc = isAll ? null : state.accounts.find(a => a.id === state.selectedAccountId);

  const filtered = state.transactions
    .filter(t => isAll || t.accountId === state.selectedAccountId)
    .filter(t => state.showReconciled || !t.reconciled)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  let html = `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-sm font-bold text-slate-800">${isAll ? 'Toutes les opérations' : `Opérations — ${selectedAcc?.name || ''}`}</h2>
          <p class="text-xs text-slate-500">${filtered.length} opération(s)</p>
        </div>
        <div class="flex items-center gap-3 text-xs">
          <label class="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer select-none">
            <input type="checkbox" ${state.showReconciled ? 'checked' : ''} onchange="toggleShowReconciled(this.checked)" class="rounded border-slate-300" />
            Afficher les rapprochées
          </label>
          <button onclick="openAddTxModal()" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium">+ Ajouter</button>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              ${!isAll ? '<th class="py-2.5 px-3 w-16 text-center">Pointé</th>' : ''}
              <th class="py-2.5 px-3">Date</th>
              <th class="py-2.5 px-3">Libellé</th>
              <th class="py-2.5 px-3 text-center">Pro</th>
              <th class="py-2.5 px-3 text-center">Excep.</th>
              <th class="py-2.5 px-3 text-right">Montant</th>
              <th class="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-sm">
  `;

  if (!filtered.length) {
    html += `<tr><td colspan="7" class="py-8 text-center text-xs text-slate-400">Aucune opération.</td></tr>`;
  } else {
    html += filtered.map(tx => {
      const acc = state.accounts.find(a => a.id === tx.accountId);
      const amt = Number(tx.amount) || 0;
      const isFromDb = Boolean(tx.sourceRecId || tx.sourceTrId);
      return `
        <tr class="${tx.reconciled ? 'bg-slate-50/80 text-slate-400' : 'hover:bg-slate-50/70'} transition">
          ${!isAll ? `<td class="py-2.5 px-3 text-center"><input type="checkbox" ${tx.cleared || tx.reconciled ? 'checked' : ''} ${!reconcileModeActive || tx.reconciled ? 'disabled' : ''} onchange="toggleTxCleared('${tx.id}', this.checked)" class="rounded border-slate-300 text-indigo-600" /></td>` : ''}
          <td class="py-2.5 px-3 whitespace-nowrap text-xs font-medium text-slate-600">${formatDateFR(tx.date)}</td>
          <td class="py-2.5 px-3">
            <div class="flex items-center gap-2 flex-wrap">
              ${isAll && acc ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700"><span class="w-1.5 h-1.5 rounded-full" style="background:${acc.color || '#0f172a'}"></span>${escapeHtml(acc.name)}</span>` : ''}
              <span class="font-medium text-slate-800">${escapeHtml(tx.label)}</span>
              <span class="px-1.5 py-0.2 rounded text-[9px] font-medium border ${isFromDb ? 'bg-sky-50/70 text-sky-600 border-sky-200/70' : 'bg-slate-50 text-slate-400 border-slate-200/70'}">${isFromDb ? 'Base' : 'Saisie'}</span>
              ${tx.reconciled ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">Rapproché</span>' : ''}
            </div>
          </td>
          <td class="py-2.5 px-3 text-center"><input type="checkbox" ${tx.isProExpense ? 'checked' : ''} onchange="toggleTxFlag('${tx.id}', 'isProExpense', this.checked)" class="rounded border-slate-300 text-amber-600" /></td>
          <td class="py-2.5 px-3 text-center"><input type="checkbox" ${tx.isExceptional ? 'checked' : ''} onchange="toggleTxFlag('${tx.id}', 'isExceptional', this.checked)" class="rounded border-slate-300 text-rose-600" /></td>
          <td class="py-2.5 px-3 text-right whitespace-nowrap ${amt >= 0 ? 'text-emerald-700 font-bold' : 'text-slate-900 font-semibold'}">${formatEuro(amt)}</td>
          <td class="py-2.5 px-3 text-right whitespace-nowrap">
            <button onclick="openAddTxModal('${tx.id}')" class="text-xs text-indigo-600 hover:underline mr-2">Modifier</button>
            <button onclick="deleteTx('${tx.id}')" class="text-xs text-rose-600 hover:underline">Suppr.</button>
          </td>
        </tr>`;
    }).join('');
  }

  html += `</tbody></table></div></div>`;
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
      <div class="p-3 rounded-xl border ${isIntegrated ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'} flex items-center justify-between gap-2 text-xs">
        <label class="flex items-center gap-2 cursor-pointer flex-1">
          <input type="checkbox" ${isIntegrated ? 'checked' : ''} onchange="toggleRecurringIntegration('${rec.id}', this.checked)" class="rounded border-slate-300" />
          <div>
            <div class="font-semibold text-slate-800 ${isIntegrated ? 'line-through text-slate-400' : ''}">${escapeHtml(rec.label)}</div>
            <div class="text-[11px] text-slate-500">${acc ? escapeHtml(acc.name) : ''} · le ${rec.day}</div>
          </div>
        </label>
        <div class="flex items-center gap-2">
          <span class="font-bold ${rec.type === 'income' ? 'text-emerald-700' : 'text-slate-800'}">${formatEuro(rec.amount)}</span>
          <button onclick="openRecurringModal('${rec.type}', '${rec.id}')" class="text-slate-400 hover:text-slate-700">✎</button>
        </div>
      </div>`;
  };

  el.innerHTML = `
    <div class="space-y-4">
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-xs font-bold uppercase tracking-wider text-emerald-700">Revenus prévus</h3>
          <button onclick="openRecurringModal('income')" class="text-xs font-semibold text-emerald-600">+ Ajouter</button>
        </div>
        <div class="space-y-2">${incomes.length ? incomes.map(renderRecItem).join('') : '<p class="text-xs text-slate-400 italic">Aucun revenu.</p>'}</div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-700">Placements & Épargne</h3>
          <button onclick="openRecurringModal('saving')" class="text-xs font-semibold text-indigo-600">+ Ajouter</button>
        </div>
        <div class="space-y-2">${savings.length ? savings.map(renderRecItem).join('') : '<p class="text-xs text-slate-400 italic">Aucun placement.</p>'}</div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-xs font-bold uppercase tracking-wider text-rose-700">Prélèvements fixes</h3>
          <button onclick="openRecurringModal('fixed')" class="text-xs font-semibold text-rose-600">+ Ajouter</button>
        </div>
        <div class="space-y-2">${fixed.length ? fixed.map(renderRecItem).join('') : '<p class="text-xs text-slate-400 italic">Aucun prélèvement.</p>'}</div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-xs font-bold uppercase tracking-wider text-sky-700">Virements périodiques</h3>
          <button onclick="openPeriodicTransferModal()" class="text-xs font-semibold text-sky-600">+ Ajouter</button>
        </div>
        <div class="space-y-2">${transfers.length ? transfers.map(tr => {
          const fromAcc = state.accounts.find(a => a.id === tr.fromAccountId);
          const toAcc = state.accounts.find(a => a.id === tr.toAccountId);
          const isIntegrated = tr.integratedMonths && tr.integratedMonths[ym];
          return `
            <div class="p-3 rounded-xl border ${isIntegrated ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'} flex items-center justify-between gap-2 text-xs">
              <label class="flex items-center gap-2 cursor-pointer flex-1">
                <input type="checkbox" ${isIntegrated ? 'checked' : ''} onchange="togglePeriodicTransfer('${tr.id}', this.checked)" class="rounded border-slate-300" />
                <div>
                  <div class="font-semibold text-slate-800 ${isIntegrated ? 'line-through text-slate-400' : ''}">VIR ${fromAcc?.name || '?'} → ${toAcc?.name || '?'}</div>
                  <div class="text-[11px] text-slate-500">le ${tr.day} ${tr.isSaving ? '· Placement' : ''}</div>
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
    el.innerHTML = '<div class="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm text-center"><p class="text-sm text-slate-500">Sélectionnez un compte pour effectuer le rapprochement.</p></div>';
    return;
  }

  const acc = state.accounts.find(a => a.id === state.selectedAccountId);
  if (!acc) {
    el.innerHTML = '<div class="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm text-center"><p class="text-sm text-slate-500">Compte introuvable.</p></div>';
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
    <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-4">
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
  // Mise à jour des contrôles auto
  const autoCb = document.getElementById('autoInsertEnabledInput');
  if (autoCb) autoCb.checked = Boolean(state.autoInsertEnabled);
  const daysInput = document.getElementById('autoInsertDaysInput');
  if (daysInput) daysInput.value = state.autoInsertDays;
  const hintEl = document.getElementById('autoDaysHint');
  if (hintEl) hintEl.textContent = state.autoInsertDays;
}
