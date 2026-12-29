'use strict';

/* ==========================================================================
   BudgetFocus v5.0 — Main : Initialisation
   ========================================================================== */

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'
    && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    undoLastOperation();
  }
});

window.onload = async function () {
  try {
    await initDB();
    await recoverFromLegacyStorage(true);
    state = await loadStateFromDB();
    if (state.lastUsedTxDate) lastUsedTxDate = state.lastUsedTxDate;
    if (state.autoInsertEnabled) await runAutoInsertCheck();
    await saveStateToDB();
    renderAll();
  } catch (e) {
    console.error('Erreur initialisation:', e);
    showToast('Erreur d\'initialisation de la base de données', 'error');
  }
};

window.addEventListener('beforeunload', () => {
  saveStateToDB();
});
