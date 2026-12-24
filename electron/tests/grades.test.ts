// Grades : réponse du Worker revérifiée avant d'arriver dans l'interface.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pickCardGrades } from "../src/renderer/ui/cardGrades";
import { decodeGradeBadge, decodeGrades } from "../src/main/relink/account";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";

test("grades : fiches valides gardées, champs bornés, grade affiché seulement s'il est obtenu", () => {
  const r = decodeGrades({
    equipped: "alpha",
    grades: [
      { id: "alpha", name: "Alpha", desc: "d", kind: "code", image: PNG, earnedAt: "2026-12-23T18:00:00.000Z" },
      { id: "noel-2026", name: "Noël", kind: "play", window: { from: "2026-12-23", to: "2026-12-26", state: "open" }, progress: { value: 9e9, goal: 1800, unit: "seconds" }, earnedAt: null },
      { id: "../x", name: "Non" },
      { id: "sans-nom" },
      null,
    ],
  });
  assert.deepEqual(r.grades.map((g) => g.id), ["alpha", "noel-2026"]);
  assert.equal(r.equipped, "alpha");
  assert.deepEqual(r.grades[1]!.progress, { value: 1800, goal: 1800, unit: "seconds" });
  assert.equal(decodeGrades({ equipped: "noel-2026", grades: [{ id: "noel-2026", name: "N", kind: "play" }] }).equipped, null);
  assert.deepEqual(decodeGrades("abîmé"), { grades: [], equipped: null });
});

test("grades : seule une petite image PNG en data: est acceptée", () => {
  assert.equal(decodeGradeBadge({ id: "ab", name: "A", image: PNG })?.image, PNG);
  for (const image of ["https://exemple.fr/a.png", "data:image/svg+xml;base64,PHN2Zz4=", `${PNG}" onerror="x`, `data:image/png;base64,iVBORw0KGgo${"A".repeat(5000)}`, 3]) assert.equal(decodeGradeBadge({ id: "ab", name: "A", image })?.image, null);
});

test("carte de stats : 5 grades possédés au plus, dans l'ordre choisi", () => {
  const g = (id: string, day: number | null) => ({ id, name: id, image: null, desc: "", kind: "code" as const, window: null, progress: null, earnedAt: day ? `2026-12-0${day}T00:00:00.000Z` : null });
  const all = [g("a1", 1), g("b2", 2), g("c3", null), g("d4", 4), g("e5", 5), g("f6", 6), g("g7", 7)];
  const ids = (eq: string | null, saved: string[] | null) => pickCardGrades(all, eq, saved).map((x) => x.id);
  assert.deepEqual(ids("a1", null), ["a1", "g7", "f6", "e5", "d4"], "sans choix : grade affiché, puis les plus récents");
  assert.deepEqual(ids(null, ["d4", "c3", "a1", "inconnu"]), ["d4", "a1"], "non possédé ou supprimé : ignoré");
  assert.deepEqual(ids("a1", []), [], "tout retiré : carte sans grade");
  assert.equal(ids(null, ["a1", "b2", "d4", "e5", "f6", "g7"]).length, 5);
});
