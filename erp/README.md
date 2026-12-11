# Réseau — ERP pour petites entreprises (nom de code)

Réseau présente l'entreprise comme un **plan de transport**. Chaque grand domaine est une **ligne** : Ventes, Achats, Stock, Fabrication, Finance, Équipe, Projets & SAV, Bureau. Chaque module est une **station**, et les documents circulent d'une station à l'autre : devis → commande → livraison → facture → paiement.

## Ce qu'il y a dedans

- **29 modules** : clients, opportunités, devis, commandes, livraisons, factures, avoirs, caisse, fournisseurs, bons de commande, réceptions, factures fournisseurs, articles, mouvements de stock, inventaire, nomenclatures, ordres de fabrication, équipements, paiements, comptes, trésorerie, comptabilité (journal, balance, TVA, export FEC), notes de frais, salariés, congés, recrutement, projets, tâches, temps, SAV, agenda, rapports, documents.
- **« Où allez-vous ? »** (Ctrl K) : une recherche qui comprend des intentions comme « nouvelle facture pour Café Lumière », « factures en retard » ou « stock bas ».
- **L'Aiguilleur** (Ctrl J) : un assistant IA qui répond à partir de vos chiffres, vous emmène au bon endroit et prépare des formulaires déjà remplis.
- **Dépôt IA** : glissez un fichier n'importe où. L'IA lit les PDF et les photos (facture, bon de commande, CV, ticket…) et propose les fiches à créer, que vous validez. Les CSV et Excel s'importent avec une correspondance automatique des colonnes.
- **Mentions légales françaises** sur les documents imprimables : numérotation continue, SIREN, nature de l'opération, indemnité de 40 €, franchise 293 B, TVA sur les débits. On trouve aussi l'export FEC et des factures émises non supprimables.

## Architecture

- Next.js (App Router) + React + TypeScript, zustand.
- **Local-first** : les données et les fichiers restent dans le navigateur (IndexedDB). Une sauvegarde JSON s'exporte et se restaure depuis les Réglages.
- IA côté serveur uniquement (`src/app/api/ai/*`), avec le SDK Anthropic et la **passerelle IA de Netlify**. Netlify fournit `ANTHROPIC_API_KEY` et `ANTHROPIC_BASE_URL` aux fonctions, sans aucune clé dans le code. Le modèle se règle avec `ERP_AI_MODEL` (par défaut `claude-opus-5-5`).
- Sans IA, tout fonctionne quand même : la recherche et les réponses de l'assistant sont calculées localement, et les tableaux s'importent sans IA.

```
src/lib/schema.ts      modules, champs, statuts, actions métier
src/lib/flows.ts       transformations (devis→commande→livraison→facture, réception, paiement…)
src/lib/accounting.ts  écritures, balance, TVA, FEC
src/lib/importer.ts    import CSV/Excel et propositions de l'IA
src/lib/ai-server.ts   consignes et schémas de sortie de l'IA
```

## Lancer

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # build de production
```

## Prochaines étapes conseillées

1. Comptes utilisateurs et base de données cloud, pour plusieurs postes et la synchronisation.
2. Factur-X / plateforme agréée, pour la réception obligatoire des e-factures à partir du 1er septembre 2026.
3. Rapprochement bancaire automatique (agrégateur DSP2) et paie via un partenaire.
