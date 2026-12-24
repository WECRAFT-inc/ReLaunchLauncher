// Packs de ressources et shaders : une seule version d'un même projet par instance, comme les mods.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { registerProjectIpc, type ProjectDeps } from "../src/main/ipcLook";
import { LinkStore } from "../src/main/links";
import { CHANNELS } from "../src/shared/channels";
import { tempDir } from "./helpers";

type Res = { ok: boolean; duplicate?: boolean; message?: string; file?: string; replaced?: number; kept?: string[] };

function setup(dir: string, type: "resourcepack" | "shader") {
  const sub = type === "shader" ? "shaderpacks" : "resourcepacks";
  const folder = path.join(dir, sub);
  mkdirSync(folder, { recursive: true });
  // deux versions du projet AAAAAAAA, une d'un autre projet
  const V: Record<string, { pid: string; file: string; body: string }> = {
    v1: { pid: "AAAAAAAA", file: "Pack 1.0.zip", body: "un" },
    v2: { pid: "AAAAAAAA", file: "Pack 2.0.zip", body: "deux" },
    w1: { pid: "BBBBBBBB", file: "Autre.zip", body: "autre" },
  };
  const sha1 = (b: string) => createHash("sha1").update(b).digest("hex");
  const api = async (p: string, q?: Record<string, unknown>) => {
    const f = p.match(/^\/version_file\/(\w+)$/);
    if (f) {
      const v = Object.values(V).find((x) => sha1(x.body) === f[1]);
      if (!v) throw Object.assign(new Error("404"), { status: 404 });
      return { project_id: v.pid, version_number: v.file };
    }
    if (p === "/projects") return (JSON.parse(String(q?.["ids"])) as string[]).map((id) => ({ id, title: id, slug: id.toLowerCase() }));
    if (p.startsWith("/project/")) return { project_type: type, title: p.slice(9) };
    const v = V[p.slice(9)]!;
    return { project_id: v.pid, files: [{ primary: true, filename: v.file, url: `https://cdn.modrinth.com/${p.slice(9)}`, size: 3, hashes: { sha512: "a".repeat(128) } }] };
  };
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  let downloads = 0;
  const trash = async (f: string) => rmSync(f, { recursive: true });
  const deps = {
    modpacks: () => ({
      api,
      busy: () => false,
      downloader: async (url: string, dest: string) => {
        await new Promise((r) => setTimeout(r, 20));
        downloads++;
        writeFileSync(dest, V[url.split("/").pop()!]!.body);
      },
    }),
    instances: () => ({ target: (id: unknown) => (id === "i" ? { path: dir, folder: dir } : null) }),
    media: () => null,
    links: new LinkStore(),
    launching: () => false,
    cacheFile: path.join(dir, "cache", "meta.json"),
    trash,
  } as unknown as ProjectDeps;
  registerProjectIpc(((c: string, fn: (...a: unknown[]) => unknown) => handlers.set(c, fn)) as never, deps);
  const install = (v: string, replace?: boolean) => handlers.get(CHANNELS.projInstallFile)!("i", v, replace) as Promise<Res>;
  return { install, folder, files: () => readdirSync(folder).sort(), downloads: () => downloads };
}

for (const type of ["resourcepack", "shader"] as const)
  test(`${type} : autre version du même projet refusée, puis remplacée sur demande`, async () => {
    const t = tempDir("packdup");
    try {
      const s = setup(t.dir, type);
      assert.equal((await s.install("v1")).ok, true);
      const dup = await s.install("v2");
      assert.deepEqual([dup.ok, dup.duplicate], [false, true]);
      assert.deepEqual(s.files(), ["Pack 1.0.zip"]);
      assert.equal((await s.install("w1")).ok, true, "un autre projet s'ajoute normalement");
      // renommé par le joueur, puis désactivé : toujours reconnu
      renameSync(path.join(s.folder, "Pack 1.0.zip"), path.join(s.folder, "mon pack.zip.disabled"));
      assert.equal((await s.install("v1")).duplicate, true);
      const r = await s.install("v2", true);
      assert.deepEqual([r.ok, r.replaced, r.kept], [true, 1, []]);
      assert.deepEqual(s.files(), ["Autre.zip", "Pack 2.0.zip"]);
    } finally {
      t.cleanup();
    }
  });

test("double clic : un seul ajout ; fichier inconnu de Modrinth : jamais bloquant", async () => {
  const t = tempDir("packdup");
  try {
    const s = setup(t.dir, "shader");
    writeFileSync(path.join(s.folder, "fait-maison.zip"), "perso");
    const r = await Promise.all([s.install("v1"), s.install("v2")]);
    assert.equal(r.filter((x) => x.ok).length, 1);
    assert.equal(s.downloads(), 1);
    assert.equal(s.files().length, 2);
    assert.equal((await s.install("v1")).ok || (await s.install("v2")).ok, false);
  } finally {
    t.cleanup();
  }
});
