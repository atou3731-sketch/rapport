'use strict';

/* ==========================================================================
   BudgetFocus v4.0 — Main : Initialisation de l'application
   ========================================================================== */

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'
    && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    undoLastOperation();
  }
});

window.onload = function () {
  state = loadState();
  if (state.lastUsedTxDate) lastUsedTxDate = state.lastUsedTxDate;
  recoverFromLegacyStorage(true);
  if (state.autoInsertEnabled) runAutoInsertCheck();
  saveState();
  renderAll();
};

window.addEventListener('beforeunload', () => {
  saveState();
});
