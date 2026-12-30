// Panneau « Nouveautés » : une notification supprimée ne revient ni au relevé suivant, ni au redémarrage.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { RelinkClient } from "../src/main/relink/worker";

test("annonces : suppression définitive, même si le service renvoie la même annonce", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "annonces-"));
  const reply = { notifications: [{ id: "n1", title: "Un", body: "" }, { id: "n2", title: "Deux", body: "" }] };
  // l'accusé de lecture échoue toujours : le service renvoie donc les annonces à chaque relevé
  const fetch = (async (_url: unknown, init?: { method?: string }) =>
    init?.method === "POST" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } })) as never;
  const start = () => new RelinkClient({ dataDir: dir, userAgent: "test", net: { fetch } } as never);
  const ids = async (c: RelinkClient) => (await c.notifications()).items.map((n) => n.id).sort();
  try {
    const a = start();
    assert.deepEqual(await ids(a), ["n1", "n2"]);
    assert.equal(await a.dismiss("n1"), true);
    assert.deepEqual(await ids(a), ["n2"]);
    // suppression pendant un relevé, et deux suppressions à la suite
    const pull = a.notifications();
    const both = await Promise.all([a.dismiss("n2"), a.dismiss("actu-1")]);
    assert.deepEqual([both, (await pull).items.length], [[true, true], 0]);
    const b = start(); // redémarrage
    const r = await b.notifications();
    assert.deepEqual([r.items, r.dismissed.sort()], [[], ["actu-1", "n1", "n2"]]);
    for (const bad of ["", 3, null, "x".repeat(201)]) assert.equal(await b.dismiss(bad), false);
    // fichier abîmé : on repart de zéro sans planter
    const file = path.join(dir, "relaunch_annonces_supprimees.json");
    assert.equal(JSON.parse(await readFile(file, "utf8")).length, 3);
    await writeFile(file, "{abîmé");
    assert.equal((await ids(start())).length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
