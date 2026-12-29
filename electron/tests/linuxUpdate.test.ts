// Mise à jour automatique sous Linux : AppImage remplacée d'un coup, .deb et paquet Arch installés par le système.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { JsonStore } from "../src/main/storage/jsonStore";
import { detectLinuxInstall, installError, LINUX_FILES, linuxInstall, relaunchCommand, type LinuxInstall } from "../src/main/update/linuxInstall";
import { applyInstaller, files, installerName, markHealthy, notApplied, restorePrevious, sha256File, startupCheck, writeProof, type UpdateEnv } from "../src/main/update/pending";
import { fetchLatestRelease } from "../src/main/update/release";
import { UpdateService } from "../src/main/update/service";
import { updateSignedMessage } from "../src/main/update/signature";
import { fakeFetch } from "./fakeNet";
import { tempDir } from "./helpers";

const LINUX = process.platform === "linux" ? false : "Linux seulement";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const keys = generateKeyPairSync("ed25519");
const PUB = keys.publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("base64");
const signed = (version: string, content: string) => sign(null, updateSignedMessage(version, sha(content)), keys.privateKey).toString("base64");

test("installation reconnue : AppImage, .deb, paquet Arch ; sinon rien d'automatique", { skip: LINUX }, async () => {
  const { dir, cleanup } = tempDir("maj-detect");
  try {
    const img = path.join(dir, "ReLaunch.AppImage");
    writeFileSync(img, "x");
    const env = { APPDIR: "/tmp/.mount_abc", APPIMAGE: img };
    assert.deepEqual(await detectLinuxInstall("/tmp/.mount_abc/relaunch", env, dir), { kind: "appimage", exe: img, args: [] });
    assert.deepEqual((await detectLinuxInstall("/tmp/appimage_extracted_1/relaunch", { ...env, APPDIR: "/tmp/appimage_extracted_1" }, dir))?.args, ["--appimage-extract-and-run"]);
    symlinkSync(img, path.join(dir, "lien"));
    assert.equal((await detectLinuxInstall("/tmp/.mount_abc/relaunch", { ...env, APPIMAGE: path.join(dir, "lien") }, dir))?.exe, img, "lien suivi");

    const exe = "/opt/ReLaunch/relaunch";
    assert.equal(await detectLinuxInstall(exe, {}, dir), null, "ni pkexec ni script");
    for (const f of ["usr/bin/pkexec", "opt/ReLaunch/resources/relaunch-maj"]) {
      mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      writeFileSync(path.join(dir, f), "");
      chmodSync(path.join(dir, f), 0o755);
    }
    assert.equal(await detectLinuxInstall(exe, {}, dir), null, "aucun gestionnaire de paquets");
    mkdirSync(path.join(dir, "var/lib/pacman/local/relaunch-2.0.31-1"), { recursive: true });
    assert.equal((await detectLinuxInstall(exe, {}, dir))?.kind, "pacman");
    // variables héritées d'une AUTRE AppImage : ignorées
    assert.equal((await detectLinuxInstall(exe, env, dir))?.kind, "pacman");
    mkdirSync(path.join(dir, "var/lib/dpkg/info"), { recursive: true });
    writeFileSync(path.join(dir, "var/lib/dpkg/info/relaunch.list"), "");
    assert.equal((await detectLinuxInstall(exe, {}, dir))?.kind, "deb");
    assert.equal(await detectLinuxInstall("/home/a/relaunch/relaunch", {}, dir), null);
  } finally {
    cleanup();
  }
});

test("AppImage : mise à jour, validation, puis retour arrière avec la version gardée", { skip: LINUX }, async () => {
  const { dir, cleanup } = tempDir("maj-appimage");
  try {
    const exe = path.join(dir, "Mes applis", "ReLaunch.AppImage");
    mkdirSync(path.dirname(exe));
    writeFileSync(exe, "V1", { mode: 0o755 });
    const i: LinuxInstall = { kind: "appimage", exe, args: [] };
    let clock = 1_800_000_000_000;
    const env = (version: string): UpdateEnv => ({
      dataDir: path.join(dir, "data"), execPath: exe, version, platform: "linux", packaged: true, store: new JsonStore(), publicKey: PUB, ext: "AppImage",
      start: async () => assert.fail("aucun installeur Windows"),
      install: (f, s) => linuxInstall(i, f, s, sha256File),
      now: () => new Date((clock += 60_000)),
    });
    const keep = async (e: UpdateEnv, v: string, content: string, proofOf = content) => {
      const f = path.join(files(e).updates, installerName(e, v));
      mkdirSync(path.dirname(f), { recursive: true });
      writeFileSync(f, content);
      await writeProof(e, f, { version: v, sha256: sha(proofOf), signature: signed(v, proofOf) });
      return f;
    };
    const e1 = env("1.0.0");
    await keep(e1, "1.0.0", "V1");
    await assert.rejects(applyInstaller(e1, await keep(e1, "1.1.0", "PIRATE", "V1.1"), "1.1.0"), /non vérifié/);
    assert.equal(readFileSync(exe, "utf8"), "V1");
    await applyInstaller(e1, await keep(e1, "1.1.0", "V1.1"), "1.1.0");
    assert.equal(readFileSync(exe, "utf8"), "V1.1");
    assert.equal(statSync(exe).mode & 0o777, 0o755, "exécutable");
    assert.deepEqual(readdirSync(path.dirname(exe)), ["ReLaunch.AppImage"], "aucun fichier temporaire");

    // deux démarrages ratés : retour proposé, avec la version précédente vérifiée
    const e2 = env("1.1.0");
    assert.equal(await startupCheck(e2), null);
    const back = await startupCheck(e2);
    assert.equal(back?.data.from, "1.0.0");
    await restorePrevious(e2, back!);
    assert.equal(readFileSync(exe, "utf8"), "V1");

    // nouvelle tentative, cette fois validée
    await applyInstaller(e1, path.join(files(e1).updates, installerName(e1, "1.1.0")), "1.1.0");
    assert.equal(await markHealthy(e2), true);
    assert.deepEqual(readdirSync(files(e2).updates).sort(), ["ReLaunch-Setup-1.1.0.AppImage", "ReLaunch-Setup-1.1.0.AppImage.preuve.json"]);
  } finally {
    cleanup();
  }
});

test("mot de passe annulé : message clair, rien en attente ; empreinte transmise au script", { skip: LINUX }, async () => {
  const { dir, cleanup } = tempDir("maj-refus");
  try {
    const calls: string[][] = [];
    let code = 126;
    const e: UpdateEnv = {
      dataDir: dir, execPath: "/opt/ReLaunch/relaunch", version: "1.0.0", platform: "linux", packaged: true, store: new JsonStore(), publicKey: PUB, ext: "pkg.tar.xz",
      start: async () => assert.fail("aucun installeur Windows"),
      install: (f, s) => linuxInstall({ kind: "pacman", exe: "/opt/ReLaunch/relaunch", args: [] }, f, s, sha256File, async (file, args) => (calls.push([file, ...args]), { code, stderr: "" })),
    };
    const repo = "Rexidelamort/WeCraft-Releases";
    const url = (n: string) => `https://github.com/${repo}/releases/download/v1.1.0/${n}`;
    const asset = LINUX_FILES.pacman.asset;
    const rel = { tag_name: "v1.1.0", body: "", assets: [{ name: asset, size: 3, digest: `sha256:${sha("PKG")}`, browser_download_url: url(asset) }, { name: `${asset}.ed25519`, browser_download_url: url(`${asset}.ed25519`) }] };
    const net = { fetch: fakeFetch({ [`https://api.github.com/repos/${repo}/releases?per_page=30`]: { body: JSON.stringify([rel]) }, [url(`${asset}.ed25519`)]: { body: signed("1.1.0", "PKG") } }) };
    assert.equal((await fetchLatestRelease(net, repo, false, asset)).signature, signed("1.1.0", "PKG"), "signature du paquet Arch trouvée");

    let quits = 0;
    const svc = new UpdateService({ env: e, net, asset, quit: () => void quits++, download: async (_i, dest) => (mkdirSync(path.dirname(dest), { recursive: true }), writeFileSync(dest, "PKG"), "") });
    const c = await svc.check(true);
    assert.equal(c.state === "available" && c.auto, true);
    const run = async () => {
      assert.equal(svc.install(), true);
      while (svc.status().phase === "download" || (svc.status().phase === "restart" && !svc.handedOff)) await new Promise((r) => setTimeout(r, 5));
    };
    await run();
    assert.match(svc.status().message, /Mot de passe non donné/);
    assert.equal(existsSync(files(e).pending), false);
    assert.equal(await notApplied(e), null);
    assert.equal(quits, 0);
    assert.deepEqual(calls[0], ["/usr/bin/pkexec", "/opt/ReLaunch/resources/relaunch-maj", "pacman", path.join(files(e).updates, "ReLaunch-Setup-1.1.0.pkg.tar.xz"), sha("PKG")]);
    code = 0;
    await run();
    assert.equal(svc.handedOff, true);
    for (const k of [127, 20, 23, null]) assert.ok(installError(k, "deb").length > 20);
  } finally {
    cleanup();
  }
});

test("script administrateur : refuse tout ce qui n'est pas un paquet vérifié", { skip: LINUX }, () => {
  const { dir, cleanup } = tempDir("maj-script");
  try {
    const script = path.join(__dirname, "..", "..", "build", "linux", "relaunch-maj");
    const f = path.join(dir, "a.deb");
    writeFileSync(f, "x");
    const run = (...a: string[]) => spawnSync("/bin/sh", [script, ...a]).status;
    assert.equal(run("deb", f, sha("autre")), 20, "empreinte différente");
    assert.equal(run("deb", path.join(dir, "absent"), sha("x")), 20);
    assert.equal(run("rpm", f, sha("x")), 21);
    assert.equal(run("deb", "a.deb", sha("x")), 21, "chemin relatif");
    assert.equal(run("deb", f, "$(id)"), 21);
    assert.equal(run("deb", f), 21);
  } finally {
    cleanup();
  }
});

test("redémarrage : attend la fin de l'ancien processus, chemin avec espaces", { skip: LINUX }, () => {
  const { dir, cleanup } = tempDir("maj-relance");
  try {
    const exe = path.join(dir, "Re Launch");
    writeFileSync(exe, `#!/bin/sh\necho "$1" > "${dir}/ok"\n`, { mode: 0o755 });
    const c = relaunchCommand({ kind: "appimage", exe, args: ["--appimage-extract-and-run"] }, 2 ** 22 + 1);
    assert.equal(spawnSync(c.file, c.args).status, 0);
    assert.equal(readFileSync(path.join(dir, "ok"), "utf8").trim(), "--appimage-extract-and-run");
  } finally {
    cleanup();
  }
});
