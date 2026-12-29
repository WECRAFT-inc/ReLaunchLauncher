#!/usr/bin/env bash
# Code Linux qui correspond au tag publié (dossier courant = dépôt complet, positionné sur le tag). N'envoie rien.
#   - tag posé sur la branche Linux : utilisé tel quel ;
#   - tag Windows : dernier état de Relaunch-Linux qui ne contient aucune mise à jour Windows plus récente que le tag,
#     auquel le tag est ajouté si la synchronisation ne l'a pas encore fait.
# La version Linux publiée a donc les mêmes nouveautés que la version Windows, ni plus ni moins. Conflit : code 1.
set -euo pipefail
WIN=origin/Relaunch-Decembre
LIN=origin/Relaunch-Linux
tag=$(git rev-parse HEAD)

if git show "$tag:electron/package.json" | grep -q '"dist:linux"'; then
  echo "Le tag contient déjà la version Linux."
  exit 0
fi
source=""
while IFS= read -r c; do
  base=$(git merge-base "$c" "$WIN") || continue
  if git merge-base --is-ancestor "$base" "$tag"; then source=$c; break; fi
done < <(git rev-list --first-parent "$LIN")
[ -n "$source" ] || { echo "Aucun état de $LIN ne correspond à ce tag."; exit 1; }
git show "$source:electron/package.json" | grep -q '"dist:linux"' || { echo "Ce tag est plus ancien que la version Linux."; exit 1; }
git checkout -q --detach "$source"
git -c user.name=ci -c user.email=ci@localhost merge -q --no-edit "$tag" || { git merge --abort; echo "Conflit entre le tag et la version Linux."; exit 1; }
echo "Code Linux : $source + tag $tag"
