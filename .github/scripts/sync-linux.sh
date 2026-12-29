#!/usr/bin/env bash
# Report de la branche Windows (Relaunch-Decembre) dans la branche Linux (Relaunch-Linux).
#   sync-linux.sh fusion   : fusionne dans le dossier courant (déjà sur la branche Linux), sans rien envoyer.
#                            Conflit : fusion annulée, rapport écrit, code 1.
#   sync-linux.sh signaler : crée ou met à jour le ticket GitHub avec le rapport.
#   sync-linux.sh regler   : ferme le ticket ouvert, s'il y en a un.
set -euo pipefail
WIN=Relaunch-Decembre
LIN=Relaunch-Linux
TITRE="Synchronisation Windows → Linux bloquée"
RAPPORT="${RAPPORT:?fichier du rapport}"

commits() { git log -n 15 --no-merges --format='- %h %an : %s' "$1" -- "${@:2}"; }

ticket() { gh issue list --state open --limit 100 --json number,title --jq "[.[] | select(.title == \"$TITRE\")][0].number // empty"; }

case "${1:-}" in
  fusion)
    if git merge-base --is-ancestor "origin/$WIN" HEAD; then
      echo "Rien à reporter : $LIN contient déjà tout $WIN."
      exit 0
    fi
    {
      echo "Les mises à jour de \`$WIN\` n'ont **pas** été ajoutées à \`$LIN\`. La branche Linux n'a pas été modifiée."
      echo
      echo "**Mises à jour en attente**"
      echo
      commits "HEAD..origin/$WIN"
      echo
    } > "$RAPPORT"
    if git merge --no-edit -m "Synchronisation : $WIN dans $LIN" "origin/$WIN"; then
      exit 0
    fi
    base=$(git merge-base HEAD "origin/$WIN")
    {
      echo "**Conflits : modifiés des deux côtés**"
      echo
      git -c core.quotePath=false diff --name-only --diff-filter=U | while IFS= read -r f; do
        echo "### \`$f\`"
        echo
        echo "Côté Windows :"
        commits "$base..origin/$WIN" "$f"
        echo
        echo "Côté Linux :"
        commits "$base..HEAD" "$f"
        echo
      done
      echo "**Pour régler** : fusionner \`$WIN\` dans \`$LIN\` à la main (ou demander à Claude), garder les deux versions utiles, puis envoyer. Ce ticket se ferme tout seul à la synchronisation suivante."
    } >> "$RAPPORT"
    git merge --abort
    exit 1
    ;;
  signaler)
    # @ neutralisé : un message de commit ne doit notifier personne par accident
    sed -i 's/@/@\xe2\x80\x8b/g' "$RAPPORT"
    n=$(ticket)
    if [ -n "$n" ]; then
      gh issue edit "$n" --body-file "$RAPPORT"
      gh issue comment "$n" --body "Toujours bloquée : le rapport ci-dessus a été mis à jour. ${RUN_URL:-}"
    else
      gh issue create --title "$TITRE" --body-file "$RAPPORT"
    fi
    ;;
  regler)
    n=$(ticket)
    if [ -n "$n" ]; then gh issue close "$n" --comment "Réglé : \`$LIN\` contient de nouveau tout \`$WIN\`. ${RUN_URL:-}"; fi
    ;;
  *)
    echo "Utilisation : sync-linux.sh fusion|signaler|regler" >&2
    exit 2
    ;;
esac
