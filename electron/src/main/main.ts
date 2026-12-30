// Processus principal de ReLaunch (Electron). Seul processus autorisé à toucher au disque, au réseau
// et aux autres programmes. Lot E1 : réglages lus et écrits avec les mêmes garde-fous que la version
// Python (copie des fichiers invalides, écriture atomique, jamais d'écriture dans un fichier illisible).
import * as electronApi from "electron";
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, protocol, safeStorage, session, shell } from "electron";
import type { IpcMainInvokeEvent, WebContents } from "electron";
import { open, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ModpackEditInfo, ModpackJob, ModpackSearch, ModpackStartResult, PackRowView, UpdateCheck, UpdateStatus } from "../shared/api";
import type { LoaderVersionList, RelinkJoinResult } from "../shared/api";
import type { AccountState, AppInfo, DeleteResult, InstanceList, InvalidFileNotice, LaunchStartResult, LaunchStatus, SettingResult, SkinResult } from "../shared/api";
import { CHANNELS } from "../shared/channels";
import { cleanMusicSettings, Settings } from "./config";
import { loadXmcl } from "./install/xmcl";
import { PlayerHost } from "./player";
import { instancesDir } from "./instances/detect";
import { InstanceService } from "./instances/service";
import { loaderVersionList } from "./install/loaderList";
import { isSafeVersionId } from "./install/vanilla";
import { registerContentIpc, registerLookIpc, registerProjectIpc } from "./ipcLook";
import { explainWorkerError, RelinkClient, WORKER_HOSTS, WORKER_URL } from "./relink/worker";
import { TwitchLiveDetector } from "./relink/twitchLive";
import { isMusicAction, MUSIC_APPS, MusicBridge } from "./media/music";
import { RELINK_SIGNING_PUBLIC_KEY, SkinError, SkinStore, verifyDetached } from "./skins/skins";
import { hostedByHash, modrinthByHash } from "./modpacks/lookups";
import { PackIntegrityError } from "./modpacks/relaunchPack";
import { PlayerSkinError, PlayerSkins } from "./skins/playerSkins";
import { syncSkinMod } from "./launch/skinMod";
import { trashFolder } from "./instances/trash";
import { readEventManifest } from "./events/eventLock";
import { AccountError, RelinkAccount } from "./relink/account";
import { MicrosoftAccount } from "./auth/microsoft";
import { isOfflineName, offlineLockedUntil, offlineSession, offlineUuid, parseServerAddress } from "./auth/offline";
import { FriendsPresence, type PresenceGame } from "./relink/friendsPresence";
import { SkinHeads } from "./relink/heads";
import { PlayStats, type StatGame } from "./stats/playStats";
import { readInstalledPack } from "./modpacks/relaunchPack";
import { playTarget } from "./events/playTarget";
import { writeServer } from "./events/serversDat";
import { eventMenuPlan, syncEventMenu } from "./launch/eventMenu";
import { fetchBytes } from "./net/download";
import { LinkStore, safeExternalUrl } from "./links";
import { appLogger, logSources, readLogs, redact, type AppLogger } from "./logs/logs";
import { mkdir } from "node:fs/promises";
import { knownShaderPacks } from "./launch/shaders";
import { linuxJavaPids } from "./linux";
import { MediaStore, type ImageOps } from "./media/media";
import { ModpackService } from "./modpacks/service";
import { DiscordPresence, discordClientId } from "./discord/presence";
import { LaunchService, type LaunchTarget } from "./launch/launch";
import { fileLogger } from "./launch/log";
import { closeOfficialLauncher, nodeRunner, openOfficialLauncher } from "./launch/officialLauncher";
import { decodeTasklist, logSaysStopped, OfficialGameWatch } from "./launch/gameWatch";
import { defaultInstanceName, profileNameFor } from "./launch/profiles";
import { cleanupLeftovers, markHealthy, notApplied, restorePrevious, sha256File, startupCheck, updateLog, type UpdateEnv } from "./update/pending";
import { detectLinuxInstall, LINUX_FILES, linuxInstall, relaunchCommand } from "./update/linuxInstall";
import { startInstaller } from "./update/launchInstaller";
import { UpdateService } from "./update/service";
import { fetchReleaseProof } from "./update/release";
import { configFile, legacyDataDirs, minecraftDir, wecraftDataDir, type PathEnv } from "./paths";
import { JsonStore } from "./storage/jsonStore";
import { migrateOldSettings } from "./storage/migrate";
import {
  APP_ENTRY,
  APP_SCHEME,
  CONTENT_SECURITY_POLICY,
  isTwitchLogin,
  EXTERNAL_LINKS,
  isAppUrl,
  isExternalLinkId,
  mimeType,
  isFullScreenToggle,
  resolveAppAsset,
  secureWebPreferences,
} from "./security";

/**
 * Ouverture par ShellExecute (sans processus enfant) : contourne les `spawn EPERM` vus sur certains PC.
 * `shell:AppsFolder\…` passe par openExternal, un chemin de fichier par openPath (qui renvoie l'erreur en texte).
 */
async function shellOpenTarget(target: string): Promise<void> {
  if (target.toLowerCase().startsWith("shell:")) {
    try {
      await shell.openExternal(target, { activate: true });
      return;
    } catch {
      // essai suivant : openPath
    }
  }
  const err = await shell.openPath(target);
  if (err) throw new Error(err);
}

const RENDERER_ROOT = path.join(__dirname, "..", "renderer");
/** Seuls sons de cadeau lisibles par l'interface (assets/cadeau/sons). */
const GIFT_SOUNDS = new Set(["arrive", "open", "reveal", "reveal-big", "reveal-eclats", "equip"]);
const PRELOAD = path.join(__dirname, "..", "preload", "preload.js");

let mainWindow: BrowserWindow | null = null;
const player = new PlayerHost(() => mainWindow, (line) => void appLog?.warn("Lecteur", line));
/** Mesuré une seule fois, à la première demande de l'interface (diagnostic de lenteur au démarrage). */
let startupMs: number | undefined;
const store = new JsonStore();
let settings: Settings | null = null;
let instances: InstanceService | null = null;
let launcher: LaunchService | null = null;
let updater: UpdateService | null = null;
let modpacks: ModpackService | null = null;
let presence: DiscordPresence | null = null;
let updateEnv: UpdateEnv | null = null;
let media: MediaStore | null = null;
let relink: RelinkClient | null = null;
let twitchLive: TwitchLiveDetector | null = null;
let skins: SkinStore | null = null;
let account: RelinkAccount | null = null;
/** Statut envoyé aux amis ReLink (en ligne / absent / hors ligne) et partie en cours. */
let friendsPresence: FriendsPresence | null = null;
let music: MusicBridge | null = null;

/** Raccourcis globaux de la musique (fonctionnent aussi quand Minecraft est au premier plan). Renvoie ceux refusés. */
function applyMusicShortcuts(sc: import("../shared/api").MusicShortcuts): (keyof typeof sc)[] {
  globalShortcut.unregisterAll();
  const refused: (keyof typeof sc)[] = [];
  const acts: [keyof typeof sc, "toggle" | "next" | "prev"][] = [["toggle", "toggle"], ["next", "next"], ["prev", "prev"]];
  for (const [k, action] of acts) {
    const acc = sc[k];
    if (!acc) continue;
    let ok = false;
    try {
      ok = globalShortcut.register(acc, () => void music?.control(action));
    } catch {
      ok = false;
    }
    if (!ok) refused.push(k);
  }
  return refused;
}
/** Partie préparée par instance (dossier de jeu) : ce que les amis verront une fois le jeu démarré. */
const gameCtx = new Map<string, PresenceGame>();
/** Instance préparée (dossier de jeu) : pour les statistiques de jeu locales. */
const statCtx = new Map<string, StatGame>();
let playStats: PlayStats | null = null;
const heads = new SkinHeads({ workerUrl: WORKER_URL });
/** Parties lancées par le launcher officiel : repérées sous Windows et Linux (pas sous macOS, jamais essayé). */
const WATCH_GAMES = process.platform === "win32" || process.platform === "linux";
const gameKey = (dir: string): string => (process.platform === "win32" ? path.resolve(dir).toLowerCase() : path.resolve(dir));
/** « Rejoindre un ami » : instance à lancer et serveur où le jeu se connecte (valable 2 minutes, une seule fois). */
let pendingJoin: { instanceId: string; address: string | null; until: number } | null = null;
let microsoft: MicrosoftAccount | null = null;
let appLog: AppLogger | null = null;
let healthyDone = false;
let migrated: string[] = [];

// ---------------------------------------------------------------- avant « ready »
app.enableSandbox(); // tous les processus de rendu en bac à sable, sans exception
app.setAppUserModelId("ReLaunch.Launcher");

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } },
]);

// Un seul ReLaunch à la fois : un second lancement remet simplement la fenêtre existante au premier plan.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start).catch((err: unknown) => {
    console.error("Démarrage impossible :", err);
    app.exit(1);
  });
}

app.on("window-all-closed", () => app.quit());
// diagnostic : un plantage est noté dans les journaux (Réglages > Logs) au lieu de disparaître sans trace
app.on("render-process-gone", (_e, _wc, d) => void appLog?.error("Application", `Interface arrêtée (${d.reason}, code ${d.exitCode}).`));
app.on("child-process-gone", (_e, d) => void appLog?.error("Application", `Processus ${d.type} arrêté (${d.reason}, code ${d.exitCode}).`));
process.on("uncaughtException", (e) => void appLog?.error("Application", `Erreur non gérée : ${e instanceof Error ? e.message : String(e)}`));

// ---------------------------------------------------------------- règles appliquées à tout contenu web
app.on("web-contents-created", (_event, contents: WebContents) => {
  // Le lecteur Twitch (session à part) a ses propres règles : celles ci-dessous annuleraient les redirections de Twitch.
  if (player.owns(contents)) {
    player.guard(contents);
    return;
  }
  // Aucune navigation hors de l'interface, aucune fenêtre secondaire, aucune <webview>.
  contents.on("will-navigate", (e, url) => {
    if (!isAppUrl(url)) e.preventDefault();
  });
  contents.on("will-redirect", (e, url) => {
    if (!isAppUrl(url)) e.preventDefault();
  });
  contents.on("will-attach-webview", (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

// ---------------------------------------------------------------- démarrage
function pathEnv(): PathEnv {
  return { platform: process.platform, env: process.env, home: os.homedir() };
}

/** Images avec Electron (nativeImage : PNG et JPEG). */
const nativeOps: ImageOps = {
  size(buf) {
    const im = nativeImage.createFromBuffer(buf);
    return im.isEmpty() ? null : im.getSize();
  },
  cropSquare(buf, r, out) {
    return nativeImage.createFromBuffer(buf).crop({ x: r.x, y: r.y, width: r.size, height: r.size }).resize({ width: out, height: out, quality: "best" }).toPNG();
  },
  shrinkJpeg(buf, maxWidth) {
    let im = nativeImage.createFromBuffer(buf);
    if (im.getSize().width > maxWidth) im = im.resize({ width: maxWidth, quality: "best" });
    return im.toJPEG(85);
  },
};

async function serveAsset(request: Request): Promise<Response> {
  // Images (icônes, fonds, captures, Modrinth) : noms opaques vérifiés dans MediaStore.serve
  if (media) {
    let pathname = "";
    try {
      const u = new URL(request.url);
      if (u.host === "wecraft") pathname = decodeURIComponent(u.pathname);
    } catch {
      pathname = "";
    }
    if (skins && pathname.startsWith("/skin/")) {
      const k = await skins.serve(pathname);
      return k
        ? new Response(new Uint8Array(k.data), { status: 200, headers: { "Content-Type": k.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "max-age=3600", "Cross-Origin-Resource-Policy": "same-origin", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" } })
        : new Response("Introuvable", { status: 404 });
    }
    const r = pathname ? await media.serve(pathname) : null;
    if (r) {
      return r.data
        ? new Response(new Uint8Array(r.data), { status: 200, headers: { "Content-Type": r.type!, "X-Content-Type-Options": "nosniff", "Cache-Control": "max-age=86400", "Cross-Origin-Resource-Policy": "same-origin" } })
        : new Response("Introuvable", { status: 404 });
    }
  }
  const file = resolveAppAsset(RENDERER_ROOT, request.url);
  const type = file ? mimeType(file) : null;
  if (!file || !type) return new Response("Introuvable", { status: 404 });
  try {
    const body = await readFile(file);
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": type,
        "Content-Security-Policy": CONTENT_SECURITY_POLICY,
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    return new Response("Introuvable", { status: 404 });
  }
}

function lockDownSession(): void {
  const s = session.defaultSession;
  s.setPermissionRequestHandler((_wc, _permission, callback) => callback(false)); // caméra, micro, notifications…
  s.setPermissionCheckHandler(() => false);
  s.setDevicePermissionHandler(() => false);
  // L'interface ne fait aucune requête réseau : tout ce qui n'est pas app:// est bloqué.
  // (Le lecteur Twitch vit dans sa propre session isolée : voir player.ts.)
  s.webRequest.onBeforeRequest((details, callback) => {
    const allowed = details.url.startsWith(`${APP_SCHEME}://`) || details.url.startsWith("devtools://");
    callback({ cancel: !allowed });
  });
}

async function start(): Promise<void> {
  const env = pathEnv();
  appLog = appLogger(path.join(wecraftDataDir(env), "logs", "relaunch.log"));
  void appLog.info("ReLaunch", `Démarrage de ReLaunch ${app.getVersion()} (Electron ${process.versions.electron ?? "?"}, ${process.platform} ${process.arch})`);
  try {
    migrated = (await migrateOldSettings(wecraftDataDir(env), legacyDataDirs(env))).map((m) => path.basename(m.file));
  } catch {
    migrated = []; // une reprise impossible ne doit jamais empêcher WeCraft de démarrer
  }
  // Lot E5 : mise à jour en attente (comptage des démarrages, retour arrière au 2ᵉ échec), AVANT la fenêtre
  const linux = process.platform === "linux" && app.isPackaged ? await detectLinuxInstall(process.execPath, process.env).catch(() => null) : null;
  if (process.platform === "linux" && app.isPackaged) void appLog.info("Mises à jour", linux ? `installation automatique : ${linux.kind}` : "installation automatique indisponible : page de la version");
  updateEnv = {
    dataDir: wecraftDataDir(env),
    execPath: linux?.exe ?? process.execPath, // AppImage : le fichier lui-même, son dossier interne change à chaque lancement
    ...(linux
      ? {
          ext: LINUX_FILES[linux.kind].ext,
          install: async (file: string, sha: string) => {
            await linuxInstall(linux, file, sha, sha256File, undefined, (l) => void (updateEnv && updateLog(updateEnv, l)));
            const next = relaunchCommand(linux, process.pid);
            // déjà installée : si le redémarrage automatique rate, il suffit de rouvrir ReLaunch
            await nodeRunner.start(next.file, next.args).catch(() => undefined);
          },
        }
      : {}),
    version: app.getVersion(),
    platform: process.platform,
    packaged: app.isPackaged,
    store,
    // installeur : lancement direct, sinon PowerShell Start-Process, sinon le shell Windows (spawn EPERM sur certains PC)
    start: (file, args) =>
      startInstaller(file, args, {
        spawnDetached: (f, a) => nodeRunner.start(f, a),
        powershell: async (a) => (await nodeRunner.run(path.win32.join(process.env["SystemRoot"] ?? process.env["windir"] ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), a)).code ?? -1,
        shellOpen: async (f) => {
          const err = await shell.openPath(f);
          if (err) throw new Error(err);
        },
        log: (l) => void (updateEnv && updateLog(updateEnv, l)),
      }).then(() => undefined),
    releaseProof: (v) => fetchReleaseProof(v),
  };
  // mise à jour lancée la dernière fois mais pas appliquée (c'est encore cette version qui démarre) : on le dit
  const missed = await notApplied(updateEnv);
  if (missed)
    void app.whenReady().then(() =>
      dialog.showMessageBox({
        type: "warning",
        title: "ReLaunch",
        message: `La mise à jour vers v${missed} ne s'est pas installée : c'est toujours v${app.getVersion()} qui a démarré.`,
        detail: process.platform === "linux" ? "L'installation a été interrompue. Relance la mise à jour depuis Réglages > Mises à jour." :
          "L'installeur a sans doute été bloqué ou interrompu, souvent par un antivirus. Relance la mise à jour depuis Réglages > Mises à jour. " +
          "Si ça recommence, ajoute ReLaunch et le dossier %APPDATA%\\.wecraft\\updates aux exceptions de ton antivirus. Le détail est dans Réglages > Logs (Mises à jour).",
        noLink: true,
      }),
    );
  const failed = await startupCheck(updateEnv);
  if (failed) {
    const answer = await dialog.showMessageBox({
      type: "warning",
      title: "ReLaunch",
      message:
        `La version v${failed.data.to || "?"} installée par la dernière mise à jour ne semble pas avoir démarré correctement.\n\n` +
        `Revenir à la version précédente (v${failed.data.from || "?"}) ?`,
      buttons: ["Revenir à la version précédente", "Continuer avec cette version"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (answer.response === 0) {
      try {
        await restorePrevious(updateEnv, failed);
        app.exit(0);
        return;
      } catch (e) {
        dialog.showErrorBox("ReLaunch", `Retour à la version précédente impossible :\n${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } else {
    void cleanupLeftovers(updateEnv);
  }
  settings = new Settings(store, configFile(env));
  const st = settings;
  updater = new UpdateService({ env: updateEnv, ...(linux ? { asset: LINUX_FILES[linux.kind].asset } : {}), quit: () => app.quit(), beta: () => st.beta() });
  instances = new InstanceService(store, env);
  media = new MediaStore({ dataDir: wecraftDataDir(env), ops: nativeOps });
  // image de chaque instance chez son launcher d'origine (CurseForge, Modrinth, Prism) quand aucune icône n'est choisie
  const mediaRef = media;
  instances.artUrl = (art) => mediaRef.artUrl(art);
  const ua = `Rexidelamort/WeCraft-Launcher/${app.getVersion()} (ReLaunch)`;
  relink = new RelinkClient({ dataDir: wecraftDataDir(env), userAgent: ua });
  twitchLive = new TwitchLiveDetector({ userAgent: ua });
  account = new RelinkAccount({
    dataDir: wecraftDataDir(env),
    userAgent: ua,
    secrets: safeStorage,
    openExternal: async (url) => {
      if (!url.startsWith("https://discord.com/oauth2/authorize?")) throw new Error("Adresse de connexion refusée.");
      await shell.openExternal(url);
    },
  });
  const acc = account;
  microsoft = new MicrosoftAccount({
    dataDir: wecraftDataDir(env),
    secrets: safeStorage,
    clientId: () => acc.microsoftClientId(),
    openExternal: async (url) => {
      if (!url.startsWith("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?")) throw new Error("Adresse de connexion refusée.");
      await shell.openExternal(url);
    },
  });
  const rl = relink;
  skins = new SkinStore({
    dataDir: wecraftDataDir(env),
    seasonalDir: path.join(RENDERER_ROOT, "skins-saison"),
    allowLocal: async () => (await acc.state()).team,
    publicKey: RELINK_SIGNING_PUBLIC_KEY,
    assetUrl: (assetId, signature) => rl.assetUrl(assetId, signature),
    fetchBytes: (url, max) => fetchBytes(url, max, {}, { allowedHosts: WORKER_HOSTS, signal: AbortSignal.timeout(60000), headers: { "User-Agent": ua } }),
  });
  modpacks = new ModpackService({
    media,
    log: appLog,
    instancesDir: instancesDir(env),
    instances,
    userAgent: `Rexidelamort/WeCraft-Launcher/${app.getVersion()} (ReLaunch)`,
    trash: (f) => shell.trashItem(f), // mods retirés : corbeille de Windows uniquement
    relaunch: {
      workerHost: new URL(WORKER_URL).host,
      publicKey: RELINK_SIGNING_PUBLIC_KEY,
      fetchBytes: (url, max) => fetchBytes(url, max, {}, { allowedHosts: WORKER_HOSTS, signal: AbortSignal.timeout(120000), headers: { "User-Agent": ua } }),
      assetUrl: (id, signature) => rl.assetUrl(id, signature),
      verify: verifyDetached,
      lookupHosted: (hashes) => hostedByHash(hashes, WORKER_URL, WORKER_HOSTS, ua),
      lookupModrinth: (hashes) => modrinthByHash(hashes, ua),
      cachedPacks: async () => (relink ? ((await relink.cached()).data?.modpacks ?? []) : []),
    },
    confirmShared: async (name, mods) => {
      const opts = {
        type: "warning" as const,
        title: "Pack partagé",
        message: `« ${name} » contient ${mods.length} mod${mods.length > 1 ? "s" : ""} qui ne vien${mods.length > 1 ? "nent" : "t"} ni de Modrinth ni de WeCraft.`,
        detail: `Un mod est un programme exécuté par le jeu. N'installe ce pack que si tu fais confiance à la personne qui te l'a envoyé.\n\n${mods.slice(0, 15).join("\n")}${mods.length > 15 ? `\n… et ${mods.length - 15} autre(s)` : ""}`,
        buttons: ["Annuler", "Installer quand même"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      };
      const r = mainWindow ? await dialog.showMessageBox(mainWindow, opts) : await dialog.showMessageBox(opts);
      return r.response === 1;
    },
  });
  const launchLog = fileLogger(path.join(wecraftDataDir(env), "logs", "lancement.log"));
  // partie démarrée / fermée (lancement direct, ou repérée quand elle passe par le launcher officiel)
  // partie attendue ou en cours, notée sur le disque : reprise si ReLaunch est fermé puis rouvert pendant la partie
  const resumeFile = path.join(wecraftDataDir(env), "partie-en-cours.json");
  let resumedDir: string | null = null; // partie déjà comptée comme lancement avant le redémarrage
  let resumeQueue: Promise<unknown> = Promise.resolve();
  const saveResume = (t: LaunchTarget, sg: StatGame | undefined, info: PresenceGame | undefined, started: boolean) => {
    if (!WATCH_GAMES) return;
    const body = JSON.stringify({ at: Date.now(), t, sg, info, started });
    resumeQueue = resumeQueue.then(() => writeFile(resumeFile, body)).catch(() => undefined);
  };
  const clearResume = () => void (resumeQueue = resumeQueue.then(() => rm(resumeFile, { force: true })).catch(() => undefined));
  const gameStarted = (t: LaunchTarget) => {
    const info = gameCtx.get(gameKey(t.gameDir)) ?? { kind: "instance" as const, id: null, name: `Minecraft ${t.mc}`, mc: t.mc };
    gameCtx.delete(gameKey(t.gameDir));
    friendsPresence?.gameStarted(info, t.gameDir);
    const sg = statCtx.get(gameKey(t.gameDir)) ?? { key: gameKey(t.gameDir), name: info.kind === "instance" ? `Minecraft ${t.mc}` : info.name, mc: t.mc, group: info.id ? `${info.kind}:${info.id}` : null };
    statCtx.delete(gameKey(t.gameDir));
    const resumed = resumedDir === gameKey(t.gameDir);
    resumedDir = null;
    saveResume(t, sg, info, true);
    void playStats?.start(gameKey(t.gameDir), sg, resumed);
  };
  const gameExited = (t: LaunchTarget) => {
    clearResume();
    friendsPresence?.gameStopped(t.gameDir);
    void playStats?.stop(gameKey(t.gameDir)).then(() => shareStats());
  };
  // résumé des stats pour les amis : envoyé seulement si « Visible par mes amis » est coché (série partagée)
  let lastShared = "";
  const shareStats = async () => {
    try {
      if (!playStats || !account || !(await account.state()).loggedIn) return;
      const q = await account.quests();
      if (!q.ok || !q.streak?.share) return;
      const v = await playStats.view();
      const body = { totalSeconds: v.totalSeconds, daysPlayed: v.daysPlayed, launches: v.launches, sessions: v.sessions, longestSeconds: v.longestSeconds, instances: v.instances, top: v.top.slice(0, 3).map((x) => ({ name: x.name, seconds: x.seconds })) };
      const key = JSON.stringify(body);
      if (key === lastShared) return;
      await account.putStats({ ...body, updatedAt: null });
      lastShared = key;
    } catch {
      // module du Worker absent ou réseau coupé : réessayé plus tard
    }
  };
  const tasklist = path.win32.join(process.env["SystemRoot"] ?? process.env["windir"] ?? "C:\\Windows", "System32", "tasklist.exe");
  const officialWatch = new OfficialGameWatch<LaunchTarget>({
    javaPids: async () => {
      if (process.platform === "linux") return linuxJavaPids();
      const r = await nodeRunner.run(tasklist, ["/FI", "IMAGENAME eq java*", "/FO", "CSV", "/NH"]);
      if (r.code !== 0) throw new Error(`tasklist a renvoyé le code ${r.code}`);
      return decodeTasklist(r.stdout);
    },
    gameLog: async (dir) => {
      const f = await open(path.join(dir, "logs", "latest.log"), "r");
      try {
        const st = await f.stat();
        const buf = Buffer.alloc(Math.min(4096, st.size));
        await f.read(buf, 0, buf.length, st.size - buf.length);
        return { mtimeMs: st.mtimeMs, stopped: logSaysStopped(buf.toString("utf8")) };
      } finally {
        await f.close();
      }
    },
    onGiveUp: clearResume,
    onStart: gameStarted,
    onExit: gameExited,
    log: launchLog,
  });
  launcher = new LaunchService({
    mcDir: minecraftDir(env),
    profile: {
      store,
      idsFile: path.join(wecraftDataDir(env), "managed_profiles.json"),
      backupDir: path.join(wecraftDataDir(env), "backups", "launcher_profiles"),
    },
    xmcl: loadXmcl,
    log: launchLog,
    shaders: () => (settings ? settings.shaders() : Promise.resolve({ on: false, primary: null, secondary: null })),
    onOpened: (t) => void presence?.launching(t.profileName.replace(/^WECRAFT - /, ""), t.mc, t.loader),
    onGameStart: (t) => gameStarted(t),
    onGameExit: (t) => gameExited(t),
    // lancement par le launcher officiel : la partie est repérée par le journal du jeu
    onOfficialReady: (t) => {
      if (!WATCH_GAMES) return;
      resumedDir = null;
      saveResume(t, statCtx.get(gameKey(t.gameDir)), gameCtx.get(gameKey(t.gameDir)), false);
      officialWatch.watch(t);
    },
    close: (o) => closeOfficialLauncher(o, { platform: process.platform, env: process.env, runner: nodeRunner, log: launchLog }),
    open: () => openOfficialLauncher({ platform: process.platform, env: process.env, runner: nodeRunner, log: launchLog, shellOpen: shellOpenTarget }),
  });
  // Statut Discord (lot E9) : désactivé par défaut, comme la version Python
  const dc = await settings.discord(app.getVersion());
  presence = new DiscordPresence({ clientId: discordClientId(dc.config), enabled: dc.enabled, version: app.getVersion() });
  if (dc.enabled) void presence.idle();
  // Statut des amis : signal toutes les minutes tant que le launcher est ouvert, partage activé et compte ReLink connecté
  // Musique : commandes multimédias de Windows (pont démarré seulement quand l'interface demande l'état)
  music = new MusicBridge({ log: (l) => void appLog?.info("Musique", l), dataDir: path.join(wecraftDataDir(pathEnv()), "cache") });
  music.choose(await settings.musicSource());
  const musicPrefs = await settings.music();
  if (musicPrefs.enabled) {
    const refused = applyMusicShortcuts(musicPrefs.shortcuts);
    if (refused.length) void appLog?.warn("Musique", `Raccourci(s) déjà pris par une autre appli : ${refused.join(", ")}`);
  }
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    player.dispose();
    music?.stop();
  });
  friendsPresence = new FriendsPresence({
    music: async () => {
      if (!music || !settings) return null;
      const m = await settings.music();
      if (!m.enabled || !m.share) return null;
      const tr = music.lastTrack();
      return tr && tr.playing && tr.title ? { title: tr.title.slice(0, 100), artist: tr.artist.slice(0, 100), app: tr.app } : null;
    },
    send: (b) => (account ? account.presencePut(b) : Promise.resolve()),
    clear: () => (account ? account.presenceClear() : Promise.resolve()),
    active: async () => !!account && !!settings && (await settings.sharePresence()) && (await account.state()).loggedIn,
    gameActivity: async (dir) => (await stat(path.join(dir, "logs", "latest.log"))).mtimeMs,
  });
  friendsPresence.start();
  // statistiques de jeu (locales) et série de jours de jeu (ReLink) : une fois par minute pendant une partie
  playStats = new PlayStats({ dataDir: wecraftDataDir(env), secrets: safeStorage, log: (l) => void appLog?.error("Statistiques", l) });
  if (WATCH_GAMES) {
    try {
      const r = JSON.parse(await readFile(resumeFile, "utf8")) as { at?: number; t?: LaunchTarget; sg?: StatGame; info?: PresenceGame; started?: boolean };
      if (r.t && typeof r.t.gameDir === "string" && typeof r.t.mc === "string" && typeof r.at === "number" && Date.now() - r.at < 24 * 3600_000) {
        const k = gameKey(r.t.gameDir);
        if (r.sg && typeof r.sg.key === "string") statCtx.set(k, r.sg);
        if (r.info && typeof r.info.name === "string") gameCtx.set(k, r.info);
        if (r.started) resumedDir = k;
        officialWatch.watch(r.t, { resume: true });
      } else clearResume();
    } catch {
      // aucune partie à reprendre
    }
  }
  let statTicks = 0;
  let shareTicks = 14; // premier envoi une minute après le démarrage
  setInterval(() => {
    void (async () => {
      if (!playStats) return;
      const groups = playStats.groups();
      const playing = (await playStats.view()).playing;
      await playStats.tick();
      if (++shareTicks % 15 === 0) void shareStats(); // toutes les 15 minutes environ
      if (!playing || !account || !(await account.state()).loggedIn) return;
      await account.playTick().catch(() => undefined);
      // amis dans la même partie (même event ou modpack ReLink) : toutes les 2 minutes
      if (groups.length && ++statTicks % 2 === 0) {
        const r = await account.friends().catch(() => null);
        const mates = (r?.friends ?? []).filter((f) => f.game?.id && groups.includes(`${f.game.kind}:${f.game.id}`)).map((f) => ({ id: f.id, name: f.pseudo }));
        await playStats.coplay(mates, 120);
      }
    })().catch(() => undefined);
  }, 60_000).unref?.();
  let quitting = false;
  app.on("before-quit", (e) => {
    if (quitting || !friendsPresence) return;
    quitting = true;
    e.preventDefault(); // le temps de dire « hors ligne » aux amis (3 s au plus)
    void Promise.race([Promise.all([friendsPresence.stop(), playStats?.tick()]), new Promise<void>((r) => setTimeout(r, 3000))]).finally(() => app.quit());
  });
  lockDownSession();
  protocol.handle(APP_SCHEME, serveAsset);
  registerIpc();
  if (app.isPackaged) Menu.setApplicationMenu(null);
  createWindow();
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    title: "ReLaunch",
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0A0B10",
    show: false,
    autoHideMenuBar: true,
    // Barre de titre dessinée par l'interface (couleurs du thème) ; Windows garde l'ombre, le redimensionnement
    // et l'ancrage (Aero Snap). Les boutons réduire / agrandir / fermer passent par les canaux win:* ci-dessous.
    titleBarStyle: "hidden",
    icon: path.join(RENDERER_ROOT, "assets", "relaunch_logo.png"),
    webPreferences: secureWebPreferences(PRELOAD, !app.isPackaged),
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  // F11 : vrai plein écran de la fenêtre (pas un effet CSS) ; un second appui revient en fenêtré.
  // Échap n'est pas intercepté ici : il reste à l'interface (fermeture des panneaux, retour à l'accueil).
  mainWindow.webContents.on("before-input-event", (event: { preventDefault: () => void }, input: Parameters<typeof isFullScreenToggle>[0]) => {
    if (isFullScreenToggle(input) && mainWindow) {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });
  mainWindow.on("closed", () => {
    player.stop();
    mainWindow = null;
  });
  void mainWindow.loadURL(APP_ENTRY);
}

// ---------------------------------------------------------------- IPC
/** Seule la fenêtre principale, affichant l'interface de WeCraft, peut appeler le processus principal. */
function trustedSender(event: IpcMainInvokeEvent): boolean {
  const frameUrl = event.senderFrame?.url ?? "";
  return mainWindow !== null && event.sender === mainWindow.webContents && isAppUrl(frameUrl);
}

function registerIpc(): void {
  const handle = (channel: string, fn: (...args: unknown[]) => Promise<unknown>) =>
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      if (!trustedSender(event)) {
        void appLog?.warn("Sécurité", `Message refusé sur ${channel} : expéditeur inattendu`);
        throw new Error("Expéditeur refusé");
      }
      try {
        return await fn(...args);
      } catch (e) {
        void appLog?.error(channel, e instanceof Error ? e.message : String(e));
        throw e;
      }
    });
  handle(CHANNELS.shadersGet, async () => {
    const prefs = settings ? await settings.shaders() : { on: false, primary: null, secondary: null };
    const list = instances ? (await instances.list()).instances.map((i) => instances!.target(i.id)?.path).filter((p): p is string => !!p) : [];
    return { prefs, known: await knownShaderPacks(list) };
  });
  handle(CHANNELS.shadersSet, async (p) => (settings ? settings.setShaders(p) : false));
  handle(CHANNELS.logsRead, async () => readLogs(logSources(wecraftDataDir(pathEnv()))));
  handle(CHANNELS.logsOpenDir, async () => {
    const dir = path.join(wecraftDataDir(pathEnv()), "logs"); // dossier fixe, jamais fourni par l'interface
    await mkdir(dir, { recursive: true });
    return (await shell.openPath(dir)) === "";
  });
  // partage (série de jeu…) : image PNG générée par l'interface, copiée dans le presse-papiers
  handle(CHANNELS.shareCopy, async (png, text) => {
    if (typeof png !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png) || png.length > 4_000_000) return false;
    const img = nativeImage.createFromDataURL(png);
    if (img.isEmpty()) return false;
    void text; // l'image seule : écrire un texte en plus remplacerait l'image dans le presse-papiers
    // Electron 44 : presse-papiers aligné sur l'API du navigateur (write([ClipboardItem]), asynchrone).
    // Accès souple pour fonctionner aussi avec une version d'Electron antérieure (writeImage).
    const api = electronApi as unknown as { ClipboardItem?: new (items: Record<string, Blob | string>) => unknown };
    const cb = clipboard as unknown as { write: (items: unknown) => unknown; writeImage?: (i: typeof img) => void };
    try {
      if (api.ClipboardItem) await cb.write([new api.ClipboardItem({ "image/png": new Blob([new Uint8Array(img.toPNG())], { type: "image/png" }) })]);
      else if (cb.writeImage) cb.writeImage(img);
      else return false;
    } catch {
      return false;
    }
    return true;
  });
  handle(CHANNELS.logsCopy, async (text) => {
    if (typeof text !== "string" || text.length > 2_000_000) return false;
    clipboard.writeText(redact(text));
    return true;
  });
  registerProjectIpc(handle, {
    modpacks: () => modpacks,
    instances: () => ({ target: (id) => instances?.target(id) ?? null }),
    media: () => media,
    links: new LinkStore(),
    cacheFile: path.join(wecraftDataDir(pathEnv()), "cache", "content_meta.json"),
    trash: (f) => shell.trashItem(f),
    openExternal: (url) => shell.openExternal(url),
    launching: () => launcher?.busy() ?? false,
    pickMrpack: async () => {
      const opts = { title: "Importer un modpack (.mrpack ou .rlpack)", properties: ["openFile" as const], filters: [{ name: "Modpack Modrinth ou ReLaunch", extensions: ["mrpack", "rlpack"] }] };
      const r = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts);
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
    },
  });
  registerContentIpc(handle, {
    instances: () => instances,
    modpacks: () => modpacks,
    media: () => media,
    cacheFile: path.join(wecraftDataDir(pathEnv()), "cache", "content_meta.json"),
    trash: (f) => shell.trashItem(f),
    openDir: async (dir) => (await shell.openPath(dir)) === "",
    launching: () => launcher?.busy() ?? false,
  });
  registerLookIpc(handle, {
    instances: () => instances,
    media: () => media,
    instancesDir: () => instancesDir(pathEnv()),
    platform: process.platform,
    trash: (f) => shell.trashItem(f),
    pickImage: async (title) => {
      const opts = { title, properties: ["openFile" as const], filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg"] }] };
      const r = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts);
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
    },
  });
handle(CHANNELS.relinkState, async (force) =>
  relink
    ? relink.refresh("stable", force === true).then((st) => (twitchLive ? twitchLive.apply(st).catch(() => st) : st))
    : {
        ok: false,
        stale: true,
        fetchedAt: null,
        error: "Indisponible.",
        data: null,
      }
);

handle(CHANNELS.musicState, async () => {
  const off = { available: false, reason: "Musique désactivée dans les paramètres.", sessions: [], selected: null, chosen: null, track: null };
  if (!music || !settings) return { ...off, reason: "Indisponible." };
  return (await settings.music()).enabled ? music.state() : off;
});
handle(CHANNELS.musicControl, async (action, id) => {
  if (!music || !settings || !isMusicAction(action) || !(await settings.music()).enabled) return false;
  return music.control(action, typeof id === "string" ? id : null);
});
handle(CHANNELS.musicChoose, async (id) => {
  if (!music || !settings || (id !== null && (typeof id !== "string" || id.length > 300 || /[\r\n]/.test(id)))) return false;
  music.choose(id);
  return settings.setMusicSource(id);
});
handle(CHANNELS.musicSettings, async () => (settings ? settings.music() : cleanMusicSettings(null)));
handle(CHANNELS.musicSetSettings, async (patch) => {
  if (!settings || typeof patch !== "object" || patch === null) return { ok: false, message: "Réglage invalide." };
  const cur = await settings.music();
  const p = patch as Record<string, unknown>;
  const next = cleanMusicSettings({
    enabled: "enabled" in p ? p["enabled"] === true : cur.enabled,
    share: "share" in p ? p["share"] === true : cur.share,
    shortcuts: { ...cur.shortcuts, ...(typeof p["shortcuts"] === "object" && p["shortcuts"] !== null ? (p["shortcuts"] as object) : {}) },
  });
  // un raccourci invalide est remplacé par « aucun » : on le signale au lieu de l'enregistrer en silence
  const asked = (typeof p["shortcuts"] === "object" && p["shortcuts"] !== null ? p["shortcuts"] : {}) as Record<string, unknown>;
  for (const k of ["toggle", "next", "prev"] as const) if (typeof asked[k] === "string" && next.shortcuts[k] === null) return { ok: false, message: "Raccourci invalide : utilise Ctrl ou Alt avec une touche." };
  const used = [next.shortcuts.toggle, next.shortcuts.next, next.shortcuts.prev].filter(Boolean);
  if (new Set(used).size !== used.length) return { ok: false, message: "Ce raccourci est déjà utilisé pour une autre commande." };
  if (!(await settings.setMusic(next))) return { ok: false, message: "Réglage non enregistré." };
  const refused = next.enabled ? applyMusicShortcuts(next.shortcuts) : (globalShortcut.unregisterAll(), []);
  if (!next.enabled) music?.stop();
  void friendsPresence?.beat(); // partage coupé : retiré tout de suite chez les amis
  return { ok: true, settings: next, refused };
});
handle(CHANNELS.musicApps, async () =>
  MUSIC_APPS.map((a) => ({ id: a.id, name: a.name, installed: !!a.scheme && process.platform === "win32" && !!app.getApplicationNameForProtocol(`${a.scheme}://`) })),
);
handle(CHANNELS.musicOpenApp, async (id) => {
  const a = MUSIC_APPS.find((x) => x.id === id);
  if (!a) return false;
  const installed = !!a.scheme && process.platform === "win32" && !!app.getApplicationNameForProtocol(`${a.scheme}://`);
  try {
    await shell.openExternal(installed ? `${a.scheme}:` : a.web);
    return true;
  } catch {
    if (!installed) return false;
    await shell.openExternal(a.web).catch(() => undefined);
    return true;
  }
});

handle(CHANNELS.relinkDismiss, async (id) => (relink ? relink.dismiss(id) : false));
handle(CHANNELS.relinkNotifications, async () =>
  relink
    ? relink.notifications("stable")
    : { items: [], dismissed: [], error: "Indisponible." }
);

// WeLive : vidéos publiées depuis le site (titre, créateur, catégorie, durée) ; lien et miniature restent ici
handle(CHANNELS.weliveVideos, async (force) => {
  if (!relink) return { items: [], error: "Indisponible." };
  const r = await relink.videos(force === true);
  return { items: r.items.map((v, i) => ({ i, title: v.title, by: v.by, cat: v.cat, dur: v.dur, site: v.yt ? "YouTube" : /twitch/.test(v.url) ? "Twitch" : "YouTube", thumb: !!v.yt })), error: r.error };
});
handle(CHANNELS.weliveImage, async (i) => (relink && Number.isInteger(i) && (i as number) >= 0 && (i as number) < 60 ? relink.videoImage(i as number) : null));
handle(CHANNELS.weliveOpen, async (i) => {
  const url = relink && Number.isInteger(i) ? relink.videoLink(i as number) : null;
  if (!url) return false;
  await shell.openExternal(url);
  return true;
});

handle(CHANNELS.relinkCardImage, async (bannerId) => {
  if (!relink || typeof bannerId !== "string") {
    return null;
  }

  return relink.cardImage(bannerId);
});

handle(CHANNELS.relinkCardLink, async (cardId) => {
  const url = relink && typeof cardId === "string" ? relink.cardLink(cardId) : null;
  if (!url) return false;
  await shell.openExternal(url);
  return true;
});

handle(CHANNELS.relinkPartnerImage, async (partnerId) => {
  if (!relink || typeof partnerId !== "string") {
    return null;
  }

  // miniature du Worker d'abord ; sinon celle relevée par le launcher sur Twitch (direct détecté localement)
  const fromWorker = await relink.partnerImage(partnerId);
  if (fromWorker || !twitchLive) return fromWorker;
  const p = (await relink.cached()).data?.partners.find((x) => x.id === partnerId);
  if (!p?.channel) return null;
  const c = await twitchLive.check(p.channel);
  return c?.live ? c.thumb : null;
});

// Aperçu d'une chaîne Twitch (amis qui diffusent) : seulement si elle est en direct, sans aucun compte ni clé.
handle(CHANNELS.relinkChannelImage, async (channel) => {
  if (!twitchLive || !isTwitchLogin(channel)) return null;
  const c = await twitchLive.check(channel);
  return c?.live ? c.thumb : null;
});

// Logo (avatar Twitch) d'une chaîne : cartes des partenaires et amis hors ligne.
handle(CHANNELS.relinkChannelAvatar, async (channel) => (twitchLive && isTwitchLogin(channel) ? twitchLive.avatar(channel) : null));

// Lecteur intégré : vue native posée sur l'emplacement du lecteur (voir player.ts). null = arrêter ou masquer.
handle(CHANNELS.playerSet, async (req) => {
  const r = (typeof req === "object" && req !== null ? req : {}) as { channel?: unknown; rect?: unknown };
  if (!isTwitchLogin(r.channel)) {
    player.stop();
    return true;
  }
  const q = (typeof r.rect === "object" && r.rect !== null ? r.rect : null) as Record<string, unknown> | null;
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  const rect = q ? { x: n(q["x"]), y: n(q["y"]), width: n(q["width"]), height: n(q["height"]) } : null;
  const ok = rect && [rect.x, rect.y, rect.width, rect.height].every((v) => Number.isFinite(v)) && rect.width > 0 && rect.height > 0;
  await player.show(r.channel, ok ? rect : null);
  return true;
});

// Carte d'un partenaire hors ligne : son lien renseigné (HTTPS, relu ici dans les données du Worker), sinon sa chaîne Twitch.
handle(CHANNELS.relinkOpenPartner, async (id) => {
  if (!relink || typeof id !== "string") return false;
  const p = (await relink.cached()).data?.partners.find((x) => x.id === id);
  const url = p?.link ? safeExternalUrl(p.link) : p && isTwitchLogin(p.channel) ? `https://www.twitch.tv/${p.channel.toLowerCase()}` : null;
  if (!url) return false;
  await shell.openExternal(url);
  return true;
});

// « Regarder sur Twitch » : ouvre la chaîne dans le navigateur (adresse construite ici, pseudo validé).
handle(CHANNELS.relinkOpenChannel, async (channel) => {
  if (!isTwitchLogin(channel)) return false;
  await shell.openExternal(`https://www.twitch.tv/${channel.toLowerCase()}`);
  return true;
});
  
  const noAccount = { loggedIn: false, user: null, expiresAt: null, offline: true, loginPending: false, launcherSkins: [], codeSkins: [], minecraftSkin: null, team: false, persisted: false, error: "Indisponible." };
  /** Lie le compte Minecraft officiel connecté dans ReLaunch au compte ReLink (si les deux sont connectés). */
  const linkOfficial = async (): Promise<string | null> => {
    if (!account || !microsoft) return null;
    const st = await account.state();
    if (!st.loggedIn) return null;
    const ses = await microsoft.session();
    if (!ses) return null;
    const dashed = ses.uuid.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
    if (st.user?.minecraftVerified && st.user.minecraftUuid === dashed) return null;
    try {
      await account.linkMinecraft(ses.accessToken);
      return null;
    } catch (e) {
      return e instanceof AccountError ? e.message : "Liaison du compte Minecraft impossible.";
    }
  };
  const noMs = { connected: false, profile: null, loginPending: false, available: false, persisted: false, error: "Indisponible." };
  handle(CHANNELS.msState, async () => (microsoft ? microsoft.state() : noMs));
  handle(CHANNELS.msLogin, async () => {
    if (!microsoft) return noMs;
    const st = await microsoft.login();
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    if (st.connected) {
      const err = await linkOfficial();
      if (err) return { ...st, error: err };
    }
    return st;
  });
  handle(CHANNELS.msLogout, async () => (microsoft ? microsoft.logout() : noMs));
  handle(CHANNELS.msGetOfficial, async () => (settings ? settings.openOfficial() : false));
  handle(CHANNELS.msSetOfficial, async (on) => (settings && typeof on === "boolean" ? settings.setOpenOfficial(on) : false));
  // Compte hors-ligne : simple pseudo (porté de Cubic), sans Microsoft ni jeton ; le pseudo est revalidé ici.
  // Compte hors-ligne : le pseudo est géré par le Worker ReLink (format, pas de pseudo officiel, unicité, verrou de 90 jours).
  // Une copie locale (pseudo + date de choix) permet de jouer sans connexion ; le Worker reste la référence.
  type OfflineView = { ok: true; state: { name: string | null; uuid: string | null; active: boolean; lockedUntil: number | null; loggedIn: boolean } };
  const offlineState = async (): Promise<OfflineView["state"]> => {
    const cache = settings ? await settings.offlineAccount() : { name: null, active: false, changedAt: null };
    const loggedIn = !!account && (await account.state()).loggedIn;
    let { name, changedAt } = cache;
    let lockedUntil = name ? offlineLockedUntil(changedAt) : null; // affichage seulement ; le Worker applique la règle
    let active = cache.active;
    if (loggedIn && account) {
      try {
        const v = await account.offline("GET");
        active = v.name !== null && v.name === cache.name && cache.active;
        name = v.name;
        changedAt = v.changedAt;
        lockedUntil = v.lockedUntil;
        if (settings && (v.name !== cache.name || v.changedAt !== cache.changedAt)) await settings.setOfflineAccount(v.name, active, v.changedAt);
      } catch {
        /* Worker injoignable : on garde la copie locale */
      }
    }
    return { name, uuid: name ? offlineUuid(name) : null, active: active && name !== null, lockedUntil, loggedIn };
  };
  const offlineFail = (e: unknown): { ok: false; reason: string; [k: string]: unknown } => {
    if (!(e instanceof AccountError)) return { ok: false, reason: "write-failed" };
    const code = e.data["code"];
    const until = typeof e.data["lockedUntil"] === "string" ? Date.parse(e.data["lockedUntil"]) : NaN;
    if (code === "cooldown" && Number.isFinite(until)) return { ok: false, reason: "cooldown", until };
    if (code === "taken_official") return { ok: false, reason: "taken", officialName: typeof e.data["officialName"] === "string" && e.data["officialName"] ? e.data["officialName"] : "?" };
    if (code === "taken_relink") return { ok: false, reason: "taken-relink" };
    if (code === "invalid") return { ok: false, reason: "invalid" };
    return { ok: false, reason: "unverified", message: e.message };
  };
  const offlineLoggedIn = async () => !!account && (await account.state()).loggedIn;
  handle(CHANNELS.offlineState, offlineState);
  handle(CHANNELS.offlineSet, async (name) => {
    const n = typeof name === "string" ? name.trim() : "";
    if (!isOfflineName(n)) return { ok: false, reason: "invalid" };
    if (!account || !settings || !(await offlineLoggedIn())) return { ok: false, reason: "login" };
    try {
      const v = await account.offline("PUT", n);
      if (!v.name || !(await settings.setOfflineAccount(v.name, true, v.changedAt))) return { ok: false, reason: "write-failed" };
    } catch (e) {
      return offlineFail(e);
    }
    return { ok: true, state: await offlineState() };
  });
  handle(CHANNELS.offlineSetActive, async (on) => {
    if (!settings || typeof on !== "boolean" || !(await settings.setOfflineActive(on))) return { ok: false, reason: "write-failed" };
    return { ok: true, state: await offlineState() };
  });
  handle(CHANNELS.offlineRemove, async () => {
    if (!account || !settings || !(await offlineLoggedIn())) return { ok: false, reason: "login" };
    try {
      await account.offline("DELETE");
      if (!(await settings.setOfflineAccount(null))) return { ok: false, reason: "write-failed" };
    } catch (e) {
      return offlineFail(e);
    }
    return { ok: true, state: await offlineState() };
  });
  // ── Amis ReLink : liste, demandes, statut et « rejoindre » ──────────────────────────────────────────────
  /** Instances locales par event / modpack ReLink : « event:<id>» ou « pack:<id> » → identifiant d'instance. */
  const localGameKeys = async (): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    if (!instances) return out;
    const host = new URL(WORKER_URL).host;
    for (const v of (await instances.list()).instances) {
      if (v.event?.id) out.set(`event:${v.event.id}`, v.id);
      const target = instances.target(v.id);
      const rp = target ? await readInstalledPack(target.folder, host).catch(() => null) : null;
      if (rp?.plan.id && !out.has(`pack:${rp.plan.id}`)) out.set(`pack:${rp.plan.id}`, v.id);
      if (rp?.plan.event && !out.has(`event:${rp.plan.event}`)) out.set(`event:${rp.plan.event}`, v.id);
    }
    return out;
  };
  const friendsOut = async (): Promise<import("../shared/api").FriendsState> => {
    const share = settings ? await settings.sharePresence() : true;
    const base = { loggedIn: false, error: null as string | null, friends: [], incoming: [], outgoing: [], share };
    if (!account || !(await account.state()).loggedIn) return base;
    try {
      const r = await account.friends();
      const keys = r.friends.some((f) => f.game && f.game.id) ? await localGameKeys() : new Map<string, string>();
      return {
        ...base,
        loggedIn: true,
        incoming: r.incoming,
        outgoing: r.outgoing,
        friends: await Promise.all(
          r.friends.map(async (f) => {
            // un ami qui a renseigné sa chaîne Twitch : en direct si Twitch le confirme (même méthode que les partenaires)
            const c = f.channel && twitchLive ? await twitchLive.check(f.channel).catch(() => null) : null;
            return { ...f, joinable: !!f.game?.id && keys.has(`${f.game.kind}:${f.game.id}`), live: c?.live === true };
          }),
        ),
      };
    } catch (e) {
      return { ...base, loggedIn: (await account.state()).loggedIn, error: e instanceof Error ? e.message : String(e) };
    }
  };
  const friendAction = async (fn: () => Promise<string | undefined>): Promise<import("../shared/api").FriendsActionResult> => {
    try {
      const message = await fn();
      return { ok: true, state: await friendsOut(), ...(message ? { message } : {}) };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  };
  handle(CHANNELS.friendsState, friendsOut);
  handle(CHANNELS.friendsRequest, async (pseudo) => {
    const p = typeof pseudo === "string" ? pseudo.trim() : "";
    if (!account || !p) return { ok: false, message: "Indique le pseudo ReLink de ton ami." };
    const a = account;
    return friendAction(async () => {
      const r = await a.friendRequest(p);
      return r.accepted ? `${r.pseudo} est maintenant ton ami.` : `Demande envoyée à ${r.pseudo}.`;
    });
  });
  handle(CHANNELS.friendsAccept, async (id) => {
    if (!account || typeof id !== "string" || !/^\d{5,25}$/.test(id)) return { ok: false, message: "Demande invalide." };
    const a = account;
    return friendAction(async () => (await a.friendAccept(id), "Ami ajouté."));
  });
  handle(CHANNELS.friendsRemove, async (id) => {
    if (!account || typeof id !== "string" || !/^\d{5,25}$/.test(id)) return { ok: false, message: "Demande invalide." };
    const a = account;
    return friendAction(async () => (await a.friendRemove(id), undefined));
  });
  handle(CHANNELS.friendsShare, async (on) => {
    if (!settings || typeof on !== "boolean") return false;
    const ok = await settings.setSharePresence(on);
    void friendsPresence?.beat(); // coupé : « hors ligne » tout de suite chez les amis
    return ok;
  });
  handle(CHANNELS.friendsPing, async () => {
    friendsPresence?.touch();
    return undefined;
  });
  handle(CHANNELS.friendsJoin, async (id) => {
    const bad = (message: string) => ({ ok: false, message });
    if (!account || !(await account.state()).loggedIn) return bad("Connecte-toi à ReLink pour rejoindre un ami.");
    if (typeof id !== "string" || !/^\d{5,25}$/.test(id)) return bad("Ami invalide.");
    let friend;
    try {
      friend = (await account.friends()).friends.find((f) => f.id === id);
    } catch (e) {
      return bad(e instanceof Error ? e.message : String(e));
    }
    if (!friend || !friend.game) return bad("Cet ami ne joue pas en ce moment.");
    const g = friend.game;
    if (!g.id || g.kind === "instance") return bad("Il joue sur une instance personnelle : tu ne peux pas la rejoindre.");
    const instanceId = (await localGameKeys()).get(`${g.kind}:${g.id}`);
    if (!instanceId) return bad(g.kind === "event" ? "Tu n'as pas cet event : installe-le depuis l'onglet ReLink." : "Tu n'as pas ce modpack : installe-le d'abord.");
    // serveur de l'event ou du modpack, d'après le catalogue ReLink (jamais une adresse donnée par l'ami)
    const data = relink ? (await relink.cached()).data : null;
    const servers = data?.servers ?? [];
    const evSrv = g.kind === "event" ? data?.events.find((e) => e.id === g.id)?.server : undefined;
    const host = (g.kind === "event" ? (servers.find((s) => s.id === evSrv) ?? servers.find((s) => s.event === g.id)) : servers.find((s) => s.pack === g.id))?.host ?? "";
    const a = parseServerAddress(host);
    const address = a ? (a.port === 25565 ? a.host : `${a.host}:${a.port}`) : null;
    pendingJoin = { instanceId, address, until: Date.now() + 120_000 };
    return { ok: true, instanceId, address, friend: friend.pseudo };
  });
  /**
   * « Jouer » (event) et « Rejoindre » (serveur) : un seul clic. Le modpack annoncé par le Worker est d'abord installé
   * ou mis à jour (l'interface suit l'installation puis refait l'appel) ; ensuite l'instance est donnée à lancer,
   * avec connexion automatique au serveur. Identifiants et adresses viennent du catalogue, jamais de l'interface.
   */
  const preparePlay = async (what: { server?: string; event?: string }): Promise<RelinkJoinResult> => {
    const bad = (message: string) => ({ ok: false as const, message });
    const data = relink ? (await relink.cached()).data : null;
    if (!data || !modpacks) return bad("Catalogue ReLaunch indisponible : vérifie ta connexion.");
    const t = playTarget(data, what);
    if (!t) return bad(what.event ? "Cet event n'est plus dans le catalogue ReLaunch." : "Ce serveur n'est plus dans le catalogue ReLaunch.");
    const closed = t.server?.state === "maintenance" ? `« ${t.name} » est en maintenance.` : t.server?.state === "offline" ? `Le serveur de « ${t.name} » n'est pas encore ouvert.` : null;
    if (closed && what.server) return bad(closed);
    const pack = t.pack;
    if (!pack?.latest) return bad(`Le modpack de « ${t.name} » n'est pas encore publié.`);
    const have = (await modpacks.officialInstalled()).find((o) => o.packId === pack.id);
    if (have?.version !== pack.latest.version) {
      const r = launcher?.busy() ? ({ ok: false, reason: "busy" } as const) : modpacks.installOfficial(pack);
      return r.ok ? { ok: true, install: true, job: r.job } : bad("Une installation ou un lancement est déjà en cours.");
    }
    const instanceId = (await localGameKeys()).get(`pack:${pack.id}`);
    if (!instanceId) return bad("Instance de l'event introuvable : relance ReLaunch puis réessaie.");
    if (closed) return bad(`${closed} Le modpack est prêt.`);
    pendingJoin = { instanceId, address: t.address, until: Date.now() + 120_000 };
    return { ok: true, install: false, instanceId, address: t.address, server: t.name };
  };
  const catalogId = (v: unknown): v is string => typeof v === "string" && /^[\w.:-]{1,100}$/.test(v);
  handle(CHANNELS.relinkJoinServer, async (id) => (catalogId(id) ? preparePlay({ server: id }) : { ok: false as const, message: "Serveur invalide." }));
  handle(CHANNELS.relinkPlayEvent, async (id) => (catalogId(id) ? preparePlay({ event: id }) : { ok: false as const, message: "Event invalide." }));
  handle(CHANNELS.accountState, async () => (account ? account.state() : noAccount));
  handle(CHANNELS.accountLogin, async () => {
    if (!account) return noAccount;
    let st = await account.login();
    if (st.loggedIn && (await linkOfficial()) === null) st = await account.state();
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus(); // retour dans ReLaunch après l'accord sur Discord
    }
    return st;
  });
  handle(CHANNELS.accountLogout, async () => (account ? account.logout() : noAccount));
  handle(CHANNELS.accountRefresh, async () => (account ? account.refresh() : noAccount));
  /** Envoie un skin à ReLink et, compte Microsoft connecté, au profil Minecraft officiel (visible partout). */
  const sendPlayerSkin = async (png: Buffer, variant: "classic" | "slim"): Promise<{ state: AccountState; message?: string }> => {
    if (!account) throw new AccountError("Indisponible.");
    const state = await account.uploadMinecraftSkin(png, variant);
    if (!microsoft || !(await microsoft.state()).connected) return { state };
    const err = await microsoft.uploadSkin(png, variant);
    return { state, message: err ? `Skin envoyé à ReLink, mais pas à Mojang : ${err}` : "Skin envoyé à ReLink et appliqué à ton compte Minecraft officiel." };
  };
  // skins Minecraft gardés sur ce PC (page « Mes skins »)
  let lastSend: { state: AccountState; message?: string } | null = null;
  const playerSkins = new PlayerSkins({
    dataDir: wecraftDataDir(pathEnv()),
    isSlim: (png) => {
      const im = nativeImage.createFromBuffer(png);
      const { width, height } = im.getSize();
      if (width !== 64 || height !== 64) return false;
      const px = im.toBitmap(); // 4 octets par pixel, alpha en dernier : la 4e colonne du bras droit est vide si bras fins
      for (let y = 20; y < 32; y++) for (let x = 54; x < 56; x++) if (px[(y * 64 + x) * 4 + 3] !== 0) return false;
      return true;
    },
    current: async () => (account ? (await account.state()).minecraftSkin : null),
    currentImage: async () => (account ? account.minecraftSkinImage() : null),
    send: async (png, model) => {
      lastSend = await sendPlayerSkin(png, model);
      return lastSend.state.minecraftSkin?.sha256 ?? null;
    },
  });
  const skinFail = (e: unknown) => ({ ok: false as const, message: e instanceof AccountError || e instanceof PlayerSkinError ? e.message : "Action impossible pour le moment." });
  handle(CHANNELS.accountPskins, async () => playerSkins.list().then((skins) => ({ ok: true, skins }), (e: unknown) => ({ ...skinFail(e), skins: [] })));
  handle(CHANNELS.accountPskinAdd, async () => {
    const opts = { title: "Skins Minecraft (PNG 64 × 64)", properties: ["openFile" as const, "multiSelections" as const], filters: [{ name: "Image PNG", extensions: ["png"] }] };
    const r = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths.length) return { added: 0, errors: [], canceled: true };
    return playerSkins.add(r.filePaths).catch((e: unknown) => ({ added: 0, errors: [skinFail(e).message] }));
  });
  handle(CHANNELS.accountPskinEquip, async (id) => {
    if (typeof id !== "string") return { ok: false, message: "Skin inconnu." };
    try {
      await playerSkins.equip(id);
      return { ok: true, ...lastSend! };
    } catch (e) {
      return skinFail(e);
    }
  });
  handle(CHANNELS.accountPskinModel, async (id, model, equipped) => {
    if (typeof id !== "string" || (model !== "slim" && model !== "classic")) return { ok: false, message: "Skin inconnu." };
    try {
      if (equipped !== true) return await playerSkins.setModel(id, model).then(() => ({ ok: true }));
      await playerSkins.equip(id, model);
      return { ok: true, ...lastSend! };
    } catch (e) {
      return skinFail(e);
    }
  });
  handle(CHANNELS.accountPskinRemove, async (id) => {
    if (typeof id !== "string") return { ok: false, message: "Skin inconnu." };
    return playerSkins.remove(id).then(() => ({ ok: true }), skinFail);
  });
  handle(CHANNELS.accountSkinUpload, async (model) => {
    if (!account) return { ok: false, message: "Indisponible." };
    const opts = { title: "Skin Minecraft (PNG 64 × 64)", properties: ["openFile" as const], filters: [{ name: "Image PNG", extensions: ["png"] }] };
    const r = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return { ok: false, message: "", canceled: true };
    try {
      const st = await stat(r.filePaths[0]);
      if (!st.isFile() || st.size > 64 * 1024) return { ok: false, message: "Image trop lourde (64 Ko maximum)." };
      const png = await readFile(r.filePaths[0]);
      const variant = model === "slim" ? "slim" : "classic";
      return { ok: true, ...(await sendPlayerSkin(png, variant)) };
    } catch (e) {
      return { ok: false, message: e instanceof AccountError ? e.message : "Image illisible." };
    }
  });
  handle(CHANNELS.accountSkinRemove, async () => {
    if (!account) return { ok: false, message: "Indisponible." };
    try {
      return { ok: true, state: await account.removeMinecraftSkin() };
    } catch (e) {
      return { ok: false, message: e instanceof AccountError ? e.message : "Suppression impossible." };
    }
  });
  handle(CHANNELS.accountSkinImage, async () => (account ? account.minecraftSkinImage() : null));
  // tête du joueur : skin envoyé à ReLink, sinon skin public du compte Minecraft lié (Microsoft connecté ou compte vérifié)
  handle(CHANNELS.accountHead, async () => {
    const own = account ? await account.minecraftSkinImage().catch(() => null) : null;
    if (own) return own;
    const ms = microsoft ? await microsoft.state().catch(() => null) : null;
    const st = account ? await account.state().catch(() => null) : null;
    const uuid = ms?.connected && ms.profile ? ms.profile.id : st?.user?.minecraftVerified ? st.user.minecraftUuid : null;
    return uuid ? heads.forUuid(uuid) : null;
  });
  handle(CHANNELS.accountGrades, async () => (account ? account.grades() : { ok: false, error: "Compte ReLink indisponible.", grades: [], equipped: null }));
  handle(CHANNELS.accountGifts, async () => (account ? account.gifts() : []));
  handle(CHANNELS.accountGiftSound, async (name) => (typeof name === "string" && GIFT_SOUNDS.has(name) ? readFile(path.join(RENDERER_ROOT, "assets", "cadeau", "sons", `${name}.ogg`)).catch(() => null) : null));
  handle(CHANNELS.accountGiftOpen, async (id) => {
    if (!account || typeof id !== "string") return false;
    return account.openGift(id).then(() => true, () => false);
  });
  handle(CHANNELS.accountEquipGrade, async (id) => {
    if (!account || (id !== null && typeof id !== "string")) return { ok: false, message: "Indisponible." };
    try {
      await account.equipGrade(id);
      return { ok: true };
    } catch (e) {
      return { ok: false, message: e instanceof AccountError ? e.message : "Action impossible pour le moment." };
    }
  });
  handle(CHANNELS.accountStreakShare, async (share) => {
    if (!account || typeof share !== "boolean") return { ok: false, message: "Indisponible." };
    try {
      await account.streakShare(share);
      return { ok: true };
    } catch (e) {
      return { ok: false, message: e instanceof AccountError ? e.message : "Réglage non enregistré." };
    }
  });
  handle(CHANNELS.accountPlayerSkin, async (name) => heads.forName(name));
  handle(CHANNELS.statsGet, async () =>
    playStats ? playStats.view() : { totalSeconds: 0, launches: 0, sessions: 0, longestSeconds: 0, daysPlayed: 0, instances: 0, top: [], friends: [], last14: [], since: null, playing: false, problem: false },
  );
  handle(CHANNELS.skinModGet, async () => (settings ? settings.skinMod() : true));
  handle(CHANNELS.skinModSet, async (on) => (settings && typeof on === "boolean" ? settings.setSkinMod(on) : false));
  handle(CHANNELS.accountBuySkin, async (relinkId) => {
    if (!account || typeof relinkId !== "string") return { ok: false, message: "Indisponible." };
    try {
      const r = await account.buySkin(relinkId);
      return { ok: true, state: r.state, message: r.message };
    } catch (e) {
      return { ok: false, message: e instanceof AccountError ? e.message : "Achat impossible pour le moment." };
    }
  });
  handle(CHANNELS.accountShop, async () => (account ? account.shop() : { ok: false, error: "Compte ReLink indisponible.", items: [], purchases: null }));
  handle(CHANNELS.accountBuyItem, async (id, quantity, total) => {
    if (!account || typeof id !== "number" || typeof quantity !== "number" || typeof total !== "number") return { ok: false, message: "Indisponible." };
    try {
      const r = await account.buyItem(id, quantity, total);
      return { ok: true, state: r.state, message: r.message };
    } catch (e) {
      return { ok: false, message: e instanceof AccountError ? e.message : "Achat impossible pour le moment." };
    }
  });
  handle(CHANNELS.accountQuests, async () => (account ? account.quests() : { ok: false, error: "Compte ReLink indisponible.", quests: [], streak: null }));
  handle(CHANNELS.accountRedeem, async (code) => {
    if (!account || typeof code !== "string" || code.length > 40) return { ok: false, message: "Code invalide." };
    try {
      const r = await account.redeemCode(code);
      return { ok: true, state: r.state, skinId: r.skinId, skinName: r.skinName, message: `« ${r.skinName} » débloqué.` };
    } catch (e) {
      return { ok: false, message: e instanceof AccountError ? e.message : "Code refusé pour le moment." };
    }
  });
  handle(CHANNELS.mpOfficialInstalled, async () => (modpacks ? modpacks.officialInstalled() : []));
  handle(CHANNELS.mpInstallOfficial, async (relinkId) => {
    if (!modpacks || !relink) return { ok: false, reason: "invalid" };
    if (launcher?.busy()) return { ok: false, reason: "busy" };
    const item = (await relink.cached()).data?.modpacks.find((m) => m.id === relinkId); // seulement un modpack annoncé par le Worker
    if (!item) return { ok: false, reason: "invalid" };
    return modpacks.installOfficial(item);
  });
  handle(CHANNELS.mpExportShared, async (instanceId) => {
    if (!modpacks || !instances) return { ok: false, message: "Indisponible." };
    const inst = instances.target(instanceId);
    if (!inst) return { ok: false, message: "Instance introuvable." };
    const opts = { title: "Exporter le pack (.rlpack)", defaultPath: `${(inst.display || "pack").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60)}.rlpack`, filters: [{ name: "Pack ReLaunch", extensions: ["rlpack"] }] };
    const r = mainWindow ? await dialog.showSaveDialog(mainWindow, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return { ok: false, message: "", canceled: true };
    const dest = /\.rlpack$/i.test(r.filePath) ? r.filePath : `${r.filePath}.rlpack`;
    return modpacks.exportShared(instanceId, dest);
  });
  // Skins installés avant que l'archive signée soit gardée : retéléchargés une fois (un essai toutes les 10 min au plus),
  // avec les mêmes contrôles qu'une installation normale. La liste attend, pour ne pas faire perdre son skin au joueur.
  const retried = new Map<string, number>();
  let renewing: Promise<void> | null = null;
  const renewLegacySkins = async () => {
    const todo = ((await skins?.legacy()) ?? []).filter((id) => Date.now() - (retried.get(id) ?? 0) >= 600_000);
    if (todo.length) await relink?.refresh().catch(() => undefined); // le fichier publié a pu changer
    for (const id of todo) {
      retried.set(id, Date.now());
      const r = await installSkin(id);
      if (!r.ok) void appLog?.warn("Skins", `Skin « ${id} » à retélécharger : ${r.message}`);
    }
  };
  handle(CHANNELS.skinsList, async () => {
    if (!skins) return [];
    renewing ??= renewLegacySkins().catch(() => undefined).finally(() => (renewing = null));
    await renewing;
    return skins.list();
  });
  handle(CHANNELS.skinsImport, async () => {
    if (!skins) return { ok: false, message: "Indisponible." };
    if (!(await account?.state())?.team) return { ok: false, message: "L'aperçu d'un fichier skin est réservé à l'équipe ReLaunch." };
    const opts = { title: "Aperçu d'un skin ReLaunch (.rlskin)", properties: ["openFile" as const], filters: [{ name: "Skin ReLaunch", extensions: ["rlskin", "zip"] }] };
    const r = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return { ok: false, message: "", canceled: true };
    try {
      return { ok: true, skin: await skins.importLocal(r.filePaths[0]) };
    } catch (e) {
      return { ok: false, message: e instanceof SkinError ? e.message : "Fichier skin illisible." };
    }
  });
  async function installSkin(relinkId: unknown): Promise<SkinResult> {
    if (!skins || !relink) return { ok: false, message: "Indisponible." };
    const st = await relink.cached();
    // seulement un skin annoncé par le Worker : catalogue public, ou skin à code possédé par ce compte
    const item = st.data?.skins.find((x) => x.id === relinkId) ?? (await account?.state())?.codeSkins.find((x) => x.id === relinkId);
    if (!item) return { ok: false, message: "Skin introuvable dans le catalogue ReLink." };
    const u = item.unlock;
    if ((u.event || u.shop > 0 || u.achievement || u.premium || u.code) && !(await account?.owns(item.id))) {
      return { ok: false, message: (await account?.state())?.loggedIn ? "Tu ne possèdes pas encore ce skin : débloque-le (event, boutique, code…) puis réessaie." : "Connecte-toi à ReLink pour obtenir ce skin." };
    }
    try {
      return { ok: true, skin: await skins.installRemote(item) };
    } catch (e) {
      return { ok: false, message: e instanceof SkinError ? e.message : explainWorkerError(e) };
    }
  }
  handle(CHANNELS.skinsInstall, installSkin);
  handle(CHANNELS.skinsRemove, async (key) => (skins ? skins.remove(key) : false));
  handle(CHANNELS.skinsSound, async (key, kind, track) => (skins ? skins.sound(key, kind, track) : null));
  // Boutons de la barre de titre (fenêtre principale seulement, aucune donnée reçue)
  handle(CHANNELS.winMinimize, async () => void mainWindow?.minimize());
  handle(CHANNELS.winMaximize, async () => {
    if (!mainWindow) return false;
    if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
    else if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  handle(CHANNELS.winClose, async () => void mainWindow?.close());
  handle(CHANNELS.winState, async () => ({ maximized: !!mainWindow?.isMaximized(), fullscreen: !!mainWindow?.isFullScreen() }));
  ipcMain.handle(CHANNELS.getInfo, async (event): Promise<AppInfo> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    const env = pathEnv();
    const dataDir = wecraftDataDir(env);
    let dataDirExists = false;
    try {
      dataDirExists = (await stat(dataDir)).isDirectory();
    } catch {
      dataDirExists = false;
    }
    return {
      version: app.getVersion(),
      electron: process.versions.electron ?? "",
      chrome: process.versions.chrome ?? "",
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      dataDir,
      dataDirExists,
      savedTheme: settings ? await settings.theme() : null,
      ram: settings ? await settings.ram() : 4,
      startupMs: startupMs ??= Math.round(process.uptime() * 1000),
      portable: Boolean(process.env["PORTABLE_EXECUTABLE_FILE"]),
      invalidFiles: store.takeInvalidFiles().map(
        (r): InvalidFileNotice => ({ name: path.basename(r.file), copyName: r.copy ? path.basename(r.copy) : null }),
      ),
      migrated: migrated.splice(0),
    };
  });

  ipcMain.handle(CHANNELS.rendered, async (event): Promise<void> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    // fenêtre réellement affichée et premier rendu fait : la mise à jour est validée (une seule fois)
    if (healthyDone || !updateEnv || !mainWindow?.isVisible()) return;
    healthyDone = true;
    await markHealthy(updateEnv, updater?.handedOff ?? false);
  });

  ipcMain.handle(CHANNELS.updateCheck, async (event, manual: unknown): Promise<UpdateCheck> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!updater) return { state: "error", message: "Mises à jour indisponibles." };
    return updater.check(manual === true);
  });

  ipcMain.handle(CHANNELS.updateInstall, async (event): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (relink?.policy().updatesKilled) return false; // mises à jour suspendues depuis le panneau ReLink (kill switch)
    return updater?.install() ?? false;
  });

  ipcMain.handle(CHANNELS.updateStatus, async (event): Promise<UpdateStatus> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return updater?.status() ?? { phase: "idle", done: 0, total: 0, message: "" };
  });

  ipcMain.handle(CHANNELS.updateGetBeta, async (event): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return settings ? settings.beta() : false;
  });

  ipcMain.handle(CHANNELS.updateSetBeta, async (event, on: unknown): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (typeof on !== "boolean" || !settings) return false;
    return settings.setBeta(on);
  });

  ipcMain.handle(CHANNELS.updatePage, async (event): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    const url = updater?.page();
    if (!url) return false; // adresse GitHub vérifiée dans le service
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle(CHANNELS.setRam, async (event, ram: unknown): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!settings || typeof ram !== "number" || !Number.isInteger(ram) || ram < 1 || ram > 16) return false;
    return settings.setRam(ram);
  });

  ipcMain.handle(CHANNELS.openDataDir, async (event): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    // dossier fixe, jamais un chemin fourni par l'interface
    return (await shell.openPath(wecraftDataDir(pathEnv()))) === "";
  });

  ipcMain.handle(CHANNELS.setTheme, async (event, theme: unknown): Promise<SettingResult> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!settings) return { ok: false, reason: "write-failed" };
    return settings.setTheme(theme); // valeur vérifiée dans setTheme (liste fermée de thèmes)
  });

  ipcMain.handle(CHANNELS.listInstances, async (event, rescan: unknown): Promise<InstanceList> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!instances) return { instances: [], hidden: 0 };
    return instances.list(rescan === true); // lecture seule des dossiers d'instances
  });

  ipcMain.handle(CHANNELS.setFavorite, async (event, id: unknown, fav: unknown): Promise<SettingResult> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!instances) return { ok: false, reason: "write-failed" };
    return instances.setFavorite(id, fav); // identifiant opaque + booléen vérifiés dans le service
  });

  ipcMain.handle(CHANNELS.removeInstance, async (event, id: unknown, confirmed: unknown): Promise<DeleteResult> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!instances || confirmed !== true) return { ok: false, reason: "invalid" };
    if (launcher?.busy() || modpacks?.busy()) return { ok: false, reason: "busy" };
    // corbeille de Windows uniquement : jamais d'effacement définitif
    // processus séparé sous Windows : un échec de la corbeille ne peut plus fermer ReLaunch
    return instances.remove(id, async (folder) => {
      try {
        await trashFolder(folder, (f) => shell.trashItem(f));
      } catch (e) {
        void appLog?.error("Instances", `Corbeille : ${e instanceof Error ? e.message : String(e)}`);
        throw e;
      }
    });
  });

  // ---------------------------------------------------------------- créer une instance « Sur mesure »
  ipcMain.handle(CHANNELS.loaderVersions, async (event, loader: unknown, mc: unknown): Promise<LoaderVersionList> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (typeof loader !== "string" || typeof mc !== "string" || !isSafeVersionId(mc)) return { ok: false, message: "Version invalide." };
    return loaderVersionList(loader, mc);
  });

  // ---------------------------------------------------------------- modpacks (lot E7)
  ipcMain.handle(CHANNELS.discordState, async (event): Promise<{ enabled: boolean; askNow: boolean }> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!settings) return { enabled: false, askNow: false };
    const s = await settings.discord(app.getVersion());
    return { enabled: s.enabled, askNow: s.askNow && !!presence?.usable };
  });
  ipcMain.handle(CHANNELS.discordSet, async (event, on: unknown, answer: unknown): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!settings || typeof on !== "boolean") return false;
    const ok = await settings.setDiscord(on, answer === true ? app.getVersion() : undefined);
    if (ok) {
      await presence?.setEnabled(on);
      if (on) void presence?.idle();
    }
    return ok;
  });

  ipcMain.handle(CHANNELS.mpVersions, async (event): Promise<string[] | null> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    try {
      return (await modpacks?.mcVersions()) ?? null;
    } catch {
      return null;
    }
  });
  ipcMain.handle(CHANNELS.mpSearch, async (event, q: unknown): Promise<ModpackSearch> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return modpacks ? modpacks.search(q) : { ok: false, message: "Indisponible." };
  });
  ipcMain.handle(CHANNELS.mpCreate, async (event, p: unknown): Promise<ModpackStartResult> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return modpacks ? modpacks.create(p) : { ok: false, reason: "invalid" };
  });
  ipcMain.handle(CHANNELS.mpAddMods, async (event, id: unknown, roots: unknown): Promise<ModpackStartResult> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (launcher?.busy()) return { ok: false, reason: "busy" };
    return modpacks ? modpacks.addMods(id, roots) : { ok: false, reason: "invalid" };
  });
  ipcMain.handle(CHANNELS.mpEditInfo, async (event, id: unknown): Promise<ModpackEditInfo | null> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return modpacks ? modpacks.editInfo(id) : null;
  });
  ipcMain.handle(CHANNELS.mpRows, async (event, id: unknown, selected: unknown): Promise<PackRowView[]> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return modpacks ? modpacks.rows(id, selected) : [];
  });
  ipcMain.handle(CHANNELS.mpEdit, async (event, id: unknown, selected: unknown): Promise<ModpackStartResult> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (launcher?.busy()) return { ok: false, reason: "busy" };
    return modpacks ? modpacks.edit(id, selected) : { ok: false, reason: "invalid" };
  });
  ipcMain.handle(CHANNELS.mpStatus, async (event, job: unknown): Promise<ModpackJob | null> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return modpacks?.status(job) ?? null;
  });
  ipcMain.handle(CHANNELS.mpPage, async (event, slug: unknown): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (typeof slug !== "string" || !/^[\w-]{1,100}$/.test(slug)) return false; // adresse construite ici
    await shell.openExternal(`https://modrinth.com/mod/${slug}`);
    return true;
  });

  ipcMain.handle(CHANNELS.launchStart, async (event, id: unknown, opts: unknown): Promise<LaunchStartResult> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    const inst = instances?.target(id); // identifiant opaque : le dossier n'est jamais fourni par l'interface
    if (!inst || !launcher) return { ok: false, reason: "invalid" };
    if (!inst.version) return { ok: false, reason: "no-version" };
    if (modpacks?.busy()) return { ok: false, reason: "busy" }; // mods en cours de téléchargement
    if (relink?.policy().blockLaunch) return { ok: false, reason: "maintenance" }; // maintenance décidée dans le panneau ReLink
    // pack d'event verrouillé : manifeste revérifié, version imposée, fichiers officiels remis en état,
    // mods et packs ajoutés à la corbeille
    let fix: Awaited<ReturnType<NonNullable<typeof modpacks>["enforceLocked"]>> = null;
    try {
      fix = (await modpacks?.enforceLocked(inst.folder)) ?? null;
      if (fix && (fix.restored || fix.removed.length)) void appLog?.info("Modpacks", `Pack d'event remis en état : ${fix.restored} fichier(s) officiel(s) restauré(s), ${fix.removed.length} ajout(s) retiré(s)${fix.removed.length ? ` (${fix.removed.slice(0, 10).join(", ")})` : ""}.`);
    } catch (e) {
      void appLog?.error("Modpacks", `Pack d'event : vérification impossible (${e instanceof Error ? e.message : String(e)}).`);
      return { ok: false, reason: e instanceof PackIntegrityError ? "pack-integrity" : "pack" };
    }
    // event qui exige le compte Microsoft connecté dans ReLaunch (réglé par event dans le panneau)
    const catalog = relink ? (await relink.cached()).data : null;
    const rpack = await readInstalledPack(inst.folder, new URL(WORKER_URL).host).catch(() => null);
    // event du manifeste signé ; sinon celui que le panel relie à ce pack (mêmes règles de compte dans les deux cas)
    const packEvent = rpack?.signed ? (rpack.plan.event ?? catalog?.events.find((e) => e.pack && e.pack === rpack.plan.id)?.id ?? null) : null;
    const evId = fix ? packEvent : null;
    const ev = evId ? catalog?.events.find((e) => e.id === evId) : undefined;
    const needMs = ev?.requireMicrosoft === true;
    // Aucune connexion exigée par ReLaunch. Le compte Minecraft officiel est toujours requis, mais vérifié par
    // Microsoft lui-même : connexion Microsoft dans ReLaunch (lancement direct) ou, sinon, le launcher officiel.
    // Si le joueur est aussi connecté à ReLink, son compte Microsoft y est lié (quête « 1re liaison »).
    const loggedIn = !!account && (await account.state()).loggedIn;
    if (needMs && !loggedIn) return { ok: false, reason: "event-relink" };
    if (loggedIn) await linkOfficial().catch(() => null);
    // lancement direct (défaut) avec la session Microsoft de ReLaunch. Repli automatique sur le launcher officiel
    // si le joueur n'est pas connecté à Microsoft dans ReLaunch, ou si Microsoft / Mojang refusent la connexion
    // directe (application WeCraft non autorisée ou bloquée) : les instances WeCraft restent jouables.
    // Event « Microsoft obligatoire » : jamais de repli, et le compte connecté doit être celui lié à ReLink.
    // Compte hors-ligne actif : réservé aux events qui l'acceptent (réglé dans le panel admin). Sur une instance normale
    // ou un event qui ne l'accepte pas, le lancement est refusé. L'adresse du serveur vient du Worker : le joueur est connecté
    // automatiquement au lancement, sans écran de choix.
    const off = settings ? await settings.offlineAccount() : { name: null, active: false, changedAt: null };
    let offSes: ReturnType<typeof offlineSession> = null;
    let offJoin = "";
    if (off.active && off.name) {
      if (!evId) return { ok: false, reason: "offline-event-only" };
      if (!ev || ev.requireMicrosoft || !ev.allowOffline || !ev.offlineHost) return { ok: false, reason: "offline-not-allowed" };
      if (!loggedIn) return { ok: false, reason: "event-relink" };
      offSes = offlineSession(off.name);
      offJoin = ev.offlineHost;
    }
    const official = needMs || offSes ? false : settings ? await settings.openOfficial() : false;
    const ses = offSes ?? (official ? null : await microsoft?.session().catch(() => null));
    if (needMs) {
      if (!ses) return { ok: false, reason: "event-microsoft" };
      const st = account ? await account.state() : null;
      const dashed = ses.uuid.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
      if (!st?.user?.minecraftVerified || st.user.minecraftUuid !== dashed) return { ok: false, reason: "event-microsoft" };
    }
    // « Rejoindre un ami » : le jeu se connecte tout seul au serveur de l'event / du modpack (lancement direct seulement)
    const pj = pendingJoin && pendingJoin.instanceId === id && pendingJoin.until > Date.now() ? pendingJoin : null;
    if (pj) pendingJoin = null;
    const joinTo = offSes ? offJoin : ses && pj?.address ? pj.address : "";
    const fallback = !official && !ses;
    // page « Multijoueur » : le serveur de l'event ou du modpack y est déjà, à la bonne adresse
    // et, pour tout pack d'event, menu principal sans « Solo »
    if (modpacks && rpack?.signed && (rpack.plan.locked || packEvent)) {
      try {
        const note = await syncEventMenu(inst.path, await eventMenuPlan(rpack.plan.mc, rpack.plan.loader, modpacks.api), modpacks.downloader);
        if (note) void appLog?.info("Events", note);
      } catch (e) {
        void appLog?.warn("Events", `Menu sans Solo non installé : ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const target = catalog && rpack?.signed ? (playTarget(catalog, { event: packEvent ?? "" }) ?? playTarget(catalog, { pack: rpack.plan.id })) : null;
    const listed = offSes ? offJoin : target?.address;
    if (target && listed) {
      await writeServer(inst.path, { name: target.server?.name ?? target.name, ip: listed }).catch((e: unknown) => void appLog?.warn("Events", `Serveur non ajouté à la page Multijoueur : ${e instanceof Error ? e.message : String(e)}`));
    }
    // skin ReLink en jeu : mod de skins compatible (instances moddées, hors event) ; un échec ne bloque pas
    if (modpacks && !(await readEventManifest(inst.folder))) {
      try {
        const note = await syncSkinMod(inst.path, inst.version, inst.loader, settings ? await settings.skinMod() : true, {
          api: modpacks.api,
          download: modpacks.downloader,
          trash: (f) => shell.trashItem(f),
          apiRoot: `${WORKER_URL}/launcher/mcskin/csl/`,
        });
        if (note) void appLog?.info("Skins", note);
      } catch (e) {
        void appLog?.warn("Skins", `Mod de skins non installé : ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const o = (typeof opts === "object" && opts !== null ? opts : {}) as { ram?: unknown; repair?: unknown };
    const ram = typeof o.ram === "number" ? o.ram : NaN;
    {
      // ce que les amis verront : event ou modpack ReLink (rejoignable), sinon « Minecraft <version> » sans nom d'instance
      const mcv = fix ? fix.mc : (inst.version ?? "");
      const rp = rpack;
      const safeId = (v: string | null | undefined): string | null => (typeof v === "string" && /^[\w.-]{1,64}$/.test(v) ? v : null);
      const info: PresenceGame = evId && safeId(evId) ? { kind: "event", id: evId, name: ev?.name ?? rp?.plan.name ?? "Event", mc: mcv } : safeId(rp?.plan.id) ? { kind: "pack", id: rp!.plan.id, name: rp!.plan.name, mc: mcv } : { kind: "instance", id: null, name: `Minecraft ${mcv}`.trim(), mc: mcv };
      gameCtx.set(gameKey(inst.path), info);
      statCtx.set(gameKey(inst.path), { key: gameKey(inst.path), name: inst.display || info.name, mc: mcv, group: info.id ? `${info.kind}:${info.id}` : null });
    }
    const started = launcher.start(
      {
        gameDir: inst.path,
        profileName: profileNameFor(inst.display || defaultInstanceName(inst.path)),
        // pack d'event : version et loader du manifeste signé
        mc: fix ? fix.mc : inst.version,
        loader: fix ? fix.loader : inst.loader,
        loaderVersion: fix ? fix.loaderVersion : inst.loaderVersion,
      },
      { ram, repair: o.repair === true, ...(ses ? { direct: { name: ses.name, uuid: ses.uuid, accessToken: ses.accessToken, brand: app.getVersion(), ...(offSes ? { offline: true } : {}), ...(joinTo ? { join: joinTo } : {}) } } : {}) },
    );
    if (started.ok) {
      // comme la version Python : la RAM choisie devient celle proposée la prochaine fois
      await settings?.setRam(ram);
      await instances?.rememberRam(id, ram);
    }
    if (!started.ok) return started;
    return { ...started, ...(fallback ? { viaOfficial: true } : {}), ...(!ses && pj?.address ? { join: pj.address } : {}) };
  });

  ipcMain.handle(CHANNELS.launchStatus, async (event, job: unknown): Promise<LaunchStatus | null> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return launcher?.status(job) ?? null;
  });

  ipcMain.handle(CHANNELS.launchAnswer, async (event, job: unknown, force: unknown): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    return launcher?.answer(job, force) ?? false;
  });

  ipcMain.handle(CHANNELS.openLink, async (event, id: unknown): Promise<boolean> => {
    if (!trustedSender(event)) throw new Error("Expéditeur refusé");
    if (!isExternalLinkId(id)) return false; // jamais d'adresse fournie par l'interface
    await shell.openExternal(EXTERNAL_LINKS[id]);
    return true;
  });
}
