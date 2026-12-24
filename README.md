# rapport

Rapport de visite — rénovation énergétique & MaPrimeAdapt' (outil HTML autonome).

Ce dépôt recevra les évolutions de l'outil, notamment la BDD « Descriptifs de travaux 3CL ».

## Gestion multi-dossiers 100% locale

`Compte Rendu Multi Dossiers.html` intègre un gestionnaire de dossiers directement dans la barre du haut (groupe « 📁 Dossiers ») :

- **Plusieurs dossiers en parallèle** : onglets cliquables pour basculer instantanément d'un dossier à l'autre ; chaque saisie est sauvegardée automatiquement (index en `localStorage`, données complètes avec photos en IndexedDB).
- **➕ Nouveau dossier** : le dossier en cours est sauvegardé, un dossier vierge est créé.
- **⚙️ Gérer** : ouvrir, renommer, **clôturer**, exporter un dossier en `.json` (dossiers en cours uniquement).
- **📦 Archive** : les dossiers clôturés disparaissent immédiatement des onglets et sont retrouvés dans l'archive (badge avec le nombre de dossiers archivés) : rouvrir, exporter un dossier, **sauvegarder toute l'archive (.json)** ou **supprimer définitivement** un dossier.
- **📥 Tout exporter (.json)** / **📂 Importer (.json)** : sauvegarde globale de tous les dossiers (et import, y compris des exports existants au format v2).
- **Sauvegarde dans un fichier précis** : chaque export ouvre la boîte de dialogue native « Enregistrer sous » avec un nom pré-rempli (client + date, ex. `Sauvegarde_Dupont_Jean_2026-12-22.json`) que vous validez dans le dossier de votre choix (API File System Access ; repli sur le téléchargement classique sinon).
- **Enregistrement du JSON en C/R** : `<racine globale>/<C>/<R>/fichier.json`. **C** = dossier réel par EPCI, choisi dans **l'explorateur de fichiers** via « 🔄 Changer C » (défaut = code EPCI ex. `CVL`, ou chemin texte `D1/D2/.../D` en repli). **R** = dossier client créé dans C s'il n'existe pas, motif personnalisable **par EPCI** (défaut `{CODE} {NOM} {VILLE} {DME}`, ex. `CVL BATTAGLINI Chinon DME`). C et R modifiables à tout moment dans ⚙️ → « 📁 Paramètres de sauvegarde » (« 🔄 Changer C » ouvre l'explorateur de fichiers, « ✏️ Changer R » édite le motif). Au clic sur Exporter, la boîte « Enregistrer sous » s'ouvre directement dans C/R avec le nom de fichier pré-rempli (ex. `Sauvegarde_BATTAGLINI_2026-12-24.json`). En file://, autorisez l'accès aux fichiers (« Autoriser à chaque visite ») pour que le dossier paramétré soit utilisé. Annuler = rien de créé/écrit.
- Au premier lancement, le rapport existant est automatiquement migré comme premier dossier.

L'outil reste un fichier HTML autonome, utilisable hors-ligne, sans serveur ni compte.
