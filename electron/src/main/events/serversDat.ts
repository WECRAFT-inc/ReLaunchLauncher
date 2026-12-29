// Page « Multijoueur » d'une instance d'event : le serveur de l'event y est inscrit d'avance (servers.dat).
//
// servers.dat est un fichier NBT non compressé : { servers: [ { name, ip, … }, … ] }. Seule l'entrée de l'event est
// écrite ; les serveurs ajoutés par le joueur sont recopiés octet pour octet. L'adresse vient toujours du catalogue
// ReLink, jamais de l'interface.
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX = 5 * 1024 * 1024;
const COMPOUND = 10;
const LIST = 9;
const STRING = 8;

/** Fin d'une valeur NBT qui commence à `p` (exception si le fichier est abîmé). */
function skip(b: Buffer, type: number, p: number, depth = 0): number {
  if (depth > 64) throw new Error("NBT trop profond");
  const need = (n: number) => {
    if (n < 0 || p + n > b.length) throw new Error("NBT tronqué");
    return p + n;
  };
  switch (type) {
    case 1:
      return need(1);
    case 2:
      return need(2);
    case 3:
    case 5:
      return need(4);
    case 4:
    case 6:
      return need(8);
    case 7:
      return need(4 + b.readInt32BE(p));
    case STRING:
      return need(2 + b.readUInt16BE(p));
    case LIST: {
      const t = b.readUInt8(p);
      const n = b.readInt32BE(p + 1);
      p = need(5);
      if (t === 0 && n > 0) throw new Error("NBT invalide");
      for (let i = 0; i < n; i++) p = skip(b, t, p, depth + 1);
      return p;
    }
    case COMPOUND: {
      for (;;) {
        const t = b.readUInt8(p);
        if (t === 0) return p + 1;
        p = skip(b, STRING, p + 1, depth + 1);
        p = skip(b, t, p, depth + 1);
      }
    }
    case 11:
      return need(4 + 4 * b.readInt32BE(p));
    case 12:
      return need(4 + 8 * b.readInt32BE(p));
    default:
      throw new Error("NBT inconnu");
  }
}

interface Tag {
  type: number;
  name: string;
  /** Balise entière (type, nom, valeur). */
  raw: Buffer;
  value: Buffer;
}
/** Balises d'un objet NBT ; renvoie aussi la position après sa fin. */
function tags(b: Buffer, p: number): { list: Tag[]; end: number } {
  const list: Tag[] = [];
  for (;;) {
    const type = b.readUInt8(p);
    if (type === 0) return { list, end: p + 1 };
    const v = skip(b, STRING, p + 1);
    const end = skip(b, type, v);
    list.push({ type, name: b.toString("utf8", p + 3, v), raw: b.subarray(p, end), value: b.subarray(v, end) });
    p = end;
  }
}
const str = (s: string): Buffer => {
  const t = Buffer.from(s, "utf8");
  const n = Buffer.alloc(2);
  n.writeUInt16BE(t.length);
  return Buffer.concat([n, t]);
};
const strTag = (name: string, value: string) => Buffer.concat([Buffer.from([STRING]), str(name), str(value)]);
const text = (list: Tag[], name: string): string => {
  const t = list.find((x) => x.name === name && x.type === STRING);
  return t ? t.value.toString("utf8", 2) : "";
};

export interface ServerEntry {
  name: string;
  /** « domaine[:port] ». */
  ip: string;
}

/**
 * Contenu de servers.dat avec le serveur de l'event en premier. `old` : fichier actuel, ou null.
 * Une ancienne entrée du même nom (adresse changée dans le panel) est remplacée. Renvoie null si rien ne change.
 */
export function withServer(old: Buffer | null, s: ServerEntry): Buffer | null {
  // Java écrit les caractères hors du plan de base autrement que l'UTF-8 : ils sont retirés du nom affiché
  const name = s.name.replace(/[\u0000-\u001f\u007f§]|[\ud800-\udfff]/g, "").trim().slice(0, 60) || "Event ReLaunch";
  let rest: Buffer[] = [];
  let entries: { list: Tag[]; raw: Buffer }[] = [];
  if (old) {
    if (old.readUInt8(0) !== COMPOUND) throw new Error("NBT invalide");
    const root = tags(old, skip(old, STRING, 1)).list;
    rest = root.filter((t) => t.name !== "servers").map((t) => t.raw);
    const servers = root.find((t) => t.name === "servers" && t.type === LIST);
    if (servers && servers.value.readUInt8(0) === COMPOUND) {
      const n = servers.value.readInt32BE(1);
      let p = 5;
      for (let i = 0; i < n; i++) {
        const c = tags(servers.value, p);
        entries.push({ list: c.list, raw: servers.value.subarray(p, c.end) });
        p = c.end;
      }
    }
  }
  const same = (e: { list: Tag[] }) => text(e.list, "ip").toLowerCase() === s.ip.toLowerCase();
  const first = entries[0];
  if (first && same(first) && text(first.list, "name") === name && !entries.slice(1).some(same)) return null;
  const known = entries.find(same);
  // icône et accord sur le pack de ressources du serveur gardés ; « hidden » retiré, sinon Minecraft ne l'affiche pas
  const kept = (known?.list ?? []).filter((t) => t.name !== "name" && t.name !== "ip" && t.name !== "hidden").map((t) => t.raw);
  const mine = Buffer.concat([strTag("name", name), strTag("ip", s.ip), ...kept, Buffer.from([0])]);
  entries = entries.filter((e) => !same(e) && text(e.list, "name") !== name);
  const head = Buffer.alloc(5);
  head.writeUInt8(COMPOUND);
  head.writeInt32BE(entries.length + 1, 1);
  return Buffer.concat([Buffer.from([COMPOUND, 0, 0]), ...rest, Buffer.from([LIST]), str("servers"), head, mine, ...entries.map((e) => e.raw), Buffer.from([0])]);
}

/** Inscrit le serveur dans l'instance. Un fichier illisible est mis de côté (servers.dat.bak), pas écrasé. */
export async function writeServer(gameDir: string, s: ServerEntry): Promise<boolean> {
  const file = path.join(gameDir, "servers.dat");
  const old = await readFile(file).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  let next: Buffer | null;
  try {
    if (old && old.length > MAX) throw new Error("Fichier trop gros");
    next = withServer(old?.length ? old : null, s);
  } catch {
    await rename(file, `${file}.bak`);
    next = withServer(null, s);
  }
  if (!next) return false;
  await writeFile(`${file}.relaunch.tmp`, next);
  await rename(`${file}.relaunch.tmp`, file);
  return true;
}
