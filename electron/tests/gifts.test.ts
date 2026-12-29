// Cadeaux : réponse du Worker revérifiée, carte choisie selon le cadeau.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { decodeGifts } from "../src/main/relink/account";
import { giftSoundOn, giftSounds, OPEN_S, REVEAL_AT, SKIP_TO, SNAP_AT } from "../src/renderer/ui/giftScore";
import { cardLook } from "../src/renderer/ui/giftLook";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
test("cadeaux : champs bornés, cadeau abîmé ignoré", () => {
  const ok = { id: ID, kind: "eclats", ref: "eclats", name: "Éclats", amount: 500.7, from: "", message: "x".repeat(300), image: "https://a.fr/x.png" };
  const r = decodeGifts({ gifts: [ok, { ...ok, id: "../x" }, { ...ok, kind: "virus" }, { ...ok, ref: "a/b" }, null] });
  assert.equal(r.length, 1);
  assert.deepEqual({ ...r[0], message: r[0]!.message.length }, { id: ID, kind: "eclats", ref: "eclats", name: "Éclats", detail: "", amount: 500, from: "L'équipe ReLaunch", message: 140, image: null });
  assert.deepEqual(decodeGifts("abîmé"), []);
});
test("carte : couleurs du générateur selon le montant et le type", () => {
  const e = (amount: number) => cardLook({ kind: "eclats", name: "Éclats", detail: "", amount }).colors[0];
  assert.deepEqual([50, 100, 250, 500, 1000].map(e), ["#ff4d3a", "#110f3e", "#3c54bd", "#43b3d5", "#25aa96"]);
  assert.equal(cardLook({ kind: "shop", name: "Coffre", detail: "lootbox", amount: 3 }).main, "Coffre × 3");
  assert.equal(cardLook({ kind: "shop", name: "VIP", detail: "vip", amount: 1 }).title, "Bienvenue au club :");
});
test("sons : chaque moment a son fichier livré, calé sur la scène, et se coupe", () => {
  const g = (kind: "skin" | "grade" | "eclats" | "shop" | "cosmetic", amount = 1) => ({ kind, detail: "", amount });
  const dir = path.join(process.cwd(), "src", "renderer", "assets", "cadeau", "sons");
  for (const k of ["skin", "grade", "eclats", "shop", "cosmetic"] as const)
    for (const m of ["arrive", "open", "skip", "reveal", "equip"] as const)
      for (const s of giftSounds(m, g(k))) assert.ok(existsSync(path.join(dir, `${s.name}.ogg`)), s.name);
  assert.deepEqual(giftSounds("open", g("grade")), [{ name: "open", at: 0 }, { name: "reveal", at: REVEAL_AT }]);
  assert.equal(giftSounds("open", g("skin"))[1]!.name, "reveal-big");
  assert.equal(giftSounds("open", g("eclats", 50))[1]!.name, "reveal-eclats");
  assert.ok(SNAP_AT < SKIP_TO && SKIP_TO < REVEAL_AT && REVEAL_AT < OPEN_S);
  assert.deepEqual([giftSoundOn({}), giftSoundOn({ giftSnd: false })], [true, false]);
});
