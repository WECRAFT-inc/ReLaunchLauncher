# Publier une version bêta de ReLaunch

Une bêta n'est proposée qu'aux joueurs qui ont activé **Paramètres → Mises à jour → Participer à la bêta**. Le launcher affiche alors « Version bêta disponible » et une étiquette BÊTA.

## Publier

1. Dépôt du code → Releases → « Draft a new release », comme d'habitude, avec le tag `relaunch-vX.Y.Z…`.
2. Pour une bêta : cocher **« Set as a pre-release »**, ou donner un numéro en `-beta` (`relaunch-v2.0.31-beta1`). Un seul des deux suffit.
3. La chaîne « Release ReLaunch » compile, signe et prépare le brouillon dans `WeCraft-Releases`, déjà marqué bêta ou normal. Le résumé du run dit lequel.
4. Publier ce brouillon.

| Tag | Case cochée | Qui la reçoit |
|---|---|---|
| `relaunch-v2.0.31` | non | Tout le monde |
| `relaunch-v2.0.31-rc1` | non | Tout le monde |
| `relaunch-v2.0.31` ou `-rc1` | oui | Bêta-testeurs |
| `relaunch-v2.0.31-beta1` | peu importe | Bêta-testeurs |

## Passer une bêta à tout le monde

- Numéro sans `-beta` : décocher « pre-release » sur la release de `WeCraft-Releases`.
- Numéro en `-beta` : publier une nouvelle version (`-rc1` ou le numéro final). À numéro égal, l'ordre est alpha, bêta, rc, finale.

Un joueur qui désactive la bêta garde sa version actuelle jusqu'à la prochaine version normale plus récente.

Les canaux « Bêta » et « Interne » du panel admin ne sont pas lus par le launcher : ils n'ont aucun effet sur les mises à jour.
