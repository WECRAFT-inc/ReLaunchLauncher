// Skins Minecraft du joueur gardés sur ce PC (.wecraft/player_skins) : il en ajoute plusieurs et coche celui à porter.
// Équiper = envoyer l'image à ReLink (même envoi que Réglages > Compte). Le skin équipé est celui annoncé par le compte.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PlayerSkin } from "../../shared/api";
import { checkSkinPng } from "../relink/account";

export const PLAYER_SKINS_MAX = 50;
type Model = "classic" | "slim";
interface Entry {
  /** SHA-256 de l'image, aussi son nom de fichier. */
  id: string;
  name: string;
  model: Model;
  /** Empreinte annoncée par le compte après l'envoi, si elle diffère de `id`. */
  sent?: string;
}
export interface PlayerSkinsDeps {
  dataDir: string;
  /** Bras fins d'après les pixels du skin. */
  isSlim: (png: Buffer) => boolean;
  /** Skin actuel du compte ReLink. */
  current: () => Promise<{ sha256: string; model: Model } | null>;
  currentImage: () => Promise<string | null>;
  /** Envoie le skin ; renvoie l'empreinte annoncée ensuite par le compte. */
  send: (png: Buffer, model: Model) => Promise<string | null>;
}
export class PlayerSkinError extends Error {}

const SHA = /^[0-9a-f]{64}$/;
const isModel = (m: unknown): m is Model => m === "slim" || m === "classic";
const cleanName = (s: unknown): string =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 60);

export class PlayerSkins {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly d: PlayerSkinsDeps) {}

  private get dir(): string {
    return path.join(this.d.dataDir, "player_skins");
  }
  private file(id: string): string {
    return path.join(this.dir, `${id}.png`);
  }
  /** Une opération à la fois : deux clics rapides n'écrasent pas la liste. */
  private run<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f, f);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async read(): Promise<Entry[]> {
    let raw: string;
    try {
      raw = await readFile(path.join(this.dir, "index.json"), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new PlayerSkinError("La liste de tes skins est illisible."); // ne pas l'écraser par une liste vide
    }
    let v: unknown;
    try {
      v = JSON.parse(raw);
    } catch {
      await rename(path.join(this.dir, "index.json"), path.join(this.dir, `index.invalide-${Date.now()}.json`)).catch(() => undefined);
      return [];
    }
    const seen = new Set<string>();
    return (Array.isArray(v) ? v : []).flatMap((x): Entry[] => {
      const o = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
      const id = typeof o["id"] === "string" && SHA.test(o["id"]) ? o["id"] : "";
      if (!id || seen.has(id)) return [];
      seen.add(id);
      return [{ id, name: cleanName(o["name"]) || "Skin", model: isModel(o["model"]) ? o["model"] : "classic", ...(typeof o["sent"] === "string" && SHA.test(o["sent"]) ? { sent: o["sent"] } : {}) }];
    });
  }
  private async write(list: Entry[]): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const f = path.join(this.dir, "index.json");
    await writeFile(`${f}.tmp`, JSON.stringify(list, null, 1));
    await rename(`${f}.tmp`, f);
  }
  private async png(id: string): Promise<Buffer | null> {
    const b = await readFile(this.file(id)).catch(() => null);
    return b && !checkSkinPng(b) && createHash("sha256").update(b).digest("hex") === id ? b : null;
  }
  private async put(list: Entry[], png: Buffer, name: string, model?: Model): Promise<Entry> {
    const id = createHash("sha256").update(png).digest("hex");
    const old = list.find((e) => e.id === id);
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.file(id), png);
    if (old) return old;
    const e: Entry = { id, name: cleanName(name) || "Skin", model: model ?? (this.d.isSlim(png) ? "slim" : "classic") };
    list.push(e);
    return e;
  }

  /** Liste affichée. Le skin déjà porté par le compte y est ajouté s'il n'y est pas, pour ne pas le perdre en changeant. */
  list(): Promise<PlayerSkin[]> {
    return this.run(async () => {
      const list = await this.read();
      const before = JSON.stringify(list);
      const cur = await this.d.current().catch(() => null);
      let on = cur ? list.find((e) => e.id === cur.sha256 || e.sent === cur.sha256) : undefined;
      if (cur && !on) {
        const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec((await this.d.currentImage().catch(() => null)) ?? "");
        const png = m ? Buffer.from(m[1]!, "base64") : null;
        if (png && !checkSkinPng(png)) {
          on = await this.put(list, png, "Mon skin actuel", cur.model);
          if (on.id !== cur.sha256) on.sent = cur.sha256;
        }
      }
      if (cur && on) on.model = cur.model; // modèle changé depuis les réglages ou le site
      if (JSON.stringify(list) !== before) await this.write(list);
      const out: PlayerSkin[] = [];
      for (const e of list) {
        const png = await this.png(e.id);
        if (png) out.push({ id: e.id, name: e.name, model: e.model, equipped: e === on, image: `data:image/png;base64,${png.toString("base64")}` });
      }
      return out;
    });
  }

  /** Ajoute des fichiers PNG choisis par le joueur (copiés : les originaux peuvent être déplacés ensuite). */
  add(files: string[]): Promise<{ added: number; errors: string[] }> {
    return this.run(async () => {
      const list = await this.read();
      const errors: string[] = [];
      let added = 0;
      for (const f of files.slice(0, PLAYER_SKINS_MAX)) {
        const base = path.basename(f);
        try {
          const st = await stat(f);
          if (!st.isFile() || st.size > 64 * 1024) throw new PlayerSkinError("Image trop lourde (64 Ko maximum).");
          const png = await readFile(f);
          const bad = checkSkinPng(png);
          if (bad) throw new PlayerSkinError(bad);
          const n = list.length;
          if (n >= PLAYER_SKINS_MAX) throw new PlayerSkinError(`${PLAYER_SKINS_MAX} skins au plus : supprimes-en un d'abord.`);
          await this.put(list, png, base.replace(/\.png$/i, ""));
          if (list.length > n) added++;
          else errors.push(`${base} : déjà dans ta liste.`);
        } catch (e) {
          errors.push(`${base} : ${e instanceof PlayerSkinError ? e.message : "fichier illisible."}`);
        }
      }
      if (added) await this.write(list);
      return { added, errors };
    });
  }

  /** Équipe un skin de la liste ; `model` change aussi la largeur des bras. */
  equip(id: string, model?: Model): Promise<void> {
    return this.run(async () => {
      const list = await this.read();
      const e = list.find((x) => x.id === id);
      const png = e ? await this.png(e.id) : null;
      if (!e || !png) throw new PlayerSkinError("Ce skin n'est plus sur ton PC.");
      const m = model ?? e.model;
      const sha = await this.d.send(png, m);
      e.model = m;
      if (sha && sha !== e.id) e.sent = sha;
      else delete e.sent;
      await this.write(list);
    });
  }

  /** Largeur des bras d'un skin pas encore équipé (sinon : equip avec le modèle voulu). */
  setModel(id: string, model: Model): Promise<void> {
    return this.run(async () => {
      const list = await this.read();
      const e = list.find((x) => x.id === id);
      if (!e) throw new PlayerSkinError("Ce skin n'est plus sur ton PC.");
      e.model = model;
      await this.write(list);
    });
  }

  remove(id: string): Promise<void> {
    return this.run(async () => {
      const list = await this.read();
      const e = list.find((x) => x.id === id);
      if (!e) return;
      const cur = await this.d.current().catch(() => null);
      if (cur && (cur.sha256 === e.id || cur.sha256 === e.sent)) throw new PlayerSkinError("Équipe un autre skin avant de supprimer celui-ci.");
      await this.write(list.filter((x) => x !== e));
      await rm(this.file(e.id), { force: true });
    });
  }
}
