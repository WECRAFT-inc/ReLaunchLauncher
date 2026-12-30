import assert from "node:assert/strict";
import { test } from "node:test";
import { BIOMES, landscape, landscapeUrl } from "../src/renderer/ui/pixelArt";
import { IC } from "../src/renderer/ui/icons";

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

test("paysages vivants : chaque décor a sa vie, et tous les symboles d'action ont une icône de secours", () => {
  for (const b of BIOMES) assert.ok(b.life);
  for (const n of ["trash", "lock", "settings", "edit", "close", "check", "favorites", "flame", "folder", "file", "refresh", "back"]) assert.ok(IC[n], n);
});
