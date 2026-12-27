// Particularités de Linux : processus Java (sans lire leur ligne de commande, qui contient le jeton de session)
// et environnement des programmes lancés depuis l'AppImage.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Numéros des processus Java en cours, d'après /proc/<pid>/comm (nom du programme SEULEMENT, jamais /proc/<pid>/cmdline).
 * Lève une erreur si /proc est illisible : la partie est alors suivie par le journal du jeu.
 */
export async function linuxJavaPids(proc = "/proc"): Promise<number[]> {
  const pids = (await readdir(proc)).filter((n) => /^\d{1,10}$/.test(n));
  const names = await Promise.all(pids.map((n) => readFile(path.join(proc, n, "comm"), "utf8").catch(() => ""))); // processus fini entre-temps
  return pids.filter((_, i) => /^javaw?$/.test(names[i]!.trim())).map(Number);
}

/**
 * Environnement d'un programme externe (jeu, launcher officiel). L'AppImage ajoute ses propres bibliothèques à
 * LD_LIBRARY_PATH et à quelques autres variables : Java et le launcher officiel doivent utiliser celles du système.
 */
export function externalEnv(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  const root = env["APPDIR"];
  if (platform !== "linux" || !root || !path.posix.isAbsolute(root)) return env;
  const out: NodeJS.ProcessEnv = { ...env };
  const inside = (p: string) => p === root || p.startsWith(`${root.replace(/\/+$/, "")}/`);
  for (const k of ["LD_LIBRARY_PATH", "PATH", "XDG_DATA_DIRS", "GSETTINGS_SCHEMA_DIR"]) {
    if (out[k] === undefined) continue;
    const kept = out[k]!.split(":").filter((p) => p && !inside(p));
    if (kept.length) out[k] = kept.join(":");
    else delete out[k];
  }
  for (const k of ["APPDIR", "APPIMAGE", "ARGV0", "OWD"]) delete out[k];
  return out;
}
