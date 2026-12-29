# ReLaunch sous Linux

Branche : `Relaunch-Linux` (partie de `Relaunch-Decembre`). Même code que Windows, avec des cas particuliers pour Linux.

## Fichiers produits

`npm run dist:linux` (dans `electron/`) crée, pour PC 64 bits (x64) :

| Fichier | Pour qui |
|---|---|
| `release/ReLaunch.deb` | Ubuntu, Debian, Mint, Pop!_OS. **À préférer** : le bac à sable de l'interface reste actif. |
| `release/ReLaunch.pkg.tar.xz` | Arch, EndeavourOS, Manjaro : `sudo pacman -U ReLaunch.pkg.tar.xz`. Compilation : `bsdtar` nécessaire. |
| `release/ReLaunch.AppImage` | Les autres distributions, sans installation. |

**AppImage et bac à sable** : quand le système interdit les espaces de noms utilisateur (Ubuntu 24.04 et suivants par
défaut), le lanceur de l'AppImage ajoute `--no-sandbox` tout seul. L'appli démarre, mais avec une protection en moins.
Le `.deb` installe un profil AppArmor qui évite ce problème.

Le workflow `.github/workflows/linux.yml` compile les trois à chaque envoi sur la branche, et essaie le `.deb` et l'AppImage. Il ne publie rien.

## Ce qui change par rapport à Windows

| Sujet | Sous Linux |
|---|---|
| Réglages et instances | `~/.wecraft`, à côté de `~/.minecraft` |
| Instances détectées | CurseForge, Prism et Modrinth, y compris les versions Flatpak de Prism et Modrinth ; `XDG_DATA_HOME` respecté |
| Launcher officiel | Commande `minecraft-launcher` (.deb de minecraft.net, AUR). Fermeture vérifiée, forcée seulement avec l'accord du joueur |
| Launcher officiel en Flatpak | **Non compatible** : il ne voit ni `~/.minecraft` ni `~/.wecraft`. ReLaunch l'explique au lieu de l'ouvrir |
| Partie en cours (stats, série, grades) | Journal du jeu et `/proc/<pid>/comm` (nom du programme seulement, jamais la ligne de commande) |
| Mises à jour | Proposées seulement si la release contient `ReLaunch.AppImage` ; téléchargement à la main depuis la page GitHub |
| Session ReLink et statistiques | Chiffrées par le trousseau du système (GNOME Keyring, KWallet). **Sans trousseau, elles ne sont pas enregistrées** : jamais en clair |

## Pas encore fait

- **Publication** : `release-relaunch.yml` ne construit et ne signe que `ReLaunch.exe`. Il faudra y ajouter `ReLaunch.AppImage`, `ReLaunch.deb` et `ReLaunch.pkg.tar.xz`.
- **Mise à jour automatique** de l'AppImage.
- **Musique** : le mini-lecteur dépend de Windows. L'équivalent Linux est MPRIS (D-Bus).
- **Raccourcis globaux** sous Wayland : non essayés.
- **ARM** et Flatpak de ReLaunch.
- **Essai sur un vrai PC Linux** : partie complète avec le launcher officiel et un compte.
