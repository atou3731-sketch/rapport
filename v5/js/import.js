'use strict';

/* ==========================================================================
   BudgetFocus v5.0 — Import : Microsoft Money (QIF, OFX, CSV)
   ========================================================================== */

function openImportModal() {
  const accOpts = state.accounts.map(a => `<option value="${a.id}" ${state.selectedAccountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');
  openModal(`
    <div class="flex items-center justify-between mb-4">
      <h3 class="text-base font-bold text-slate-900">Importer un fichier MS Money</h3>
      <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700 text-lg">&times;</button>
    </div>
    <div class="space-y-3 text-sm">
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Compte cible</label>
      <select id="impAccountInput" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white">${accOpts}</select></div>
      <div><label class="block text-xs font-semibold text-slate-600 mb-1">Fichier (.qif, .ofx, .csv)</label>
      <input type="file" id="impFileInput" accept=".qif,.ofx,.csv,.txt" class="w-full text-xs border border-slate-200 rounded-xl p-2" /></div>
      <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Annuler</button>
        <button type="button" onclick="processMsMoneyImport()" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Importer</button>
      </div>
    </div>`);
}

async function processMsMoneyImport() {
  const accId = document.getElementById('impAccountInput').value;
  const file = document.getElementById('impFileInput')?.files?.[0];
  if (!file) { showToast('Veuillez choisir un fichier.', 'error'); return; }
  const reader = new FileReader();
  reader.onload = async (e) => {
    pushUndoSnapshot(`Import MS Money (${file.name})`);
    const text = String(e.target.result || '');
    const ext = file.name.toLowerCase();
    let parsedTxs = [];
    if (ext.endsWith('.qif')) parsedTxs = parseQif(text);
    else if (ext.endsWith('.ofx')) parsedTxs = parseOfx(text);
    else parsedTxs = parseCsv(text);

    const acc = state.accounts.find(a => a.id === accId);
    for (let idx = 0; idx < parsedTxs.length; idx++) {
      const item = parsedTxs[idx];
      const cleanLabel = normalizeUpper(item.label || 'OPERATION IMPORTEE').trim();
      const tx = {
        id: `tx_imp_${Date.now()}_${idx}`, accountId: accId, date: item.date,
        label: cleanLabel, amount: item.amount, cleared: Boolean(item.cleared),
        reconciled: false, isProExpense: isKnownProLabel(cleanLabel), isExceptional: false
      };
      state.transactions.push(tx);
      await dbPut(STORE_NAMES.transactions, tx);
      if (acc) {
        acc.balance = Number(((Number(acc.balance) || 0) + item.amount).toFixed(2));
      }
    }
    if (acc) await dbPut(STORE_NAMES.accounts, acc);
    closeModal();
    await saveStateToDB();
    renderAll();
    showToast(`${parsedTxs.length} opération(s) importée(s).`, 'success');
  };
  reader.readAsText(file, 'ISO-8859-1');
}

function parseQifDate(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2})[\/\-'](\d{1,2})[\/\-'](\d{2,4})$/);
  if (!m) return buildMonthIsoDate(state.currentMonth, 1);
  let y = m[3].length === 2 ? '20' + m[3] : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function parseQif(text) {
  const blocks = text.split('^');
  const out = [];
  blocks.forEach(b => {
    const lines = b.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let date = '', amount = null, payee = '', memo = '', cleared = false;
    lines.forEach(line => {
      const code = line[0];
      const val = line.slice(1).trim();
      if (code === 'D') date = parseQifDate(val);
      else if (code === 'T') amount = parseFloat(val.replace(/\s/g, '').replace(',', '.'));
      else if (code === 'P') payee = val;
      else if (code === 'M') memo = val;
      else if (code === 'C') cleared = val.toUpperCase() === 'X' || val.toUpperCase() === 'R' || val === '*';
    });
    if (amount !== null && !isNaN(amount)) {
      out.push({ date: date || buildMonthIsoDate(state.currentMonth, 1), label: [payee, memo].filter(Boolean).join(' - ') || 'OPERATION QIF', amount, cleared });
    }
  });
  return out;
}

function parseOfx(text) {
  const out = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  blocks.forEach(b => {
    const dt = (b.match(/<DTPOSTED>(\d{8})/i) || [])[1];
    const amtStr = (b.match(/<TRNAMT>([^\r\n<]+)/i) || [])[1];
    const name = (b.match(/<NAME>([^\r\n<]+)/i) || [])[1] || '';
    const memo = (b.match(/<MEMO>([^\r\n<]+)/i) || [])[1] || '';
    const amount = parseFloat((amtStr || '').replace(',', '.'));
    if (!isNaN(amount)) {
      const date = dt ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` : buildMonthIsoDate(state.currentMonth, 1);
      out.push({ date, label: [name.trim(), memo.trim()].filter(Boolean).join(' - ') || 'OPERATION OFX', amount, cleared: false });
    }
  });
  return out;
}

function parseCsv(text) {
  const out = [];
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  lines.forEach(line => {
    const sep = line.includes(';') ? ';' : ',';
    const cols = line.split(sep).map(c => c.replace(/^"|"$/g, '').trim());
    if (cols.length < 3) return;
    const dateMatch = cols[0].match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!dateMatch) return;
    const date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
    const amount = parseFloat(cols[cols.length - 1].replace(/\s/g, '').replace(',', '.'));
    if (!isNaN(amount)) {
      out.push({ date, label: cols[1] || 'OPERATION CSV', amount, cleared: false });
    }
  });
  return out;
}
