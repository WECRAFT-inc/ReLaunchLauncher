// Version Linux : processus Java, environnement de l'AppImage, launcher officiel, instances Flatpak, mises à jour.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { detectExternal, instanceRoots, launcherDirs } from "../src/main/instances/detect";
import { dirKey } from "../src/main/launch/gameWatch";
import { closeOfficialLauncher, FLATPAK_LAUNCHER_REASON, LINUX_LAUNCHER_COMM, NO_LINUX_LAUNCHER_REASON, openOfficialLauncher, type CommandRunner, type LauncherEnv } from "../src/main/launch/officialLauncher";
import { externalEnv, linuxJavaPids } from "../src/main/linux";
import type { PathEnv } from "../src/main/paths";
import { fetchLatestRelease, PUBLISHED_NAME_LINUX } from "../src/main/update/release";
import { fakeFetch } from "./fakeNet";
import { tempDir } from "./helpers";

test("processus Java : lus dans /proc/<pid>/comm, sans la ligne de commande", async () => {
  const { dir, cleanup } = tempDir("linux-proc");
  try {
    for (const [pid, comm] of [["12", "java"], ["34", "javac"], ["56", "relaunch"], ["78", "java"], ["self", "java"]] as const) {
      mkdirSync(path.join(dir, pid));
      writeFileSync(path.join(dir, pid, "comm"), `${comm}\n`);
    }
    mkdirSync(path.join(dir, "99")); // terminé entre-temps : pas de comm
    assert.deepEqual((await linuxJavaPids(dir)).sort((a, b) => a - b), [12, 78]);
    await assert.rejects(linuxJavaPids(path.join(dir, "absent")));
  } finally {
    cleanup();
  }
});

test("AppImage : ses bibliothèques ne passent pas au jeu ni au launcher officiel", () => {
  const env = { APPDIR: "/tmp/.mount_x", APPIMAGE: "/a/ReLaunch.AppImage", LD_LIBRARY_PATH: "/tmp/.mount_x/usr/lib:", PATH: "/tmp/.mount_x:/tmp/.mount_x/usr/sbin:/usr/bin", HOME: "/home/a", XDG_DATA_DIRS: "/tmp/.mount_xy/share:/tmp/.mount_x/usr/share:/usr/share" };
  assert.deepEqual(externalEnv(env, "linux"), { PATH: "/usr/bin", HOME: "/home/a", XDG_DATA_DIRS: "/tmp/.mount_xy/share:/usr/share" });
  assert.equal(externalEnv(env, "win32"), env);
  const deb = { PATH: "/usr/bin", LD_LIBRARY_PATH: "/opt/x" };
  assert.equal(externalEnv(deb, "linux"), deb);
});

test("dossier de jeu : la casse compte sous Linux, pas sous Windows", () => {
  assert.notEqual(dirKey("/home/a/Pack", "linux"), dirKey("/home/a/pack", "linux"));
  assert.equal(dirKey("/home/a/Pack/", "linux"), "/home/a/Pack");
  assert.equal(dirKey("C:/Jeux/Pack/", "win32"), dirKey("c:\\jeux\\pack", "win32"));
});

function linux(o: { running?: boolean; stubborn?: boolean; installed?: boolean; flatpak?: boolean }) {
  const calls: string[] = [];
  let clock = 0;
  let running = !!o.running;
  const runner: CommandRunner = {
    run: async (file, args) => {
      calls.push([file, ...args].join(" "));
      if (file === "pgrep") return { code: running ? 0 : 1, stdout: "" };
      if (file === "pkill") {
        if (!o.stubborn || args.includes("-KILL")) running = false;
        return { code: 0, stdout: "" };
      }
      if (file === "flatpak" && o.flatpak === undefined) throw new Error("ENOENT");
      return { code: o.flatpak ? 0 : 1, stdout: "" };
    },
    start: async (file) => {
      calls.push(`start ${file}`);
      if (!o.installed) throw new Error("ENOENT");
    },
    exists: async () => false,
    sleep: async (ms) => void (clock += ms),
    now: () => clock,
  };
  return { e: { platform: "linux", env: {}, runner } as LauncherEnv, calls };
}

test("launcher officiel : fermeture vérifiée, arrêt forcé seulement si demandé", async () => {
  assert.equal(LINUX_LAUNCHER_COMM, "minecraft-launcher".slice(0, 15), "nom coupé par le noyau");
  assert.deepEqual(await closeOfficialLauncher({}, linux({}).e), { ok: true, message: "Launcher officiel déjà fermé." });
  assert.equal((await closeOfficialLauncher({}, linux({ running: true }).e)).message, "Launcher officiel fermé.");
  const s = linux({ running: true, stubborn: true });
  assert.equal((await closeOfficialLauncher({}, s.e)).ok, false);
  assert.ok(!s.calls.some((c) => c.includes("-KILL")));
  assert.equal((await closeOfficialLauncher({ force: true }, s.e)).ok, true);
});

test("launcher officiel : la version Flatpak n'est jamais annoncée comme ouverte", async () => {
  assert.equal(await openOfficialLauncher(linux({ installed: true }).e), true);
  assert.equal(await openOfficialLauncher(linux({ flatpak: true }).e), FLATPAK_LAUNCHER_REASON);
  assert.equal(await openOfficialLauncher(linux({ flatpak: false }).e), NO_LINUX_LAUNCHER_REASON);
  assert.equal(await openOfficialLauncher(linux({}).e), NO_LINUX_LAUNCHER_REASON);
});

test("instances : Prism et Modrinth installés par Flatpak, XDG_DATA_HOME respecté", async () => {
  const { dir, cleanup } = tempDir("linux-flatpak");
  try {
    const e: PathEnv = { platform: "linux", env: {}, home: dir };
    const d = launcherDirs(e);
    mkdirSync(path.join(d.flatpak!.prism, "instances", "Fabrique", ".minecraft"), { recursive: true });
    mkdirSync(path.join(d.prism, "instances", "Classique", ".minecraft"), { recursive: true });
    mkdirSync(path.join(d.flatpak!.modrinth, "profiles", "Mod"), { recursive: true });
    assert.deepEqual((await detectExternal(e)).map((i) => `${i.source}:${i.name}`), ["Modrinth:Mod", "Prism:Classique", "Prism:Fabrique"]);
    assert.ok(instanceRoots(e).includes(path.posix.join(d.flatpak!.prism, "instances")));
    assert.equal(launcherDirs({ ...e, env: { XDG_DATA_HOME: "/data" } }).prism, "/data/PrismLauncher");
    assert.equal(launcherDirs({ platform: "win32", env: {}, home: "C:\\Users\\a" }).flatpak, null);
  } finally {
    cleanup();
  }
});

test("mises à jour : sous Linux, seule une release avec ReLaunch.AppImage compte", async () => {
  const repo = "Rexidelamort/WeCraft-Releases";
  const rel = (tag: string, names: string[]) => ({
    tag_name: tag,
    body: "",
    html_url: `https://github.com/${repo}/releases/tag/${tag}`,
    assets: names.map((name) => ({ name, size: 1, browser_download_url: `https://github.com/${repo}/releases/download/${tag}/${name}` })),
  });
  const list = [rel("v2.0.32", ["ReLaunch.exe"]), rel("v2.0.31", ["ReLaunch.exe", "ReLaunch.AppImage"])];
  const net = { fetch: fakeFetch({ [`https://api.github.com/repos/${repo}/releases?per_page=30`]: { body: JSON.stringify(list) } }) };
  const lin = await fetchLatestRelease(net, repo, false, PUBLISHED_NAME_LINUX);
  assert.equal(lin.version, "2.0.31");
  assert.match(lin.url!, /ReLaunch\.AppImage$/);
  assert.equal((await fetchLatestRelease(net, repo)).version, "2.0.32", "Windows : inchangé");
});
