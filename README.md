# LKN Makro — Carnet de muscu

Application web (PWA) de suivi des macros, du poids et des séances. Aucun outil de build : on dépose les fichiers tels quels sur l'hébergeur.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Structure de la page (~35 Ko) |
| `app.css` | Styles de base (identité Argent) |
| `themes.css` | Les 4 thèmes : Argent, Terminal, Carnet, Fonte |
| `fonts.css` + `fonts/` | Polices en local (woff2), chargées seulement si le thème actif les utilise |
| `app.js` | Logique de l'application |
| `fb.js` | Firebase (SDK modulaire), chargé à la demande |
| `foods.json` | Table Ciqual, chargée à la première ouverture de l'Assiette |
| `sw.js` | Service worker (hors ligne, affichage instantané) |

## Thèmes

Chaque thème change la police, les formes, les textures, le logo, le menu d'accueil, les boutons, les barres et la navigation. Pour en ajouter un : un bloc de variables `[data-theme="x"]` et un bloc de structure `html[data-theme=x] …` dans `themes.css`, puis une entrée dans `THEMES` (début de la section « Réglages » de `app.js`).

## Mises à jour

Changer `CACHE` dans `sw.js` (ex. `"lkn-v4"`) force le renouvellement des fichiers en cache chez les utilisateurs.
