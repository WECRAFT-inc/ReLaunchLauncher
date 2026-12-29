// Menu principal des modpacks d'event : pas de bouton « Solo ». Vaut pour tous les events, sans rien ajouter au pack.
//
// Un launcher ne peut pas toucher aux menus du jeu : il faut un mod côté client. ReLaunch installe FancyMenu et ses
// dépendances depuis Modrinth (seule source autorisée par sa licence, jamais réhébergé ; SHA-512 vérifié), dans la
// version faite pour le Minecraft et le loader du pack, et lui donne une disposition qui cache « Solo ».
// Couvert : ce que FancyMenu couvre (1.12.2, 1.16.5, puis 1.18.2 et plus). Vanilla et versions absentes : menu normal.
// Un échec ne bloque jamais le lancement.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveModpack, type Download, type Fetch, type PlanItem } from "../modpacks/modrinth";

const SLUG = "fancymenu";
/** Écran titre selon le loader et l'époque ; FancyMenu ignore les noms qui n'existent pas dans le jeu lancé. */
const TITLE_CLASSES = ["net.minecraft.client.gui.screens.TitleScreen", "net.minecraft.class_442", "net.minecraft.client.gui.screen.MainMenuScreen", "net.minecraft.client.gui.GuiMainMenu"];

/** Fichiers voulus pour cette version (liste relue sur Modrinth à chaque démarrage de ReLaunch, jamais sur le disque du joueur). */
const plans = new Map<string, Promise<PlanItem[]>>();
export async function eventMenuPlan(mc: string, loader: string | null, api: Fetch): Promise<PlanItem[]> {
  if (!loader) return [];
  const key = `${mc}|${loader}`;
  let p = plans.get(key);
  if (!p) {
    p = resolveModpack(mc, loader, [{ project_id: SLUG, title: "FancyMenu" }], api).then(({ plan, warnings }) => {
      if (warnings.length) throw new Error(warnings.join(" ")); // mod ou dépendance absent : rien plutôt qu'un jeu qui plante
      return plan;
    });
    plans.set(key, p);
    p.catch(() => plans.delete(key)); // coupure passagère : nouvel essai au prochain lancement
  }
  return p;
}

const sha512 = async (file: string): Promise<string | null> => readFile(file).then((b) => createHash("sha512").update(b).digest("hex"), () => null);
/** Nom du mod sans loader ni version : « fancymenu_forge_3.2.jar » → « fancymenu », « fabric-api-0.92.jar » → « fabric-api ». */
export function family(file: string): string {
  const out: string[] = [];
  for (const w of file.toLowerCase().replace(/\.jar$/, "").split(/[-_+ .]/)) {
    if (/^v?\d/.test(w) || /^mc\d*$/.test(w)) break;
    if (!out.length || !/^(fabric|forge|neoforge|quilt)$/.test(w)) out.push(w);
  }
  return out.join("-");
}

/** Vrai si ce fichier de mods/ est bien l'un des nôtres, à l'octet près (sinon : ajout du joueur, retiré d'un pack verrouillé). */
export async function isEventMenuFile(plan: PlanItem[], gameDir: string, name: string): Promise<boolean> {
  const item = plan.find((i) => i.filename === name);
  return !!item && (await sha512(path.join(gameDir, "mods", name))) === item.sha512.toLowerCase();
}

const section = (name: string, values: Record<string, string>) => `${name} {\n${Object.entries(values).map(([k, v]) => `  ${k} = ${v}\n`).join("")}}\n`;
/** Disposition « sans Solo ». FancyMenu 3 et 2 (Minecraft 1.12, 1.16, 1.19.3…) n'ont pas le même format. */
export function layoutText(major: number): string {
  if (major >= 3) {
    return `type = fancymenu_layout\n\n${section("layout-meta", { identifier: "title_screen", is_enabled: "true" })}\n${section("vanilla_button", { element_type: "vanilla_button", instance_identifier: "mc_titlescreen_singleplayer_button", anchor_point: "vanilla", is_hidden: "true" })}`;
  }
  return `type = menu\n\n${section("customization-meta", { identifier: TITLE_CLASSES[0]! })}\n${section("customization", { action: "hidebutton", identifier: "%id=button_compatibility_id:mc_titlescreen_singleplayer_button%" })}`;
}
/** Version majeure de FancyMenu d'après son fichier (« fancymenu_forge_3.11.3_MC_1.20.1.jar »). */
export function fancyMajor(file: string): number {
  return Number(/(?:^|[^\d.])v?(\d+)\.\d+(?:\.\d+)*/.exec(file)?.[1] ?? 3);
}

/** Écrit la disposition. Les réglages d'un pack qui utilise déjà FancyMenu sont gardés : le bouton est caché en plus. */
async function configure(gameDir: string, major: number): Promise<void> {
  const dir = path.join(gameDir, "config", "fancymenu");
  await mkdir(path.join(dir, "customization"), { recursive: true });
  await writeFile(path.join(dir, "customization", "relaunch_event.txt"), layoutText(major), "utf8");
  const list = path.join(dir, "customizablemenus.txt");
  const old = await readFile(list, "utf8").catch(() => "");
  if (!TITLE_CLASSES.some((c) => old.includes(c))) {
    await writeFile(list, `${old.includes("type") ? old.trimEnd() : "type = customizablemenus"}\n\n${TITLE_CLASSES.map((c) => section(c, {})).join("\n")}`, "utf8");
  }
  // premier lancement : ni page de bienvenue ni barre d'édition de FancyMenu (le fichier est ensuite à lui)
  const opt = path.join(dir, major >= 3 ? "options.txt" : "config.txt");
  await writeFile(opt, `##[customization]\n\nB:${major >= 3 ? "modpack_mode = 'true'" : "showcustomizationbuttons = 'false'"};\n`, { encoding: "utf8", flag: "wx" }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "EEXIST") throw e;
  });
}

/** Prépare le menu d'un event, une fois les fichiers officiels en place. Renvoie une phrase pour le journal, ou null. */
export async function syncEventMenu(gameDir: string, plan: PlanItem[], download: Download): Promise<string | null> {
  const mods = path.join(gameDir, "mods");
  const present = (await readdir(mods).catch(() => [] as string[])).filter((n) => /\.jar$/i.test(n));
  const inPack = present.find((n) => family(n) === SLUG && !plan.some((i) => i.filename === n));
  if (inPack) {
    await configure(gameDir, fancyMajor(inPack));
    return null;
  }
  const main = plan.find((i) => i.project_id === SLUG);
  if (!main) return null;
  await mkdir(mods, { recursive: true });
  const added: string[] = [];
  for (const i of plan) {
    // bibliothèque déjà fournie par le pack : la sienne compte, deux versions empêcheraient le jeu de démarrer
    if (present.some((n) => n !== i.filename && family(n) === family(i.filename))) continue;
    if (await isEventMenuFile(plan, gameDir, i.filename)) continue;
    await download(i.url, path.join(mods, i.filename), i.sha512, i.sha1);
    added.push(i.filename);
  }
  await configure(gameDir, fancyMajor(main.filename));
  return added.length ? `menu sans Solo installé (${added.join(", ")})` : null;
}
