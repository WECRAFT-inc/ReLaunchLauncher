// Compte ReLink dans le launcher (connexion obligatoire pour jouer, skins, boutique).
//
// Connexion : « application native » (RFC 8252). Le launcher ouvre le navigateur du joueur sur la page
// d'autorisation de Discord ; Discord renvoie vers http://127.0.0.1:47321/relaunch/callback, un petit serveur
// local qui n'écoute QUE sur la boucle locale, le temps d'une connexion (5 min au plus), et vérifie un « state »
// aléatoire à usage unique. Le code reçu est envoyé au Worker, qui l'échange avec son secret Discord : aucun
// secret n'est dans le launcher, et le joueur ne tape jamais de mot de passe dans le launcher.
//
// Session : jeton ReLink (30 jours, révocable depuis le site) chiffré par le système (safeStorage = DPAPI sous
// Windows) dans .wecraft\relink_session.bin. Il ne sort jamais du processus principal : l'interface ne reçoit
// que le pseudo, l'état et les informations publiques du compte.
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FriendStats, AccountState, Gift, Grade, GradeBadge, GradesState, Quest, QuestsState, RelinkSkin, ShopState } from "../../shared/api";
import { checkUrl, HttpError, type NetOptions } from "../net/download";
import { decodeSkin, str, WORKER_HOSTS, WORKER_URL } from "./worker";
import { isOfflineName } from "../auth/offline";
import { decodePurchases, decodeShop, SHOP_MAX_QTY } from "./shop";

export const CALLBACK_PORT = 47321;
export const REDIRECT_URI = `http://127.0.0.1:${CALLBACK_PORT}/relaunch/callback`;
const AUTHORIZE = "https://discord.com/oauth2/authorize";
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_JSON = 256 * 1024;
const MC_SKIN_MAX = 64 * 1024;

export interface SecretBox {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

export interface AccountDeps {
  dataDir: string;
  userAgent: string;
  /** Ouvre une adresse https dans le navigateur du joueur. */
  openExternal: (url: string) => Promise<void>;
  secrets: SecretBox;
  net?: NetOptions;
  now?: () => number;
}

interface Saved {
  token: string;
  user: AccountState["user"];
  expiresAt: string | null;
  me: Me | null;
  checkedAt: number | null;
  /** Compte de l'équipe (permission admin.access, donnée par le Worker). */
  team: boolean;
}
interface Me {
  launcherSkins: string[];
  codeSkins: RelinkSkin[];
  minecraftSkin: { url: string; model: "classic" | "slim"; sha256: string } | null;
  eclats: number;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});

/** Ami tel que décodé depuis le Worker (statut calculé côté serveur). */
export interface FriendBrief {
  id: string;
  pseudo: string;
}
export interface RawFriend extends FriendBrief {
  minecraftName: string | null;
  status: "online" | "away" | "offline";
  game: { kind: "event" | "pack" | "instance"; id: string | null; name: string; mc: string; startedAt: number } | null;
  /** Ce que l'ami écoute (s'il le partage ; route de présence du Worker). */
  music: { title: string; artist: string; app: string } | null;
  /** Chaîne Twitch renseignée par l'ami (vide si aucune). */
  channel?: string;
  /** Série de jours de jeu (si l'ami la partage). */
  streak?: { current: number; validatedToday: boolean };
  /** Statistiques de jeu (si l'ami les partage). */
  stats?: FriendStats;
  /** Grade affiché par l'ami. */
  grade?: GradeBadge;
  lastSeen: number | null;
}

export class AccountError extends Error {
  /** Réponse d'erreur du Worker (code, dates…), pour que l'appelant distingue les cas ; jamais montrée telle quelle. */
  readonly data: Record<string, unknown>;
  constructor(message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.data = data;
  }
}

function decodeUser(v: unknown): AccountState["user"] {
  const o = obj(v);
  const id = typeof o["id"] === "string" && /^\d{5,25}$/.test(o["id"]) ? o["id"] : "";
  if (!id) return null;
  return {
    id,
    pseudo: str(o["pseudo"], 60) || "Joueur",
    minecraftName: /^[A-Za-z0-9_]{1,16}$/.test(String(o["minecraftName"] ?? "")) ? String(o["minecraftName"]) : null,
    minecraftUuid: typeof o["minecraftUuid"] === "string" && /^[0-9a-f-]{32,36}$/i.test(o["minecraftUuid"]) ? o["minecraftUuid"].toLowerCase() : null,
    minecraftVerified: o["minecraftVerified"] === true,
    eclats: typeof o["eclats"] === "number" && Number.isFinite(o["eclats"]) ? Math.max(0, Math.floor(o["eclats"])) : 0,
    premium: o["premium"] === true,
  };
}
function decodeMe(v: unknown): { user: AccountState["user"]; me: Me; expiresAt: string | null } {
  const o = obj(v);
  const user = decodeUser(o["user"]);
  const skins = Array.isArray(o["launcherSkins"]) ? o["launcherSkins"].filter((s): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(s)).slice(0, 500) : [];
  const mc = obj(o["minecraftSkin"]);
  const sha = typeof mc["sha256"] === "string" && /^[0-9a-f]{64}$/.test(mc["sha256"]) ? mc["sha256"] : "";
  const exp = str(obj(o["session"])["expiresAt"], 40);
  return {
    user,
    me: {
      launcherSkins: skins,
      // seulement des skins que ce compte possède
      codeSkins: (Array.isArray(o["codeSkins"]) ? o["codeSkins"].slice(0, 200) : []).flatMap((x) => decodeSkin(x) ?? []).filter((x) => skins.includes(x.id)),
      minecraftSkin: sha ? { url: `${WORKER_URL}/launcher/mcskin/textures/${sha}`, model: mc["model"] === "slim" ? "slim" : "classic", sha256: sha } : null,
      eclats: user?.eclats ?? 0,
    },
    expiresAt: exp && !Number.isNaN(Date.parse(exp)) ? new Date(exp).toISOString() : null,
  };
}

export class RelinkAccount {
  private saved: Saved | null = null;
  private loaded = false;
  private offlineFlag = false;
  private lastError: string | null = null;
  private buying = false;
  private pending: { server: Server; done: Promise<AccountState> } | null = null;

  constructor(private readonly d: AccountDeps) {}

  private get file(): string {
    return path.join(this.d.dataDir, "relink_session.bin");
  }
  private now(): number {
    return this.d.now ? this.d.now() : Date.now();
  }
  private fetcher(): typeof fetch {
    return (this.d.net?.fetch as unknown as typeof fetch | undefined) ?? fetch;
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await readFile(this.file);
      if (!this.d.secrets.isEncryptionAvailable()) return;
      const o = obj(JSON.parse(this.d.secrets.decryptString(raw)));
      const token = typeof o["token"] === "string" && /^[A-Za-z0-9._-]{20,4096}$/.test(o["token"]) ? o["token"] : "";
      const user = decodeUser(o["user"]);
      if (!token || !user) return;
      const meO = obj(o["me"]);
      this.saved = {
        token, user,
        expiresAt: typeof o["expiresAt"] === "string" ? o["expiresAt"] : null,
        me: o["me"] ? decodeMe({ user: o["user"], launcherSkins: meO["launcherSkins"], codeSkins: meO["codeSkins"], minecraftSkin: meO["minecraftSkin"] }).me : null,
        checkedAt: typeof o["checkedAt"] === "number" ? o["checkedAt"] : null,
        team: o["team"] === true,
      };
    } catch {
      this.saved = null; // pas de session, fichier illisible ou chiffré pour un autre compte Windows
    }
  }

  private async persist(): Promise<void> {
    if (!this.saved) {
      await rm(this.file, { force: true });
      return;
    }
    if (!this.d.secrets.isEncryptionAvailable()) return; // jamais en clair : la session reste en mémoire seulement
    await mkdir(this.d.dataDir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, this.d.secrets.encryptString(JSON.stringify(this.saved)));
    await rename(tmp, this.file);
  }

  private expired(): boolean {
    const e = this.saved?.expiresAt ? Date.parse(this.saved.expiresAt) : NaN;
    return Number.isFinite(e) && e <= this.now();
  }

  async state(): Promise<AccountState> {
    await this.load();
    if (this.saved && this.expired()) {
      this.saved = null;
      await this.persist().catch(() => undefined);
      this.lastError = "Ta session ReLink a expiré : reconnecte-toi.";
    }
    const s = this.saved;
    return {
      loggedIn: !!s,
      user: s?.user ?? null,
      expiresAt: s?.expiresAt ?? null,
      offline: this.offlineFlag,
      loginPending: !!this.pending,
      launcherSkins: s?.me?.launcherSkins ?? [],
      codeSkins: s?.me?.codeSkins ?? [],
      minecraftSkin: s?.me?.minecraftSkin ? { model: s.me.minecraftSkin.model, sha256: s.me.minecraftSkin.sha256 } : null,
      team: s?.team === true,
      persisted: this.d.secrets.isEncryptionAvailable(),
      error: this.lastError,
    };
  }

  /** Jeton de la session, pour les appels du processus principal seulement. */
  async token(): Promise<string | null> {
    await this.load();
    return this.saved && !this.expired() ? this.saved.token : null;
  }

  private async call(method: string, route: string, init: { body?: FormData; json?: unknown; auth?: boolean; timeout?: number } = {}): Promise<Obj> {
    const headers: Record<string, string> = { "User-Agent": this.d.userAgent, Accept: "application/json" };
    if (init.json !== undefined) headers["Content-Type"] = "application/json";
    if (init.auth) {
      const t = await this.token();
      if (!t) throw new AccountError("Connecte-toi à ReLink.");
      headers["Authorization"] = `Bearer ${t}`;
    }
    const url = checkUrl(`${WORKER_URL}${route}`, WORKER_HOSTS).href;
    let res: Response;
    try {
      const reqInit: RequestInit = { method, headers, redirect: "error", signal: AbortSignal.timeout(init.timeout ?? 15000) };
      const body = init.json !== undefined ? JSON.stringify(init.json) : init.body;
      if (body !== undefined) reqInit.body = body;
      res = await this.fetcher()(url, reqInit);
      this.offlineFlag = false;
    } catch (e) {
      this.offlineFlag = true;
      throw new AccountError(`Service ReLink injoignable (${e instanceof Error ? e.message : String(e)}).`);
    }
    const text = await res.text();
    if (text.length > MAX_JSON) throw new AccountError("Réponse ReLink trop volumineuse.");
    let data: Obj = {};
    try {
      data = obj(text ? JSON.parse(text) : {});
    } catch {
      data = {};
    }
    if (res.status === 401 && init.auth) {
      this.saved = null;
      await this.persist().catch(() => undefined);
      throw new AccountError("Ta session ReLink n'est plus valide (déconnectée depuis le site ou expirée) : reconnecte-toi.");
    }
    if (!res.ok) {
      const err = data["error"];
      const msg = typeof err === "string" ? err : str(obj(err)["message"], 200);
      throw new AccountError(msg ? str(msg, 300) : `Erreur ReLink (HTTP ${res.status}).`, { status: res.status, code: str(data["code"], 40), lockedUntil: str(data["lockedUntil"], 40), officialName: str(data["officialName"], 16) });
    }
    return data;
  }

  /**
   * Pseudo hors-ligne du compte ReLink, géré par le Worker : format, pseudo non pris par un compte Minecraft officiel,
   * unicité entre joueurs ReLink et verrou de 90 jours (horloge du serveur). Lève AccountError (data.code) en cas de refus.
   */
  async offline(method: "GET" | "PUT" | "DELETE", name?: string): Promise<{ name: string | null; changedAt: number | null; lockedUntil: number | null }> {
    const r = await this.call(method, "/launcher/me/offline", { auth: true, ...(method === "PUT" ? { json: { name } } : {}) });
    const o = obj(r["offline"]);
    const ms = (v: unknown): number | null => {
      const t = typeof v === "string" ? Date.parse(v) : NaN;
      return Number.isFinite(t) ? t : null;
    };
    return { name: isOfflineName(o["name"]) ? (o["name"] as string) : null, changedAt: ms(o["changedAt"]), lockedUntil: ms(o["lockedUntil"]) };
  }

  /** Amis, demandes reçues et envoyées (le Worker calcule le statut de chacun). */
  async friends(): Promise<{ friends: RawFriend[]; incoming: FriendBrief[]; outgoing: FriendBrief[] }> {
    const r = await this.call("GET", "/launcher/friends", { auth: true });
    const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.slice(0, 300).map(obj) : []);
    const brief = (o: Obj): FriendBrief | null => (typeof o["id"] === "string" && /^\d{5,25}$/.test(o["id"]) && typeof o["pseudo"] === "string" ? { id: o["id"], pseudo: str(o["pseudo"], 64) } : null);
    const friends: RawFriend[] = [];
    for (const o of list(r["friends"])) {
      const b = brief(o);
      if (!b) continue;
      const status = o["status"] === "online" || o["status"] === "away" ? o["status"] : "offline";
      const g = obj(o["game"]);
      const kindRaw = g["kind"];
      const kind = kindRaw === "event" || kindRaw === "pack" || kindRaw === "instance" ? kindRaw : null;
      const gid = typeof g["id"] === "string" && /^[\w.-]{1,64}$/.test(g["id"]) ? g["id"] : null;
      const game: RawFriend["game"] = status !== "offline" && kind && (kind === "instance" || gid)
  ? { kind, id: kind === "instance" ? null : gid, name: str(g["name"], 60), mc: str(g["mc"], 24), startedAt: typeof g["startedAt"] === "number" ? g["startedAt"] : 0 }
  : null;
      const mu = obj(o["music"]);
      const music = status !== "offline" && typeof mu["title"] === "string" && str(mu["title"], 100) ? { title: str(mu["title"], 100), artist: str(mu["artist"], 100), app: str(mu["app"], 40) } : null;
      const seen = typeof o["lastSeen"] === "string" ? Date.parse(o["lastSeen"]) : NaN;
      const chRaw = str(o["channel"] ?? o["ch"], 40);
      const sk = obj(o["streak"]);
      const skX = streakExtra({ ...sk, todaySeconds: 0 }, (v, max = 1e6) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0));
      const skN = skX.status === "broken" ? 0 : typeof sk["current"] === "number" && Number.isFinite(sk["current"]) ? Math.max(0, Math.min(10000, Math.floor(sk["current"]))) : 0;
      const skToday = sk["validatedToday"] === true || skX.status === "validated";
      const fst = decodeFriendStats(o["stats"]);
      const grade = decodeGradeBadge(o["grade"]);
      friends.push({ ...b, ...(/^[A-Za-z0-9_]{1,40}$/.test(chRaw) ? { channel: chRaw } : {}), ...(skN > 0 ? { streak: { current: skN, validatedToday: skToday } } : {}), ...(fst ? { stats: fst } : {}), ...(grade ? { grade } : {}), minecraftName: typeof o["minecraftName"] === "string" ? str(o["minecraftName"], 16) || null : null, status, game, music, lastSeen: Number.isFinite(seen) ? seen : null });
    }
    return { friends, incoming: list(r["incoming"]).map(brief).filter((x): x is FriendBrief => !!x), outgoing: list(r["outgoing"]).map(brief).filter((x): x is FriendBrief => !!x) };
  }

  async friendRequest(pseudo: string): Promise<{ accepted: boolean; pseudo: string }> {
    const r = await this.call("POST", "/launcher/friends/requests", { auth: true, json: { pseudo } });
    return { accepted: r["accepted"] === true, pseudo };
  }

  async friendAccept(id: string): Promise<void> {
    await this.call("POST", `/launcher/friends/requests/${id}/accept`, { auth: true });
  }

  async friendRemove(id: string): Promise<void> {
    await this.call("DELETE", `/launcher/friends/${id}`, { auth: true }); // retire un ami, refuse une demande reçue ou annule une demande envoyée
  }

  /** Signal « en jeu » (une fois par minute) : fait avancer la série de jours de jeu. */
  async playTick(): Promise<void> {
    await this.call("POST", "/launcher/me/playtick", { auth: true, timeout: 8000 });
  }

  /** Résumé de ses statistiques de jeu, montré aux amis seulement si la série est partagée (module du Worker). */
  async putStats(s: FriendStats): Promise<void> {
    await this.call("PUT", "/launcher/me/stats", { auth: true, json: s, timeout: 8000 });
  }

  /** Montrer ou non sa série de jours de jeu à ses amis. */
  async streakShare(share: boolean): Promise<void> {
    await this.call("PUT", "/launcher/me/streak", { auth: true, json: { share } });
  }

  /** Signal de présence (voir friendsPresence.ts). */
  async presencePut(body: { idleMs: number; game: { kind: string; id: string | null; name: string; mc: string } | null; music?: { title: string; artist: string; app: string } | null }): Promise<void> {
    await this.call("PUT", "/launcher/me/presence", { auth: true, json: body, timeout: 8000 });
  }

  async presenceClear(): Promise<void> {
    await this.call("DELETE", "/launcher/me/presence", { auth: true, timeout: 3000 });
  }

  /** Relit le compte (skins possédés, skin Minecraft). Hors ligne : garde ce qui était connu. */
  async refresh(): Promise<AccountState> {
    await this.load();
    if (!this.saved) return this.state();
    try {
      const d = decodeMe(await this.call("GET", "/launcher/me", { auth: true }));
      // rôle : service séparé, facultatif (en cas d'échec, on garde ce qui était connu)
      const role = await this.call("GET", "/site/me", { auth: true, timeout: 8000 }).catch(() => null);
      if (this.saved && role) this.saved.team = role["isAdmin"] === true;
      if (this.saved && d.user) {
        this.saved = { ...this.saved, user: d.user, me: d.me, expiresAt: d.expiresAt ?? this.saved.expiresAt, checkedAt: this.now() };
        await this.persist().catch(() => undefined);
      }
      this.lastError = null;
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
    }
    return this.state();
  }

  /** Connexion par Discord. Renvoie quand le joueur a accepté (ou refusé, ou après 5 min). */
  async login(): Promise<AccountState> {
    if (this.pending) return this.pending.done;
    this.lastError = null;
    let cfg: Obj;
    try {
      cfg = await this.call("GET", "/launcher/auth/config");
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      return this.state();
    }
    const clientId = typeof cfg["clientId"] === "string" && /^\d{5,25}$/.test(cfg["clientId"]) ? cfg["clientId"] : "";
    if (!clientId || cfg["redirectUri"] !== REDIRECT_URI) {
      this.lastError = "Configuration de connexion ReLink inattendue : connexion annulée.";
      return this.state();
    }
    const state = randomBytes(24).toString("hex");
    let settle!: (v: { code: string } | { error: string }) => void;
    const got = new Promise<{ code: string } | { error: string }>((r) => (settle = r));
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? "/", `http://127.0.0.1:${CALLBACK_PORT}`);
      const page = (ok: boolean, msg: string) => {
        res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
        res.end(`<!doctype html><meta charset="utf-8"><title>ReLaunch</title><body style="font:16px system-ui;background:#0b0f14;color:#e5e7eb;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h1 style="font-size:20px">${ok ? "Connexion réussie" : "Connexion annulée"}</h1><p>${msg}</p></div></body>`);
      };
      if (req.method !== "GET" || u.pathname !== "/relaunch/callback") {
        res.writeHead(404).end();
        return;
      }
      if (u.searchParams.get("state") !== state) {
        page(false, "Demande inconnue : recommence la connexion depuis ReLaunch.");
        return;
      }
      const code = u.searchParams.get("code") ?? "";
      if (!/^[A-Za-z0-9_-]{10,100}$/.test(code)) {
        page(false, "Discord n'a pas donné l'accord. Tu peux fermer cet onglet.");
        settle({ error: "Connexion refusée sur Discord." });
        return;
      }
      page(true, "Tu peux fermer cet onglet et revenir dans ReLaunch.");
      settle({ code });
    });
    const done = (async (): Promise<AccountState> => {
      try {
        await new Promise<void>((resolve, reject) => {
          server.once("error", (e: NodeJS.ErrnoException) => reject(new AccountError(e.code === "EADDRINUSE" ? `Le port ${CALLBACK_PORT} est déjà utilisé sur cet ordinateur : ferme l'autre ReLaunch ou le programme qui l'occupe, puis réessaie.` : e.message)));
          server.listen(CALLBACK_PORT, "127.0.0.1", () => resolve());
        });
        const q = new URLSearchParams({ client_id: clientId, response_type: "code", redirect_uri: REDIRECT_URI, scope: "identify", state, prompt: "none" });
        await this.d.openExternal(`${AUTHORIZE}?${q}`);
        const timer = new Promise<{ error: string }>((r) => setTimeout(() => r({ error: "Connexion abandonnée (5 minutes sans réponse)." }), LOGIN_TIMEOUT_MS).unref());
        const r = await Promise.race([got, timer]);
        if ("error" in r) throw new AccountError(r.error);
        const auth = await this.call("POST", "/launcher/auth/discord", { json: { code: r.code } });
        const token = typeof auth["access_token"] === "string" && /^[A-Za-z0-9._-]{20,4096}$/.test(auth["access_token"]) ? auth["access_token"] : "";
        const user = decodeUser(auth["user"]);
        if (!token || !user) throw new AccountError("Réponse de connexion ReLink invalide.");
        this.saved = { token, user, expiresAt: null, me: null, checkedAt: null, team: false };
        await this.persist();
        return await this.refresh();
      } catch (e) {
        this.lastError = e instanceof Error ? e.message : String(e);
        return this.state();
      } finally {
        server.close();
        this.pending = null;
      }
    })();
    this.pending = { server, done };
    return done;
  }

  async logout(): Promise<AccountState> {
    await this.load();
    if (this.saved) await this.call("POST", "/launcher/auth/logout", { auth: true, timeout: 8000 }).catch(() => undefined); // révoque la session côté ReLink si possible
    this.saved = null;
    this.lastError = null;
    await this.persist().catch(() => undefined);
    return this.state();
  }

  /** Envoie le skin Minecraft (PNG 64 × 64 ou 64 × 32) ; vérifié ici puis par le Worker. */
  async uploadMinecraftSkin(png: Buffer, model: "classic" | "slim"): Promise<AccountState> {
    const bad = checkSkinPng(png);
    if (bad) throw new AccountError(bad);
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "skin.png");
    form.append("model", model === "slim" ? "slim" : "classic");
    await this.call("PUT", "/launcher/me/mcskin", { auth: true, body: form });
    return this.refresh();
  }

  async removeMinecraftSkin(): Promise<AccountState> {
    await this.call("DELETE", "/launcher/me/mcskin", { auth: true });
    return this.refresh();
  }

  /** Image du skin Minecraft actuel, en data: (l'interface ne charge aucune image distante). */
  async minecraftSkinImage(): Promise<string | null> {
    await this.load();
    const s = this.saved?.me?.minecraftSkin;
    if (!s) return null;
    try {
      const res = await this.fetcher()(checkUrl(s.url, WORKER_HOSTS).href, { redirect: "error", signal: AbortSignal.timeout(10000), headers: { "User-Agent": this.d.userAgent } });
      if (!res.ok) throw new HttpError(s.url, res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MC_SKIN_MAX || checkSkinPng(buf)) return null;
      return `data:image/png;base64,${buf.toString("base64")}`;
    } catch {
      return null;
    }
  }

  /** Identifiant public de l'application Microsoft de WeCraft (annoncé par le Worker, gardé en mémoire). */
  private msClient: string | null | undefined;
  async microsoftClientId(): Promise<string | null> {
    if (this.msClient !== undefined) return this.msClient;
    const cfg = await this.call("GET", "/launcher/auth/config");
    const id = typeof cfg["microsoftClientId"] === "string" && /^[0-9a-f-]{36}$/i.test(cfg["microsoftClientId"]) ? cfg["microsoftClientId"] : null;
    this.msClient = id;
    return id;
  }

  /** Lie le compte Minecraft officiel : le Worker vérifie le jeton chez Mojang, puis l'oublie. */
  async linkMinecraft(minecraftToken: string): Promise<AccountState> {
    await this.call("POST", "/launcher/me/minecraft", { auth: true, json: { minecraftToken } });
    return this.refresh();
  }

  /** Achat d'un skin du launcher en Éclats (débit fait par le Worker, de façon atomique). */
  async buySkin(skinId: string): Promise<{ state: AccountState; message: string }> {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(skinId)) throw new AccountError("Skin inconnu.");
    const r = await this.call("POST", `/launcher/skins/${encodeURIComponent(skinId)}/buy`, { auth: true, json: {} });
    const spent = typeof r["spent"] === "number" ? r["spent"] : 0;
    const left = typeof r["eclats"] === "number" ? r["eclats"] : null;
    return { state: await this.refresh(), message: `Skin débloqué pour ${spent} éclats${left !== null ? ` (il t'en reste ${left})` : ""}.` };
  }

  /** Boutique : articles visibles par tous, et achats du joueur s'il est connecté. */
  async shop(): Promise<ShopState> {
    try {
      const logged = !!(await this.token());
      const [items, purchases] = await Promise.all([
        this.call("GET", "/shop").then(decodeShop),
        logged ? this.call("GET", "/shop/purchases/me", { auth: true }).then(decodePurchases, () => null) : null, // achats illisibles : la boutique reste affichée
      ]);
      return { ok: true, error: null, items, purchases };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), items: [], purchases: null };
    }
  }

  /** Achat d'un article. Le Worker revérifie tout et débite ; ici, on refuse seulement si le prix n'est plus celui affiché. */
  async buyItem(id: number, quantity: number, total: number): Promise<{ state: AccountState; message: string }> {
    if (!Number.isSafeInteger(id) || id < 1) throw new AccountError("Article inconnu.");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > SHOP_MAX_QTY) throw new AccountError(`Quantité invalide (1 à ${SHOP_MAX_QTY}).`);
    if (this.buying) throw new AccountError("Un achat est déjà en cours.");
    this.buying = true;
    try {
      const item = decodeShop(await this.call("GET", "/shop")).find((x) => x.id === id);
      if (!item) throw new AccountError("Cet article n'est plus en vente.");
      if (item.price * quantity !== total) throw new AccountError("Le prix vient de changer : vérifie-le avant d'acheter.");
      let r: Obj;
      try {
        r = await this.call("POST", `/shop/${id}/purchase`, { auth: true, json: { quantity } });
      } catch (e) {
        // sans réponse, l'achat a pu passer quand même : ne pas pousser le joueur à payer deux fois
        if (this.offlineFlag) throw new AccountError("Pas de réponse de ReLink : regarde « Mes achats » avant de réessayer.");
        throw e;
      }
      const spent = typeof r["spent"] === "number" ? r["spent"] : total;
      const left = typeof r["balance"] === "number" ? r["balance"] : null;
      const message = `Achat enregistré : ${item.name}${quantity > 1 ? ` × ${quantity}` : ""} pour ${spent} éclats${left !== null ? ` (il t'en reste ${left})` : ""}.`;
      return { state: await this.refresh(), message };
    } finally {
      this.buying = false;
    }
  }

  /** Code de déblocage (12 lettres et chiffres). */
  async redeemCode(code: string): Promise<{ state: AccountState; skinId: string; skinName: string }> {
    const c = String(code).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c.length !== 12) throw new AccountError("Code invalide (12 lettres et chiffres, ex. ABCD-EFGH-JKLM).");
    const r = await this.call("POST", "/launcher/skins/redeem", { auth: true, json: { code: c } });
    const skinId = typeof r["skinId"] === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(r["skinId"]) ? r["skinId"] : "";
    return { state: await this.refresh(), skinId, skinName: str(r["skinName"], 60) || skinId };
  }

  /** Grades : liste, progression et attribution viennent du Worker (module relink-grades.js). */
  async grades(): Promise<GradesState> {
    await this.load();
    if (!this.saved) return { ok: false, error: "Connecte-toi à ReLink pour voir tes grades.", grades: [], equipped: null };
    try {
      const r = await this.call("GET", "/launcher/me/grades", { auth: true });
      return { ok: true, error: null, ...decodeGrades(r) };
    } catch (e) {
      const missing = e instanceof AccountError && e.data["status"] === 404; // module pas encore installé
      return { ok: false, error: missing ? "Les grades arrivent bientôt." : e instanceof Error ? e.message : String(e), grades: [], equipped: null };
    }
  }

  /** Grade affiché à côté du pseudo (null : aucun). */
  async equipGrade(id: string | null): Promise<void> {
    if (id !== null && !GRADE_ID.test(id)) throw new AccountError("Grade invalide.");
    await this.call("PUT", "/launcher/me/grades", { auth: true, json: { equipped: id } });
  }

  /** Cadeaux pas encore ouverts ; liste vide si pas connecté, hors ligne ou module absent du Worker. */
  async gifts(): Promise<Gift[]> {
    await this.load();
    if (!this.saved) return [];
    return this.call("GET", "/launcher/me/gifts", { auth: true }).then(decodeGifts, () => []);
  }
  async openGift(id: string): Promise<void> {
    if (!GIFT_ID.test(id)) throw new AccountError("Cadeau invalide.");
    await this.call("POST", `/launcher/me/gifts/${id}/open`, { auth: true, json: {} });
  }

  /** Avantages & Quêtes : liste lue sur ReLink (données du serveur, rien n'est calculé ici). */
  async quests(): Promise<QuestsState> {
    await this.load();
    if (!this.saved) return { ok: false, error: "Connecte-toi à ReLink pour voir tes quêtes.", quests: [], streak: null };
    try {
      const r = await this.call("GET", "/launcher/quests", { auth: true });
      const num = (v: unknown, max = 1e9) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
      const quests: Quest[] = (Array.isArray(r["quests"]) ? (r["quests"] as unknown[]) : []).slice(0, 200).flatMap((q0): Quest[] => {
        const q = obj(q0);
        const id = typeof q["id"] === "string" && /^[A-Za-z0-9_:-]{1,100}$/.test(q["id"]) ? q["id"] : "";
        const cat = q["category"] === "streak" || q["category"] === "event" ? q["category"] : "general";
        if (!id) return [];
        const ev = typeof q["event"] === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(q["event"]) ? q["event"] : null;
        return [{ id, category: cat, event: ev, title: str(q["title"], 120) || id, desc: str(q["desc"], 600), reward: num(q["reward"], 1e6), done: q["done"] === true, claimed: q["claimed"] === true }];
      });
      const s = obj(r["streak"]);
      const streak = r["streak"]
        ? {
            current: num(s["current"], 10000),
            longest: num(s["longest"], 10000),
            lastValidDate: typeof s["lastValidDate"] === "string" ? str(s["lastValidDate"], 40) : null,
            days: num(s["days"], 10000),
            dailyReward: num(s["dailyReward"], 1e6),
            milestones: (Array.isArray(s["milestones"]) ? (s["milestones"] as unknown[]) : []).slice(0, 50).map((m) => ({ day: num(obj(m)["day"], 10000), bonus: num(obj(m)["bonus"], 1e6) })),
            ...streakExtra(s, num),
          }
        : null;
      if (streak && streak.status === "broken") streak.current = 0; // série perdue : repartira à 1 au prochain jour validé
      if (r["reward"]) await this.refresh().catch(() => undefined); // récompense versée à l'instant : solde d'Éclats à jour
      return { ok: true, error: null, quests, streak };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), quests: [], streak: null };
    }
  }

  /** Skins du launcher que le joueur possède (offerts, gagnés), d'après le dernier état connu. */
  async owns(skinId: string): Promise<boolean> {
    await this.load();
    return !!this.saved?.me?.launcherSkins.includes(skinId);
  }
}

const GRADE_ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const GIFT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const GIFT_KINDS: readonly string[] = ["skin", "grade", "eclats", "shop", "cosmetic"];
/** Réponse de GET /launcher/me/gifts : chaque champ revérifié, cadeau abîmé ignoré. */
export function decodeGifts(v: unknown): Gift[] {
  const l = obj(v)["gifts"];
  return (Array.isArray(l) ? (l as unknown[]) : []).slice(0, 20).flatMap((x): Gift[] => {
    const o = obj(x);
    const id = typeof o["id"] === "string" && GIFT_ID.test(o["id"]) ? o["id"] : "";
    const kind = typeof o["kind"] === "string" && GIFT_KINDS.includes(o["kind"]) ? (o["kind"] as Gift["kind"]) : null;
    const ref = typeof o["ref"] === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(o["ref"]) ? o["ref"] : "";
    const name = str(o["name"], 80);
    if (!id || !kind || !ref || !name) return [];
    const n = o["amount"];
    return [{ id, kind, ref, name, detail: str(o["detail"], 30), amount: typeof n === "number" && Number.isFinite(n) ? Math.max(1, Math.min(1e9, Math.floor(n))) : 1, from: str(o["from"], 40) || "L'équipe ReLaunch", message: str(o["message"], 140), image: decodeGradeBadge({ id: "cadeau", name, image: o["image"] })?.image ?? null }];
  });
}
const GRADE_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Grade affiché : identifiant, nom, image PNG en data: de taille limitée (rien d'autre n'est accepté). */
export function decodeGradeBadge(v: unknown): GradeBadge | null {
  const o = obj(v);
  const id = typeof o["id"] === "string" && GRADE_ID.test(o["id"]) ? o["id"] : "";
  const name = str(o["name"], 40);
  if (!id || !name) return null;
  const img = o["image"];
  return { id, name, image: typeof img === "string" && img.length <= 4096 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(img) ? img : null };
}
/** Réponse de GET /launcher/me/grades : chaque champ revérifié, fiche abîmée ignorée. */
export function decodeGrades(v: unknown): { grades: Grade[]; equipped: string | null } {
  const o = obj(v);
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.min(1e9, Math.floor(x))) : 0);
  const grades = (Array.isArray(o["grades"]) ? (o["grades"] as unknown[]) : []).slice(0, 60).flatMap((x): Grade[] => {
    const badge = decodeGradeBadge(x);
    if (!badge) return [];
    const g = obj(x);
    const w = obj(g["window"]);
    const p = obj(g["progress"]);
    const day = (d: unknown) => (typeof d === "string" && GRADE_DAY.test(d) ? d : "");
    const at = typeof g["earnedAt"] === "string" ? Date.parse(g["earnedAt"]) : NaN;
    return [
      {
        ...badge,
        desc: str(g["desc"], 200),
        kind: g["kind"] === "play" || g["kind"] === "age" ? g["kind"] : "code",
        window: day(w["from"]) && day(w["to"]) ? { from: day(w["from"]), to: day(w["to"]), state: w["state"] === "soon" || w["state"] === "over" ? w["state"] : "open" } : null,
        progress: num(p["goal"]) > 0 ? { value: Math.min(num(p["value"]), num(p["goal"])), goal: num(p["goal"]), unit: p["unit"] === "days" ? "days" : "seconds" } : null,
        earnedAt: Number.isFinite(at) ? new Date(at).toISOString() : null,
      },
    ];
  });
  const eq = o["equipped"];
  return { grades, equipped: typeof eq === "string" && grades.some((g) => g.id === eq && g.earnedAt) ? eq : null };
}

/** Statistiques partagées par un ami : nombres bornés, 3 modpacks au plus ; null si absentes ou abîmées. */
export function decodeFriendStats(v: unknown): FriendStats | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const n = (x: unknown, max = 1e10) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.min(max, Math.floor(x)) : 0);
  const top = (Array.isArray(o["top"]) ? (o["top"] as unknown[]) : []).slice(0, 10).flatMap((t) => {
    const r = (typeof t === "object" && t !== null ? t : {}) as Record<string, unknown>;
    const name = typeof r["name"] === "string" ? r["name"].replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80) : "";
    return name ? [{ name, seconds: n(r["seconds"]) }] : [];
  }).slice(0, 3);
  const s: FriendStats = { totalSeconds: n(o["totalSeconds"]), daysPlayed: n(o["daysPlayed"], 100000), launches: n(o["launches"], 1e7), sessions: n(o["sessions"], 1e7), longestSeconds: n(o["longestSeconds"], 86400 * 30), instances: n(o["instances"], 10000), top, updatedAt: typeof o["updatedAt"] === "string" ? o["updatedAt"].slice(0, 40) : null };
  return s.launches || s.totalSeconds ? s : null;
}

/** Jour (AAAA-MM-JJ) à l'heure de Paris, comme le Worker. */
export function parisDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}
const dayNum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;

/**
 * Champs détaillés de la série. Le Worker peut ne pas donner l'état (« status ») : il est alors déduit ici du
 * dernier jour validé et des gels (même règle que le Worker). Sans aucun champ détaillé (très ancien Worker) : rien.
 */
export function streakExtra(s: Obj, num: (v: unknown, max?: number) => number, now = Date.now()): Partial<NonNullable<QuestsState["streak"]>> {
  if (typeof s["status"] !== "string" && typeof s["todaySeconds"] !== "number") return {};
  let st = s["status"];
  const freezes = num(s["freezes"], 20);
  let missed = num(s["missedDays"], 10000);
  if (typeof st !== "string") {
    const lv = typeof s["lastValidDate"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s["lastValidDate"]) ? s["lastValidDate"] : null;
    if (!lv) st = "none";
    else {
      const gap = dayNum(parisDay(now)) - dayNum(lv);
      missed = Math.max(0, gap - 1);
      st = gap <= 0 ? "validated" : missed === 0 ? "pending" : missed <= freezes ? "frozen" : "broken";
    }
  }
  const status = st === "validated" || st === "pending" || st === "frozen" || st === "broken" ? st : "none";
  const nm = obj(s["nextMilestone"]);
  return {
    status,
    validatedToday: s["validatedToday"] === true || status === "validated",
    todaySeconds: num(s["todaySeconds"], 86400),
    requiredSeconds: num(s["requiredSeconds"], 86400) || 900,
    freezes,
    freezeMax: num(s["freezeMax"], 20) || 2,
    freezeEvery: num(s["freezeEvery"], 365) || 7,
    missedDays: missed,
    nextMilestone: s["nextMilestone"] ? { day: num(nm["day"], 10000), bonus: num(nm["bonus"], 1e6) } : null,
    share: s["share"] !== false,
  };
}

/** PNG 64 × 64 (ou ancien format 64 × 32), 64 Ko maximum. null = valide, sinon le message d'erreur. */
export function checkSkinPng(b: Buffer): string | null {
  if (b.length > MC_SKIN_MAX) return "Image trop lourde (64 Ko maximum).";
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 33 || !sig.every((x, i) => b[i] === x) || b.toString("latin1", 12, 16) !== "IHDR") return "Le fichier doit être une image PNG.";
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (!(w === 64 && (h === 64 || h === 32))) return `Un skin Minecraft fait 64 × 64 pixels (reçu ${w} × ${h}).`;
  return null;
}
