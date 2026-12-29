# Skins du launcher ReLaunch (`.rlskin`) — format v1

Un skin change tout le launcher : fond animé, couleurs, typographie, barres à motifs, cadres, bouton Jouer, transition entre pages et écran de lancement, avec des variantes Liquid Glass et Mat. Il se publie depuis le panneau d'administration et s'obtient dans ReLaunch **sans nouvelle version du launcher**.

Un skin ne contient **aucun code** : ni script, ni CSS libre, ni HTML. Il contient seulement des valeurs (couleurs, tailles, chemins d'images, images-clés d'animation limitées) que le launcher vérifie, puis applique lui-même. Un skin malveillant ne peut donc pas exécuter quoi que ce soit.

## 1. Fichier `.rlskin`

C'est une archive ZIP qui contient :

- `skin.json` à la racine, décrit plus bas ;
- les images : `.png`, `.jpg`, `.webp` ou `.gif`. Le `.svg` est accepté **seulement dans un skin signé publié par ReLink** et refusé en aperçu local ;
- les polices : `.woff2`, `.woff`, `.ttf` ou `.otf` ;
- les sons : `.ogg` ou `.mp3`, 3 Mo chacun au plus (voir la section 7).

Limites :
- 40 Mo par archive ;
- 12 Mo par fichier ;
- 300 fichiers ;
- chemins relatifs simples : pas de `..`, pas de `\`, pas de nom réservé Windows.

## 2. `skin.json`

```json
{
  "format": "relaunch-skin",
  "version": 1,
  "id": "grande-vague",
  "name": "La Grande Vague",
  "author": "Équipe ReLaunch",
  "skinVersion": "1.0.0",
  "description": "D'après l'estampe de Hokusai.",
  "followsTheme": false,
  "tokens": { "acc": "#38bdf8", "acc2": "#bae6fd", "accDeep": "#0369a1", "spark": "#e0f2fe", "night": "#06121f", "ink": "#f8fafc", "inkSoft": "#cbd5e1", "inkFaint": "#64748b", "line": "rgba(255,255,255,.12)", "card": "rgba(255,255,255,.05)" },
  "fonts": { "display": { "file": "fonts/titre.woff2", "family": "Titre" }, "body": { "file": "fonts/texte.woff2", "family": "Texte" } },
  "background": {
    "color": "#06121f",
    "gradient": "linear-gradient(180deg, #06121f, #0b2740)",
    "layers": [
      { "image": "img/ciel.webp", "size": "cover", "position": "center", "opacity": 1 },
      { "image": "img/vagues.webp", "size": "100% 55%", "position": "center bottom", "opacity": 0.9, "blend": "normal", "repeat": false, "animation": "houle" }
    ],
    "overlay": "vignette"
  },
  "bars": { "pattern": "img/motif.png", "patternOpacity": 0.3, "background": "linear-gradient(180deg, rgba(8,30,52,.82), rgba(4,14,26,.9))", "border": "rgba(125,211,252,.35)", "radius": 18 },
  "frames": { "radius": 18, "border": "rgba(125,211,252,.28)", "glow": "#38bdf8", "background": "rgba(8,30,52,.55)" },
  "playButton": { "image": "img/sceau.png", "background": "linear-gradient(180deg, #e0f2fe, #38bdf8)", "text": "#06121f", "radius": 999, "animation": "pouls" },
  "transition": { "type": "wave", "durationMs": 420 },
  "launchScreen": { "image": "img/lancement.webp", "text": "Le large t'attend", "animation": "houle" },
  "animations": {
    "houle": { "durationMs": 9000, "iterations": "infinite", "direction": "alternate", "easing": "ease-in-out", "delayMs": 0,
      "keyframes": [ { "offset": 0, "transform": "translateY(0px)" }, { "offset": 1, "transform": "translateY(-14px) scaleX(1.03)", "opacity": 0.95 } ] },
    "pouls": { "durationMs": 2400, "iterations": "infinite", "direction": "alternate",
      "keyframes": [ { "filter": "brightness(1)" }, { "filter": "brightness(1.15)" } ] }
  },
  "variants": {
    "liquidGlass": { "tokens": {}, "bars": { "background": "linear-gradient(180deg, rgba(186,230,253,.18), rgba(8,30,52,.35))" }, "cardBackground": "rgba(186,230,253,.08)" },
    "mat": { "bars": { "background": "linear-gradient(180deg, rgba(8,30,52,.95), rgba(4,14,26,.98))" } }
  }
}
```

Seuls `format`, `version`, `id` et `name` sont obligatoires. Tout le reste est facultatif : une valeur absente garde l'apparence normale du launcher.

| Champ | Valeurs permises |
|---|---|
| `id` | minuscules, chiffres et tirets, 2 à 60 caractères |
| couleurs | `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` / `rgba()`, `hsl()` / `hsla()` |
| dégradés | `linear-gradient(<angle>deg, couleur [n%], …)` ou `radial-gradient(circle\|ellipse [at …], …)`, 2 à 8 couleurs |
| `followsTheme` | `true` : le skin garde les couleurs du thème choisi par le joueur et n'ajoute que le décor ; `false` : ses `tokens` s'appliquent et la rotation des thèmes se met en pause |
| `layers[].size` | `cover`, `contain`, `auto`, `120px`, `100% 55%` |
| `layers[].position` | `center`, `top`, `bottom`, `left`, `right`, `n%`, une ou deux valeurs |
| `layers[].blend` | `normal`, `screen`, `multiply`, `overlay`, `soft-light`, `lighten`, `darken`, `color-dodge` |
| `layers[]` | 8 calques au plus |
| `overlay` | `none`, `vignette`, `grain` |
| `transition.type` | `none`, `fade`, `slide`, `wave`, `zoom` ; durée de 0 à 3000 ms |
| `radius` | 0 à 40 px (bouton Jouer : jusqu'à 999) |

**Animations.** Chaque animation définit :
- 2 à 12 images-clés ;
- une durée de 100 ms à 10 min ;
- `iterations` : un nombre, ou `"infinite"` ;
- `direction` ;
- `easing` : `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`.

Seules ces propriétés sont animables :
- `transform`, avec `translate`, `translateX/Y`, `scale`, `scaleX/Y`, `rotate`, `skew`, `skewX/Y` (nombres en px, %, deg) ;
- `opacity`, de 0 à 1 ;
- `filter`, avec `hue-rotate`, `blur`, `brightness`, `saturate`, `contrast` ;
- `backgroundPosition`.

Une animation se relie à un calque de fond, au bouton Jouer ou à l'écran de lancement par son nom. Les animations sont coupées quand le joueur réduit les animations (dans les réglages ou dans Windows).

Une valeur invalide fait refuser **tout le skin**, avec un message qui dit laquelle. Un skin à moitié appliqué n'existe pas.

## 3. Créer, tester, publier

1. Crée un dossier avec `skin.json` et les images, sur le modèle de `tools/skin-exemple/`.
2. Fabrique l'archive :
   ```
   node tools/relaunch-skin.mjs pack tools/skin-exemple vague.rlskin
   ```
3. Teste-la dans ReLaunch, connecté avec un compte de l'équipe : Réglages, Apparence, « Aperçu d'un fichier skin (.rlskin)… ». Le skin est installé en aperçu local, non signé, et s'applique tout de suite.
4. Signe-la, sur un PC de confiance, avec la clé privée correspondant à `RELAUNCH_SIGNING_PUBLIC_KEY` du Worker :
   ```
   set RELAUNCH_SIGNING_KEY=<clé privée Ed25519, 32 octets base64>
   node tools/relaunch-skin.mjs sign vague.rlskin
   ```
   Le script écrit `vague.rlskin.sig` (base64) et affiche le SHA-256. La signature porte sur les **octets exacts** du fichier, comme le Worker l'exige pour les releases et les modpacks.
5. Dans le panneau, ouvre **Skins du launcher**, puis « Modifier » sur la fiche. Dans « Fichier du skin », indique la version du fichier, puis envoie `vague.rlskin` et `vague.rlskin.sig`.

## 4. Côté Worker (fait)

- **Envoi du fichier.** La route `POST /admin/launcher-skins/{id}/file` reçoit un multipart :
  - `metadata` = `{ "version": "1.0.0", "sha256": "<hex>" }` ;
  - `file` = l'archive `.rlskin`, 40 Mo maximum ;
  - `signature` = la signature.

  Le Worker recalcule le SHA-256, vérifie Ed25519, contrôle que c'est un ZIP contenant `skin.json`, puis le stocke : dans GitHub si `RELAUNCH_GITHUB_TOKEN` et `RELAUNCH_GITHUB_REPO` sont configurés, sinon dans R2.
- **Retrait du fichier.** `DELETE /admin/launcher-skins/{id}/file` retire le fichier publié. Le fichier lui-même se supprime ensuite depuis « Stockage ».
- **Fichier dans la réponse publique.** `GET /launcher/bootstrap` → `skins[]` contient `"file": { "id", "sha256", "size", "version" }`, ou `null`. Le fichier se télécharge par `GET /launcher/assets/{id}`, et sa signature par `?signature=1` (base64).
- **Fiche protégée.** Enregistrer la fiche du skin depuis le panel ne peut pas écraser `file`.
- **Skin à code (26/12/2026).** Si « Code » est la seule façon de le débloquer (`unlock.code`), le skin est absent de `GET /launcher/bootstrap` : personne ne le voit dans la liste. `GET /launcher/me` l'annonce dans `codeSkins`, seulement à ceux qui le possèdent, que son état soit « Publié » ou « À venir ». Avec une autre condition en plus (Shop, Event…), il reste affiché, verrouillé.
- **Déblocage (fait).** Un skin possédé correspond à une attribution, dans `skin_grants`. On en obtient une de trois façons :
  - **achat en Éclats** depuis le launcher (« Acheter · N éclats »). Le Worker débite le solde de façon atomique et inscrit la dépense dans `eclats_transactions`, avec la raison `launcher_skin` ;
  - **code de déblocage** généré dans le panel, depuis la fiche du skin (« Codes de déblocage »). Le Worker ne garde qu'une empreinte du code, chaque code a un nombre d'utilisations et une date de fin facultative, et un joueur ne peut pas faire plus de 10 essais faux par tranche de 10 minutes. Un lot de codes peut être désactivé ;
  - **« Offrir un skin »** dans le panel, en indiquant l'identifiant Discord, le pseudo ReLink ou le pseudo Minecraft du joueur.

  `GET /launcher/me` renvoie les skins possédés, et le launcher n'installe un skin à débloquer que s'il en fait partie. Il n'existe pas encore de système de succès ni de premium : en attendant, ces skins passent par des codes ou par « Offrir un skin ».

Côté launcher, la **clé publique** `RELAUNCH_SIGNING_PUBLIC_KEY` est épinglée dans `electron/src/main/skins/skins.ts` (`RELINK_SIGNING_PUBLIC_KEY` = `MgGSWwwFZQsyGY0oVhUUcuKOOnlAjvg6HMZ7r/FUB7c=`). Changer de clé demande donc une nouvelle version du launcher.

## 5. Sécurité, côté launcher

- **Skin publié par ReLink :** SHA-256 comparé à celui annoncé, **puis** signature Ed25519 vérifiée avec la clé épinglée, **avant** l'ouverture de l'archive. Le booléen `signatureVerified` du serveur n'est pas pris en compte.
- **Ouverture de l'archive :** chaque chemin, chaque type, chaque taille et chaque valeur de `skin.json` sont revérifiés. Dans `%APPDATA%\.wecraft\skins\<clé>`, un skin ReLink est gardé sous forme d'archive signée (`pack.rlskin` et `pack.sig`), jamais extraite.
- **Rien à la main :** la signature est revérifiée au chargement, et les images sont lues dans l'archive. Un dossier ajouté ou un fichier modifié à la main est ignoré, quoi que dise `install.json`.
- **Aperçu local (non signé) :** réservé aux comptes de l'équipe (permission `admin.access`, lue par `GET /site/me`). Pour les autres, le bouton est absent et un skin `local-…` est ignoré.
- **Anciennes installations :** un skin ReLink sans archive signée est retéléchargé une fois, avec les contrôles d'une installation normale.
- **Fichiers du skin :** l'interface ne lit que les fichiers listés à l'installation, servis par `app://wecraft/skin/<clé>/…` avec leur type réel. Un SVG est servi avec une politique qui bloque tout script.
- **Application :** le skin ne passe que par des variables CSS, des styles d'éléments précis et l'API Web Animations. Le skin ne fournit jamais de chaîne CSS ou HTML.

## 6. Skins de saison (livrés avec le launcher)

Un skin de saison est inclus dans le launcher et n'apparaît que pendant sa période. Il ne passe ni par le Worker ni par le panel, et n'a pas besoin de signature.

- **Fichiers :** `electron/src/skins-saison/<dossier>/`, avec `skin.json` et ses images (même format que ci-dessus, non zippé).
- **Calendrier :** `SEASONS`, dans `electron/src/main/skins/seasonal.ts`. Une ligne par skin :
  ```ts
  { folder: "noel-au-village", from: "12-01", to: "12-30", auto: true },
  ```
  - `from` et `to` sont inclus : `MM-JJ` = tous les ans, `AAAA-MM-JJ` = une seule fois ;
  - `auto: true` : équipé tout seul si le joueur est en Classique ; `auto: false` : seulement proposé dans la liste ;
  - si deux périodes se chevauchent, le premier de la liste s'applique : les fêtes sont donc avant les saisons ;
  - Pâques change de date chaque année : les dates (vendredi à lundi) sont dans `EASTER`, remplies jusqu'en 2036.
- **Skins livrés :**

  | Skin | Dossier | Période (incluse) |
  |---|---|---|
  | Noël au village | `noel-au-village` | 1er au 30 décembre |
  | Nouvel An 2027 | `nouvel-an-2027` | 31/12/2026 au 02/01/2027, une seule fois |
  | Printemps en fleurs | `printemps-en-fleurs` | 20 mars au 20 juin |
  | La chasse aux œufs (Pâques) | `la-chasse-aux-oeufs` | 26 au 29 mars 2027, puis selon l'année |
  | Coucher de soleil (été) | `coucher-de-soleil` | 21 juin au 22 septembre |
  | Nuit du 14 juillet | `nuit-du-14-juillet` | 13 au 15 juillet |
  | Forêt d'automne | `foret-d-automne` | 23 septembre au 30 novembre |
  | Le manoir hanté (Halloween) | `le-manoir-hante` | 24 octobre au 1er novembre |
- **Fête pendant une saison :** elle remplace la saison, qui revient à la fin de la fête (réglage interne `lskinNext`).
- **Joueur :** un skin déjà choisi est gardé. Si le joueur quitte le skin de saison, il n'est pas remis pendant cette période. À la fin, le skin d'avant revient. Réglage « Skins de saison automatiques » dans Apparence.
- **Limites :** la date est celle du PC. Ajouter un skin ou changer une date demande une nouvelle version du launcher.

## 7. Son

Un skin peut avoir une musique d'ambiance et un son joué au lancement d'une instance, tous deux facultatifs :

```json
"sound": {
  "music": [
    { "file": "son/morceau-1.ogg", "volume": 0.7 },
    { "file": "son/morceau-2.ogg", "volume": 0.7 }
  ],
  "play": { "file": "son/lancement.ogg", "volume": 0.9 }
}
```

- **Fichiers :** `.ogg` ou `.mp3`, 3 Mo chacun au plus. `volume` : 0 à 1 (1 par défaut). `music` : un seul morceau, ou une liste de 10 au plus.
- **Lecture :** le premier morceau est tiré au sort, puis ils s'enchaînent en boucle. Un morceau seul se répète : son début et sa fin doivent se raccorder.
- **Accord du joueur :** aucun son tant qu'il n'a pas répondu à « Ce skin a une ambiance sonore ». La réponse vaut pour tous les skins. Ensuite : haut-parleur dans la barre, et volumes dans Réglages, Apparence.
- **La musique se tait** (avec un fondu) quand la fenêtre est réduite et pendant un lancement ou une partie. Le joueur peut la garder « en arrière-plan » (proposé aussi dans la question) et « en jeu » : deux réglages séparés, coupés par défaut.
- **Autres applis :** un autre son sur le PC ne coupe pas la musique. L'option « Laisser la place aux autres applis », désactivée par défaut, la coupe quand Spotify, une vidéo… joue ; elle demande que le « Mini-lecteur » (Réglages, Musique) soit activé.
- **Compatibilité :** les versions du launcher sorties avant cette fonction **refusent** un `.rlskin` qui contient un son. Attendre que les joueurs soient à jour avant d'en publier un par le panneau. Les skins de saison ne sont pas concernés.
- **Sécurité :** la CSP reste à `media-src 'none'`. L'interface demande « la musique du skin X » au processus principal, sans jamais donner de chemin, et la lit par Web Audio.
- **Droits :** seulement des morceaux dont on a les droits. Sons livrés : arrangements 8-bit faits pour ReLaunch d'airs du domaine public (Noël : « Jingle Bells » et « Douce nuit », « Mon beau sapin », « We Wish You a Merry Christmas » ; Nouvel An : « Ce n'est qu'un au revoir », « L'Hymne à la joie », « Galop infernal » d'Offenbach).
