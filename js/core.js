'use strict';

/* ==========================================================================
   BudgetFocus v4.0 — Core : Constantes, état & utilitaires
   ========================================================================== */

const STORAGE_KEY = 'budget_focus_state_v2';
const DB_KEYS = {
  accounts: 'budget_focus_db_accounts_v2',
  fixed: 'budget_focus_db_fixed_v2',
  incomes: 'budget_focus_db_incomes_v2',
  savings: 'budget_focus_db_savings_v2',
  transfers: 'budget_focus_db_transfers_v2',
  transactions: 'budget_focus_db_transactions_v2',
  reconciliations: 'budget_focus_db_reconciliations_v2',
  settings: 'budget_focus_db_settings_v2'
};

const LEGACY_KEYS = [
  'budget_focus_scheduled_v2',
  'budget_focus_state_v1',
  'budget_focus_state',
  'budgetFocusState',
  'budget_focus_backup'
];

const ACCOUNT_COLORS = ['#0f172a', '#2563eb', '#059669', '#d97706', '#7c3aed', '#e11d48', '#0891b2'];

const undoStack = [];
let autosaveFileHandle = null;
let lastUsedTxDate = null;
let reconcileModeActive = false;
let autocompleteActiveIndex = 0;
let state = null;

function getCurrentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getNextYearMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getMonthBounds(ym) {
  const [y, m] = ym.split('-').map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  return { start: `${ym}-01`, end: `${ym}-${String(maxDay).padStart(2, '0')}` };
}

function buildMonthIsoDate(ym, day) {
  const [y, m] = ym.split('-').map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  const safeDay = Math.max(1, Math.min(maxDay, Number(day) || 1));
  return `${y}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function formatEuro(val) {
  const num = Number(val) || 0;
  return num.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatDateFR(isoStr) {
  if (!isoStr) return '';
  const parts = String(isoStr).split('-');
  if (parts.length !== 3) return isoStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function normalizeUpper(str) {
  return String(str || '').toUpperCase();
}

function safeParseJson(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function createDefaultState() {
  const ym = getCurrentYearMonth();
  const bounds = getMonthBounds(ym);
  return {
    currentMonth: ym,
    periodStart: bounds.start,
    periodEnd: bounds.end,
    selectedAccountId: 'all',
    autoInsertEnabled: true,
    autoInsertDays: 3,
    showReconciled: false,
    lastUsedTxDate: null,
    excludedUnplannedIds: [],
    proLabels: [],
    reconciliationsDb: {
      acc_main: {
        accountId: 'acc_main',
        lastReconcileDate: bounds.start,
        lastReconcileBalance: 0,
        statementDate: bounds.end,
        statementBalance: 0,
        history: []
      }
    },
    accounts: [{
      id: 'acc_main', name: 'Compte Courant', type: 'checking', balance: 0,
      color: '#0f172a', parentAccountId: '', settlementDay: 28,
      lastReconcileDate: bounds.start, lastReconcileBalance: 0
    }],
    recurring: [],
    periodicTransfers: [],
    transactions: []
  };
}

function normalizeReconciliationsDb(accounts, rawDb) {
  const db = rawDb && typeof rawDb === 'object' ? { ...rawDb } : {};
  (accounts || []).forEach(acc => {
    const existing = db[acc.id] || {};
    const lastDate = existing.lastReconcileDate || acc.lastReconcileDate || `${getCurrentYearMonth()}-01`;
    const lastBal = Number(existing.lastReconcileBalance ?? acc.lastReconcileBalance ?? 0);
    db[acc.id] = {
      accountId: acc.id,
      lastReconcileDate: lastDate,
      lastReconcileBalance: lastBal,
      statementDate: existing.statementDate || buildMonthIsoDate(getCurrentYearMonth(), 28),
      statementBalance: existing.statementBalance != null ? Number(existing.statementBalance) : lastBal,
      history: Array.isArray(existing.history) ? existing.history : []
    };
    acc.lastReconcileDate = lastDate;
    acc.lastReconcileBalance = lastBal;
  });
  return db;
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  const colors = type === 'error' ? 'bg-rose-600 text-white'
    : type === 'success' ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-white';
  el.className = `${colors} px-4 py-2.5 rounded-xl shadow-lg text-xs font-medium transition-opacity duration-300`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 2800);
}

function closeModal() {
  const backdrop = document.getElementById('modalBackdrop');
  if (backdrop) backdrop.classList.add('hidden');
}

function openModal(html) {
  const box = document.getElementById('modalBox');
  const backdrop = document.getElementById('modalBackdrop');
  if (!box || !backdrop) return;
  box.innerHTML = html;
  backdrop.classList.remove('hidden');
}

function toggleBackupMenu() {
  const menu = document.getElementById('backupMenu');
  if (menu) menu.classList.toggle('hidden');
}
