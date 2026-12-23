// Son des skins : fichiers acceptés, lecture par le processus principal, règles de lecture.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { MAX_SOUND, MAX_TRACKS, SkinStore, validateManifest } from "../src/main/skins/skins";
import { gainOf, musicAllowed, soundPrefs } from "../src/renderer/ui/soundRules";
import { tempDir } from "./helpers";

const base = { format: "relaunch-skin", version: 1, id: "essai", name: "Essai" };
const has = () => true;

test("son : facultatif, volume borné, types limités", () => {
  assert.deepEqual(validateManifest(base, has, true).sound, { music: [], play: undefined });
  const m = validateManifest({ ...base, sound: { music: { file: "son/a.ogg", volume: 0.4 }, play: { file: "son/b.mp3", volume: 9 } } }, has, false);
  assert.deepEqual(m.sound, { music: [{ file: "son/a.ogg", volume: 0.4 }], play: { file: "son/b.mp3", volume: 1 } });
  const list = (n: number) => validateManifest({ ...base, sound: { music: Array.from({ length: n }, (_, i) => ({ file: `son/${i}.ogg` })) } }, has, false).sound.music;
  assert.deepEqual(list(3).map((x) => x.file), ["son/0.ogg", "son/1.ogg", "son/2.ogg"]);
  assert.equal(list(30).length, MAX_TRACKS);
  assert.throws(() => validateManifest({ ...base, sound: { music: { file: "img/a.png" } } }, has, true), /Type de fichier refusé/);
  assert.throws(() => validateManifest({ ...base, sound: { music: { file: "../a.ogg" } } }, has, true), /Chemin refusé/);
  assert.throws(() => validateManifest({ ...base, sound: { music: { file: "a.ogg" } } }, () => false, true), /absent/);
});

test("son : lu seulement pour un skin de la liste, taille limitée", async () => {
  const t = tempDir("son");
  try {
    let now = new Date(2026, 11, 23, 12);
    const s = new SkinStore({ dataDir: t.dir, seasonalDir: path.join(process.cwd(), "src", "skins-saison"), now: () => now });
    for (const [k, n] of [["music", 0], ["music", 1], ["music", 2], ["play", 0]] as const) {
      const b = await s.sound("season-noel-au-village", k, n);
      assert.equal(Buffer.from(b!.subarray(0, 4)).toString(), "OggS");
      assert.ok(b!.length <= MAX_SOUND);
    }
    for (const n of [3, -1, 0.5, "0", null]) assert.equal(await s.sound("season-noel-au-village", "music", n), null);
    assert.equal(await s.sound("season-noel-au-village", "../skin.json"), null);
    assert.equal(await s.sound("season-nouvel-an-2027", "music"), null, "hors période");
    now = new Date(2026, 11, 31, 12);
    for (const n of [0, 1, 2]) assert.ok(await s.sound("season-nouvel-an-2027", "music", n));

    const dir = path.join(t.dir, "saison", "gros");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "a.ogg"), Buffer.alloc(MAX_SOUND + 1));
    writeFileSync(path.join(dir, "skin.json"), JSON.stringify({ ...base, sound: { music: { file: "a.ogg" } } }));
    const g = new SkinStore({ dataDir: t.dir, seasonalDir: path.join(t.dir, "saison"), seasons: [{ folder: "gros", from: "01-01", to: "12-31", auto: false }] });
    assert.equal((await g.list()).length, 1);
    assert.equal(await g.sound("season-gros", "music"), null);
  } finally {
    t.cleanup();
  }
});

test("son : muet tant que le joueur n'a pas dit oui, et quand il ne faut pas gêner", () => {
  assert.deepEqual(soundPrefs({}), { on: null, background: false, inGame: false, yields: false, music: 50, play: 50 });
  assert.deepEqual(soundPrefs({ skSnd: true, skBg: true, skMus: 0, skPlay: 400 }), { on: true, background: true, inGame: false, yields: false, music: 0, play: 50 });
  const ok = { on: true, visible: true, other: false, game: false, background: false, inGame: false, yields: false };
  assert.equal(musicAllowed(ok), true);
  for (const c of [{ on: false }, { visible: false }, { other: true, yields: true }, { game: true }]) assert.equal(musicAllowed({ ...ok, ...c }), false);
  assert.equal(musicAllowed({ ...ok, other: true }), true, "par défaut, un autre son ne coupe pas la musique");
  // arrière-plan et partie : deux choix séparés
  assert.equal(musicAllowed({ ...ok, visible: false, background: true }), true);
  assert.equal(musicAllowed({ ...ok, visible: false, game: true, background: true }), false);
  assert.equal(musicAllowed({ ...ok, visible: false, game: true, inGame: true }), true);
  assert.equal(musicAllowed({ ...ok, visible: false, background: true, other: true, yields: true }), false);
  assert.equal(gainOf(50, 0.8), 0.2);
  assert.equal(gainOf(0, 1), 0);
});
