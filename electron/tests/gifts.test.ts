// Cadeaux : réponse du Worker revérifiée, carte choisie selon le cadeau.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeGifts } from "../src/main/relink/account";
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
