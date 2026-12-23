// Grades : réponse du Worker revérifiée avant d'arriver dans l'interface.
import assert from "node:assert/strict";
import { test } from "node:test";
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
