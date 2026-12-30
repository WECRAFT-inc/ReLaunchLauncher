# Cadeaux et bouton « Jouer » des events

État au 29/12/2026 : codé et testé, module installé dans le Worker, launcher **pas encore publié aux joueurs**.

## Cadeaux

Quand l'équipe offre quelque chose depuis le panel, le joueur voit à sa connexion « Tu as reçu un cadeau ! De la part de … », ouvre la carte, puis choisit « Équiper » (skin du launcher, badge) ou « Continuer ».

- **Déclenchent l'animation :** skins du launcher, badges, Éclats, articles de la boutique, cosmétiques ReLinked.
- **Ne la déclenchent pas :** les codes entrés par le joueur, les achats, les retraits d'Éclats, ce qui a été offert avant l'installation, un skin déjà possédé.
- Le joueur possède le cadeau dès l'envoi. « Plus tard » le remontre au prochain démarrage.
- Rien ne s'affiche pendant un lancement ou par-dessus une autre fenêtre.
- **Ouverture (5,2 s) :** une lettre cachetée. Le sceau de cire craque puis casse (1,45 s), le rabat s'ouvre, la carte monte de l'enveloppe et se retourne (4,2 s). Bouton « Passer » ou Échap pour aller à la révélation. Animations désactivées : carte montrée directement. Tout est placé par `giftScene.ts` ; les temps sont dans `giftScore.ts` et la musique est mixée dessus : ne pas changer l'un sans l'autre.
- **Sons :** à l'arrivée, à l'ouverture (trois fins : normale, grand cadeau, Éclats) et quand on équipe. Activés d'origine ; haut-parleur dans la fenêtre du cadeau, ou Réglages > Apparence > « Son des cadeaux ». Vrais instruments : VSCO 2 Community Edition, licence CC0 1.0 (github.com/sgossner/VSCO-2-CE).
- **Refaire les fichiers :** `tools/cadeau/orch.py` (musique) et `tools/cadeau/matieres.py` (papier, cire, dorure). Résultats dans `electron/src/renderer/assets/cadeau/` (`sons`, `lettre`).
- Carte : mêmes couleurs, textes et polices que le générateur de cartes (`electron/src/renderer/ui/giftLook.ts` et `giftCard.ts`).

### Installer le module dans `relink-auth`

1. Coller `tools/worker/relink-gifts.js` juste au-dessus de `const ROUTES = [` (celui suivi de `...RL_GRADE_ROUTES,`).
2. Ajouter `...RL_GIFT_ROUTES,` en **première** entrée du tableau.
3. Déployer. La table `launcher_gifts` se crée toute seule.

| Route | Rôle |
|---|---|
| `GET /launcher/me/gifts` | Cadeaux pas encore ouverts |
| `POST /launcher/me/gifts/:id/open` | Cadeau ouvert |
| Routes « offrir » existantes | Acceptent en plus `"gift": { "from", "message" }`, ou `"gift": false` (sans animation) |

Sans le champ `gift` (ancien panel), l'animation s'affiche avec « L'équipe ReLaunch », sauf pour les Éclats.

## Liste des joueurs (panel)

Pages **Skins du launcher** et **Badges** : le bouton « Liste des joueurs » montre qui a quoi, avec un filtre par skin ou par badge et un bouton « Retirer ». La fiche d'un skin a le même bloc « Joueurs » que celle d'un badge.

Module `tools/worker/relink-holders.js`, à coller après celui des cadeaux, juste au-dessus de `const ROUTES = [`, puis ajouter `...RL_HOLDER_ROUTES,` en **première** entrée du tableau. Aucune table.

| Route | Rôle |
|---|---|
| `GET /admin/launcher-skins/holders`, `GET /admin/grades/holders` | Joueurs, façon dont ils l'ont eu, date |
| `POST /admin/launcher-skins/:id/grant` | Accepte en plus `"players": [...]` (100 au plus) |
| `DELETE /admin/launcher-skins/:id/grants/:discordId` | Retire un skin. Les Éclats d'un achat ne sont pas rendus, et un code encore valable le redonnerait |

## « Jouer » sur un event

Vaut pour tous les events, sans réglage par event. Dans le panel, il faut seulement relier l'event à un **serveur** et à un **modpack publié**.

1. Un clic installe ou met à jour le modpack, puis lance le jeu. Sans modpack publié, le bouton indique « Bientôt ».
2. Le jeu se connecte tout seul au serveur (lancement direct). Avec le launcher officiel, le joueur passe par Multijoueur.
3. Le serveur est inscrit dans `servers.dat` à chaque lancement, à l'adresse du panel. Les serveurs du joueur sont gardés.
4. Menu sans « Solo » : ReLaunch installe FancyMenu et ses dépendances depuis Modrinth (sa licence interdit de l'héberger ailleurs) et cache le bouton. Minecraft 1.12.2, 1.16.5, 1.18.2 et plus, selon les versions de FancyMenu. En vanilla, ou si aucune version n'existe, le menu reste normal.
