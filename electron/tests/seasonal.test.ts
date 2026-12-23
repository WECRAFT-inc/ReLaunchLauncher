// Skins de saison : période, application automatique, retour au skin d'avant, fichiers livrés.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { currentSeason, SEASONS } from "../src/main/skins/seasonal";
import { SkinStore } from "../src/main/skins/skins";
import { chooseSkin, seasonPatch } from "../src/renderer/ui/season";
import { tempDir } from "./helpers";

const noel = { folder: "noel-au-village", from: "12-01", to: "01-02", auto: true };
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const DIR = path.join(process.cwd(), "src", "skins-saison");

test("saison : bornes incluses, à cheval sur le Nouvel An", () => {
  assert.equal(currentSeason(noel, at(2026, 11, 30, 23, 59)), null);
  assert.deepEqual(currentSeason(noel, at(2026, 12, 1, 0, 0)), { period: "noel-au-village@2026-12-01", until: "2027-01-02", auto: true });
  assert.equal(currentSeason(noel, at(2027, 1, 2, 23, 59))?.period, "noel-au-village@2026-12-01");
  assert.equal(currentSeason(noel, at(2027, 1, 3, 0, 0)), null);
  assert.equal(currentSeason(noel, at(2027, 12, 5))?.period, "noel-au-village@2027-12-01");
});

test("saison : dans l'année, date unique, date invalide", () => {
  const h = { folder: "x", from: "10-20", to: "11-02", auto: false };
  assert.equal(currentSeason(h, at(2026, 10, 31))?.until, "2026-11-02");
  assert.equal(currentSeason(h, at(2026, 11, 3)), null);
  const once = { ...h, from: "2027-01-16", to: "2027-01-17" };
  assert.ok(currentSeason(once, at(2027, 1, 16)));
  assert.equal(currentSeason(once, at(2028, 1, 16)), null);
  assert.equal(currentSeason({ ...h, from: "bientôt" }, at(2026, 10, 31)), null);
});

test("saison : tous les skins du calendrier sont livrés et valides", async () => {
  const t = tempDir("saison");
  try {
    for (const e of SEASONS) {
      const [y, m, d] = (e.from.length === 5 ? `2026-${e.from}` : e.from).split("-").map(Number);
      const l = await new SkinStore({ dataDir: t.dir, seasonalDir: DIR, seasons: [e], now: () => at(y!, m!, d!) }).list();
      assert.equal(l.length, 1, `skin de saison « ${e.folder} » absent ou refusé`);
    }
  } finally {
    t.cleanup();
  }
});

test("saison : visible seulement pendant la période, images servies, non retirable", async () => {
  const t = tempDir("saison");
  try {
    let now = at(2026, 12, 23);
    const s = new SkinStore({ dataDir: t.dir, seasonalDir: DIR, seasons: [noel], now: () => now });
    const [k] = await s.list();
    assert.equal(k?.key, "season-noel-au-village");
    const r = await s.serve(`/skin/season-noel-au-village/${k!.manifest.background.layers[0]!.image}`);
    assert.ok(r && r.data.length > 0);
    assert.equal(await s.serve("/skin/season-noel-au-village/../../index.html"), false);
    assert.equal(await s.serve("/skin/season-inconnu/skin.png"), false);
    assert.equal(await s.remove("season-noel-au-village"), false);
    now = at(2027, 1, 3);
    assert.deepEqual(await s.list(), []);
  } finally {
    t.cleanup();
  }
});

test("saison : appliqué une fois, choix du joueur respecté, retour au skin d'avant", async () => {
  const t = tempDir("saison");
  try {
    const skins = await new SkinStore({ dataDir: t.dir, seasonalDir: DIR, seasons: [noel], now: () => at(2026, 12, 23) }).list();
    // Classique : équipé tout seul, une fois, puis retour au Classique
    let p: Record<string, unknown> = {};
    p = { ...p, ...seasonPatch(p, skins) };
    assert.equal(p["lskin"], "season-noel-au-village");
    assert.equal(seasonPatch(p, skins), null);
    assert.equal(seasonPatch(p, [])?.["lskin"], null);
    // skin personnalisé : gardé
    const vague = { ...skins[0]!, key: "rl-grande-vague", source: "relink" as const };
    delete (vague as { season?: unknown }).season;
    const all = [...skins, vague];
    let q: Record<string, unknown> = { lskin: "rl-grande-vague" };
    q = { ...q, ...seasonPatch(q, all) };
    assert.equal(q["lskin"], "rl-grande-vague");
    assert.equal(seasonPatch(q, all), null);
    // choisi à la main dans la liste : le skin d'avant revient à la fin
    q = { ...q, ...chooseSkin(q, "season-noel-au-village") };
    assert.equal(seasonPatch(q, [vague])?.["lskin"], "rl-grande-vague");
    // le joueur repasse en Classique pendant la période : on n'insiste pas, et la fin ne change rien
    const own = { ...p, ...chooseSkin(p, "") };
    assert.equal(own["lskin"], null);
    assert.equal(seasonPatch(own, skins), null);
    assert.equal(seasonPatch(own, []), null);
    // réglage coupé
    assert.equal(seasonPatch({ lskinAuto: false }, skins), null);
  } finally {
    t.cleanup();
  }
});

test("saison : de Noël au Nouvel An, un skin chasse l'autre", async () => {
  const t = tempDir("saison");
  try {
    let now = at(2026, 12, 30, 23, 59);
    const s = new SkinStore({ dataDir: t.dir, seasonalDir: DIR, now: () => now });
    let p: Record<string, unknown> = {};
    const settle = async () => {
      const l = await s.list();
      for (let q = seasonPatch(p, l); q; q = seasonPatch(p, l)) p = { ...p, ...q };
      return p["lskin"];
    };
    assert.equal(await settle(), "season-noel-au-village");
    now = at(2026, 12, 31, 0, 0);
    assert.equal(await settle(), "season-nouvel-an-2027");
    now = at(2027, 1, 3, 0, 0);
    assert.equal(await settle(), null);
    now = at(2027, 12, 31);
    assert.equal(await settle(), null); // Nouvel An 2027 : une seule fois
  } finally {
    t.cleanup();
  }
});
