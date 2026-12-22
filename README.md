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
- **Chemin de sauvegarde personnalisable** : à la première exportation, vous choisissez un **dossier racine** (mémorisé pour tous les autres projets). Ensuite, chaque export pré-remplit un chemin modifiable suivant le motif **« EPCI NOM VILLE CONSEILLER »** (ex. `TVV Dupont_Jean Tours DME` : initiales de l'EPCI, nom du dossier, ville, initiales du conseiller) — vous validez ou modifiez ce chemin librement ; les sous-dossiers sont créés si besoin et le chemin utilisé est mémorisé par dossier pour la prochaine fois.
- Au premier lancement, le rapport existant est automatiquement migré comme premier dossier.

L'outil reste un fichier HTML autonome, utilisable hors-ligne, sans serveur ni compte.
