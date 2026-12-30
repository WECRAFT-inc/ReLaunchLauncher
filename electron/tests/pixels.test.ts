import assert from "node:assert/strict";
import { test } from "node:test";
import { landscape, landscapeUrl } from "../src/renderer/ui/pixelArt";
import { IC } from "../src/renderer/ui/icons";
import { PIXELS, pixelSvg } from "../src/renderer/ui/pixelIcons";

test("icônes en pixels : grille de 12 × 12, seulement plein, demi-teinte et vide", () => {
  for (const [name, grid] of Object.entries(PIXELS)) {
    assert.equal(grid.length, 12, name);
    for (const row of grid) assert.match(row, /^[#+.]{12}$/, name);
    assert.ok(grid.some((r) => r.includes("#")), name);
  }
});

test("icônes en pixels : toutes les cases sont dessinées, sans recouvrement", () => {
  for (const [name, grid] of Object.entries(PIXELS)) {
    const seen = new Set<string>();
    for (const m of pixelSvg(grid).matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g))
      for (let i = 0; i < Number(m[3]); i++) {
        const k = `${Number(m[1]) + i},${m[2]}`;
        assert.ok(!seen.has(k), `${name} ${k}`);
        seen.add(k);
      }
    assert.equal(seen.size, grid.join("").replace(/\./g, "").length, name);
  }
});

test("icônes : celles des barres existent", () => {
  for (const n of ["wecraft", "relaunch", "welive", "discover", "create", "favorites", "shop", "quests", "settings", "relink", "news", "downloads", "friends", "bell"]) assert.ok(IC[n], n);
});

test("paysages : stables pour un même nom, à la bonne taille, sans rien de dangereux dans l'adresse", () => {
  assert.deepEqual(landscape("Survie"), landscape("Survie"));
  assert.notDeepEqual(landscape("Survie"), landscape("Create"));
  for (const [size, w, h] of [["thumb", 32, 18], ["wide", 112, 70]] as const) {
    const g = landscape("x", size);
    assert.equal(g.length, h);
    for (const row of g) {
      assert.equal(row.length, w);
      for (const c of row) assert.match(c, /^#[0-9a-f]{6}$/);
    }
  }
  const url = landscapeUrl(`a"b'c)<script>`);
  assert.match(url, /^data:image\/svg\+xml,[^"')<>]+$/);
});
