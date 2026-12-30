# Mon budget local

Ouvrez `index.html` dans un navigateur moderne. La page est autonome : elle ne nécessite ni serveur ni connexion Internet, y compris pour lire les fichiers XLS et XLSX.

Les données sont enregistrées dans le stockage local du navigateur. Utilisez régulièrement **Exporter JSON** pour conserver une sauvegarde et la restaurer sur un autre appareil ou après effacement des données du navigateur.

## Fonctionnalités

- Comptes bancaires, liquidités, placements et cartes bleues avec solde initial daté, et soldes réel et prévisionnel affichés directement dans les boutons de chaque compte.
- Hiérarchie visuelle **compte bancaire → carte bleue**, avec des sous-onglets **Opérations** et **Échéancier** dans chaque compte.
- Opérations manuelles dans le sous-onglet de chaque compte : comptes débité et crédité préremplis avec le compte actif, modification des opérations réelles, historique **Annuler / Refaire** (boutons et `Ctrl+Z` / `Ctrl+Y`), date conservée après validation, boutons et touches `+`/`−`, suggestions cliquables en majuscules pour toute initiale, libellé automatique **VIREMENT DU [compte débité] VERS [compte crédité]** pour les virements et transformation en échéance.
- Dates affichées au format **JJ/MM/AAAA**, également utilisé par défaut pour les imports QIF.
- Case **Opération exceptionnelle** disponible pour les dépenses et recettes, ainsi que pour les placements d’un compte courant vers un compte de placement ; les autres virements sont exclus. Le comparatif distingue les opérations programmées, réelles modifiées et exceptionnelles.
- Dans chaque ligne d’opération réelle, les boutons **Exceptionnel** et **Remboursé** permettent de basculer ces statuts ; le remboursement direct est complet à la date de l’opération et marque celle-ci comme professionnelle.
- Tableaux triés par date croissante, avec code couleur : recettes vertes, dépenses rouges, virements bleus, prévisions jaunes et imports orange ; les échéances récurrentes et les types de comptes ont également des repères colorés. La colonne **Solde compte** est recalculée après chaque ligne, en réel ou en prévision selon le statut.
- Les virements affichent **−** pour le compte débité et **+** pour le compte crédité. Les soldes de tous les comptes partent du dernier rapprochement antérieur (solde final), ou du solde initial si aucun, puis intègrent les opérations suivantes en temps réel.
- Bases récurrentes pour les prélèvements fixes, revenus prévus, placements réguliers et virements périodiques.
- Génération automatique des prévisions pour les prélèvements, revenus, placements et virements. Par défaut, chaque opération prévisionnelle est placée 3 jours avant son échéance ; ce délai est modifiable et une valeur vide retombe sur 3 jours.
- Dans l’échéancier, le bouton **Intégrer** force une prévision dans le livre de compte à sa date d’échéance et conserve ses valeurs programmées pour le comparatif.
- Cartes bleues liées à un compte bancaire avec date de débit mensuel et montant des dépenses à débiter.
- Import de relevés QIF (ainsi que XLS, XLSX et CSV), propositions de rapprochement à valider et rapprochement bancaire automatique avec soldes, pointage et écart vert à zéro.
- Opérations professionnelles avec remboursement daté et montant.
- Synthèse **« du … au … »** toujours visible en pleine largeur, avec le mois en cours par défaut. Les comptes et les échéances ont une case **Inclure dans la synthèse**, également modifiable depuis un panneau dédié dans le tableau de bord. Le **solde réel** est la somme des soldes des comptes autorisés à la date de fin, hors soldes initiaux, CB et placements compris une seule fois ; les opérations exceptionnelles sont exclues. Seules les opérations dont tous les comptes sont autorisés sont prises en compte, y compris dans l’échéancier. Les rentrées et dépenses des comptes autorisés restent affichées comme flux. Les totaux par catégorie des échéances sont visibles dans leur section. Les formules et le camembert restent dans un cadre gauche compact et à droite.
- Interface compacte et soignée avec navigation horizontale, cartes et tableaux harmonisés, espaces resserrés, polices réduites et boutons **vert clair et texte vert foncé** pour une meilleure lisibilité.
- Import de comptes et opérations depuis Money en QIF ou JSON et export/sauvegarde JSON.

## Relevés bancaires

Les fichiers **QIF** sont pris en charge en priorité. Le parseur lit les transactions délimitées par `^` et les champs `D` (date), `T` ou `U` (montant signé), `P` (libellé), `M` (mémo) et `L` (catégorie). Choisissez le format des dates si votre export utilise `MM/JJ/AAAA` plutôt que `JJ/MM/AAAA`.

Pour les classeurs, le premier onglet est lu. Les colonnes suivantes sont reconnues, avec ou sans accents :

- `Date`
- `Libellé`, `Label`, `Description` ou `Opération`
- `Montant`, avec des montants signés, ou les colonnes `Débit` et `Crédit`
- facultativement `Sens` ou `Direction`

Les dates `JJ/MM/AAAA`, `AAAA-MM-JJ` et les dates Excel sont acceptées. Les doublons sont ignorés lors d’un nouvel import.

## Import Money

L’import Money accepte les fichiers **QIF** avec des blocs `!Account` (`N` pour le nom, `T` pour le type) suivis des transactions `!Type:...`. Il accepte aussi un JSON Money avec les clés françaises ou anglaises. Exemple JSON :

```json
{
  "comptes": [
    {
      "id": "courant",
      "nom": "Compte courant",
      "type": "bank",
      "soldeInitial": "1000,00",
      "dateSoldeInitial": "01/01/2025"
    }
  ],
  "operations": [
    {
      "date": "05/01/2025",
      "libelle": "Loyer",
      "montant": "-700,00",
      "compte": "courant"
    }
  ]
}
```

Exemple QIF Money :

```qif
!Account
NCompte courant
TBank
!
!Type:Bank
D05/01/2025
T-700,00
PLoyer
^
```

Un virement peut préciser `compteDestination` dans le JSON. Les champs `professionnel`, `rembourse`, `montantRembourse` et `dateRemboursement` sont également reconnus.

## Tests

```bash
node --test tests/core.test.cjs
```

Les tests couvrent les échéances et leur fenêtre d’anticipation, les soldes, les remboursements, les débits carte, les conversions en échéance, le comparatif programmé/réel, les imports QIF et Money, le rapprochement bancaire et la lecture de vrais classeurs XLS/XLSX.

## Bibliothèque tierce

SheetJS Community Edition 0.20.3 est intégré dans `index.html` pour la lecture des feuilles de calcul. Sa licence Apache 2.0 est fournie dans `XLSX-LICENSE.txt`.

---

## Note d’origine du dépôt

Rapport de visite — rénovation énergétique & MaPrimeAdapt' (outil HTML autonome).

Ce dépôt recevra les évolutions de l'outil, notamment la BDD « Descriptifs de travaux 3CL ».
