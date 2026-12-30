// Client du Worker ReLink (API publique /launcher/*), côté processus principal uniquement.
// - Lecture seule : bootstrap, notifications (+ accusé de lecture). Aucune route /admin/*, aucun secret.
// - Identifiant d'installation : UUID tiré au hasard une fois, gardé dans .wecraft\relaunch_install.json
//   (sert aux cohortes de déploiement ; ce n'est PAS une identité de joueur).
// - Chaque réponse est décodée champ par champ (types, longueurs, valeurs permises) ; ce qui ne correspond
//   pas est ignoré. L'interface ne reçoit que ces objets nettoyés, jamais la réponse brute.
// - En cas d'échec réseau, la dernière réponse valide (cache disque horodaté) reste affichée, signalée
//   comme ancienne ; elle n'est jamais remplacée par des valeurs inventées.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RelinkBootstrap, RelinkCard, RelinkEvent, RelinkModpack, RelinkNews, RelinkNotification, RelinkPartner, RelinkServer, RelinkSkin, RelinkState } from "../../shared/api";
import { parseServerAddress } from "../auth/offline";
import { checkUrl, fetchJson, HttpError, type NetOptions } from "../net/download";
import { safeExternalUrl } from "../links";

export const WORKER_URL = "https://relink-auth.refugeemeraudien-direction.workers.dev";
export const WORKER_HOSTS: ReadonlySet<string> = new Set([new URL(WORKER_URL).host]);
export const CHANNELS_OK = ["stable", "beta", "interne"] as const;
export type ReleaseChannel = (typeof CHANNELS_OK)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const MAX_JSON = 2 * 1024 * 1024;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown, max = 200): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
/** Texte nettoyé (caractères de contrôle retirés, longueur bornée) ; "" si absent. */
export function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";
}
const pick = (o: Obj, keys: string[], max = 200) => {
  for (const k of keys) {
    const s = str(o[k], max);
    if (s) return s;
  }
  return "";
};
const bool = (v: unknown) => v === true;
const num = (v: unknown, min = 0, max = 1e9) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 0);
const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : "");
const date = (v: unknown) => {
  const s = str(v, 40);
  return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : "";
};
/** Couleur CSS simple (#hex) ; autre chose est refusé. */
const color = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : "");
const version = (v: unknown) => (typeof v === "string" && /^[0-9][0-9A-Za-z.+-]{0,39}$/.test(v.trim()) ? v.trim() : null);

/** Action d'ouverture d'une carte ou d'une notification : une page connue du launcher, ou rien. */
const VIEWS = new Set(["home", "wecraft", "relaunch", "welive", "live", "news", "discover", "favorites", "settings", "relink"]);
export function openTarget(v: unknown): string {
  const s = str(v, 40).toLowerCase();
  return VIEWS.has(s) ? s : "";
}

const tags = (v: unknown): { label: string; color: string }[] =>
  arr(v, 8)
    .map((t) => (Array.isArray(t) ? { label: str(t[0], 30), color: color(t[1]) } : typeof t === "string" ? { label: str(t, 30), color: "" } : { label: str(obj(t)["label"] ?? obj(t)["n"], 30), color: color(obj(t)["color"] ?? obj(t)["c"]) }))
    .filter((t) => t.label);

export function decodeNews(v: unknown): RelinkNews | null {
  const o = obj(v);
  const i = id(o["id"]);
  const title = pick(o, ["title", "t"], 160);
  if (!i || !title) return null;
  return { id: i, title, body: pick(o, ["body", "text"], 4000), date: pick(o, ["date", "d"], 60), tags: tags(o["tags"]), cta: pick(o, ["cta"], 40), open: openTarget(o["open"] ?? o["go"]) };
}
/** Première étiquette non vide parmi les clés données ; un tableau (« tags ») est réuni avec « · ». */
function cardLabel(o: Obj, keys: string[]): string {
  for (const k of keys) {
    const v = o[k];
    const s = Array.isArray(v)
      ? v
          .map((x) => (Array.isArray(x) ? str(x[0], 30) : typeof x === "string" ? str(x, 30) : str(obj(x)["label"] ?? obj(x)["n"], 30)))
          .filter(Boolean)
          .slice(0, 3)
          .join(" · ")
      : str(v, 60);
    if (s) return s;
  }
  return "";
}
export function decodeCard(v: unknown): RelinkCard | null {
  const o = obj(v);
  const i = id(o["id"]);
  const title = pick(o, ["title", "t", "n"], 120);
  if (!i || !title) return null;
  return {
    id: i,
    title,
    // Le panneau enregistre le sous-titre dans « sub » ; les autres noms restent acceptés.
    text: pick(o, ["body", "text", "sub", "d", "desc"], 600),
    cta: pick(o, ["cta"], 40),
    // « dest » vaut « url » (lien externe, voir « url ») ou le nom d'une page du launcher.
    open: openTarget(o["open"] ?? o["go"] ?? o["target"] ?? (o["dest"] === "url" ? undefined : o["dest"])),
    url: (o["dest"] === "url" || o["dest"] === undefined) ? (safeExternalUrl(o["url"]) ?? "") : "",
    type: pick(o, ["type", "kind"], 30),
    // Le panneau peut nommer l’étiquette complémentaire "label", "badge" ou "tag".
    // Quand le type est explicite, "tag" est prioritaire ; sur les anciennes cartes,
    // "tag" pouvait contenir le type et "label" le texte secondaire.
    // Le panneau écrit l'étiquette dans « tags » (texte, parfois tableau) : il est lu au même titre que « tag ».
    tag: cardLabel(o, pick(o, ["type", "kind"], 30) ? ["tag", "tags", "label", "badge", "etiquette", "caption"] : ["label", "badge", "etiquette", "caption", "tag", "tags"]),
    img: bannerIdOf(o["img"] ?? o["imageUrl"] ?? o["banner"]) || null,
    /** Article Info & News que cet encart met en avant (le panneau peut lier un encart à un article publié). */
    newsId: id(o["newsId"]) || null,
  };
}
export function decodeServer(v: unknown): RelinkServer | null {
  const o = obj(v);
  const i = id(o["id"]);
  const n = pick(o, ["n", "name"], 80);
  if (!i || !n) return null;
  const st = str(o["state"], 20).toLowerCase();
  return {
    id: i,
    name: n,
    host: /^[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?$/.test(str(o["host"], 260)) ? str(o["host"], 260) : "",
    state: st === "online" || st === "offline" || st === "maintenance" ? st : "unknown",
    players: Math.round(num(o["players"], 0, 1e6)),
    max: Math.round(num(o["max"], 0, 1e6)),
    pack: id(o["pack"]),
    event: id(o["event"]),
    desc: pick(o, ["d", "desc", "description"], 200),
    version: pick(o, ["v", "version", "mc"], 20),
  };
}
/** Comptes hors-ligne d'un event : acceptés seulement si le Worker donne aussi une adresse de serveur valide. */
function offlineOf(o: Obj): { allowOffline: boolean; offlineHost: string } {
  const a = o["allowOffline"] === true ? parseServerAddress(o["offlineHost"]) : null;
  return a ? { allowOffline: true, offlineHost: a.port === 25565 ? a.host : `${a.host}:${a.port}` } : { allowOffline: false, offlineHost: "" };
}
export function decodeEvent(v: unknown): RelinkEvent | null {
  const o = obj(v);
  const i = id(o["id"]);
  const n = pick(o, ["n", "name", "title"], 100);
  if (!i || !n) return null;
  return { id: i, name: n, desc: pick(o, ["d", "desc", "description", "body"], 1000), status: pick(o, ["status", "state"], 20), start: date(o["start"] ?? o["startsAt"] ?? o["date"]), end: date(o["end"] ?? o["endsAt"]), server: id(o["server"]), pack: id(o["pack"] ?? o["modpack"]), requireMicrosoft: o["requireMicrosoft"] === true, ...offlineOf(o) };
}
export function decodePartner(v: unknown): RelinkPartner | null {
  const o = obj(v);
  const i = id(o["id"]);
  const n = pick(o, ["n", "name"], 60);
  if (!i || !n) return null;
  const ch = str(o["ch"], 40);
  // lien de la fiche (YouTube, site…) s'il est renseigné ; HTTPS seulement, gardé dans le processus principal
  const link = safeExternalUrl(o["link"] ?? o["url"]);
  return { id: i, name: n, channel: /^[A-Za-z0-9_]{1,40}$/.test(ch) ? ch : "", category: pick(o, ["cat", "category"], 40), featured: bool(o["featured"]), live: bool(o["live"]), viewers: Math.round(num(o["viewers"], 0, 1e8)), thumb: bool(o["thumb"]), ...(link ? { link } : {}) };
}
export function decodeModpack(v: unknown): RelinkModpack | null {
  const o = obj(v);
  const i = id(o["id"]);
  const n = pick(o, ["n", "name", "title"], 100);
  if (!i || !n) return null;
  return { id: i, name: n, desc: pick(o, ["d", "desc", "description"], 600), mc: pick(o, ["mc", "v", "minecraft"], 20), loader: pick(o, ["loader", "l"], 40), version: pick(o, ["version", "latest"], 40), event: id(o["event"]) || null, latest: decodeLatest(o["latestVersion"]) };
}
/** Identifiant de fichier d'une adresse /launcher/assets/<id> du Worker (relative ou complète). */
function assetIdOf(v: unknown): string {
  const s = str(v, 300);
  const m = /^(?:https:\/\/[^/]+)?\/launcher\/assets\/([A-Za-z0-9_.:-]{1,100})$/.exec(s);
  if (!m) return "";
  if (s.startsWith("https://") && !WORKER_HOSTS.has(new URL(s).host)) return "";
  return m[1]!;
}
/** Identifiant de bannière d'une adresse /launcher/banners/<id> du Worker (relative ou complète). */
function bannerIdOf(v: unknown): string {
  const s = str(v, 300);
  const m = /^(?:https:\/\/[^/]+)?\/launcher\/banners\/([0-9a-f-]{1,100})$/i.exec(s);
  if (!m) return "";
  if (s.startsWith("https://") && !WORKER_HOSTS.has(new URL(s).host)) return "";
  return m[1]!;
}
const hex64 = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{64}$/i.test(v) ? v.toLowerCase() : "");
function decodeLatest(v: unknown): RelinkModpack["latest"] {
  const o = obj(v);
  const fileId = assetIdOf(o["downloadUrl"]);
  const ver = version(o["version"]);
  const sha256 = hex64(o["sha256"]);
  if (o["format"] !== "relaunch-pack" || !fileId || !ver || !sha256) return null;
  const ov = obj(o["overrides"]);
  const ovId = assetIdOf(ov["downloadUrl"]);
  const ovSha = hex64(ov["sha256"]);
  return {
    id: fileId, version: ver, sha256, size: Math.round(num(o["size"], 0, 8 * 1024 * 1024)), locked: bool(o["locked"]), mandatory: bool(o["mandatory"]), changelog: str(o["changelog"], 4000),
    overrides: ovId && ovSha ? { id: ovId, sha256: ovSha, size: Math.round(num(ov["size"], 0, 96 * 1024 * 1024)) } : null,
  };
}
/** Fichier téléchargeable annoncé par le Worker (route /launcher/assets/{id}), avec son empreinte. */
function decodeAsset(v: unknown): RelinkSkin["file"] {
  const o = obj(v);
  const i = id(o["id"]);
  const sha256 = typeof o["sha256"] === "string" && /^[0-9a-f]{64}$/i.test(o["sha256"]) ? o["sha256"].toLowerCase() : "";
  if (!i || !sha256) return null;
  return { id: i, sha256, size: Math.round(num(o["size"], 0, 64 * 1024 * 1024)), version: str(o["version"], 40) };
}
export function decodeSkin(v: unknown): RelinkSkin | null {
  const o = obj(v);
  const i = id(o["id"]);
  const n = pick(o, ["n", "name"], 60);
  if (!i || !n) return null;
  const u = obj(o["unlock"]);
  const vs = obj(o["versions"]);
  return {
    id: i,
    name: n,
    desc: pick(o, ["d", "desc", "description"], 400),
    unlock: { event: bool(u["event"]), shop: Math.round(num(u["shop"], 0, 1e7)), achievement: bool(u["achievement"]), premium: bool(u["premium"]), code: bool(u["code"]) },
    versions: { liquidGlass: bool(vs["liquidGlass"]), mat: bool(vs["mat"]) },
    followsTheme: bool(o["followsTheme"]),
    file: decodeAsset(o["file"] ?? o["asset"]),
  };
}
/** Vidéo WeLive du site : titre et lien YouTube / Twitch obligatoires. */
export interface WeliveVideo {
  title: string;
  url: string;
  by: string;
  cat: string;
  dur: string;
  /** Identifiant YouTube (miniature), ou "". */
  yt: string;
}
const VIDEO_HOSTS = new Set(["www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be", "www.twitch.tv", "twitch.tv"]);
const YT_THUMB_HOSTS: ReadonlySet<string> = new Set(["i.ytimg.com"]);
/** Identifiant d'une vidéo YouTube (watch?v=, youtu.be/, shorts/, live/, embed/), ou "". */
export function youtubeId(u: URL): string {
  const ok = (s: string | null | undefined) => (s && /^[A-Za-z0-9_-]{11}$/.test(s) ? s : "");
  if (u.hostname === "youtu.be") return ok(u.pathname.split("/")[1]);
  if (u.pathname === "/watch") return ok(u.searchParams.get("v"));
  const m = /^\/(?:shorts|live|embed)\/([^/?#]+)/.exec(u.pathname);
  return ok(m?.[1]);
}
export function decodeVideo(v: unknown): WeliveVideo | null {
  const o = obj(v);
  const title = pick(o, ["t", "title"], 160);
  const href = safeExternalUrl(str(o["url"], 500));
  if (!title || !href) return null;
  const u = new URL(href);
  if (!VIDEO_HOSTS.has(u.hostname) || u.port) return null;
  return { title, url: u.href, by: pick(o, ["by"], 60), cat: pick(o, ["cat"], 30), dur: (str(o["dur"], 10).match(/^\d{1,3}(?::\d{2}){1,2}$/) ?? [""])[0]!, yt: youtubeId(u) };
}

export function decodeNotification(v: unknown): RelinkNotification | null {
  const o = obj(v);
  const i = id(o["id"]);
  const title = pick(o, ["title", "t"], 160);
  if (!i || !title) return null;
  return { id: i, title, body: pick(o, ["body", "text"], 1000), open: openTarget(o["open"]), at: date(o["sendAt"] ?? o["createdAt"] ?? o["date"]) };
}

const list = <T>(v: unknown, f: (x: unknown) => T | null, max = 100): T[] => arr(v, max).map(f).filter((x): x is T => x !== null);

export function decodeBootstrap(v: unknown): RelinkBootstrap {
  const o = obj(v);
  if (o["schemaVersion"] !== 1) throw new Error("Format de réponse du Worker inconnu.");
  const m = obj(o["maintenance"]);
  const up = obj(o["updates"]);
  const ch = obj(up["channel"]);
  const rel = ch["release"] === null || ch["release"] === undefined ? null : obj(ch["release"]);
  const car = obj(o["carousel"]);
  const level = str(m["level"], 10);
  return {
    generatedAt: date(o["generatedAt"]),
    maintenance: { enabled: bool(m["enabled"]), level: level === "warn" || level === "danger" || level === "critical" ? level : "info", text: str(m["text"], 500), blockLaunch: bool(m["blockLaunch"]) },
    updates: {
      kill: bool(up["kill"]),
      minVersion: version(up["minVersion"] ?? up["minimumVersion"]),
      blockOld: up["blockOld"] !== false,
      latest: version(ch["version"]),
      paused: bool(ch["paused"]),
      // une release absente = aucune mise à jour proposée à cette installation
      release: rel ? { version: version(rel["version"]) ?? "", mandatory: bool(rel["mandatory"]), sha256: str(rel["sha256"], 64) } : null,
    },
    carousel: { count: Math.round(num(car["count"], 0, 5)) || 3, autoplay: car["autoplay"] !== false, speedSeconds: Math.round(num(car["speedSeconds"], 3, 60)) || 7 },
    flags: list(o["flags"], (f) => {
      const x = obj(f);
      const k = str(x["key"], 60);
      return k && /^[A-Za-z0-9_.-]+$/.test(k) && x["enabled"] === true ? k : null; // un flag « enabled: false » est ignoré
    }),
    cards: list(o["cards"], decodeCard, 20),
    news: list(o["news"], decodeNews, 50),
    skins: list(o["skins"], decodeSkin, 50),
    modpacks: list(o["modpacks"], decodeModpack, 100),
    servers: list(o["servers"], decodeServer, 100),
    events: list(o["events"], decodeEvent, 50),
    partners: list(o["partners"], decodePartner, 100),
  };
}

export interface WorkerDeps {
  dataDir: string;
  net?: NetOptions;
  userAgent: string;
  now?: () => number;
}

/** Erreur lisible pour l'interface (jamais la réponse brute). */
export function explainWorkerError(e: unknown): string {
  if (e instanceof HttpError) return e.status >= 500 ? `Le service ReLink répond mal (erreur ${e.status}).` : `Le service ReLink a refusé la demande (erreur ${e.status}).`;
  const m = e instanceof Error ? e.message : String(e);
  if (/abort|timeout/i.test(m)) return "Le service ReLink ne répond pas (délai dépassé).";
  if (/Format de réponse/.test(m)) return m;
  return "Service ReLink injoignable : vérifiez la connexion.";
}

export class RelinkClient {
  private installId: string | null = null;
  private state: RelinkState = { ok: false, stale: true, fetchedAt: null, error: null, data: null };
  private inflight: Promise<RelinkState> | null = null;
  private readonly now: () => number;
  constructor(private readonly d: WorkerDeps) {
    this.now = d.now ?? Date.now;
  }

  private get cacheFile() {
    return path.join(this.d.dataDir, "cache", "relink_bootstrap.json");
  }
  private get inboxFile() {
    return path.join(this.d.dataDir, "cache", "relink_notifications.json");
  }

  /** UUID de cette installation : créé une fois, jamais renouvelé (sauf fichier illisible). */
  async install(): Promise<string> {
    if (this.installId) return this.installId;
    const f = path.join(this.d.dataDir, "relaunch_install.json");
    try {
      const v = obj(JSON.parse(await readFile(f, "utf8")))["installId"];
      if (typeof v === "string" && UUID.test(v)) return (this.installId = v.toLowerCase());
    } catch {
      // pas encore créé
    }
    const idv = randomUUID();
    await mkdir(this.d.dataDir, { recursive: true });
    await writeAtomic(f, JSON.stringify({ installId: idv, note: "Identifiant d'installation ReLaunch (pas un compte) : cohortes de déploiement du service ReLink." }, null, 2));
    return (this.installId = idv);
  }

  private opts(): NetOptions {
    return { ...this.d.net, allowedHosts: WORKER_HOSTS, signal: AbortSignal.timeout(12000), headers: { "User-Agent": this.d.userAgent, Accept: "application/json" } };
  }

  /** Dernier état connu (cache), sans réseau. */
  async cached(): Promise<RelinkState> {
    if (this.state.data) return this.state;
    try {
      const c = obj(JSON.parse(await readFile(this.cacheFile, "utf8")));
      const data = decodeBootstrap(c["raw"]);
      this.state = { ok: true, stale: true, fetchedAt: typeof c["fetchedAt"] === "number" ? c["fetchedAt"] : null, error: null, data };
    } catch {
      // pas de cache
    }
    return this.state;
  }

  /** Bootstrap du Worker (toutes les données publiques du launcher). `force` : ignorer le délai de 60 s. */
  async refresh(channel: ReleaseChannel = "stable", force = false): Promise<RelinkState> {
    if (this.inflight) return this.inflight;
    if (!force && this.state.fetchedAt && !this.state.stale && this.now() - this.state.fetchedAt < 30_000) return this.state;
    this.inflight = (async () => {
      await this.cached();
      try {
        const inst = await this.install();
        const raw = await fetchJson(`${WORKER_URL}/launcher/bootstrap?channel=${channel}&installId=${inst}`, MAX_JSON, {}, this.opts());
        const data = decodeBootstrap(raw);
        const at = this.now();
        this.state = { ok: true, stale: false, fetchedAt: at, error: null, data };
        await mkdir(path.dirname(this.cacheFile), { recursive: true });
        await writeAtomic(this.cacheFile, JSON.stringify({ fetchedAt: at, raw })).catch(() => undefined);
      } catch (e) {
        this.state = { ...this.state, ok: !!this.state.data, stale: true, error: explainWorkerError(e) };
      }
      return this.state;
    })().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** Règles imposées par l'administration, d'après le dernier état connu (même ancien). */
  policy(): { blockLaunch: boolean; maintenanceText: string; updatesKilled: boolean } {
    const d = this.state.data;
    return { blockLaunch: !!d?.maintenance.enabled && d.maintenance.blockLaunch, maintenanceText: d?.maintenance.text ?? "", updatesKilled: !!d?.updates.kill };
  }

  /** Une notification gardée plus longtemps que ça (sans être lue ni supprimée) disparaît toute seule. */
  private static readonly NOTIF_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

  /** Enlève les notifications trop vieilles (sans date connue : jamais expirées, pour ne rien perdre par erreur). */
  private pruneExpired(items: RelinkNotification[]): RelinkNotification[] {
    const now = this.now();
    return items.filter((n) => !n.at || now - Date.parse(n.at) < RelinkClient.NOTIF_MAX_AGE_MS);
  }

  /**
   * Notifications : relève les nouvelles, les ENREGISTRE dans la boîte locale, puis seulement envoie l'accusé
   * de lecture (ACK) au Worker. Renvoie la boîte (les plus récentes d'abord), amputée de celles trop anciennes.
   */
  async notifications(channel: ReleaseChannel = "stable"): Promise<{ items: RelinkNotification[]; dismissed: string[]; error: string | null }> {
    let box = await this.inbox();
    let error: string | null = null;
    try {
      const inst = await this.install();
      const raw = obj(await fetchJson(`${WORKER_URL}/launcher/notifications?deviceId=${inst}&channel=${channel}`, MAX_JSON, {}, this.opts()));
      const fresh = list(raw["notifications"], decodeNotification, 50).filter((n) => !box.some((b) => b.id === n.id));
      if (fresh.length) for (const n of fresh) await this.ack(n.id, inst).catch(() => undefined); // redemandé au prochain relevé si l'ACK échoue
      box = this.pruneExpired([...fresh.map((n) => ({ ...n, at: n.at || new Date(this.now()).toISOString() })), ...box]).slice(0, 100);
      await mkdir(path.dirname(this.inboxFile), { recursive: true });
      await writeAtomic(this.inboxFile, JSON.stringify(box));
    } catch (e) {
      error = explainWorkerError(e);
    }
    // relu ici : une suppression faite pendant le relevé compte aussi
    const gone = await this.dismissed();
    return { items: box.filter((n) => !gone.has(n.id)), dismissed: [...gone], error };
  }

  /** Notifications que le joueur a supprimées, gardées hors du cache : elles ne reviennent jamais. */
  private gone: Promise<Set<string>> | null = null;
  private get goneFile(): string {
    return path.join(this.d.dataDir, "relaunch_annonces_supprimees.json");
  }
  dismissed(): Promise<Set<string>> {
    this.gone ??= readFile(this.goneFile, "utf8").then(
      (t) => {
        const v: unknown = JSON.parse(t);
        return new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && x.length <= 200));
      },
    ).catch(() => new Set<string>());
    return this.gone;
  }
  /** false : suppression non enregistrée (disque), l'annonce reviendrait au prochain démarrage. */
  async dismiss(id: unknown): Promise<boolean> {
    if (typeof id !== "string" || !id || id.length > 200) return false;
    const gone = await this.dismissed();
    gone.delete(id);
    gone.add(id);
    for (const old of gone) if (gone.size > 1000) gone.delete(old); // les plus anciennes d'abord
    this.goneWrite = this.goneWrite.then(() => writeAtomic(this.goneFile, JSON.stringify([...gone]))).then(
      () => true,
      () => false,
    );
    return this.goneWrite;
  }
  private goneWrite: Promise<boolean> = Promise.resolve(true);

  private async inbox(): Promise<RelinkNotification[]> {
    try {
      return this.pruneExpired(list(JSON.parse(await readFile(this.inboxFile, "utf8")), decodeNotification, 100));
    } catch {
      return [];
    }
  }

  private async ack(notificationId: string, deviceId: string): Promise<void> {
    const url = checkUrl(`${WORKER_URL}/launcher/notifications/${encodeURIComponent(notificationId)}/ack`, WORKER_HOSTS).href;
    const f = this.d.net?.fetch as unknown as typeof fetch | undefined;
    const res = await (f ?? fetch)(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json", "User-Agent": this.d.userAgent },
      body: JSON.stringify({ deviceId }),
    });
    await res.body?.cancel().catch(() => undefined);
    if (!res.ok) throw new HttpError(url, res.status);
  }

  /** Adresse d'un fichier annoncé par le Worker (jamais une adresse fournie par l'interface). */
  assetUrl(assetId: string, signature = false): string {
    if (!ID.test(assetId)) throw new Error("Identifiant de fichier invalide.");
    return `${WORKER_URL}/launcher/assets/${encodeURIComponent(assetId)}${signature ? "?signature=1" : ""}`;
  }

  /**
   * Image d'un encart (bannière), en data: — jamais une adresse distante donnée directement à l'interface
   * (CSP : connect-src 'none' côté renderer, voir index.html), donc le processus principal la télécharge ici.
   */
  /** Adresse HTTPS d'un encart (clic sur l'encart) ; elle n'est jamais donnée à l'interface, seulement ouverte par le processus principal. */
  cardLink(cardId: string): string | null {
    const c = this.state.data?.cards.find((x) => x.id === cardId);
    return c && c.url ? safeExternalUrl(c.url) : null;
  }

  /** Aperçu du direct d'un partenaire (miniature Twitch relayée par le Worker), en data: comme les bannières. */
  async partnerImage(partnerId: string): Promise<string | null> {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(partnerId)) return null;
    try {
      const url = checkUrl(`${WORKER_URL}/launcher/partners/${encodeURIComponent(partnerId)}/thumb`, WORKER_HOSTS).href;
      const f = this.d.net?.fetch as unknown as typeof fetch | undefined;
      const res = await (f ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(10000), headers: { "User-Agent": this.d.userAgent, Accept: "image/*" } });
      if (!res.ok) return null;
      const type = (res.headers.get("content-type") || "").split(";")[0]!.trim().toLowerCase();
      if (!/^image\/(png|jpe?g|webp)$/.test(type)) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 1024 * 1024) return null;
      return `data:${type};base64,${buf.toString("base64")}`;
    } catch {
      return null;
    }
  }

  // ------------------------------------------------------------ vidéos WeLive (contenu du site, /site/content)
  private videoCache: { at: number; items: WeliveVideo[] } | null = null;

  /** Vidéos WeLive publiées depuis le site (mode édition) ; relevées au plus toutes les 5 minutes. */
  async videos(force = false): Promise<{ items: WeliveVideo[]; error: string | null }> {
    if (!force && this.videoCache && this.now() - this.videoCache.at < 5 * 60_000) return { items: this.videoCache.items, error: null };
    try {
      const raw = obj(await fetchJson(`${WORKER_URL}/site/content`, MAX_JSON, {}, this.opts()));
      const items = list(obj(raw["data"])["videos"], decodeVideo, 60);
      this.videoCache = { at: this.now(), items };
      return { items, error: null };
    } catch (e) {
      return { items: this.videoCache?.items ?? [], error: explainWorkerError(e) };
    }
  }

  /** Lien d'une vidéo WeLive déjà relevée (YouTube ou Twitch seulement). */
  videoLink(i: number): string | null {
    return this.videoCache?.items[i]?.url ?? null;
  }

  /** Miniature YouTube d'une vidéo WeLive (i.ytimg.com seulement), en data:. */
  async videoImage(i: number): Promise<string | null> {
    const v = this.videoCache?.items[i];
    if (!v?.yt) return null;
    try {
      const url = checkUrl(`https://i.ytimg.com/vi/${v.yt}/hqdefault.jpg`, YT_THUMB_HOSTS).href;
      const f = this.d.net?.fetch as unknown as typeof fetch | undefined;
      const res = await (f ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(10000), headers: { "User-Agent": this.d.userAgent, Accept: "image/*" } });
      if (!res.ok) return null;
      const type = (res.headers.get("content-type") || "").split(";")[0]!.trim().toLowerCase();
      if (!/^image\/(jpe?g|webp|png)$/.test(type)) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 1024 * 1024) return null;
      return `data:${type};base64,${buf.toString("base64")}`;
    } catch {
      return null;
    }
  }

  async cardImage(bannerId: string): Promise<string | null> {
    if (!/^[0-9a-f-]{1,100}$/i.test(bannerId)) return null;
    try {
      const url = checkUrl(`${WORKER_URL}/launcher/banners/${encodeURIComponent(bannerId)}`, WORKER_HOSTS).href;
      const f = this.d.net?.fetch as unknown as typeof fetch | undefined;
      const res = await (f ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(10000), headers: { "User-Agent": this.d.userAgent, Accept: "image/*" } });
      if (!res.ok) return null;
      const type = (res.headers.get("content-type") || "").split(";")[0]!.trim().toLowerCase();
      if (!/^image\/(png|jpe?g|webp|gif)$/.test(type)) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 6 * 1024 * 1024) return null; // même limite que le panel ; bannière anormalement lourde : refusée plutôt que transmise telle quelle
      return `data:${type};base64,${buf.toString("base64")}`;
    } catch {
      return null;
    }
  }
}

async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, file);
}
