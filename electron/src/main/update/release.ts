// Dernière release et téléchargement vérifié (lot E5), port de fetch_latest_release / download_update.
//
// Ordre des contrôles (plus strict que la version Python, même résultat pour une release valide) :
//   1. signature Ed25519 de (version, empreinte publiée) vérifiée AVANT de télécharger ;
//   2. téléchargement en fichier temporaire, empreinte SHA-256 vérifiée avant de garder le fichier.
// Une release sans empreinte ou sans signature est refusée. Serveurs GitHub en HTTPS uniquement.
import { unlink } from "node:fs/promises";
import { downloadVerified, fetchBytes, fetchJson, type NetOptions } from "../net/download";
import { INSTALLER_NAME } from "./pending";
import { checkUpdateSignature, isNewer, isBetaVersion, UpdateRefused } from "./signature";

export const GITHUB_REPO = "Rexidelamort/WeCraft-Releases";
/** Nom de l'installeur publié dans chaque release (le seul .exe retenu). */
export const PUBLISHED_NAME = "ReLaunch.exe";
/** Sans installation automatique possible sous Linux : une release compte si elle contient l'AppImage. */
export const PUBLISHED_NAME_LINUX = "ReLaunch.AppImage";
/** Signature d'un fichier : « .sig », sauf le paquet Arch (pacman prendrait un « .sig » pour une signature PGP). */
const signatureName = (asset: string): string => `${asset}${asset.endsWith(".pkg.tar.xz") ? ".ed25519" : ".sig"}`;
export const UPDATE_HOSTS: ReadonlySet<string> = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

export interface ReleaseInfo {
  version: string;
  notes: string;
  page: string;
  url: string | null;
  size: number;
  sha256: string | null;
  signature: string | null;
  /** Bêta : « pre-release » sur GitHub, ou numéro en « -beta ». */
  beta?: boolean;
}

const net = (opts: NetOptions): NetOptions => ({ ...opts, allowedHosts: UPDATE_HOSTS });
const HEX64 = /^[0-9a-f]{64}$/i;

interface Asset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  digest?: unknown;
}

async function readSmall(url: string, opts: NetOptions): Promise<string> {
  return (await fetchBytes(url, 4096, {}, net(opts))).toString("utf8");
}

/**
 * Dernière release publiée : version, notes, installeur, son empreinte SHA-256 et sa signature.
 * Seul l'installeur « ReLaunch.exe » est retenu (jamais un autre .exe,
 * par exemple le WeCraft.exe de la version Python) ; un tag qui ne donne pas un nom sûr = pas d'installeur.
 */
export async function fetchLatestRelease(opts: NetOptions = {}, repo: string = GITHUB_REPO, beta = false, asset: string = PUBLISHED_NAME): Promise<ReleaseInfo> {
  // Le launcher choisit lui-même la release la plus récente PAR NUMÉRO DE VERSION. « /releases/latest » ne suffit
  // pas : GitHub la choisit d'après la date de création, identique pour toutes les releases de WeCraft-Releases
  // (date du commit du dépôt), et pouvait ainsi rester sur 2.0.23-rc1 quand 2.0.23-rc2 était publiée.
  const d = await pickNewest(opts, repo, beta, asset).catch(() => null);
  if (d) return parseRelease(d, opts, repo, asset);
  const latest = await fetchJson<Record<string, unknown>>(`https://api.github.com/repos/${repo}/releases/latest`, 2 * 1024 * 1024, {}, net(opts));
  return parseRelease(latest, opts, repo, asset);
}

/**
 * Release publiée la plus récente (jamais un brouillon) qui contient l'installeur ReLaunch.
 * Les releases marquées « prerelease » sur GitHub, ou numérotées « -beta », ne sont retenues que sur le canal bêta (« Participer à la bêta »).
 * Les tags « -rcN » publiés comme releases normales sont proposés à tous, dans l'ordre rc1 < rc2 < version finale.
 * null si aucune : on revient à « latest ».
 */
async function pickNewest(opts: NetOptions, repo: string, beta: boolean, asset: string): Promise<Record<string, unknown> | null> {
  const list = await fetchJson<unknown>(`https://api.github.com/repos/${repo}/releases?per_page=30`, 4 * 1024 * 1024, {}, net(opts));
  let best: Record<string, unknown> | null = null;
  for (const r of Array.isArray(list) ? (list as Record<string, unknown>[]) : []) {
    if (!r || typeof r !== "object" || r["draft"] === true || typeof r["tag_name"] !== "string") continue;
    if (isBeta(r) && !beta) continue;
    const assets = Array.isArray(r["assets"]) ? (r["assets"] as Asset[]) : [];
    if (!assets.some((a) => typeof a.name === "string" && a.name.toLowerCase() === asset.toLowerCase())) continue;
    if (!best || isNewer(r["tag_name"], String(best["tag_name"]))) best = r;
  }
  return best;
}

/** « -beta » compte même si la case « pre-release » a été oubliée : une bêta ne part jamais chez tout le monde. */
const isBeta = (r: Record<string, unknown>): boolean => r["prerelease"] === true || (typeof r["tag_name"] === "string" && isBetaVersion(r["tag_name"]));

/** Empreinte et signature publiées pour UNE version (release « v<version> »), sinon null. */
export async function fetchReleaseProof(version: string, opts: NetOptions = {}, repo: string = GITHUB_REPO): Promise<{ sha256: string; signature: string } | null> {
  if (!INSTALLER_NAME.test(`ReLaunch-Setup-${version}.exe`)) return null;
  const d = await fetchJson<Record<string, unknown>>(`https://api.github.com/repos/${repo}/releases/tags/v${version}`, 2 * 1024 * 1024, {}, net(opts));
  const r = await parseRelease(d, opts, repo);
  return r.version === version && r.sha256 && r.signature ? { sha256: r.sha256, signature: r.signature } : null;
}

async function parseRelease(d: Record<string, unknown>, opts: NetOptions, repo: string, asset: string = PUBLISHED_NAME): Promise<ReleaseInfo> {
  const assets = (Array.isArray(d["assets"]) ? d["assets"] : []) as Asset[];
  const nameOf = (a: Asset) => (typeof a.name === "string" ? a.name.toLowerCase() : "");
  const tag0 = typeof d["tag_name"] === "string" ? d["tag_name"] : "";
  // le tag doit donner un nom de fichier sûr : l'installeur est gardé sous « ReLaunch-Setup-<version>.exe »
  const safeTag = INSTALLER_NAME.test(`ReLaunch-Setup-${tag0.replace(/^[vV]+/, "")}.exe`);
  const exe = safeTag ? (assets.find((a) => nameOf(a) === asset.toLowerCase()) ?? null) : null;
  let sha: string | null = null;
  let sig: string | null = null;
  if (exe) {
    const digest = typeof exe.digest === "string" ? exe.digest : "";
    if (digest.startsWith("sha256:")) sha = digest.slice(7);
    else {
      const side = assets.find((a) => nameOf(a) === `${nameOf(exe)}.sha256`);
      if (side && typeof side.browser_download_url === "string") sha = (await readSmall(side.browser_download_url, opts)).split(/\s+/).filter(Boolean)[0] ?? null;
    }
    const sigAsset = assets.find((a) => nameOf(a) === signatureName(nameOf(exe)));
    if (sigAsset && typeof sigAsset.browser_download_url === "string") sig = (await readSmall(sigAsset.browser_download_url, opts)).trim() || null;
  }
  const tag = typeof d["tag_name"] === "string" ? d["tag_name"] : "";
  return {
    version: tag.replace(/^[vV]+/, ""),
    notes: (typeof d["body"] === "string" ? d["body"] : "").trim(),
    page: typeof d["html_url"] === "string" ? d["html_url"] : `https://github.com/${repo}/releases`,
    url: exe && typeof exe.browser_download_url === "string" ? exe.browser_download_url : null,
    size: exe && typeof exe.size === "number" ? exe.size : 0,
    sha256: sha && HEX64.test(sha) ? sha.toLowerCase() : null,
    signature: sig,
    beta: isBeta(d),
  };
}

/**
 * Télécharge la mise à jour dans `dest` (signature puis empreinte vérifiées) ; renvoie la note de signature.
 * En cas d'échec, `dest` n'existe pas.
 */
export async function downloadUpdate(info: ReleaseInfo, dest: string, opts: NetOptions & { onBytes?: (n: number) => void } = {}): Promise<string> {
  if (!info.url) throw new UpdateRefused("Cette release ne contient pas d'installeur.");
  if (!info.sha256) throw new UpdateRefused("Cette release n'a pas d'empreinte SHA-256 : mise à jour annulée par sécurité.");
  const note = checkUpdateSignature(info, info.sha256); // refus AVANT tout téléchargement
  try {
    const expected: { sha256: string; size?: number } = { sha256: info.sha256 };
    if (info.size > 0) expected.size = info.size;
    await downloadVerified(info.url, dest, expected, { ...net(opts), maxBytes: 1024 * 1024 * 1024, ...(opts.onBytes ? { onBytes: opts.onBytes } : {}) });
  } catch (e) {
    await unlink(dest).catch(() => undefined);
    throw e;
  }
  return note;
}
