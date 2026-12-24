// Skins Minecraft gardés sur ce PC : ajout, coche, reprise du skin déjà porté, suppression.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PlayerSkins } from "../src/main/skins/playerSkins";
import { tempDir } from "./helpers";

/** En-tête PNG suffisant pour le contrôle (signature, IHDR, 64 × h), rendu unique par `tag`. */
function png(tag: string, h = 64): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(64, 16);
  b.writeUInt32BE(h, 20);
  return Buffer.concat([b, Buffer.from(tag)]);
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

test("skins du joueur : ajout, équipement, modèle, suppression", async () => {
  const { dir, cleanup } = tempDir("pskins");
  try {
    // le compte porte déjà un skin, et le serveur peut réencoder l'image (autre empreinte)
    let cur: { sha256: string; model: "classic" | "slim"; img: Buffer } | null = { sha256: sha(png("deja")), model: "slim", img: png("deja") };
    let down = false;
    const sent: string[] = [];
    const make = () =>
      new PlayerSkins({
        dataDir: dir,
        isSlim: (b) => b.includes("fin"),
        current: async () => cur,
        currentImage: async () => (cur ? `data:image/png;base64,${cur.img.toString("base64")}` : null),
        send: async (b, model) => {
          if (down) throw new Error("hors ligne");
          sent.push(`${sha(b).slice(0, 6)}:${model}`);
          cur = { sha256: sha(Buffer.concat([b, Buffer.from("re")])), model, img: b };
          return cur.sha256;
        },
      });
    const s = make();
    const f = (n: string, b: Buffer) => {
      writeFileSync(path.join(dir, n), b);
      return path.join(dir, n);
    };
    const a = f("Pirate.png", png("a"));
    const r = await s.add([a, f("Elfe fin.png", png("fin")), a, f("grand.png", png("x", 128)), f("note.png", Buffer.from("non")), path.join(dir, "absent.png")]);
    assert.equal(r.added, 2);
    assert.equal(r.errors.length, 4);
    const view = async (x = s) => (await x.list()).map((k) => [k.name, k.model, k.equipped]);
    assert.deepEqual(await view(), [["Pirate", "classic", false], ["Elfe fin", "slim", false], ["Mon skin actuel", "slim", true]]);

    const idA = sha(png("a"));
    const old = sha(png("deja"));
    await assert.rejects(s.remove(old), /Équipe un autre skin/);
    down = true;
    await assert.rejects(s.equip(idA));
    assert.equal((await view())[2]![2], true, "envoi raté : l'ancien reste coché");
    down = false;
    await s.equip(idA);
    assert.deepEqual(await view(), [["Pirate", "classic", true], ["Elfe fin", "slim", false], ["Mon skin actuel", "slim", false]], "un seul coché, sans doublon malgré l'autre empreinte");
    await s.equip(idA, "slim");
    assert.deepEqual(sent, [`${idA.slice(0, 6)}:classic`, `${idA.slice(0, 6)}:slim`]);
    await s.setModel(sha(png("fin")), "classic");
    await s.remove(old);
    assert.deepEqual(await view(make()), [["Pirate", "slim", true], ["Elfe fin", "classic", false]], "gardé après redémarrage");
    assert.equal(readdirSync(path.join(dir, "player_skins")).filter((n) => n.endsWith(".png")).length, 2);

    // fichier modifié à la main : ignoré ; compte déconnecté : liste gardée, rien de coché
    writeFileSync(path.join(dir, "player_skins", `${sha(png("fin"))}.png`), png("autre"));
    cur = null;
    assert.deepEqual(await view(), [["Pirate", "slim", false]]);
    await assert.rejects(s.equip("../../x"), /plus sur ton PC/);
  } finally {
    cleanup();
  }
});
