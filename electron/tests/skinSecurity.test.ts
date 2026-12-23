// Skins : rien d'ajouté ou de modifié à la main dans le dossier des skins n'est accepté.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import { SkinStore } from "../src/main/skins/skins";
import { RelinkAccount } from "../src/main/relink/account";
import { tempDir } from "./helpers";

/** Archive ZIP minimale, sans compression. */
function zip(files: Record<string, Buffer>): Buffer {
  const parts: Buffer[] = [];
  const dir: Buffer[] = [];
  let off = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt32LE(crc32(data), 14);
    l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(data.length, 22);
    l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(off, 42);
    parts.push(l, n, data);
    dir.push(c, n);
    off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(dir);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(dir.length / 2, 8);
  e.writeUInt16LE(dir.length / 2, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
const IMG = Buffer.from("image-d-origine");
const pack = (id: string) => zip({ "skin.json": Buffer.from(JSON.stringify({ format: "relaunch-skin", version: 1, id, name: id, background: { layers: [{ image: "img/a.png" }] } })), "img/a.png": IMG });
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PUB = publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("base64");

function setup(dir: string, team = false) {
  const data = pack("vague");
  const sig = Buffer.from(`${sign(null, data, privateKey).toString("base64")}\n`);
  const make = () => new SkinStore({ dataDir: dir, publicKey: PUB, allowLocal: async () => team, assetUrl: (id, s) => `${id}${s ? ".sig" : ""}`, fetchBytes: async (u) => (u.endsWith(".sig") ? sig : data) });
  const item = { id: "vague", file: { id: "f", sha256: createHash("sha256").update(data).digest("hex"), size: data.length } };
  return { make, item, root: path.join(dir, "skins") };
}

test("skin signé : installé, relu après redémarrage, images servies", async () => {
  const t = tempDir("skinsec");
  try {
    const { make, item } = setup(t.dir);
    assert.equal((await make().installRemote(item)).key, "rl-vague");
    const s = make();
    const [k] = await s.list();
    assert.equal(k?.signed, true);
    assert.equal(k?.relinkId, "vague");
    const r = await s.serve("/skin/rl-vague/img/a.png");
    assert.ok(r && r.data.equals(IMG));
    assert.equal(await s.serve("/skin/rl-vague/pack.sig"), false);
  } finally {
    t.cleanup();
  }
});

test("dossier ajouté à la main : ignoré, même avec « signed: true »", async () => {
  const t = tempDir("skinsec");
  try {
    const { make, item, root } = setup(t.dir);
    for (const key of ["rl-triche", "local-triche"]) {
      mkdirSync(path.join(root, key, "files", "img"), { recursive: true });
      writeFileSync(path.join(root, key, "files", "img", "a.png"), IMG);
      writeFileSync(path.join(root, key, "files", "skin.json"), JSON.stringify({ format: "relaunch-skin", version: 1, id: "triche", name: "Triche" }));
      writeFileSync(path.join(root, key, "install.json"), JSON.stringify({ signed: true, relinkId: "triche", files: ["skin.json", "img/a.png"] }));
    }
    const s = make();
    assert.deepEqual(await s.list(), []);
    for (const key of ["rl-triche", "local-triche"]) assert.equal(await s.serve(`/skin/${key}/img/a.png`), false);
    assert.deepEqual(await s.legacy(), ["triche"], "seulement proposé au retéléchargement contrôlé");
    // archive fabriquée, avec la signature d'un vrai skin
    await s.installRemote(item);
    cpSync(path.join(root, "rl-vague", "pack.sig"), path.join(root, "rl-triche", "pack.sig"));
    writeFileSync(path.join(root, "rl-triche", "pack.rlskin"), pack("triche"));
    assert.deepEqual((await s.list()).map((k) => k.key), ["rl-vague"]);
  } finally {
    t.cleanup();
  }
});

test("archive modifiée après l'installation : skin ignoré, même launcher ouvert", async () => {
  const t = tempDir("skinsec");
  try {
    const { make, item, root } = setup(t.dir);
    const s = make();
    await s.installRemote(item);
    assert.equal((await s.list()).length, 1);
    const f = path.join(root, "rl-vague", "pack.rlskin");
    const d = readFileSync(f);
    d.write("X", d.indexOf(IMG));
    writeFileSync(f, d);
    for (const x of [s, make()]) {
      assert.deepEqual(await x.list(), []);
      assert.equal(await x.serve("/skin/rl-vague/img/a.png"), false);
    }
  } finally {
    t.cleanup();
  }
});

test("skin d'une ancienne version : à retélécharger, puis accepté", async () => {
  const t = tempDir("skinsec");
  try {
    const { make, item, root } = setup(t.dir);
    const s = make();
    await s.installRemote(item);
    rmSync(path.join(root, "rl-vague", "pack.rlskin"));
    assert.deepEqual(await s.list(), []);
    assert.deepEqual(await s.legacy(), ["vague"]);
    await s.installRemote(item);
    assert.deepEqual(await s.legacy(), []);
    assert.equal((await s.list()).length, 1);
  } finally {
    t.cleanup();
  }
});

test("aperçu local : réservé à l'équipe", async () => {
  const t = tempDir("skinsec");
  try {
    const file = path.join(t.dir, "essai.rlskin");
    writeFileSync(file, pack("essai"));
    const player = setup(t.dir).make();
    await assert.rejects(player.importLocal(file), /réservé à l'équipe/);
    assert.equal(existsSync(path.join(t.dir, "skins")), false);
    const team = setup(t.dir, true).make();
    assert.equal((await team.importLocal(file)).signed, false);
    assert.equal((await team.list())[0]?.key, "local-essai");
    assert.ok(await team.serve("/skin/local-essai/img/a.png"));
    assert.deepEqual(await player.list(), [], "invisible sans compte de l'équipe");
    assert.equal(await player.serve("/skin/local-essai/img/a.png"), false);
  } finally {
    t.cleanup();
  }
});

test("compte : le rôle vient du Worker et reste connu hors ligne", async () => {
  const t = tempDir("skinsec");
  try {
    const token = "a".repeat(40);
    const user = { id: "123456789", pseudo: "Test" };
    writeFileSync(path.join(t.dir, "relink_session.bin"), JSON.stringify({ token, user }));
    let admin: boolean | null = true;
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    const make = () =>
      new RelinkAccount({
        dataDir: t.dir,
        userAgent: "test",
        openExternal: async () => undefined,
        secrets: { isEncryptionAvailable: () => true, encryptString: (x) => Buffer.from(x), decryptString: (b) => b.toString() },
        net: { fetch: (async (u: unknown) => (String(u).endsWith("/site/me") ? (admin === null ? new Response("{}", { status: 500 }) : json({ isAdmin: admin })) : json({ user, launcherSkins: [] }))) as never },
      });
    assert.equal((await make().state()).team, false);
    assert.equal((await make().refresh()).team, true);
    admin = null;
    assert.equal((await make().refresh()).team, true, "service en panne : rôle gardé");
    admin = false;
    assert.equal((await make().refresh()).team, false);
    assert.equal((await make().state()).team, false);
  } finally {
    t.cleanup();
  }
});
