// Installation d'une mise à jour sous Linux, selon la façon dont ReLaunch a été installé :
// - AppImage : le fichier de l'AppImage est remplacé d'un coup (aucun mot de passe) ;
// - .deb / paquet Arch : apt ou pacman, avec les droits administrateur demandés par le système (polkit). ReLaunch ne
//   voit jamais le mot de passe. Seul un petit script livré avec le paquet (donc modifiable par root uniquement)
//   tourne en administrateur : il copie le fichier à l'abri et revérifie son empreinte avant de l'installer.
// Autre cas (sources, archive décompressée) : pas d'installation automatique, la page de la version s'ouvre.
// Le fichier reçu ici a déjà été vérifié (signature et empreinte, pending.ts).
import { spawn } from "node:child_process";
import { access, chmod, constants, copyFile, readdir, realpath, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { externalEnv } from "../linux";

export type LinuxKind = "appimage" | "deb" | "pacman";
export interface LinuxInstall {
  kind: LinuxKind;
  /** Programme à relancer : l'AppImage elle-même, ou /opt/ReLaunch/relaunch. */
  exe: string;
  args: string[];
}
/** Fichier de la release, extension de l'installeur gardé et nom de la signature pour chaque sorte. */
export const LINUX_FILES: Record<LinuxKind, { asset: string; ext: string }> = {
  appimage: { asset: "ReLaunch.AppImage", ext: "AppImage" },
  deb: { asset: "ReLaunch.deb", ext: "deb" },
  pacman: { asset: "ReLaunch.pkg.tar.xz", ext: "pkg.tar.xz" },
};

/** Commande longue (mot de passe à taper, puis installation) : sans délai maximal, contrairement à nodeRunner. */
export type AdminRun = (file: string, args: string[]) => Promise<{ code: number | null; stderr: string }>;
export const adminRun: AdminRun = (file, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ["ignore", "ignore", "pipe"], env: externalEnv() });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (s: string) => (stderr = (stderr + s).slice(-2000)));
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, stderr: stderr.trim() }));
  });

const PKEXEC = "/usr/bin/pkexec";
const PACKAGE_EXE = "/opt/ReLaunch/relaunch";
const HELPER = "/opt/ReLaunch/resources/relaunch-maj";

const ok = (p: Promise<unknown>) => p.then(() => true, () => false);

/** Comment cette copie de ReLaunch est-elle installée ? null : installation automatique impossible. `root` : tests. */
export async function detectLinuxInstall(execPath: string, env: NodeJS.ProcessEnv, root = "/"): Promise<LinuxInstall | null> {
  const appDir = env["APPDIR"];
  const appImage = env["APPIMAGE"];
  // APPDIR vérifié : ReLaunch (.deb) lancé depuis une AUTRE AppImage hérite de ses variables
  if (appImage && appDir && path.isAbsolute(appImage) && path.isAbsolute(appDir) && execPath.startsWith(`${appDir.replace(/\/+$/, "")}/`)) {
    const exe = await realpath(appImage).catch(() => null);
    if (!exe || !(await stat(exe)).isFile()) return null;
    // remplacement par renommage : c'est le dossier qui doit être modifiable
    if (!(await ok(access(path.dirname(exe), constants.W_OK)))) return null;
    // sans FUSE, l'AppImage a été lancée décompressée : même méthode au redémarrage
    return { kind: "appimage", exe, args: path.basename(appDir).startsWith("appimage_extracted") ? ["--appimage-extract-and-run"] : [] };
  }
  if (execPath !== PACKAGE_EXE) return null;
  const at = (p: string) => path.join(root, p);
  if (!(await ok(access(at(PKEXEC), constants.X_OK))) || !(await ok(access(at(HELPER), constants.X_OK)))) return null;
  if (await ok(access(at("/var/lib/dpkg/info/relaunch.list")))) return { kind: "deb", exe: PACKAGE_EXE, args: [] };
  const pac = await readdir(at("/var/lib/pacman/local")).catch(() => [] as string[]);
  if (pac.some((n) => /^relaunch-\d/.test(n))) return { kind: "pacman", exe: PACKAGE_EXE, args: [] };
  return null;
}

/** Message pour un code de sortie de pkexec ou de relaunch-maj. */
export function installError(code: number | null, kind: LinuxKind): string {
  if (code === 126) return "Mot de passe non donné : la mise à jour n'a pas été installée.";
  if (code === 127) return "Le système n'a pas pu demander le mot de passe administrateur (aucun agent polkit ouvert). Installe la mise à jour depuis la page de la version.";
  if (code === 20) return "Le fichier de mise à jour a changé avant l'installation : mise à jour annulée par sécurité.";
  const tool = kind === "deb" ? "apt" : "pacman";
  return `${tool} n'a pas pu installer la mise à jour (code ${code ?? "?"}). Vérifie qu'aucune autre installation n'est en cours, puis réessaie.`;
}

/** Installe le fichier vérifié. Lève une erreur (rien n'a changé) si c'est refusé. */
export async function linuxInstall(i: LinuxInstall, file: string, sha256: string, sha256Of: (f: string) => Promise<string>, run: AdminRun = adminRun, log?: (l: string) => void): Promise<void> {
  if (i.kind !== "appimage") {
    const r = await run(PKEXEC, [HELPER, i.kind, file, sha256]);
    if (r.code !== 0 && r.stderr) log?.(`installation refusée (code ${r.code}) : ${r.stderr.replace(/\s+/g, " ").slice(-600)}`);
    if (r.code !== 0) throw new Error(installError(r.code, i.kind));
    return;
  }
  // copie à côté (même disque), revérifiée, puis renommée : jamais de fichier à moitié écrit. L'AppImage en cours
  // continue sur l'ancien contenu jusqu'à sa fermeture.
  const tmp = path.join(path.dirname(i.exe), `.${path.basename(i.exe)}.maj`);
  try {
    await copyFile(file, tmp);
    if ((await sha256Of(tmp)) !== sha256) throw new Error("La copie de la mise à jour est abîmée (disque plein ?) : rien n'a été changé.");
    await chmod(tmp, 0o755);
    await rename(tmp, i.exe);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

/** Relance ReLaunch dès que ce processus est terminé (sinon la nouvelle fenêtre trouverait l'ancienne encore ouverte). */
export function relaunchCommand(i: LinuxInstall, pid: number): { file: string; args: string[] } {
  const script = 'pid=$1; shift; n=0; while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 150 ]; do sleep 0.2; n=$((n+1)); done; exec "$@"';
  return { file: "/bin/sh", args: ["-c", script, "relaunch-maj", String(pid), i.exe, ...i.args] };
}
