# Grades : module du Worker `relink-auth`

État au 25/12/2026 : module **installé dans le Worker** `relink-auth` (24/12), retouche du 25/12 : un grade retiré peut être repris avec un autre code.

Le launcher affiche les grades (profil, « Grades », et à côté du pseudo des amis), mais c'est le Worker qui compte et attribue. Sans ce module, la page indique « Les grades arrivent bientôt. »

## Grades de départ

| Grade | Condition |
|---|---|
| Alpha Testeur | Code de déblocage |
| Bêta Testeur | Code de déblocage |
| Noël 2026 | Jouer 30 minutes entre le 23 et le 26 décembre 2026 |
| Nouvelle Année 2027 | Jouer 30 minutes entre le 30 décembre 2026 et le 2 janvier 2027 |
| 1 an de service | Compte ReLink créé depuis 1 an |

Les jours sont inclus, à l'heure de Paris. Les 30 minutes se cumulent sur toute la période.

## Coller le module

1. Ouvre le Worker **relink-auth** → *Modifier le code*.
2. Cherche `const ROUTES = [` **suivi de** `...EXTRA_ROUTES,` (c'est le second du fichier).
3. **Juste au-dessus**, colle tout `tools/worker/relink-grades.js`.
4. Ajoute `...RL_GRADE_ROUTES,` comme **toute première entrée** du tableau :
   ```js
   const ROUTES = [
     ...RL_GRADE_ROUTES,
     ...EXTRA_ROUTES,
   ```
5. *Déployer*. Rien à créer dans D1 : les tables et les cinq grades se créent à la première requête.

## Ce qu'il faut savoir

- **Temps de jeu :** celui de la série de jours. Il faut être connecté à ReLink et lancer le jeu depuis ReLaunch 2.0.29-rc ou plus récent. À l'installation, le temps déjà compté pour la dernière journée jouée est repris ; les journées d'avant sont perdues.
- **Codes :** même case que les codes de skins, même limite d'essais. Ils marchent aussi dans les launchers sortis avant la page « Grades ».
- **Grade retiré par l'administration :** il n'est pas redonné automatiquement (temps de jeu, ancienneté). Il se redonne à la main ou avec un code, mais pas avec le code qui l'avait déjà donné à ce joueur.

## Routes

| Route | Rôle |
|---|---|
| `GET /launcher/me/grades` | Grades du joueur, progression, grade affiché |
| `PUT /launcher/me/grades` | `{ "equipped": "noel-2026" }`, ou `null` |
| `GET /admin/grades` | Fiches, nombre de joueurs, lots de codes |
| `PUT /admin/grades/:id` | Crée ou modifie une fiche : `{ name, desc, image, kind, active, secret, … }` |
| `DELETE /admin/grades/:id` | Supprime un grade que personne n'a |
| `POST /admin/grades/:id/codes` | `{ count, uses, label, expiresAt }` : les codes ne sont montrés qu'une fois |
| `DELETE /admin/grade-codes/:batchId` | Désactive un lot de codes |
| `POST /admin/grades/:id/grant` | `{ "players": ["pseudo", …] }` : offre le grade |
| `DELETE /admin/grades/:id/grants/:joueur` | Retire le grade à un joueur |

`kind` vaut `code`, `play` (avec `from`, `to` en `AAAA-MM-JJ`, et `seconds`) ou `age` (avec `months`). `image` : PNG de 3 Ko au plus en `data:`, 32 × 32 pixels conseillé. Un grade créé ici apparaît sans nouvelle version du launcher.

**Reste à faire :** l'écran de création dans le panel admin.
