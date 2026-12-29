// « Jouer » sur un event : serveur et modpack du catalogue, page Multijoueur (servers.dat), menu sans Solo.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { playTarget } from "../src/main/events/playTarget";
import { withServer, writeServer } from "../src/main/events/serversDat";
import { eventMenuPlan, family, fancyMajor, isEventMenuFile, layoutText, syncEventMenu } from "../src/main/launch/eventMenu";
import { decodeEvent, decodeModpack, decodeServer } from "../src/main/relink/worker";

const tmp = () => mkdtemp(path.join(os.tmpdir(), "rl-ev-"));
const cat = (e: object[], s: object[], m: object[]) => ({ events: e.map((x) => decodeEvent(x)!), servers: s.map((x) => decodeServer(x)!), modpacks: m.map((x) => decodeModpack(x)!) });

test("cible : serveur et modpack reliés depuis l'event, le serveur ou le pack", () => {
  const ev = { id: "e1", n: "Event" };
  const srv = { id: "s1", n: "Serveur", host: "Jouer.Exemple.fr:25570" };
  const pack = { id: "m1", n: "Pack" };
  for (const d of [cat([{ ...ev, server: "s1", pack: "m1" }], [srv], [pack]), cat([ev], [{ ...srv, event: "e1", pack: "m1" }], [pack]), cat([ev], [{ ...srv, event: "e1" }], [{ ...pack, event: "e1" }])]) {
    const t = playTarget(d, { event: "e1" })!;
    assert.deepEqual([t.name, t.pack?.id, t.address], ["Event", "m1", "jouer.exemple.fr:25570"]);
  }
  const d = cat([{ ...ev, pack: "m1" }], [], [pack]);
  assert.equal(playTarget(d, { event: "e1" })!.address, null, "aucun serveur relié : menu du jeu");
  assert.equal(playTarget(d, { event: "inconnu" }), null);
  assert.equal(playTarget(cat([], [{ ...srv, pack: "m1" }], [pack]), { pack: "m1" })!.address, "jouer.exemple.fr:25570");
});

const nstr = (s: string) => Buffer.concat([Buffer.from([0, Buffer.byteLength(s)]), Buffer.from(s)]);
const tag = (n: string, v: string) => Buffer.concat([Buffer.from([8]), nstr(n), nstr(v)]);
const dat = (...e: Buffer[]) => Buffer.concat([Buffer.from([10, 0, 0, 9]), nstr("servers"), Buffer.from([10, 0, 0, 0, e.length]), ...e, Buffer.from([0])]);
const entry = (name: string, ip: string, extra = Buffer.alloc(0)) => Buffer.concat([tag("name", name), tag("ip", ip), extra, Buffer.from([0])]);

test("servers.dat : créé au format de Minecraft, puis inchangé", () => {
  const b = withServer(null, { name: "Emeraldian Été", ip: "a.fr" })!;
  assert.deepEqual(b, dat(entry("Emeraldian Été", "a.fr")));
  assert.equal(withServer(b, { name: "Emeraldian Été", ip: "a.fr" }), null);
});
test("servers.dat : serveurs du joueur gardés, adresse changée remplacée, accord sur le pack gardé", () => {
  const accept = Buffer.concat([Buffer.from([1]), nstr("acceptTextures"), Buffer.from([1])]);
  const mine = entry("Mon serveur", "b.fr", accept);
  assert.deepEqual(withServer(dat(mine, entry("Event", "vieux.fr")), { name: "Event", ip: "neuf.fr" }), dat(entry("Event", "neuf.fr"), mine));
  assert.deepEqual(withServer(dat(mine), { name: "Event", ip: "B.fr" }), dat(entry("Event", "B.fr", accept)));
});
test("servers.dat abîmé : mis de côté, pas écrasé", async () => {
  const d = await tmp();
  await writeFile(path.join(d, "servers.dat"), "abîmé");
  assert.equal(await writeServer(d, { name: "E", ip: "a.fr" }), true);
  assert.equal(await readFile(path.join(d, "servers.dat.bak"), "utf8"), "abîmé");
  assert.deepEqual(await readFile(path.join(d, "servers.dat")), dat(entry("E", "a.fr")));
});

const jar = Buffer.from("fancymenu");
const sha = createHash("sha512").update(jar).digest("hex");
const file = (filename: string) => ({ url: `https://cdn.modrinth.com/data/x/${filename}`, filename, primary: true, hashes: { sha512: sha }, size: 9 });
const api = async (p: string) => {
  if (p === "/project/fancymenu/version") return [{ id: "v", version_type: "release", files: [file("fancymenu_fabric_3.11.3_MC_1.20.1.jar")], dependencies: [{ project_id: "KON", dependency_type: "required" }, { project_id: "API", dependency_type: "required" }] }];
  if (p === "/project/KON/version") return [{ id: "k", version_type: "release", files: [file("konkrete_fabric_1.9.9_MC_1.20.1.jar")] }];
  if (p === "/project/API/version") return [{ id: "a", version_type: "release", files: [file("fabric-api-0.92.2+1.20.1.jar")] }];
  return [];
};
test("menu sans Solo : installé avec ses dépendances, sans doubler celles du pack", async () => {
  const d = await tmp();
  await mkdir(path.join(d, "mods"));
  for (const f of ["fabric-api-0.92.0+1.20.1.jar", "fabric-language-kotlin-1.13.jar"]) await writeFile(path.join(d, "mods", f), "x");
  const plan = await eventMenuPlan("1.20.1", "Fabric", api);
  const dl = async (_u: string, dest: string) => writeFile(dest, jar);
  assert.match((await syncEventMenu(d, plan, dl))!, /fancymenu.*konkrete/);
  assert.deepEqual((await readdir(path.join(d, "mods"))).sort(), ["fabric-api-0.92.0+1.20.1.jar", "fabric-language-kotlin-1.13.jar", "fancymenu_fabric_3.11.3_MC_1.20.1.jar", "konkrete_fabric_1.9.9_MC_1.20.1.jar"]);
  assert.equal(await syncEventMenu(d, plan, dl), null, "déjà en place : rien à refaire");
  const cfg = path.join(d, "config", "fancymenu");
  assert.match(await readFile(path.join(cfg, "customization", "relaunch_event.txt"), "utf8"), /mc_titlescreen_singleplayer_button[\s\S]*is_hidden = true/);
  assert.match(await readFile(path.join(cfg, "options.txt"), "utf8"), /B:modpack_mode = 'true';/);
  assert.equal((await readFile(path.join(cfg, "customizablemenus.txt"), "utf8")).match(/TitleScreen \{/g)!.length, 1);
  // pack verrouillé : le nom ne suffit pas, le contenu doit être celui de Modrinth
  assert.equal(await isEventMenuFile(plan, d, "fancymenu_fabric_3.11.3_MC_1.20.1.jar"), true);
  await writeFile(path.join(d, "mods", "fancymenu_fabric_3.11.3_MC_1.20.1.jar"), "triche");
  assert.equal(await isEventMenuFile(plan, d, "fancymenu_fabric_3.11.3_MC_1.20.1.jar"), false);
  assert.equal(await isEventMenuFile(plan, d, "xray.jar"), false);
});
test("menu sans Solo : rien en vanilla ni si la version n'existe pas", async () => {
  assert.deepEqual(await eventMenuPlan("1.20.1", null, api), []);
  await assert.rejects(eventMenuPlan("9.9", "Forge", async () => []));
});
test("menu sans Solo : ancien et nouveau format selon la version de FancyMenu", () => {
  assert.equal(fancyMajor("fancymenu_forge_2.14.9_MC_1.16.2-1.16.5.jar"), 2);
  assert.equal(fancyMajor("fancymenu_neoforge_3.11.3_MC_26.4.jar"), 3);
  assert.match(layoutText(2), /^type = menu\n[\s\S]*hidebutton/);
  assert.equal(family("fancymenu_neoforge_3.2.jar"), "fancymenu");
  assert.equal(family("fabric-api-0.92.jar"), "fabric-api");
});
