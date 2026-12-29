'use strict';

/* ==========================================================================
   BudgetFocus v5.0 — Core : Constantes, état & utilitaires
   ========================================================================== */

const DB_NAME = 'BudgetFocusDB';
const DB_VERSION = 1;
const STORE_NAMES = {
  accounts: 'accounts',
  recurring: 'recurring',
  transfers: 'transfers',
  transactions: 'transactions',
  reconciliations: 'reconciliations',
  settings: 'settings'
};

const ACCOUNT_COLORS = ['#0f172a', '#2563eb', '#059669', '#d97706', '#7c3aed', '#e11d48', '#0891b2'];

const undoStack = [];
let autosaveFileHandle = null;
let lastUsedTxDate = null;
let reconcileModeActive = false;
let autocompleteActiveIndex = 0;
let state = null;
let db = null;

/* --------------------------------------------------------------------------
   IndexedDB — Initialisation
   -------------------------------------------------------------------------- */

function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORE_NAMES.accounts)) {
        database.createObjectStore(STORE_NAMES.accounts, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORE_NAMES.recurring)) {
        database.createObjectStore(STORE_NAMES.recurring, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORE_NAMES.transfers)) {
        database.createObjectStore(STORE_NAMES.transfers, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORE_NAMES.transactions)) {
        database.createObjectStore(STORE_NAMES.transactions, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORE_NAMES.reconciliations)) {
        database.createObjectStore(STORE_NAMES.reconciliations, { keyPath: 'accountId' });
      }
      if (!database.objectStoreNames.contains(STORE_NAMES.settings)) {
        database.createObjectStore(STORE_NAMES.settings, { keyPath: 'key' });
      }
    };
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbGet(storeName, key) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.put(value);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function dbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.delete(key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function dbClear(storeName) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/* --------------------------------------------------------------------------
   Utilitaires de dates
   -------------------------------------------------------------------------- */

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

/* --------------------------------------------------------------------------
   Utilitaires de formatage
   -------------------------------------------------------------------------- */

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

/* --------------------------------------------------------------------------
   État par défaut
   -------------------------------------------------------------------------- */

function createDefaultState() {
  const ym = getCurrentYearMonth();
  const bounds = getMonthBounds(ym);
  return {
    currentMonth: ym,
    periodStart: bounds.start,
    periodEnd: bounds.end,
    selectedAccountId: 'all',
    activeTab: 'synthesis',
    autoInsertEnabled: true,
    autoInsertDays: 3,
    showReconciled: false,
    lastUsedTxDate: null,
    excludedUnplannedIds: [],
    proLabels: [],
    accounts: [{
      id: 'acc_main', name: 'Compte Courant', type: 'checking', balance: 0,
      color: '#0f172a', parentAccountId: '', settlementDay: 28,
      lastReconcileDate: bounds.start, lastReconcileBalance: 0
    }],
    recurring: [],
    periodicTransfers: [],
    transactions: [],
    reconciliationsDb: {}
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

/* --------------------------------------------------------------------------
   Notifications & modales
   -------------------------------------------------------------------------- */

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
