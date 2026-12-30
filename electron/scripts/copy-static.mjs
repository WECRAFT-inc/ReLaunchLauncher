// Copie les fichiers statiques de l'interface (HTML, CSS, images, polices) vers dist/src/renderer.
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src", "renderer");
const out = join(root, "dist", "src", "renderer");
mkdirSync(out, { recursive: true });
cpSync(join(src, "index.html"), join(out, "index.html"));
for (const f of ["fonts.css", "prototype.css", "wecraft.css", "relaunch.css"]) cpSync(join(src, f), join(out, f));
cpSync(join(src, "assets"), join(out, "assets"), { recursive: true });
// skins de saison livrés avec le launcher (calendrier : src/main/skins/seasonal.ts)
cpSync(join(root, "src", "skins-saison"), join(out, "skins-saison"), { recursive: true });
