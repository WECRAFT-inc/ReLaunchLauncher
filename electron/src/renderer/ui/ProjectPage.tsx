// Page d'un projet Modrinth dans ReLaunch (inspirée des pages de projet de Modrinth) : description, versions,
// galerie, compatibilité, licence, liens, dates, état d'installation et actions possibles selon le type.
// Tout vient de l'API Modrinth via le processus principal ; un champ absent n'est jamais inventé.
import { useEffect, useMemo, useState } from "react";
import type { ContentMeta, ProjectType, ProjectVersion, ProjectView } from "../../shared/api";
import { useApp } from "./ctx";
import { Ic } from "./Ic";
import { JobView, useJob } from "./Import";
import { MdView } from "./MdView";
import { CATEGORY_FR } from "./model";
import { useEscapeLayer } from "./keys";
import { t, lang } from "./i18n";

export const TYPE_LABEL: Record<ProjectType, string> = { modpack: "Modpack", mod: "Mod", resourcepack: "Pack de ressources", shader: "Shader" };
const SIDE: Record<string, string> = { required: "requis", optional: "facultatif", unsupported: "non pris en charge" };
export const LOADER_NAME: Record<string, string> = { fabric: "Fabric", forge: "Forge", neoforge: "NeoForge", quilt: "Quilt", iris: "Iris", optifine: "OptiFine", canvas: "Canvas", vanilla: "Vanilla", minecraft: "Minecraft", datapack: "Data pack" };

export function shortCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(".", lang() === "en" ? "." : ",")}${lang() === "en" ? "M" : " M"}`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}${lang() === "en" ? "k" : " k"}`;
  return String(n);
}
export function frDate(iso: string | null): string {
  if (!iso) return t("non renseigné");
  return new Date(iso).toLocaleDateString(lang() === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" });
}
export function fromNow(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const d = Math.max(0, now - Date.parse(iso));
  const day = 864e5;
  if (d < 36e5) return t("il y a moins d'une heure");
  if (d < day) return t("il y a {n} h", { n: Math.round(d / 36e5) });
  const j = Math.round(d / day);
  if (j < 30) return j === 1 ? t("hier") : t("il y a {n} jours", { n: j });
  const m = Math.round(j / 30);
  if (m < 12) return t("il y a {n} mois", { n: m });
  const y = Math.round(j / 365);
  return t(y > 1 ? "il y a {n} ans" : "il y a {n} an", { n: y });
}

/** Image de projet avec remplacement propre si elle manque ou ne se charge pas. */
export function ProjIcon({ src, title, size = 64 }: { src: string | null; title: string; size?: number }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return (
    <span className="pj-ico" style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.4)}px` }} aria-hidden="true">
      {src && !bad ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : <b>{title.slice(0, 1).toUpperCase() || "?"}</b>}
    </span>
  );
}

/** Versions de Minecraft condensées : « 1.21.1, 1.21, 1.20.6 … 1.16.5 » (les releases seulement). */
function mcSummary(list: string[]): string {
  const rel = list.filter((v) => /^\d+\.\d+(\.\d+)?$/.test(v));
  if (!rel.length) return list.slice(-3).join(", ") || t("non renseigné");
  const sorted = [...rel].reverse();
  return sorted.length <= 6 ? sorted.join(", ") : `${sorted.slice(0, 4).join(", ")} … ${sorted[sorted.length - 1]} (${t("{n} versions", { n: sorted.length })})`;
}

export interface ProjectContext {
  /** Mods : ajout au WePack en préparation (« Mon modpack »). */
  inPack: boolean;
  togglePack: (p: { id: string; title: string }) => void;
  packMc: string;
  packLoader: string;
  /** Packs de ressources et shaders : instance où installer. */
  target: string;
  setTarget: (id: string) => void;
  /** « Ajouter du contenu » à une instance : l'instance est imposée (pas de choix) et nommée. */
  lockTarget?: boolean;
  /** Textes du bouton des mods ([déjà ajouté, ajouter]) ; par défaut « Mon modpack ». */
  modLabels?: [string, string];
  /** Nom de ce à quoi les mods doivent être compatibles (par défaut « ton WePack »). */
  packName?: string;
  /** Parcourir : pack de ressources ou shader ajouté au nouveau WePack en préparation. */
  extraIn?: boolean;
  toggleExtra?: (p: { id: string; title: string }) => void;
  /** Ajouter du contenu : fichiers de l'instance reconnus par Modrinth (clé « type/fichier »). */
  present?: Record<string, ContentMeta>;
  instName?: string;
  /** Pack de ressources ou shader installé depuis cette page. */
  onInstalled?: (projectId: string) => void;
  /** Installer une version précise d'un mod dans l'instance (en remplaçant `old`, fichiers de l'ancienne version). */
  addVersion?: (p: { id: string; title: string }, v: ProjectVersion, old: string[]) => void;
}

export function ProjectPage({ id, onBack, ctx }: { id: string; onBack: () => void; ctx: ProjectContext }) {
  const { inst, toast, refreshInstances, show } = useApp();
  const [p, setP] = useState<ProjectView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"desc" | "versions" | "gallery">("desc");
  const [versions, setVersions] = useState<ProjectVersion[] | null>(null);
  const [vErr, setVErr] = useState<string | null>(null);
  const [onlyCompat, setOnlyCompat] = useState(true);
  const [installed, setInstalled] = useState<string[]>([]);
  const [shot, setShot] = useState<number | null>(null);
  const [busyPack, setBusyPack] = useState(false);
  const { job, follow } = useJob((j) => j.phase === "termine" && refreshInstances());
  // Échap : ferme l'image agrandie, sinon revient aux résultats
  useEscapeLayer(true, onBack);
  useEscapeLayer(shot !== null, () => setShot(null));

  useEffect(() => {
    let alive = true;
    setP(null);
    setErr(null);
    setVersions(null);
    setTab("desc");
    void window.wecraft.projects.get(id).then((r) => {
      if (!alive) return;
      if ("error" in r) setErr(r.error);
      else setP(r);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  const type = p?.type ?? null;
  const targetInst = inst.find((i) => i.id === ctx.target) ?? null;
  // filtre de compatibilité : WePack en préparation (mods) ou instance choisie (packs, shaders)
  const compatMc = type === "mod" ? ctx.packMc : type === "resourcepack" || type === "shader" ? (targetInst?.v ?? "") : "";
  const compatLoader = type === "mod" ? ctx.packLoader : "";

  useEffect(() => {
    if (!p) return;
    let alive = true;
    setVersions(null);
    setVErr(null);
    void window.wecraft.projects.versions(p.id, onlyCompat && compatMc ? compatMc : undefined, onlyCompat && compatLoader ? compatLoader : undefined).then((r) => {
      if (!alive) return;
      if (Array.isArray(r)) setVersions(r);
      else setVErr(r.error);
    });
    return () => {
      alive = false;
    };
  }, [p, onlyCompat, compatMc, compatLoader]);

  useEffect(() => {
    if (!p || (type !== "resourcepack" && type !== "shader") || !ctx.target) return setInstalled([]);
    void window.wecraft.projects.installed(ctx.target, type).then(setInstalled);
  }, [p, type, ctx.target]);

  const compat = useMemo(() => {
    if (!p) return null;
    if (type === "mod" && ctx.packMc) {
      const mcOk = p.mcVersions.includes(ctx.packMc);
      const key = ctx.packLoader.toLowerCase();
      const lOk = p.loaders.includes(key) || (key === "quilt" && p.loaders.includes("fabric"));
      if (!mcOk || !lOk) return t("Incompatible avec {p} : {r}.", { p: `${ctx.packName ?? t("ton WePack")} (${ctx.packLoader} ${ctx.packMc})`, r: !mcOk ? t("aucune version pour Minecraft {v}", { v: ctx.packMc ?? "" }) : t("pas de version pour {l}", { l: ctx.packLoader ?? "" }) });
    }
    if ((type === "resourcepack" || type === "shader") && targetInst?.v && p.mcVersions.length && !p.mcVersions.includes(targetInst.v))
      return t("Aucune version indiquée pour Minecraft {v} (instance « {n} ») : elle peut quand même fonctionner, à vérifier.", { v: targetInst.v, n: targetInst.n });
    return null;
  }, [p, type, ctx.packMc, ctx.packLoader, targetInst]);

  const installVersion = (v: ProjectVersion) => {
    if (!p) return;
    if (type === "modpack") {
      void window.wecraft.modpacks.installVersion(v.id, p.title).then((r) => {
        if (r.ok) follow(r.job);
        else toast(r.reason === "busy" ? t("Une opération est en cours : réessaie dans un instant.") : t("Installation impossible."));
      });
    } else if (type === "resourcepack" || type === "shader") {
      if (!ctx.target) return toast(t("Choisis d'abord l'instance où installer."));
      setBusyPack(true);
      void window.wecraft.projects
        .installFile(ctx.target, v.id, mineFiles.length > 0)
        .then((r) => {
          if (r.ok) {
            const done = t("« {f} » installé dans {d} de « {n} ».", { f: r.file, d: r.dir, n: targetInst?.n ?? t("l'instance") });
            toast(r.kept?.length ? `${done} ${t("L'ancienne version n'a pas pu être retirée.")}` : r.replaced ? `${done} ${t("L'ancienne version est à la corbeille : réactive-le dans le jeu.")}` : done);
            void window.wecraft.projects.installed(ctx.target, type).then(setInstalled);
          } else toast(r.message);
          if (r.ok || r.duplicate) ctx.onInstalled?.(p.id);
        })
        .finally(() => setBusyPack(false));
    }
  };
  const best = versions?.find((v) => v.channel === "release") ?? versions?.[0] ?? null;
  // fichiers de CE projet déjà dans l'instance (une ou plusieurs versions), pour son genre seulement
  const mine = p && ctx.present ? Object.entries(ctx.present).filter(([k, m]) => k.startsWith(`${type}/`) && (m.projectId ? m.projectId === p.id : !!p.slug && m.slug === p.slug)) : [];
  const mineFiles = mine.map(([k]) => k.slice(`${type}/`.length));
  const plain = (f: string) => f.replace(/\.disabled$/i, "").toLowerCase();
  const hasVersion = (v: ProjectVersion) => (!!v.file && mineFiles.some((f) => plain(f) === v.file!.name.toLowerCase())) || mine.some(([, m]) => !!m.version && m.version === v.number);

  if (err)
    return (
      <div className="pj">
        <button className="btn sm" onClick={onBack}>
          <Ic n="back" className="ico" />
          {t("Retour aux résultats")}
        </button>
        <div className="empty">{err}</div>
      </div>
    );
  if (!p)
    return (
      <div className="pj">
        <button className="btn sm" onClick={onBack}>
          <Ic n="back" className="ico" />
          {t("Retour aux résultats")}
        </button>
        <div className="empty">{t("Chargement de la page…")}</div>
      </div>
    );

  const action = () => {
    if (type === "mod")
      return (
        <button className={`btn${ctx.inPack ? " present" : " pri"}`} disabled={(!!compat && !ctx.inPack) || (ctx.lockTarget && (ctx.inPack || mine.length > 0))} onClick={() => ctx.togglePack({ id: p.id, title: p.title })}>
          {ctx.inPack || (ctx.lockTarget && mine.length) ? (ctx.modLabels?.[0] ?? t("Dans Mon modpack")) : (ctx.modLabels?.[1] ?? t("Ajouter à Mon modpack"))}
        </button>
      );
    if (type === "modpack")
      return (
        <button className="btn pri" disabled={!best || job?.phase === "en-cours"} onClick={() => best && installVersion(best)}>
          <Ic n="dl" />
          {best ? t("Installer ({n})", { n: best.number }) : t("Installer")}
        </button>
      );
    if (type === "resourcepack" || type === "shader")
      return (
        <span className="pj-target">
          {ctx.lockTarget ? null : (
            <select value={ctx.target} onChange={(e) => ctx.setTarget(e.target.value)} aria-label={t("Instance où installer")}>
              <option value="">{t("Choisir l'instance…")}</option>
              {inst.map((i) => (
                <option key={i.id} value={i.id}>
                  {`${i.n} (${i.v || "?"})`}
                </option>
              ))}
            </select>
          )}
          {mine.length ? (
            <button className="btn present" disabled title={mineFiles.join(", ")}>
              <Ic n="check" className="ico" />
              {t("Déjà dans « {n} »", { n: ctx.instName || targetInst?.n || "" })}
            </button>
          ) : <button className="btn pri" disabled={!best || !ctx.target || busyPack} onClick={() => best && installVersion(best)}>
            <Ic n="dl" />
            {ctx.lockTarget ? t("Installer dans « {n} »", { n: targetInst?.n ?? "" }) : t("Installer")}
          </button>}
          {ctx.toggleExtra ? (
            <button className={`btn${ctx.extraIn ? "" : " ghost"}`} onClick={() => ctx.toggleExtra!({ id: p.id, title: p.title })}>
              {ctx.extraIn ? t("Dans Mon modpack") : t("Ajouter à Mon modpack")}
            </button>
          ) : null}
        </span>
      );
    return null;
  };

  return (
    <div className="pj">
      <button className="btn sm" onClick={onBack}>
        <Ic n="back" className="ico" />
          {t("Retour aux résultats")}
      </button>
      <div className="pj-head card">
        <ProjIcon src={p.icon} title={p.title} size={84} />
        <div className="pj-title">
          <h2>{p.title}</h2>
          <small className="muted">{[type ? t(TYPE_LABEL[type]) : null, p.author ? `${t("par")} ${p.author}` : null].filter(Boolean).join(", ")}</small>
          <p>{p.description}</p>
          <span className="pj-stats">
            <span>
              <Ic n="dl" />
              {t("{n} téléchargements", { n: shortCount(p.downloads) })}
            </span>
            <span>
              <Ic n="heart" />
              {t("{n} abonnés", { n: shortCount(p.followers) })}
            </span>
            {p.updated ? <span>{t("Mis à jour {d}", { d: fromNow(p.updated) })}</span> : null}
          </span>
          <span className="mp-tags">
            {[...p.categories, ...p.extraCategories].slice(0, 10).map((c) => (
              <span key={c} className="tag">
                {CATEGORY_FR[c] ? t(CATEGORY_FR[c]!) : LOADER_NAME[c] ?? c}
              </span>
            ))}
          </span>
        </div>
        <div className="pj-act">
          {action()}
          {p.page ? (
            <button className="btn sm" onClick={() => void window.wecraft.projects.openLink(p.page!)}>
              <Ic n="ext" />
              {t("Page Modrinth")}
            </button>
          ) : null}
        </div>
      </div>
      {compat ? <div className="pj-warn">{compat}</div> : null}
      <JobView job={job} />
      {job?.phase === "termine" ? (
        <button className="btn sm" onClick={() => show("wecraft")}>
          {t("Voir dans WeCraft")}
        </button>
      ) : null}
      <div className="pj-grid">
        <div className="pj-main">
          <div className="chips pj-tabs" role="tablist">
            <button className="chip" role="tab" aria-pressed={tab === "desc" ? "true" : "false"} onClick={() => setTab("desc")}>
              {t("Description")}
            </button>
            <button className="chip" role="tab" aria-pressed={tab === "versions" ? "true" : "false"} onClick={() => setTab("versions")}>
              {`${t("Versions")}${versions ? ` (${versions.length}${versions.length === 100 ? "+" : ""})` : ""}`}
            </button>
            {p.gallery.length ? (
              <button className="chip" role="tab" aria-pressed={tab === "gallery" ? "true" : "false"} onClick={() => setTab("gallery")}>
                {t("Galerie ({n})", { n: p.gallery.length })}
              </button>
            ) : null}
          </div>
          {tab === "desc" ? (
            <div className="card">
              <MdView blocks={p.body} />
            </div>
          ) : null}
          {tab === "versions" ? (
            <div className="card pj-versions">
              {compatMc || compatLoader ? (
                <label className="pj-only">
                  <input type="checkbox" checked={onlyCompat} onChange={(e) => setOnlyCompat(e.target.checked)} />
                  {t("Seulement les versions pour {l}", { l: [compatMc && `Minecraft ${compatMc}`, compatLoader].filter(Boolean).join(", ") })}
                </label>
              ) : null}
              {vErr ? <div className="empty">{vErr}</div> : null}
              {!versions && !vErr ? <small className="faint">{t("Chargement des versions…")}</small> : null}
              {versions && !versions.length ? <div className="empty">{t("Aucune version publiée pour ce filtre.")}</div> : null}
              {versions?.map((v) => {
                const has = (!!v.file && installed.includes(v.file.name)) || (type !== "modpack" && hasVersion(v));
                return (
                  <div key={v.id} className="pj-ver">
                    <span className={`pj-ch ${v.channel}`}>{v.channel === "release" ? "R" : v.channel === "beta" ? "B" : "A"}</span>
                    <span className="pj-vtxt">
                      <b>{v.name || v.number}</b>
                      <small className="muted">{`${v.number}, ${v.loaders.map((l) => LOADER_NAME[l] ?? l).join(", ") || t("loader inconnu")}, Minecraft ${mcSummary(v.mcVersions)}`}</small>
                      <small className="faint">{`${frDate(v.published)}, ${t("{n} téléchargements", { n: shortCount(v.downloads) })}${v.dependencies ? `, ${t(v.dependencies > 1 ? "{n} dépendances requises" : "{n} dépendance requise", { n: v.dependencies })}` : ""}${v.file ? `, ${v.file.name}` : ""}`}</small>
                    </span>
                    {type === "mod" && ctx.present ? (
                      hasVersion(v) ? (
                        <span className="pj-has" title={t("Cette version est déjà dans « {n} »", { n: ctx.instName ?? "" })} aria-label={t("Déjà présente")}>
                          <Ic n="check" className="ico" />
                        </span>
                      ) : ctx.addVersion ? (
                        <button className="btn sm" disabled={job?.phase === "en-cours"} onClick={() => ctx.addVersion!({ id: p.id, title: p.title }, v, mineFiles)} title={mineFiles.length ? t("Installe cette version à la place de celle présente (l'ancienne part à la corbeille)") : t("Installe cette version et ses dépendances obligatoires")}>
                          {mineFiles.length ? t("Remplacer par celle-ci") : t("Installer")}
                        </button>
                      ) : null
                    ) : type === "modpack" || type === "resourcepack" || type === "shader" ? (
                      has ? (
                        <span className="pj-has" title={t("Déjà installée")} aria-label={t("Déjà installée")}>
                          <Ic n="check" className="ico" />
                        </span>
                      ) : (
                        <button className="btn sm" disabled={(type !== "modpack" && !ctx.target) || busyPack || job?.phase === "en-cours"} onClick={() => installVersion(v)}>
                          {mineFiles.length ? t("Remplacer par celle-ci") : t("Installer")}
                        </button>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {tab === "gallery" ? (
            <div className="pj-gallery">
              {p.gallery.map((g, i) => (
                <button key={i} className="pj-shot card" onClick={() => setShot(i)} title={g.title ?? ""}>
                  <img src={g.url} alt={g.title ?? ""} loading="lazy" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
                  {g.title ? <small>{g.title}</small> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <aside className="pj-side">
          <div className="card">
            <h4>{t("Compatibilité")}</h4>
            <dl>
              <dt>{t("Minecraft")}</dt>
              <dd>{mcSummary(p.mcVersions)}</dd>
              <dt>{type === "shader" ? t("Nécessite") : t("Loaders")}</dt>
              <dd>{p.loaders.map((l) => LOADER_NAME[l] ?? l).join(", ") || t("non renseigné")}</dd>
              <dt>{t("Client")}</dt>
              <dd>{p.clientSide ? t(SIDE[p.clientSide]!) : t("non renseigné")}</dd>
              <dt>{t("Serveur")}</dt>
              <dd>{p.serverSide ? t(SIDE[p.serverSide]!) : t("non renseigné")}</dd>
            </dl>
          </div>
          <div className="card">
            <h4>{t("Informations")}</h4>
            <dl>
              <dt>{t("Licence")}</dt>
              <dd>
                {p.license ? (
                  p.license.token ? (
                    <a href="#" className="md-a" onClick={(e) => (e.preventDefault(), void window.wecraft.projects.openLink(p.license!.token!))}>
                      {p.license.name || p.license.id}
                    </a>
                  ) : (
                    p.license.name || p.license.id
                  )
                ) : (
                  t("non renseignée")
                )}
              </dd>
              <dt>{t("Publié")}</dt>
              <dd>{frDate(p.published)}</dd>
              <dt>{t("Mis à jour")}</dt>
              <dd>{frDate(p.updated)}</dd>
            </dl>
          </div>
          {p.links.length ? (
            <div className="card pj-links">
              <h4>{t("Liens")}</h4>
              {p.links.map((l) => (
                <button key={l.token} className="btn sm" onClick={() => void window.wecraft.projects.openLink(l.token)}>
                  <Ic n="ext" />
                  {l.label}
                </button>
              ))}
            </div>
          ) : null}
        </aside>
      </div>
      {shot !== null && p.gallery[shot] ? (
        <div className="overlay lightbox" onClick={() => setShot(null)}>
          <div className="pj-light" role="dialog" aria-modal="true" aria-label={p.gallery[shot]!.title ?? t("Image")}>
            <img src={p.gallery[shot]!.url} alt={p.gallery[shot]!.title ?? ""} />
            {p.gallery[shot]!.title || p.gallery[shot]!.description ? <p>{[p.gallery[shot]!.title, p.gallery[shot]!.description].filter(Boolean).join(" : ")}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
