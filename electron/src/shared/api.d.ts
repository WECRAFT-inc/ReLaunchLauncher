// Contrat entre l'interface (processus de rendu) et le processus principal.
// L'interface ne voit QUE cette API (window.wecraft), exposée par le preload : aucun accès direct
// au disque, au réseau ni aux processus. Chaque action est métier (pas de « lire un fichier X »).

/** Thèmes de couleurs repris de la maquette ReLaunch × WeCraft et de launcher_config.json. */
export type ThemeKey = "phenix" | "relink" | "aurore" | "glace";

/** Liens externes autorisés : l'interface envoie un identifiant, jamais une adresse. */
export type ExternalLinkId = "modrinth" | "releases" | "github" | "privacy" | "legal";

export interface AppInfo {
  /** Version de l'application Electron (package.json). */
  version: string;
  /** Versions des composants, pour le diagnostic. */
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  /** Dossier des réglages WeCraft partagé avec la version Python (%APPDATA%\.wecraft). */
  dataDir: string;
  /** Le dossier existe-t-il ? */
  dataDirExists: boolean;
  /** Thème lu dans launcher_config.json, s'il est lisible et connu ; sinon null. */
  savedTheme: ThemeKey | null;
  /** Temps écoulé entre le démarrage du processus Electron et la première demande de l'interface (ms). */
  startupMs: number;
  /** Lancé depuis l'exe portable (décompressé à chaque démarrage) ? */
  portable: boolean;
  /** Fichiers de réglages illisibles mis de côté depuis la dernière demande (à signaler une fois). */
  invalidFiles: InvalidFileNotice[];
  /** RAM proposée par défaut au lancement (Go), lue dans launcher_config.json. */
  ram: number;
  /** Réglages repris d'un ancien dossier au démarrage (copie). */
  migrated: string[];
}

/** Fichier de réglages invalide : conservé à part (copie), jamais effacé. Noms seuls, dans dataDir. */
export interface InvalidFileNotice {
  name: string;
  /** Nom de la copie mise de côté ; null si la copie a échoué. */
  copyName: string | null;
}

/**
 * Résultat d'un enregistrement de réglage. `reset` : le fichier était invalide ; il a été copié de côté
 * (copyName) puis remplacé, les autres réglages sont donc revenus aux valeurs par défaut.
 * « not-backed-up » : fichier invalide dont la copie a échoué, laissé tel quel.
 */
export type SettingResult =
  | { ok: true; reset?: { name: string; copyName: string } }
  | { ok: false; reason: "invalid" | "unreadable" | "not-backed-up" | "write-failed" | "locked" };

/** Instance affichée par l'interface (lot E2). Aucun chemin : `id` est opaque. */
export interface InstanceView {
  id: string;
  /** Nom affiché (réglage par instance, sinon nom lu dans l'instance). */
  name: string;
  source: "WeCraft" | "CurseForge" | "Modrinth" | "Prism";
  version: string | null;
  loader: "Fabric" | "Forge" | "NeoForge" | "Quilt" | null;
  loaderVersion: string | null;
  ram: number | null;
  fav: boolean;
  /** WePack créé par WeCraft (wecraft_modpack.json) : modifiable dans Découvrir (lot E7). */
  modpack: boolean;
  /** Icône choisie : dégradé + symbole de la bibliothèque, ou image importée (adresse app://). */
  icon: InstanceIcon | null;
  /** Fond choisi (adresse app://), copié dans .wecraft\backgrounds. */
  background: string | null;
  /** Modpack d'événement (wecraft_event.json) : seuls ses packs de ressources et shaders se modifient. */
  event: { id: string; name: string } | null;
  /** Dernière partie (date de logs/latest.log, écrit par le jeu) ; null si jamais lancée. */
  lastPlayed: number | null;
}

export type ContentKind = "mod" | "resourcepack" | "shader";
export interface ContentItem {
  kind: ContentKind;
  /** Nom du fichier (ou du dossier) dans mods/, resourcepacks/ ou shaderpacks/. */
  file: string;
  name: string;
  version: string;
  disabled: boolean;
  dir: boolean;
  size: number;
  /** Fourni par le modpack de l'instance. */
  pack: boolean;
  /** Imposé par un événement : ni désactivable ni retirable. */
  locked: boolean;
}
export interface ContentList {
  items: ContentItem[];
  truncated: boolean;
  event: boolean;
  pack: { name: string; version: string; source: string; counts: Record<ContentKind, number> } | null;
}
export interface ContentMeta {
  title: string;
  slug: string;
  /** Adresse app:// (image Modrinth vérifiée) ou null. */
  icon: string | null;
  author: string;
  version: string;
  /** Projet Modrinth du fichier. */
  projectId?: string;
}
export type ContentResult = { ok: true; file?: string } | { ok: false; message: string };
export interface WorldView {
  folder: string;
  name: string;
  last: number;
}
export interface FileEntry {
  name: string;
  dir: boolean;
  size: number;
  mtime: number;
}

export interface EventPackView {
  name: string;
  official: boolean;
  enabled: boolean;
}
export interface EventInfo {
  name: string;
  resourcepacks: EventPackView[];
  shaders: EventPackView[];
  shader: string | null;
  defaultShader: string | null;
  /** Le joueur peut changer les packs de ressources (false : pack d'event verrouillé, shaders seulement). */
  resourcepacksEditable: boolean;
}
export type EventResult = { ok: true } | { ok: false; message: string };

export type InstanceIcon = { kind: "gen"; c: [string, string]; sym: string | null } | { kind: "file"; url: string };
/** Icône à enregistrer : dégradé + symbole, ou nom renvoyé par `media.makeIcon`. */
export type IconChoice = { c: [string, string]; sym: string | null } | { file: string };

/** Réglages d'une instance (comme la fenêtre « Réglages de l'instance » de la version Python). */
export interface InstanceEdit {
  /** Nom affiché ; vide = nom d'origine. Le dossier n'est jamais renommé. */
  name: string;
  mc: string;
  loader: "Vanilla" | "Fabric" | "NeoForge" | "Forge" | "Quilt";
  loaderVersion: string | null;
  /** null = RAM proposée par défaut. */
  ram: number | null;
}

/** « Créer un WePack » > « Sur mesure » (instance vide, installée au premier lancement). */
export interface CreateInstanceRequest {
  name: string;
  mc: string;
  loader: "Vanilla" | "Fabric" | "NeoForge" | "Forge" | "Quilt";
  /** null : version stable choisie au lancement. */
  loaderVersion: string | null;
  icon?: IconChoice | null;
}
export type CreateInstanceResult = { ok: true; id: string } | { ok: false; reason: "invalid" | "exists" | "write-failed"; name?: string };
export interface LoaderVersionItem {
  version: string;
  stable: boolean;
  recommended: boolean;
}
export type LoaderVersionList = { ok: true; versions: LoaderVersionItem[] } | { ok: false; message: string };

export interface ScreenshotItem {
  token: string;
  name: string;
  url: string;
}
export type BackgroundResult = { ok: true; url: string | null } | { ok: false; message?: string; canceled?: true };
export type IconImportResult = { ok: true; key: string; ext: string; width: number; height: number; url: string } | { ok: false; message?: string; canceled?: true };
export type MakeIconResult = { ok: true; icon: IconChoice; url: string } | { ok: false; message: string };

export interface ShaderPrefsView {
  /** Appliquer au lancement (sinon rien ne change dans les instances). */
  on: boolean;
  primary: string | null;
  secondary: string | null;
}

export interface LogEntry {
  time: string;
  level: "error" | "warn" | "info";
  origin: string;
  text: string;
  /** Niveau déduit du texte (journal sans niveau écrit). */
  guessed: boolean;
}

export interface InstanceList {
  instances: InstanceView[];
  /** Instances masquées (réglage de la version Python), seulement comptées. */
  hidden: number;
}

/** Étapes d'un lancement (lot E4), dans l'ordre ; « accord » : réponse de l'utilisateur attendue. */
export type LaunchPhase = "fermeture" | "accord" | "installation" | "profil" | "ouverture" | "termine" | "erreur";

/** État réel d'un lancement : rien n'est estimé ni simulé. */
export interface LaunchStatus {
  job: string;
  phase: LaunchPhase;
  /** Étape en cours, ou message d'erreur. */
  message: string;
  /** Fichiers réellement téléchargés / à télécharger dans l'étape en cours ; null si inconnu. */
  progress: { done: number; total: number } | null;
  notes: string[];
  /** Nom du profil préparé (une fois le profil écrit et vérifié). */
  profile: string | null;
  /** Launcher officiel ouvert ? null tant que ce n'est pas fait. */
  opened: boolean | null;
}

export type LaunchStartResult = { ok: true; job: string; offline?: boolean; viaOfficial?: boolean; /** Serveur à rejoindre à la main : le launcher officiel ne peut pas s'y connecter seul. */ join?: string } | { ok: false; reason: "busy" | "invalid" | "no-version" | "maintenance" | "login" | "pack" | "pack-integrity" | "minecraft" | "microsoft" | "event-microsoft" | "event-relink" | "offline-event-only" | "offline-not-allowed" };

/** Suppression d'instance (lot E8) : dossier envoyé à la corbeille, jamais effacé définitivement. */
export type DeleteResult =
  | { ok: true; metaForgotten: boolean }
  | { ok: false; reason: "invalid" | "refused" | "busy" | "trash-failed" };

/** Vérification des mises à jour (lot E5). `auto` : installation automatique possible (sinon page de la release). */
export type UpdateCheck =
  | { state: "none"; current: string; latest: string | null }
  | { state: "available"; current: string; latest: string; notes: string; auto: boolean; beta: boolean }
  | { state: "error"; message: string };

/** Avancement réel du téléchargement de la mise à jour (octets reçus). */
export interface UpdateStatus {
  phase: "idle" | "download" | "restart" | "error";
  done: number;
  total: number;
  message: string;
}

/** Lot E7 : modpacks Modrinth. */
export interface ContentExtra {
  project_id: string;
  title: string;
  type: "resourcepack" | "shader";
}
export interface ModpackRoot {
  project_id: string;
  title: string;
  /** Version précise (ajout à une instance) ; sinon la plus récente compatible. */
  version_id?: string;
}
export interface ModpackHit {
  id: string;
  title: string;
  author: string;
  description: string;
  downloads: number;
  categories: string[];
  slug: string | null;
  /** Icône servie par ReLaunch (app://), null = image de remplacement. */
  icon: string | null;
}
export type ModpackSearch = { ok: true; total: number; hits: ModpackHit[] } | { ok: false; message: string };
export interface ModpackJob {
  id: string;
  phase: "en-cours" | "termine" | "erreur";
  message: string;
  done: number;
  total: number;
  warnings: string[];
}
export type ModpackStartResult = { ok: true; job: string } | { ok: false; reason: "busy" | "invalid" | "empty" | "exists" | "unchanged"; name?: string };
export interface ModpackEditInfo {
  id: string;
  name: string;
  mc: string;
  loader: string;
  selected: ModpackRoot[];
  old: { project_id: string; title: string; dependency: boolean; required_by: string[] }[];
}
export interface PackRowView {
  id: string;
  title: string;
  kind: "root" | "missing" | "dep" | "orphan";
  parents: string[];
  note: string;
  tone: "warn" | "orphan" | "dep" | "muted";
}
export interface ModpackQuery {
  query: string;
  mc: string;
  loader: string;
  offset?: number;
  categories?: string[];
  /** Côté : client seul, serveur seul, ou client et serveur. */
  side?: "client" | "server" | "both";
  sort?: string | null;
}

/** Pages Modrinth (grosse mise à jour). */
export type ProjectType = "modpack" | "mod" | "resourcepack" | "shader";
export interface ProjectHit {
  id: string;
  title: string;
  author: string;
  description: string;
  downloads: number;
  follows: number;
  categories: string[];
  slug: string | null;
  type: ProjectType | null;
  /** Icône servie par ReLaunch (app://), null = image de remplacement. */
  icon: string | null;
  banner: string | null;
  updated: string | null;
  clientSide: "required" | "optional" | "unsupported" | null;
  serverSide: "required" | "optional" | "unsupported" | null;
  mcVersions: string[];
}
export type ProjectSearch = { ok: true; total: number; hits: ProjectHit[] } | { ok: false; message: string };
export interface ProjectQuery {
  type: ProjectType;
  query: string;
  mc: string;
  loader: string;
  sort: string | null;
  offset: number;
  categories: string[];
  /** Côté : client seul, serveur seul, ou client et serveur. */
  side?: "client" | "server" | "both";
}
/** Description convertie en blocs sûrs par le processus principal (jamais de HTML). */
export type MdInline =
  | { t: "text"; v: string }
  | { t: "b"; c: MdInline[] }
  | { t: "i"; c: MdInline[] }
  | { t: "s"; c: MdInline[] }
  | { t: "code"; v: string }
  | { t: "a"; token: string | null; c: MdInline[] }
  | { t: "img"; src: string | null; alt: string }
  | { t: "br" };
export type MdBlock =
  | { t: "h"; level: 1 | 2 | 3 | 4; c: MdInline[] }
  | { t: "p"; c: MdInline[] }
  | { t: "ul" | "ol"; items: MdInline[][] }
  | { t: "quote"; c: MdInline[] }
  | { t: "pre"; v: string }
  | { t: "hr" };
export interface ProjectView {
  id: string;
  slug: string | null;
  type: ProjectType | null;
  title: string;
  description: string;
  body: MdBlock[];
  icon: string | null;
  author: string | null;
  categories: string[];
  extraCategories: string[];
  loaders: string[];
  mcVersions: string[];
  clientSide: "required" | "optional" | "unsupported" | null;
  serverSide: "required" | "optional" | "unsupported" | null;
  downloads: number;
  followers: number;
  published: string | null;
  updated: string | null;
  license: { id: string | null; name: string | null; token: string | null } | null;
  gallery: { url: string; title: string | null; description: string | null }[];
  /** Liens officiels (jetons ouverts dans le navigateur par le processus principal). */
  links: { label: string; token: string }[];
  page: string | null;
}
export interface ProjectVersion {
  id: string;
  name: string;
  number: string;
  channel: "release" | "beta" | "alpha";
  mcVersions: string[];
  loaders: string[];
  published: string | null;
  downloads: number;
  file: { name: string; size: number } | null;
  dependencies: number;
}

export interface WeCraftApi {
  app: {
    getInfo(): Promise<AppInfo>;
    /** L'interface est affichée : valide une mise à jour en attente (mark_update_healthy). */
    rendered(): Promise<void>;
    /** Ouvre le dossier des réglages (%APPDATA%\.wecraft) dans l'Explorateur. */
    openDataDir(): Promise<boolean>;
  };
  settings: {
    setTheme(theme: ThemeKey): Promise<SettingResult>;
    /** RAM proposée par défaut au lancement (1 à 16 Go), clé « ram » de launcher_config.json. */
    setRam(ram: number): Promise<boolean>;
    /** Shaders préférés et noms des packs trouvés dans les instances (pour les proposer). */
    shaders(): Promise<{ prefs: ShaderPrefsView; known: string[] }>;
    setShaders(p: ShaderPrefsView): Promise<boolean>;
  };
  instances: {
    /** `rescan` : relire aussi les autres launchers tout de suite (sinon au plus toutes les 60 s). */
    list(rescan?: boolean): Promise<InstanceList>;
    setFavorite(id: string, fav: boolean): Promise<SettingResult>;
    /** Envoie l'instance à la corbeille. `confirmed` doit être true (confirmation affichée par l'interface). */
    remove(id: string, confirmed: true): Promise<DeleteResult>;
    /** Nouvelle instance vide (dossier et wecraft.json créés par le processus principal). */
    create(req: CreateInstanceRequest): Promise<CreateInstanceResult>;
    /** Versions du loader pour cette version de Minecraft ; ok:false = combinaison impossible ou hors ligne. */
    loaderVersions(loader: string, mc: string): Promise<LoaderVersionList>;
    /** Nom affiché, version, loader, RAM (instances_meta.json ; le dossier n'est pas modifié). */
    edit(id: string, e: InstanceEdit): Promise<SettingResult>;
    /** null = icône par défaut. */
    setIcon(id: string, icon: IconChoice | null): Promise<SettingResult>;
    /** Captures du dossier « screenshots » de l'instance, les plus récentes d'abord. */
    screenshots(id: string): Promise<ScreenshotItem[]>;
    /** Fond : capture listée (`shot` + jeton), image du PC (`import`, fenêtre du système) ou aucun (`clear`). */
    setBackground(id: string, how: "shot" | "import" | "clear", token?: string): Promise<BackgroundResult>;
    /** Mondes (dossier saves), les plus récents d'abord. */
    worlds(id: string): Promise<WorldView[]>;
    /** Premier niveau du dossier de jeu de l'instance. */
    files(id: string): Promise<FileEntry[]>;
    /** Ouvre le dossier de l'instance (ou l'un de ses sous-dossiers, par son nom) dans l'Explorateur. */
    openFolder(id: string, sub?: string): Promise<boolean>;
    /** Fin de logs/latest.log du jeu, données sensibles masquées. */
    gameLog(id: string): Promise<{ lines: string[]; truncated: boolean; at: number | null }>;
  };
  relink: {
    /** Données publiques du service ReLink (cache si hors ligne). `force` : relever tout de suite. */
    state(force?: boolean): Promise<RelinkState>;
    /** Notifications reçues (enregistrées sur ce PC, puis accusé de lecture envoyé au service). */
    notifications(): Promise<{ items: RelinkNotification[]; dismissed: string[]; error: string | null }>;
    /** Supprime pour de bon une notification du panneau « Nouveautés » ; false : non enregistré. */
    dismiss(id: string): Promise<boolean>;
    /** Charge une bannière publique ReLink via le processus principal. */
cardImage(bid: string): Promise<string | null>;
    /** Ouvre dans le navigateur le lien externe d'un encart (HTTPS seulement). */
    cardLink(id: string): Promise<boolean>;
    /** Vidéos WeLive publiées depuis le site. */
    videos(force?: boolean): Promise<{ items: WeliveVideoView[]; error: string | null }>;
    /** Miniature YouTube d'une vidéo WeLive (data:), ou null. */
    videoImage(i: number): Promise<string | null>;
    /** Ouvre une vidéo WeLive dans le navigateur (YouTube ou Twitch). */
    openVideo(i: number): Promise<boolean>;
    /** Aperçu (miniature) du direct d'un partenaire, en data:. */
    partnerImage(id: string): Promise<string | null>;
    /** Aperçu (miniature) d'une chaîne Twitch en direct (ami qui diffuse), en data: ; null si hors ligne. */
    channelImage(channel: string): Promise<string | null>;
    /** Logo (avatar Twitch) d'une chaîne, en data:, ou null. */
    channelAvatar(channel: string): Promise<string | null>;
    /** Ouvre la chaîne Twitch dans le navigateur. */
    openChannel(channel: string): Promise<boolean>;
    /** Ouvre la page d'un partenaire : son lien renseigné, sinon sa chaîne Twitch. */
    openPartner(id: string): Promise<boolean>;
    /** Lecteur Twitch intégré (vue native). rect : emplacement à l'écran (px de l'interface) ; rect null = masqué ; channel null = arrêté. */
    setPlayer(req: { channel: string | null; rect: { x: number; y: number; width: number; height: number } | null }): Promise<boolean>;
    /** Prépare « Rejoindre » un serveur du catalogue : instance locale (event ou modpack du serveur) à lancer + adresse. */
    joinServer(id: string): Promise<RelinkJoinResult>;
    /** « Jouer » sur un event : installe ou met à jour son modpack si besoin, sinon donne l'instance à lancer. */
    playEvent(id: string): Promise<RelinkJoinResult>;
  };
  microsoft: {
    state(): Promise<MicrosoftState>;
    /** Ouvre la connexion Microsoft dans le navigateur ; lie ensuite le compte Minecraft au compte ReLink. */
    login(): Promise<MicrosoftState>;
    logout(): Promise<MicrosoftState>;
    /** « Ouvrir le launcher officiel pour jouer » (sinon ReLaunch démarre le jeu lui-même). */
    openOfficial(): Promise<boolean>;
    setOpenOfficial(on: boolean): Promise<boolean>;
  };
  friends: {
    state(): Promise<FriendsState>;
    request(pseudo: string): Promise<FriendsActionResult>;
    accept(id: string): Promise<FriendsActionResult>;
    remove(id: string): Promise<FriendsActionResult>;
    /** Prépare le lancement de l'instance (event ou modpack) où l'ami joue ; le jeu s'y connecte tout seul quand c'est possible. */
    join(id: string): Promise<FriendJoinResult>;
    setShare(on: boolean): Promise<boolean>;
    /** Le joueur utilise le launcher (pour le statut « absent »). */
    ping(): Promise<void>;
  };
  music: {
    state(): Promise<MusicState>;
    control(action: MusicAction, sessionId?: string): Promise<boolean>;
    /** Appli à piloter ; null : suivre Windows. */
    choose(sessionId: string | null): Promise<boolean>;
    settings(): Promise<MusicSettings>;
    setSettings(patch: Partial<MusicSettings>): Promise<MusicSettingsResult>;
    apps(): Promise<MusicApp[]>;
    openApp(id: string): Promise<boolean>;
  };
  offline: {
    state(): Promise<OfflineState>;
    /** Vérifie le pseudo auprès de Mojang (refusé s'il appartient à un compte officiel), l'enregistre et l'utilise pour jouer. */
    set(name: string): Promise<OfflineResult>;
    /** Utiliser (ou non) le compte hors-ligne enregistré, sans l'oublier. */
    setActive(on: boolean): Promise<OfflineResult>;
    /** Oublie le compte hors-ligne. */
    remove(): Promise<OfflineResult>;
  };
  account: {
    state(): Promise<AccountState>;
    /** Ouvre Discord dans le navigateur ; se termine quand le joueur a répondu (5 min au plus). */
    login(): Promise<AccountState>;
    logout(): Promise<AccountState>;
    refresh(): Promise<AccountState>;
    /** Fenêtre « Ouvrir » : PNG 64 × 64 envoyé comme skin Minecraft. */
    uploadMinecraftSkin(model: "classic" | "slim"): Promise<AccountResult>;
    removeMinecraftSkin(): Promise<AccountResult>;
    /** « Skin ReLink en jeu » : installation automatique du mod de skins dans les instances moddées. */
    skinMod(): Promise<boolean>;
    setSkinMod(on: boolean): Promise<boolean>;
    /** Image du skin Minecraft actuel (data:), ou null. */
    minecraftSkinImage(): Promise<string | null>;
    /** Skins Minecraft gardés sur ce PC. */
    playerSkins(): Promise<{ ok: boolean; skins: PlayerSkin[]; message?: string }>;
    /** Fenêtre « Ouvrir » : ajoute un ou plusieurs PNG à la liste, sans équiper. */
    addPlayerSkins(): Promise<{ added: number; errors: string[]; canceled?: boolean }>;
    /** Équipe un skin de la liste (envoyé à ReLink). */
    equipPlayerSkin(id: string): Promise<AccountResult>;
    /** Bras larges ou fins ; un skin équipé est renvoyé à ReLink. */
    setPlayerSkinModel(id: string, model: "classic" | "slim", equipped: boolean): Promise<{ ok: boolean; message?: string; state?: AccountState }>;
    removePlayerSkin(id: string): Promise<{ ok: boolean; message?: string }>;
    /** Skin à afficher pour la tête du joueur : skin envoyé, sinon celui du compte Minecraft lié (data:), ou null. */
    headSkin(): Promise<string | null>;
    /** Montrer ou non sa série de jours de jeu à ses amis. */
    /** Grades du joueur (page « Badges » du profil). */
    grades(): Promise<GradesState>;
    /** Grade affiché à côté du pseudo (null : aucun). */
    equipGrade(id: string | null): Promise<{ ok: boolean; message?: string }>;
    /** Cadeaux de l'équipe pas encore ouverts (animation à la connexion). */
    gifts(): Promise<Gift[]>;
    /** Marque un cadeau comme ouvert : il ne sera plus montré. */
    openGift(id: string): Promise<boolean>;
    /** Son livré avec le launcher pour l'ouverture d'un cadeau (nom de la liste connue seulement). */
    giftSound(name: string): Promise<Uint8Array | null>;
    streakShare(share: boolean): Promise<{ ok: boolean; message?: string }>;
    /** Statistiques de jeu (gardées sur ce PC). */
    playStats(): Promise<PlayStatsView>;
    /** Skin d'un joueur d'après son pseudo Minecraft (skin ReLink, sinon Mojang), ou null. */
    playerSkin(minecraftName: string): Promise<{ skin: string; model?: "classic" | "slim" } | null>;
    /** Copie une image PNG (data:) et un texte dans le presse-papiers. */
    shareImage(png: string, text: string): Promise<boolean>;
    /** Achète un skin du launcher avec des Éclats. */
    buySkin(relinkId: string): Promise<AccountResult>;
    /** Boutique : articles (public) et achats du joueur connecté. */
    shop(): Promise<ShopState>;
    /** Achète un article ; `total` est le prix montré au joueur : refusé si le prix a changé entre-temps. */
    buyItem(id: number, quantity: number, total: number): Promise<AccountResult>;
    /** Débloque un skin avec un code (event, succès, partenaire…). */
    redeemCode(code: string): Promise<AccountResult & { skinId?: string; skinName?: string }>;
    /** Avantages & Quêtes du joueur (lu sur ReLink). */
    quests(): Promise<QuestsState>;
  };
  skins: {
    list(): Promise<InstalledSkin[]>;
    /** Fenêtre « Ouvrir » : fichier .rlskin du PC, installé en aperçu local (non signé). */
    importLocal(): Promise<SkinResult>;
    /** Skin publié sur ReLink (fichier vérifié : SHA-256 + signature Ed25519). */
    install(relinkId: string): Promise<SkinResult>;
    /** Contenu d'un son du skin (`track` : rang du morceau) ; null s'il n'en a pas. */
    sound(key: string, kind: "music" | "play", track: number): Promise<Uint8Array<ArrayBuffer> | null>;
    remove(key: string): Promise<boolean>;
  };
  win: {
    minimize(): Promise<void>;
    /** Agrandit ou restaure (quitte d'abord le plein écran) ; renvoie l'état agrandi. */
    maximize(): Promise<boolean>;
    close(): Promise<void>;
    state(): Promise<{ maximized: boolean; fullscreen: boolean }>;
  };
  content: {
    /** Mods, packs de ressources et shaders de l'instance (lecture locale, rapide). */
    list(id: string): Promise<ContentList | null>;
    /** Icônes, noms, auteurs et versions trouvés sur Modrinth, par « genre/fichier ». */
    details(id: string): Promise<Record<string, ContentMeta>>;
    /** Active ou désactive (renommage .disabled). */
    toggle(id: string, kind: ContentKind, file: string, on: boolean): Promise<ContentResult>;
    /** Retire (corbeille). */
    remove(id: string, kind: ContentKind, file: string): Promise<ContentResult>;
  };
  logs: {
    /** Fin des journaux (relaunch.log, lancement.log, update.log), les plus récentes d'abord, textes masqués. */
    read(): Promise<{ entries: LogEntry[]; truncated: boolean }>;
    /** Ouvre le dossier des journaux dans l'Explorateur. */
    openDir(): Promise<boolean>;
    /** Copie dans le presse-papiers, après masquage des données sensibles. */
    copy(text: string): Promise<boolean>;
  };
  events: {
    /** Packs de ressources et shaders d'un modpack d'événement (null si ce n'en est pas un). */
    info(id: string): Promise<EventInfo | null>;
    setPack(id: string, name: string, on: boolean): Promise<EventResult>;
    setShader(id: string, name: string | null): Promise<EventResult>;
    /** Retire (corbeille) un pack ajouté par le joueur ; les fichiers officiels sont refusés. */
    remove(id: string, kind: "resourcepack" | "shader", name: string): Promise<EventResult>;
  };
  media: {
    /** Fenêtre « Ouvrir » du système : image PNG ou JPEG gardée avant recadrage. */
    importIcon(): Promise<IconImportResult>;
    /** Recadre l'image importée en icône carrée (256 px). */
    makeIcon(key: string, ext: string, crop: { zoom: number; cx: number; cy: number }): Promise<MakeIconResult>;
  };
  launch: {
    /** Prépare l'instance puis ouvre le launcher officiel. `ram` en Go (1 à 16) ; `repair` : tout réinstaller. */
    start(id: string, opts: { ram: number; repair?: boolean }): Promise<LaunchStartResult>;
    status(job: string): Promise<LaunchStatus | null>;
    /** Réponse à « forcer la fermeture du launcher officiel ? » (phase « accord »). */
    answer(job: string, force: boolean): Promise<boolean>;
  };
  modpacks: {
    /** Versions de Minecraft (releases), la plus récente d'abord ; null si la liste est inaccessible. */
    versions(): Promise<string[] | null>;
    search(q: ModpackQuery): Promise<ModpackSearch>;
    /** `extras` : packs de ressources et shaders ajoutés à l'instance après les mods (dernière version compatible). */
    create(p: { name: string; mc: string; loader: string; roots: ModpackRoot[]; extras?: ContentExtra[] }): Promise<ModpackStartResult>;
    /** Ajoute des mods (et leurs dépendances obligatoires) à une instance qui n'est pas un WePack. */
    addMods(id: string, roots: ModpackRoot[]): Promise<ModpackStartResult>;
    editInfo(id: string): Promise<ModpackEditInfo | null>;
    rows(id: string | null, selected: ModpackRoot[]): Promise<PackRowView[]>;
    edit(id: string, selected: ModpackRoot[]): Promise<ModpackStartResult>;
    status(job: string): Promise<ModpackJob | null>;
    /** Page Modrinth d'un mod (adresse construite par le processus principal). */
    openPage(slug: string): Promise<boolean>;
    /** Fenêtre « Ouvrir » du système : fichier .mrpack installé dans une nouvelle instance (suivi par status). */
    importFile(): Promise<ModpackStartResult | { ok: false; reason: "canceled" }>;
    /** Version d'un modpack Modrinth installée dans une nouvelle instance. */
    installVersion(versionId: string, name?: string): Promise<ModpackStartResult>;
    /** Modpacks officiels ReLaunch déjà installés sur ce PC. */
    officialInstalled(): Promise<OfficialInstalled[]>;
    /** Installe ou met à jour un modpack officiel du catalogue ReLink (fichiers signés). */
    installOfficial(relinkId: string): Promise<ModpackStartResult>;
    /** Fenêtre « Enregistrer » : exporte l'instance en pack partageable (.rlpack). */
    exportShared(instanceId: string): Promise<{ ok: boolean; message: string; canceled?: boolean }>;
  };
  projects: {
    search(q: ProjectQuery): Promise<ProjectSearch>;
    get(id: string): Promise<ProjectView | { error: string }>;
    versions(id: string, mc?: string, loader?: string): Promise<ProjectVersion[] | { error: string }>;
    /** Ouvre un lien (jeton reçu dans une page de projet) dans le navigateur. */
    openLink(token: string): Promise<boolean>;
    /** Fichiers déjà présents dans resourcepacks / shaderpacks de l'instance (noms seuls). */
    installed(instanceId: string, type: "resourcepack" | "shader"): Promise<string[]>;
    /** Télécharge (SHA-512 vérifié) la version d'un pack de ressources ou d'un shader dans l'instance. */
    installFile(
      instanceId: string,
      versionId: string,
      /** Remplacer l'autre version déjà présente (sinon : refusé, `duplicate`). */
      replace?: boolean,
    ): Promise<{ ok: true; file: string; dir: string; replaced?: number; kept?: string[] } | { ok: false; message: string; duplicate?: boolean }>;
  };
  discord: {
    /** askNow : demander l'accord (premier démarrage de cette version). */
    state(): Promise<{ enabled: boolean; askNow: boolean }>;
    /** `answer` : réponse à la question du premier démarrage (sinon simple réglage). */
    set(on: boolean, answer?: boolean): Promise<boolean>;
  };
  update: {
    check(manual: boolean): Promise<UpdateCheck>;
    install(): Promise<boolean>;
    status(): Promise<UpdateStatus>;
    /** Ouvre la page de la release sur GitHub (installation à la main). */
    openPage(): Promise<boolean>;
    /** « Participer à la bêta » : reçoit aussi les préversions. */
    beta(): Promise<boolean>;
    setBeta(on: boolean): Promise<boolean>;
  };
  links: {
    open(id: ExternalLinkId): Promise<boolean>;
  };
}

// ---------------------------------------------------------------- service ReLink (Worker, lecture seule)
export interface RelinkNews {
  id: string;
  title: string;
  body: string;
  date: string;
  tags: { label: string; color: string }[];
  cta: string;
  /** Page du launcher à ouvrir ("" = aucune). */
  open: string;
}
 export interface RelinkCard {
   id: string;
   title: string;
   text: string;
   cta: string;
   open: string;
   /** Type d’encart défini dans le PA (Event, Shop, Video, Contenu, Maj, à découvrir, réseaux). */
   type: string;
   /** Étiquette complémentaire affichée après le type. */
   tag: string;
   img: string | null;
   newsId: string | null;
   /** Lien externe HTTPS de l'encart (ouvert par le processus principal, jamais par l'interface). */
   url?: string;
 }
export interface RelinkServer {
  id: string;
  name: string;
  host: string;
  state: "online" | "offline" | "maintenance" | "unknown";
  players: number;
  max: number;
  pack: string;
  event: string;
  desc: string;
  version: string;
}
export interface RelinkEvent {
  id: string;
  name: string;
  desc: string;
  status: string;
  start: string;
  end: string;
  server: string;
  pack: string;
  /** Event réservé au compte Microsoft connecté dans ReLaunch (lié au compte ReLink). */
  requireMicrosoft: boolean;
  /** Event ouvert aux comptes hors-ligne (réglé dans le panel admin) ; sinon ils ne peuvent pas y jouer. */
  allowOffline: boolean;
  /** Serveur où les comptes hors-ligne sont connectés automatiquement au lancement (« domaine[:port] »), "" sinon. */
  offlineHost: string;
}
/** Vidéo WeLive (le lien reste dans le processus principal ; `i` sert à l'ouvrir). */
export interface WeliveVideoView {
  i: number;
  title: string;
  by: string;
  cat: string;
  dur: string;
  site: "YouTube" | "Twitch";
  thumb: boolean;
}
export interface RelinkPartner {
  id: string;
  name: string;
  channel: string;
  category: string;
  featured: boolean;
  live: boolean;
  viewers: number;
  /** Le Worker a un aperçu du direct (miniature) à fournir. */
  thumb?: boolean;
  /** « twitch » : direct détecté par le launcher lui-même (pas par le Worker) ; nombre de spectateurs alors inconnu. */
  liveSource?: "twitch";
  /** Lien renseigné pour le partenaire (HTTPS), ouvert au clic sur sa carte hors ligne. */
  link?: string;
}
export interface RelinkModpack {
  id: string;
  name: string;
  desc: string;
  mc: string;
  loader: string;
  version: string;
  /** Pack d'event (lié à un event ReLaunch). */
  event: string | null;
  /** Dernière version signée (manifeste relaunch-pack) ; null tant qu'aucune n'est publiée. */
  latest: { id: string; version: string; sha256: string; size: number; locked: boolean; mandatory: boolean; changelog: string; overrides: { id: string; sha256: string; size: number } | null } | null;
}
export interface OfficialInstalled {
  packId: string;
  version: string;
  locked: boolean;
  folderName: string;
}
export interface RelinkSkin {
  id: string;
  name: string;
  desc: string;
  /** `code` : se débloque avec un code (seul : le skin est caché du catalogue public). */
  unlock: { event: boolean; shop: number; achievement: boolean; premium: boolean; code: boolean };
  versions: { liquidGlass: boolean; mat: boolean };
  followsTheme: boolean;
  /** Fichier .rlskin publié (null tant que le Worker n'en annonce pas). */
  file: { id: string; sha256: string; size: number; version: string } | null;
}
export interface RelinkNotification {
  id: string;
  title: string;
  body: string;
  open: string;
  at: string;
}
export interface RelinkBootstrap {
  generatedAt: string;
  maintenance: { enabled: boolean; level: "info" | "warn" | "danger" | "critical"; text: string; blockLaunch: boolean };
  updates: { kill: boolean; minVersion: string | null; blockOld: boolean; latest: string | null; paused: boolean; release: { version: string; mandatory: boolean; sha256: string } | null };
  carousel: { count: number; autoplay: boolean; speedSeconds: number };
  flags: string[];
  cards: RelinkCard[];
  news: RelinkNews[];
  skins: RelinkSkin[];
  modpacks: RelinkModpack[];
  servers: RelinkServer[];
  events: RelinkEvent[];
  partners: RelinkPartner[];
}
/** Compte Minecraft officiel (Microsoft) connecté dans ReLaunch ; les jetons restent dans le processus principal. */
export interface MicrosoftState {
  connected: boolean;
  profile: { id: string; name: string } | null;
  loginPending: boolean;
  /** L'application Microsoft de WeCraft est configurée (sinon la connexion n'est pas encore possible). */
  available: boolean;
  persisted: boolean;
  error: string | null;
}

/** Compte hors-ligne (simple pseudo, sans Microsoft) : rien n'est envoyé à Mojang, pas d'accès aux serveurs qui vérifient le compte. */
/** Statut d'un ami : en ligne, absent (aucune activité depuis plus de 30 min) ou hors ligne (launcher et jeu fermés). */
export type FriendStatus = "online" | "away" | "offline";
/** Musique : appli qui joue, vue par les commandes multimédias de Windows. */
export type MusicAction = "play" | "pause" | "toggle" | "next" | "prev";
export interface MusicSession {
  /** Identifiant donné par Windows (appli). */
  id: string;
  /** Nom lisible de l'appli (Spotify, Deezer, Google Chrome…). */
  app: string;
  title: string;
  artist: string;
  album: string;
  playing: boolean;
  status: string;
  canPlay: boolean;
  canPause: boolean;
  canNext: boolean;
  canPrev: boolean;
  hasThumb: boolean;
}
export interface MusicState {
  available: boolean;
  /** Pourquoi la musique n'est pas disponible (si `available` est faux). */
  reason?: string;
  sessions: MusicSession[];
  /** Session pilotée. */
  selected: string | null;
  /** Appli choisie par le joueur (null : suivre Windows). */
  chosen: string | null;
  track: (MusicSession & { thumb: string | null }) | null;
}
export interface MusicShortcuts {
  toggle: string | null;
  next: string | null;
  prev: string | null;
}
export interface MusicSettings {
  /** Mini-lecteur dans la barre du haut (et pont multimédia actif). */
  enabled: boolean;
  /** « Écoute … » visible des amis ReLink (désactivé par défaut). */
  share: boolean;
  shortcuts: MusicShortcuts;
}
export interface MusicApp {
  id: string;
  name: string;
  /** L'appli est installée (sinon, la version web est ouverte). */
  installed: boolean;
}
export type MusicSettingsResult = { ok: true; settings: MusicSettings; /** Raccourcis refusés (déjà pris par une autre appli). */ refused: (keyof MusicShortcuts)[] } | { ok: false; message: string };
/** Morceau partagé avec les amis. */
export interface FriendMusic {
  title: string;
  artist: string;
  app: string;
}

export interface FriendGame {
  kind: "event" | "pack" | "instance";
  /** Event ou modpack ReLink (null : instance locale, qui ne peut pas être rejointe). */
  id: string | null;
  name: string;
  mc: string;
  startedAt: number;
}
export interface FriendBrief {
  id: string;
  pseudo: string;
}
export interface Friend extends FriendBrief {
  minecraftName: string | null;
  status: FriendStatus;
  /** Partie en cours (visible seulement si l'ami n'est pas hors ligne). */
  game: FriendGame | null;
  /** Ce que l'ami écoute (s'il le partage). */
  music?: FriendMusic | null;
  lastSeen: number | null;
  /** Tu as l'instance (event ou modpack) où il joue : tu peux le rejoindre. */
  joinable: boolean;
  /** Chaîne Twitch que l'ami a renseignée (absente sinon). */
  channel?: string;
  /** Série de jours de jeu (si l'ami la partage). */
  streak?: { current: number; validatedToday: boolean };
  /** Statistiques de jeu (si l'ami les partage). */
  stats?: FriendStats;
  /** Grade que l'ami a choisi d'afficher. */
  grade?: GradeBadge;
  /** L'ami est en direct sur sa chaîne Twitch (confirmé par Twitch). */
  live?: boolean;
}
export interface FriendsState {
  /** Connecté à ReLink : sinon, pas d'amis. */
  loggedIn: boolean;
  error: string | null;
  friends: Friend[];
  incoming: FriendBrief[];
  outgoing: FriendBrief[];
  /** Mon statut et ma partie sont visibles de mes amis. */
  share: boolean;
}
export type FriendsActionResult = { ok: true; state: FriendsState; message?: string } | { ok: false; message: string };
export type RelinkJoinResult =
  | { ok: true; install: false; /** Instance locale à lancer. */ instanceId: string; /** « domaine[:port] » du serveur. */ address: string | null; server: string }
  /** Modpack absent ou pas à jour : installation démarrée (suivie avec modpacks.status), puis refaire l'appel. */
  | { ok: true; install: true; job: string }
  | { ok: false; message: string };
export type FriendJoinResult =
  | { ok: true; /** Instance locale à lancer. */ instanceId: string; /** Serveur de l'event ou du modpack (« domaine[:port] »), ou null. */ address: string | null; friend: string }
  | { ok: false; message: string };

export interface OfflineState {
  /** Pseudo enregistré (3 à 16 caractères : lettres, chiffres, « _ »), ou null. */
  name: string | null;
  /** UUID hors-ligne dérivé du pseudo (identique à celui d'un serveur en online-mode=false). */
  uuid: string | null;
  /** Le jeu démarre avec ce pseudo au lieu du compte Microsoft (events qui acceptent les comptes hors-ligne seulement). */
  active: boolean;
  /** Date (ms) avant laquelle le pseudo ne peut pas être changé ni oublié (90 jours après le dernier choix, fixé par le Worker), ou null. */
  lockedUntil: number | null;
  /** Connecté à ReLink : nécessaire pour choisir, changer ou oublier le pseudo (le Worker le vérifie et le verrouille). */
  loggedIn: boolean;
}
export type OfflineResult =
  | { ok: true; state: OfflineState }
  | { ok: false; reason: "invalid" | "write-failed" | "login" | "taken-relink" }
  /** Le pseudo appartient à un compte Minecraft officiel (`officialName` : écriture exacte chez Mojang). */
  | { ok: false; reason: "taken"; officialName: string }
  /** Le Worker n'a pas pu confirmer que le pseudo est libre (Mojang, réseau) : le pseudo est refusé. */
  | { ok: false; reason: "unverified"; message: string }
  /** Le pseudo a déjà été choisi il y a moins de 90 jours : changement refusé jusqu'à `until` (ms). */
  | { ok: false; reason: "cooldown"; until: number };

/** Compte ReLink du joueur (le jeton de session ne quitte jamais le processus principal). */
export interface AccountState {
  loggedIn: boolean;
  user: { id: string; pseudo: string; minecraftName: string | null; minecraftUuid: string | null; minecraftVerified: boolean; eclats: number; premium: boolean } | null;
  expiresAt: string | null;
  /** Le service ReLink n'a pas répondu au dernier essai. */
  offline: boolean;
  /** Une connexion par Discord attend la réponse du navigateur. */
  loginPending: boolean;
  /** Skins du launcher possédés (offerts, gagnés en event…). */
  launcherSkins: string[];
  /** Skins à code possédés : absents du catalogue public, connus seulement de leurs propriétaires. */
  codeSkins: RelinkSkin[];
  minecraftSkin: { model: "classic" | "slim"; sha256: string } | null;
  /** Compte de l'équipe : peut tester un fichier .rlskin non signé. */
  team: boolean;
  /** false : pas de chiffrement système disponible, la session n'est pas gardée après fermeture. */
  persisted: boolean;
  error: string | null;
}
/** Article de la boutique ReLink, payé en Éclats et livré par l'équipe. */
export interface ShopItem {
  id: number;
  name: string;
  category: string;
  desc: string;
  /** Prix actuel d'un pack (promo comprise). */
  price: number;
  /** Prix normal, seulement pendant une promo. */
  oldPrice: number | null;
  /** Quantité reçue par pack. */
  pack: number;
  maxPerPlayer: number | null;
  /** Stock restant ; null : illimité. */
  left: number | null;
}
export interface ShopPurchase {
  id: number;
  itemId: number;
  name: string;
  category: string;
  quantity: number;
  spent: number;
  status: "pending" | "fulfilled" | "cancelled";
  at: string | null;
}
export interface ShopState {
  ok: boolean;
  error: string | null;
  items: ShopItem[];
  /** Achats du joueur ; null : pas connecté ou liste illisible. */
  purchases: ShopPurchase[] | null;
}
/** Quête « Avantages & Quêtes » (récompense en Éclats). */
export interface Quest {
  id: string;
  category: "general" | "streak" | "event";
  /** Event ReLink concerné (quêtes d'event). */
  event: string | null;
  title: string;
  desc: string;
  reward: number;
  done: boolean;
  claimed: boolean;
}
export interface GradeBadge {
  id: string;
  name: string;
  /** PNG en data: (pixel art) ; null : initiale du nom. */
  image: string | null;
}
export interface Grade extends GradeBadge {
  desc: string;
  /** code : code ou offert ; play : temps de jeu sur une période ; age : ancienneté du compte. */
  kind: "code" | "play" | "age";
  window: { from: string; to: string; state: "soon" | "open" | "over" } | null;
  progress: { value: number; goal: number; unit: "seconds" | "days" } | null;
  /** Date d'obtention ; null si pas encore obtenu. */
  earnedAt: string | null;
}
/** Cadeau offert depuis le panel admin. Le joueur le possède déjà : l'ouvrir ne fait que le montrer. */
export interface Gift {
  id: string;
  kind: "skin" | "grade" | "eclats" | "shop" | "cosmetic";
  /** Identifiant du skin, du grade ou de l'article. */
  ref: string;
  name: string;
  /** Catégorie de l'article, ou rareté du cosmétique. */
  detail: string;
  amount: number;
  from: string;
  message: string;
  /** Image du grade (PNG en data:). */
  image: string | null;
}
export interface GradesState {
  ok: boolean;
  error: string | null;
  grades: Grade[];
  equipped: string | null;
}
export interface QuestsState {
  ok: boolean;
  /** Message si la liste n'a pas pu être lue (hors ligne, pas connecté). */
  error: string | null;
  quests: Quest[];
  /** Série de jours de jeu (streak) ; null si indisponible. */
  streak: Streak | null;
}
export interface Streak {
  current: number;
  longest: number;
  lastValidDate: string | null;
  days: number;
  /** Récompense du jour (ou du prochain jour validé). */
  dailyReward: number;
  milestones: { day: number; bonus: number }[];
  // champs du module « série » du Worker (absents avec un ancien Worker)
  /** validated : jour validé · pending : à valider aujourd'hui · frozen : des gels couvrent les jours manqués · broken : série perdue. */
  status?: "none" | "validated" | "pending" | "frozen" | "broken";
  validatedToday?: boolean;
  todaySeconds?: number;
  requiredSeconds?: number;
  freezes?: number;
  freezeMax?: number;
  freezeEvery?: number;
  missedDays?: number;
  nextMilestone?: { day: number; bonus: number } | null;
  /** Série visible des amis. */
  share?: boolean;
}
/** Résumé des statistiques de jeu montré aux amis (envoyé seulement si la série est partagée). */
export interface FriendStats {
  totalSeconds: number;
  daysPlayed: number;
  launches: number;
  sessions: number;
  longestSeconds: number;
  instances: number;
  top: { name: string; seconds: number }[];
  updatedAt: string | null;
}
/** Statistiques de jeu gardées sur ce PC (un résumé est montré aux amis si la série est partagée). */
export interface PlayStatsView {
  totalSeconds: number;
  launches: number;
  sessions: number;
  longestSeconds: number;
  daysPlayed: number;
  /** Instances distinctes lancées. */
  instances: number;
  top: { name: string; mc: string; seconds: number; launches: number; last: number }[];
  friends: { id: string; name: string; seconds: number }[];
  /** 14 derniers jours (du plus ancien au plus récent), en secondes. */
  last14: { day: string; seconds: number }[];
  since: number | null;
  /** Une partie est en cours. */
  playing: boolean;
  /** Le fichier des stats est bloqué pour l'instant : gardées en mémoire, nouvel essai chaque minute. */
  problem: boolean;
}
/** Skin Minecraft gardé sur ce PC (page « Mes skins »). */
export interface PlayerSkin {
  id: string;
  name: string;
  model: "classic" | "slim";
  /** Porté par le compte ReLink. */
  equipped: boolean;
  /** PNG en data:. */
  image: string;
}
export type AccountResult = { ok: true; state: AccountState; message?: string } | { ok: false; message: string; canceled?: boolean };

export interface RelinkState {
  /** Des données sont disponibles (fraîches ou en cache). */
  ok: boolean;
  /** Données venant du cache (le dernier relevé a échoué ou n'a pas encore eu lieu). */
  stale: boolean;
  fetchedAt: number | null;
  error: string | null;
  data: RelinkBootstrap | null;
}

// ---------------------------------------------------------------- skins du launcher (.rlskin)
export interface SkinAnimation {
  keyframes: Record<string, string | number>[];
  durationMs: number;
  iterations: number | "infinite";
  direction: "normal" | "reverse" | "alternate" | "alternate-reverse";
  easing: string;
  delayMs: number;
}
export interface SkinVariant {
  tokens: Record<string, string>;
  barBackground: string | undefined;
  cardBackground: string | undefined;
}
export interface SkinSound {
  file: string;
  volume: number;
}
export interface SkinManifest {
  id: string;
  name: string;
  author: string;
  skinVersion: string;
  description: string;
  /** Garde les couleurs du thème choisi (le skin n'ajoute que le décor). */
  followsTheme: boolean;
  tokens: Record<string, string>;
  fonts: { display: { file: string; family: string } | undefined; body: { file: string; family: string } | undefined };
  background: { color: string | undefined; gradient: string | undefined; layers: { image: string; size: string; position: string; repeat: boolean; opacity: number; blend: string; animation: string | undefined }[]; overlay: "none" | "vignette" | "grain" };
  bars: { pattern: string | undefined; patternOpacity: number; background: string | undefined; border: string | undefined; radius: number | undefined };
  frames: { radius: number | undefined; border: string | undefined; glow: string | undefined; background: string | undefined };
  playButton: { image: string | undefined; background: string | undefined; text: string | undefined; radius: number | undefined; animation: string | undefined };
  transition: { type: "none" | "fade" | "slide" | "wave" | "zoom"; durationMs: number };
  launchScreen: { image: string | undefined; text: string; animation: string | undefined };
  /** Morceaux joués à la suite, en boucle, et son joué au lancement d'une instance (volumes de 0 à 1). */
  sound: { music: SkinSound[]; play: SkinSound | undefined };
  animations: Record<string, SkinAnimation>;
  variants: { liquidGlass: SkinVariant | undefined; mat: SkinVariant | undefined };
}
/** Période en cours d'un skin de saison livré avec le launcher. */
export interface SkinSeason {
  /** Identifiant de cette occurrence (ex. « noel@2026-12-01 »). */
  period: string;
  /** Dernier jour inclus, AAAA-MM-JJ. */
  until: string;
  /** S'applique tout seul au début de la période. */
  auto: boolean;
}
export interface InstalledSkin {
  key: string;
  signed: boolean;
  /** season : livré avec le launcher, présent dans la liste seulement pendant sa période. */
  source: "relink" | "local" | "season";
  season?: SkinSeason;
  relinkId: string | null;
  sha256: string;
  /** Adresse app:// du dossier du skin (images, polices). */
  base: string;
  manifest: SkinManifest;
}
export type SkinResult = { ok: true; skin: InstalledSkin } | { ok: false; message: string; canceled?: boolean };
