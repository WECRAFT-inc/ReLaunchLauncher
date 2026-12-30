// Page Découvrir : modpacks, mods, packs de ressources et shaders de Modrinth (inspirée de Modrinth).
// - Modpacks : installés dans une nouvelle instance (format .mrpack, fichiers vérifiés par SHA-512).
// - Mods : ajoutés à « Mon modpack » pour créer ou modifier un WePack (lot E7, port de la version Python).
// - Packs de ressources et shaders : installés dans l'instance choisie (resourcepacks / shaderpacks).
// Chaque résultat ouvre sa page (description, versions, galerie, compatibilité). Images servies par ReLaunch,
// avec une image de remplacement si elles manquent.
import { useEffect, useRef, useState } from "react";
import type { ContentList, ContentMeta, ModpackJob, ModpackRoot, PackRowView, ProjectHit, ProjectType, ProjectVersion } from "../../shared/api";
import { useApp, type MpDraft } from "./ctx";
import { Ic } from "./Ic";
import { JobView, useJob } from "./Import";
import { ago, CATEGORY_FR } from "./model";
import { InstIcon } from "./symbols";
import { fromNow, LOADER_NAME, ProjectPage, ProjIcon, shortCount, TYPE_LABEL } from "./ProjectPage";
import { EN, t, colon, lang } from "./i18n";

export { CATEGORY_FR };

const TABS: [ProjectType, string][] = [
  ["modpack", "Modpacks"],
  ["mod", "Mods"],
  ["resourcepack", "Packs de ressources"],
  ["shader", "Shaders"],
];
const MOD_LOADERS = ["Fabric", "Forge", "NeoForge", "Quilt"] as const;
const TAB_LOADERS: Record<ProjectType, string[]> = { modpack: [...MOD_LOADERS], mod: [...MOD_LOADERS], resourcepack: [], shader: ["Iris", "OptiFine"] };
const TAB_CATS: Record<ProjectType, string[]> = {
  modpack: ["adventure", "challenging", "combat", "kitchen-sink", "lightweight", "magic", "multiplayer", "optimization", "quests", "technology"],
  mod: ["adventure", "decoration", "economy", "equipment", "food", "game-mechanics", "library", "magic", "management", "minigame", "mobs", "optimization", "social", "storage", "technology", "transportation", "utility", "worldgen"],
  resourcepack: ["16x", "32x", "64x", "128x", "realistic", "simplistic", "vanilla-like", "themed", "cartoon", "fantasy", "gui", "fonts", "audio"],
  shader: ["realistic", "semi-realistic", "cartoon", "fantasy", "vanilla-like", "atmosphere", "shadows", "reflections", "path-tracing", "colored-lighting", "potato", "low", "medium", "high"],
};
const SORTS: [string, string | null][] = [
  ["Pertinence", null],
  ["Téléchargements", "downloads"],
  ["Favoris", "follows"],
  ["Plus récents", "newest"],
  ["Mis à jour", "updated"],
];
const START_ERRORS: Record<string, string> = {
  busy: "Une opération est en cours : réessaie dans un instant.",
  invalid: "Informations invalides : vérifie le nom, la version et le loader.",
  empty: "Ajoute d'abord au moins un mod (bouton Ajouter dans les résultats).",
  unchanged: "Aucune modification à enregistrer.",
};
const TONES: Record<string, string> = { warn: "var(--bad)", orphan: "var(--warn)", dep: "var(--acc-2)", muted: "var(--ink-faint)" };

/**
 * Deux pages proches mais distinctes :
 * - « Parcourir du contenu » (sans `forInst`) : catalogue complet, création rapide d'un WePack (mods, packs de
 *   ressources, shaders) ou installation dans une instance existante ;
 * - « Ajouter du contenu » (`forInst` = instance) : mods, packs de ressources et shaders compatibles avec CETTE
 *   instance (pas de modpacks), installés dedans ; le panneau de droite décrit l'instance.
 */
export function Discover({ forInst }: { forInst?: string } = {}) {
  const { mp, setMp, toast, show, refreshInstances, ui, setUi, inst, byId, openInstance } = useApp();
  const fi = forInst ? (byId(forInst) ?? null) : null;
  const tabs = fi ? TABS.filter(([k]) => k !== "modpack" && !(fi.ev && k === "mod")) : TABS;
  // ouvert depuis la liste des mods d'une instance : page de ce projet directement, « Retour » ramène à l'instance
  const fromInst = useRef<string | null>(fi && ui.proj ? ui.proj : null);
  const [tab, setTab] = useState<ProjectType>(
    fi
      ? fromInst.current && tabs.some(([k]) => k === ui.dtab)
        ? (ui.dtab as ProjectType)
        : fi.ev
          ? "resourcepack"
          : "mod"
      : ((TABS.find((t) => t[0] === ui.dtab)?.[0] ?? "modpack") as ProjectType),
  );
  const [versions, setVersions] = useState<string[] | null>(null);
  const [query, setQuery] = useState(ui.dq || "");
  const [sort, setSort] = useState<string | null>(null);
  const [cat, setCat] = useState("");
  const [mcF, setMcF] = useState("");
  const [loaderF, setLoaderF] = useState("");
  const [hits, setHits] = useState<ProjectHit[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState<string | null>(fromInst.current);
  /** Filtres Client / Serveur : projet qui tourne (requis ou optionnel) de ce côté. */
  const [side, setSide] = useState<"" | "client" | "server" | "both">("");
  const [target, setTarget] = useState("");
  const [rows, setRows] = useState<PackRowView[]>([]);
  const [confirm, setConfirm] = useState(false);
  const seq = useRef(0);
  const packJob = useJob((s) => {
    if (s.phase === "termine") {
      refreshInstances();
      setMp((d) => ({ ...(d.edit ? { ...d, edit: null } : d), selected: [], name: d.edit ? t("Mon modpack") : d.name }));
    }
  });
  const quick = useJob((s) => {
    if (s.phase === "termine") {
      const rep = replaceAfter.current;
      replaceAfter.current = null;
      void (async () => {
        // version remplacée : l'ancienne n'est retirée que si la nouvelle est bien arrivée
        if (rep && fi) {
          const l = await window.wecraft.content.list(fi.id).catch(() => null);
          const there = !!l?.items.some((i) => i.kind === "mod" && i.file.replace(/\.disabled$/i, "").toLowerCase() === rep.file.toLowerCase());
          if (there) for (const f of rep.old) if (f.toLowerCase() !== rep.file.toLowerCase()) await window.wecraft.content.remove(fi.id, "mod", f).catch(() => undefined);
        }
        refreshInstances();
        setInfoKey((k) => k + 1);
      })();
    }
  });
  const [infoKey, setInfoKey] = useState(0);
  // Ce qui est déjà dans l'instance (fichiers reconnus par Modrinth, mods du WePack) : celle de la page, ou,
  // dans « Parcourir », celle choisie pour installer un pack de ressources ou un shader
  const presentIn = fi?.id ?? (tab === "resourcepack" || tab === "shader" ? target : "");
  const [found, setPresent] = useState<{ inst: string; files: Record<string, ContentMeta>; ids: Set<string> } | null>(null);
  const present = found && found.inst === presentIn ? found : null;
  useEffect(() => {
    if (!presentIn) return;
    let alive = true;
    void Promise.all([window.wecraft.content.details(presentIn).catch(() => ({}) as Record<string, ContentMeta>), fi?.mp ? window.wecraft.modpacks.editInfo(fi.id).catch(() => null) : Promise.resolve(null)]).then(([files, info]) => {
      if (!alive) return;
      const ids = new Set<string>((info?.selected ?? []).map((m) => m.project_id));
      for (const m of Object.values(files)) if (m.projectId) ids.add(m.projectId);
      setPresent({ inst: presentIn, files, ids });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presentIn, infoKey]);
  const isPresent = (pid: string) => !!present?.ids.has(pid);
  /** Pack ou shader ajouté : reconnu tout de suite, puis liste relue. */
  const packAdded = (pid: string) => {
    setPresent((s) => (s ? { ...s, ids: new Set([...s.ids, pid]) } : s));
    setInfoKey((k) => k + 1);
  };
  const [adding, setAdding] = useState<string | null>(null);
  /** Une version précise d'un mod (avec ses dépendances) ; les fichiers de l'ancienne version partent à la corbeille une fois la nouvelle en place. */
  const replaceAfter = useRef<{ file: string; old: string[] } | null>(null);
  const addModVersion = (p: { id: string; title: string }, v: ProjectVersion, old: string[]) => {
    if (!fi || fi.mp || fi.ev) return;
    replaceAfter.current = v.file && old.length ? { file: v.file.name, old } : null;
    void window.wecraft.modpacks.addMods(fi.id, [{ project_id: p.id, title: p.title, version_id: v.id }]).then((r) => (r.ok ? quick.follow(r.job) : toast(t(START_ERRORS[r.reason] ?? "Ajout impossible : version ou loader de l'instance inconnu."))));
  };
  const editing = !fi && !!mp.edit;
  // le nom par défaut du brouillon suit la langue (un nom saisi par le joueur n'est jamais touché)
  const defaultName = t("Mon modpack");
  useEffect(() => {
    if (!mp.edit && mp.name !== defaultName && (mp.name === "Mon modpack" || mp.name === EN["Mon modpack"])) setMp((d) => ({ ...d, name: defaultName }));
  }, [defaultName, mp.edit, mp.name, setMp]);
  const busy = packJob.job?.phase === "en-cours" || quick.job?.phase === "en-cours";

  // demande venue de « Créer un WePack » (recherche, onglet) : prise une fois puis oubliée
  useEffect(() => {
    if (ui.dq || ui.dtab || ui.proj) setUi({ dq: "", dtab: "", proj: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (mp.edit && !fi) setTab("mod");
  }, [mp.edit, fi]);
  useEffect(() => {
    void window.wecraft.modpacks.versions().then((v) => {
      setVersions(v);
      if (v && v.length && !mp.mc) setMp((d) => ({ ...d, mc: v[0]! }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (fi) setTarget(fi.id);
    else if (!target && inst.length) setTarget(inst[0]!.id);
  }, [inst, target, fi]);

  // Mods : la version et le loader sont ceux de « Mon modpack » (tout ajout doit être compatible)
  // Ajouter du contenu : version de l'instance pour tout, et son loader pour les mods
  const mc = fi ? fi.v : tab === "mod" ? mp.mc : mcF;
  const loader = fi ? (tab === "mod" ? fi.l : loaderF) : tab === "mod" ? mp.loader : loaderF;
  const search = (offset: number) => {
    if (tab === "mod" && !mc) return;
    const my = ++seq.current;
    setSearching(true);
    void window.wecraft.projects.search({ type: tab, query, mc, loader, sort, offset, categories: cat ? [cat] : [], ...(side ? { side } : {}) }).then((r) => {
      if (my !== seq.current) return;
      setSearching(false);
      if (!r.ok) return setErr(r.message);
      setErr(null);
      setTotal(r.total);
      setHits((h) => (offset ? [...h, ...r.hits] : r.hits));
    });
  };
  useEffect(() => {
    const t = window.setTimeout(() => search(0), 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, query, sort, cat, mc, loader, side]);
  useEffect(() => {
    void window.wecraft.modpacks.rows(mp.edit?.id ?? null, mp.selected).then(setRows);
  }, [mp.selected, mp.edit]);

  const selectedIds = new Set(mp.selected.map((m) => m.project_id));
  const extraIds = new Set((mp.extras ?? []).map((m) => m.project_id));
  const toggleExtra = (h: { id: string; title: string }) => {
    const type = tab === "shader" ? "shader" : "resourcepack";
    setMp((d) => ({ ...d, extras: extraIds.has(h.id) ? (d.extras ?? []).filter((m) => m.project_id !== h.id) : [...(d.extras ?? []), { project_id: h.id, title: h.title, type }] }));
  };
  /** Ajouter du contenu : un mod dans l'instance (WePack : ajouté au modpack ; sinon fichier + dépendances). */
  const addModToInst = (h: { id: string; title: string }) => {
    if (!fi) return;
    if (fi.mp) {
      void window.wecraft.modpacks.editInfo(fi.id).then((info) => {
        if (!info) return toast(t("Les informations de ce WePack sont illisibles (wecraft_modpack.json)."));
        if (info.selected.some((m) => m.project_id === h.id)) return toast(t("« {n} » est déjà dans ce WePack.", { n: h.title }));
        void window.wecraft.modpacks.edit(fi.id, [...info.selected, { project_id: h.id, title: h.title }]).then((r) => (r.ok ? quick.follow(r.job) : toast(t(START_ERRORS[r.reason] ?? "Ajout impossible."))));
      });
    } else {
      void window.wecraft.modpacks.addMods(fi.id, [{ project_id: h.id, title: h.title }]).then((r) => (r.ok ? quick.follow(r.job) : toast(t(START_ERRORS[r.reason] ?? "Ajout impossible : version ou loader de l'instance inconnu."))));
    }
  };
  const togglePack = (h: { id: string; title: string }) =>
    setMp((d) => ({ ...d, selected: selectedIds.has(h.id) ? d.selected.filter((m) => m.project_id !== h.id) : [...d.selected, { project_id: h.id, title: h.title }] }));
  const removeMod = (id: string) => setMp((d) => ({ ...d, selected: d.selected.filter((m) => m.project_id !== id) }));
  const targetInst = inst.find((i) => i.id === target);

  /** Installation rapide depuis la liste : dernière version stable compatible avec les filtres. */
  const quickInstall = (h: ProjectHit) => {
    if (adding) return;
    const forInst = tab === "resourcepack" || tab === "shader";
    if (forInst && !target) return toast(t("Choisis d'abord l'instance où installer."));
    const vMc = forInst ? (targetInst?.v ?? "") : mcF;
    setAdding(h.id);
    void window.wecraft.projects.versions(h.id, vMc || undefined, tab === "modpack" ? loaderF || undefined : undefined).then(async (r) => {
      if (!Array.isArray(r)) return toast(r.error);
      const best = r.find((v) => v.channel === "release") ?? r[0];
      if (!best) return toast(vMc ? t("Aucune version de « {n} » pour Minecraft {v} : ouvre sa page pour en choisir une autre.", { n: h.title, v: vMc }) : t("Aucune version publiée pour « {n} ».", { n: h.title }));
      if (tab === "modpack")
        void window.wecraft.modpacks.installVersion(best.id, h.title).then((x) => (x.ok ? quick.follow(x.job) : toast(t(START_ERRORS[x.reason] ?? "Installation impossible."))));
      else
        await window.wecraft.projects.installFile(target, best.id).then((x) => {
          if (x.ok || x.duplicate) packAdded(h.id);
          toast(x.ok ? t("« {f} » installé dans {d} de « {n} ».", { f: x.file, d: x.dir, n: targetInst?.n ?? "" }) : x.message);
        });
    }).finally(() => setAdding(null));
  };

  const go = () => {
    setConfirm(false);
    const p = mp.edit ? window.wecraft.modpacks.edit(mp.edit.id, mp.selected) : window.wecraft.modpacks.create({ name: mp.name.trim(), mc: mp.mc, loader: mp.loader, roots: withShaderMods(mp), extras: mp.extras ?? [] });
    void p.then((r) => {
      if (!r.ok) return toast(r.reason === "exists" ? t("Une instance « {n} » existe déjà. Choisis un autre nom.", { n: r.name ?? "" }) : t(START_ERRORS[r.reason]!));
      packJob.follow(r.job);
    });
  };
  const ask = () => {
    if (!mp.edit && (!mp.name.trim() || !mp.mc)) return toast(t("Indique un nom et une version de Minecraft."));
    if (!withShaderMods(mp).length) return toast(t(mp.edit ? "Un modpack doit contenir au moins un mod. Pour le supprimer, utilise la corbeille dans WeCraft." : START_ERRORS["empty"]!));
    const oldIds = new Set((mp.edit?.old ?? []).map((m) => m.project_id));
    if (mp.edit && !mp.selected.some((m) => !oldIds.has(m.project_id))) return go();
    setConfirm(true);
  };

  const panel = !!fi || tab === "mod" || tab === "resourcepack" || tab === "shader" || editing || mp.selected.length > 0;
  return (
    <>
      {fi ? (
        <div className="vhead">
          <div className="row" style={{ justifyContent: "flex-start", gap: "12px" }}>
            <button className="ib ipage-back" onClick={() => openInstance(fi.id)} aria-label={t("Retour à l'instance")} title={t("Retour à l'instance")}>
              <Ic n="back" className="ico" />
            </button>
            <div>
              <h2>{t("Ajouter du contenu")}</h2>
              <div className="sub">{`${fi.n}${colon()}${t("contenus compatibles avec")} ${fi.lv ? `${fi.l} ${fi.lv}, Minecraft` : fi.l} ${fi.v || "?"}`}</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="vhead">
          <div>
            <h2>{t("Parcourir du contenu")}</h2>
            <div className="sub">{t("Contenus Modrinth")}</div>
          </div>
        </div>
      )}
      {editing ? (
        <div className="card mp-edit">
          <span>
            <b>{t("Modification : {n}", { n: mp.edit!.name })}</b>
            <small className="faint">{` (${mp.edit!.loader} ${mp.edit!.mc})${colon()}${t("version et loader restent ceux du modpack")}`}</small>
          </span>
          <button className="btn sm" onClick={() => setMp(() => ({ name: t("Mon modpack"), mc: versions?.[0] ?? mp.mc, loader: "Fabric", selected: [], edit: null }))} disabled={busy}>
            {t("Quitter la modification")}
          </button>
        </div>
      ) : null}
      <div className="tabs" id="dTabs">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            className="chip"
            aria-pressed={tab === k ? "true" : "false"}
            disabled={editing && k !== "mod"}
            onClick={() => {
              setTab(k);
              setCat("");
              setLoaderF("");
              setOpen(null);
            }}
          >
            {t(l)}
          </button>
        ))}
      </div>
      {fi ? null : <JobView job={quick.job} />}
      {quick.job?.phase === "termine" && !fi ? (
        <button className="btn sm" onClick={() => show("wecraft")}>
          {t("Voir dans WeCraft")}
        </button>
      ) : null}
      <div className={panel ? "mp-grid" : ""}>
        <div className="sect">
          {open ? (
            <ProjectPage
              id={open}
              onBack={() => {
                if (fi && fromInst.current && open === fromInst.current) {
                  fromInst.current = null;
                  openInstance(fi.id, "content");
                } else setOpen(null);
              }}
              ctx={
                fi
                  ? {
                      inPack: isPresent(open),
                      togglePack: addModToInst,
                      packMc: fi.v,
                      packLoader: fi.l,
                      target: fi.id,
                      setTarget: () => undefined,
                      lockTarget: true,
                      modLabels: [t("Déjà dans « {n} »", { n: fi.n }), t("Ajouter à « {n} »", { n: fi.n })],
                      packName: t("l'instance « {n} »", { n: fi.n }),
                      present: present?.files ?? {},
                      instName: fi.n,
                      onInstalled: packAdded,
                      ...(fi.mp || fi.ev ? {} : { addVersion: addModVersion }),
                    }
                  : { inPack: selectedIds.has(open), togglePack, packMc: mp.mc, packLoader: mp.loader, target, setTarget, extraIn: extraIds.has(open), toggleExtra, onInstalled: packAdded, ...(present ? { present: present.files, instName: targetInst?.n ?? "" } : {}) }
              }
            />
          ) : (
            <>
              <div className="toolbar dtools">
                <input type="search" placeholder={t("Rechercher des {x}…", { x: t(TABS.find((e) => e[0] === tab)![1]).toLowerCase() })} aria-label={t("Rechercher")} value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1, minWidth: "200px" }} />
                <select aria-label={t("Trier par")} value={sort ?? ""} onChange={(e) => setSort(e.target.value || null)}>
                  {SORTS.map(([l, v]) => (
                    <option key={l} value={v ?? ""}>
                      {t("Trier : {l}", { l: t(l) })}
                    </option>
                  ))}
                </select>
                {tab !== "mod" && !fi ? (
                  <select aria-label={t("Version de Minecraft")} value={mcF} onChange={(e) => setMcF(e.target.value)}>
                    <option value="">{t("Toutes les versions")}</option>
                    {(versions ?? []).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                ) : null}
                {tab !== "mod" && TAB_LOADERS[tab].length && !(fi && tab !== "shader") ? (
                  <select aria-label={t("Loader")} value={loaderF} onChange={(e) => setLoaderF(e.target.value)}>
                    <option value="">{tab === "shader" ? t("Iris et OptiFine") : t("Tous les loaders")}</option>
                    {TAB_LOADERS[tab].map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                ) : null}
                <select aria-label={t("Catégorie")} value={cat} onChange={(e) => setCat(e.target.value)}>
                  <option value="">{t("Toutes les catégories")}</option>
                  {TAB_CATS[tab]
                    .map((k) => [k, t(CATEGORY_FR[k] ?? k)] as const)
                    .sort((a, b) => a[1].localeCompare(b[1], "fr"))
                    .map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                </select>
                {tab === "mod" || tab === "modpack" ? (
                  <span className="chips" role="radiogroup" aria-label={t("Côté")}>
                    {(
                      [
                        ["client", "Client seul", "Tourne chez le joueur, rien à installer sur le serveur"],
                        ["server", "Serveur seul", "Tourne sur le serveur, rien à installer chez le joueur"],
                        ["both", "Client et serveur", "Tourne des deux côtés"],
                      ] as const
                    ).map(([k, l, tip]) => (
                      <button key={k} className="chip" role="radio" aria-checked={side === k ? "true" : "false"} aria-pressed={side === k ? "true" : "false"} title={t(tip)} onClick={() => setSide((v) => (v === k ? "" : k))}>
                        {t(l)}
                      </button>
                    ))}
                  </span>
                ) : null}
                {(tab === "resourcepack" || tab === "shader") && !fi ? (
                  <select aria-label={t("Instance où installer")} value={target} onChange={(e) => setTarget(e.target.value)}>
                    {inst.length ? null : <option value="">{t("Aucune instance")}</option>}
                    {inst.map((i) => (
                      <option key={i.id} value={i.id}>
                        {t("Installer dans : {n}", { n: i.n })}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
              {fi ? <small className="faint">{t("Résultats compatibles avec « {n} » : Minecraft {v}.", { n: fi.n, v: `${fi.v || "?"}${tab === "mod" ? `, ${fi.l}` : ""}` })}</small> : tab === "mod" ? <small className="faint">{t("Résultats compatibles avec Mon modpack : Minecraft {v}, {l}.", { v: mp.mc || "?", l: mp.loader })}</small> : null}
              {tab === "shader" ? <small className="faint">{t("Shaders : Iris ou OptiFine requis")}</small> : null}
              {err ? <div className="empty">{err}</div> : null}
              {!err && !hits.length && !searching ? <div className="empty">{tab === "mod" && !mp.mc ? t("Versions indisponibles : vérifie ta connexion.") : t("Aucun résultat pour cette recherche.")}</div> : null}
              {!err && total ? <small className="faint">{t("{n} résultats", { n: total.toLocaleString(lang() === "en" ? "en-GB" : "fr-FR") })}</small> : null}
              <div className="mp-results">
                {hits.map((h) => {
                  const on = selectedIds.has(h.id);
                  return (
                    <div key={h.id} className="card proj2" data-a={`proj-${h.id}`}>
                      <button className="proj2-ico" onClick={() => setOpen(h.id)} aria-label={t("Page de {n}", { n: h.title })}>
                        <ProjIcon src={h.icon} title={h.title} size={72} />
                      </button>
                      <span className="mp-txt">
                        <span className="proj2-title">
                          <button className="lnk" onClick={() => setOpen(h.id)}>
                            {h.title}
                          </button>
                          {h.author ? <small className="faint">{`par ${h.author}`}</small> : null}
                        </span>
                        <small className="muted">{h.description}</small>
                        <span className="mp-tags">
                          {h.clientSide && h.serverSide ? (
                            <span className="tag">{h.clientSide !== "unsupported" && h.serverSide !== "unsupported" ? t("Client et serveur") : h.serverSide === "unsupported" ? t("Client") : t("Serveur")}</span>
                          ) : null}
                          {h.categories.slice(0, 6).map((c) => (
                            <span key={c} className={`tag${LOADER_NAME[c] ? " ldr" : ""}`}>
                              {CATEGORY_FR[c] ? t(CATEGORY_FR[c]!) : LOADER_NAME[c] ?? c}
                            </span>
                          ))}
                        </span>
                      </span>
                      <span className="proj2-side">
                        {fi && isPresent(h.id) ? (
                          <button className="btn sm present" disabled title={t("Déjà présent dans « {n} »", { n: fi.n })}>
                            {t("Déjà présent")}
                          </button>
                        ) : fi ? (
                          <button className="btn sm pri" onClick={() => (tab === "mod" ? addModToInst(h) : quickInstall(h))} disabled={busy || !!adding}>
                            {adding === h.id ? t("Ajout…") : t("Ajouter")}
                          </button>
                        ) : tab === "mod" && editing && !on && rows.some((r) => r.kind === "dep" && r.id === h.id) ? (
                          <button className="btn sm present" disabled title={t("Déjà dans le modpack comme dépendance d'un autre mod")}>
                            {t("Dans le modpack")}
                          </button>
                        ) : tab === "mod" ? (
                          <button className={`btn sm${on ? " present" : " pri"}`} aria-pressed={on ? "true" : "false"} onClick={() => togglePack(h)} disabled={busy} title={on ? (editing ? t("Déjà dans le modpack : cliquer pour le retirer") : t("Cliquer pour le retirer")) : undefined}>
                            {on ? (editing ? t("Dans le modpack") : t("Ajouté")) : t("Ajouter")}
                          </button>
                        ) : tab === "modpack" ? (
                          <button className="btn sm pri" onClick={() => quickInstall(h)} disabled={busy}>
                            {t("Installer")}
                          </button>
                        ) : (
                          <span className="row" style={{ gap: "6px" }}>
                            <button className={`btn sm${extraIds.has(h.id) ? "" : " pri"}`} aria-pressed={extraIds.has(h.id) ? "true" : "false"} onClick={() => toggleExtra(h)} disabled={busy} title={t("Ajouter au nouveau WePack (panneau de droite)")}>
                              {extraIds.has(h.id) ? t("Ajouté") : t("Ajouter")}
                            </button>
                            {isPresent(h.id) ? (
                              <button className="btn sm present" disabled title={t("Déjà présent dans « {n} »", { n: targetInst?.n ?? "" })}>
                                {t("Déjà présent")}
                              </button>
                            ) : (
                              <button className="btn sm" onClick={() => quickInstall(h)} disabled={busy || !target || !!adding} title={t("Installer dans l'instance choisie plus haut")}>
                                {adding === h.id ? t("Ajout…") : t("Installer")}
                              </button>
                            )}
                          </span>
                        )}
                        <small>
                          <Ic n="dl" />
                          <b>{shortCount(h.downloads)}</b> <Ic n="heart" className="ico" /> {shortCount(h.follows)}
                        </small>
                        {h.updated ? <small className="faint">{t("Mis à jour {d}", { d: fromNow(h.updated) })}</small> : null}
                      </span>
                    </div>
                  );
                })}
              </div>
              {hits.length && hits.length < total ? (
                <button className="btn" onClick={() => search(hits.length)} disabled={searching}>
                  {searching ? t("Recherche…") : t("Charger plus")}
                </button>
              ) : null}
            </>
          )}
        </div>
        {panel && fi ? (
          <InstInfoPanel id={fi.id} refresh={infoKey} job={quick.job} />
        ) : panel ? (
          <PackPanel
            mp={mp}
            setMp={setMp}
            versions={versions}
            rows={rows}
            busy={busy}
            editing={editing}
            confirm={confirm}
            setConfirm={setConfirm}
            ask={ask}
            go={go}
            job={packJob.job}
            onRemove={removeMod}
            onSeeAll={() => show("wecraft")}
          />
        ) : null}
      </div>
    </>
  );
}

function PackPanel(p: {
  mp: MpDraft;
  setMp: (fn: (d: MpDraft) => MpDraft) => void;
  versions: string[] | null;
  rows: PackRowView[];
  busy: boolean;
  editing: boolean;
  confirm: boolean;
  setConfirm: (b: boolean) => void;
  ask: () => void;
  go: () => void;
  job: ModpackJob | null;
  onRemove: (id: string) => void;
  onSeeAll: () => void;
}) {
  const { mp, setMp, versions, rows, busy, editing } = p;
  return (
    <div className="card mp-pack">
      <h3>{editing ? t("Mon modpack (modification)") : t("Mon modpack")}</h3>
      <label className="field">
        {t("Nom")}
        <input type="text" value={mp.name} readOnly={editing} onChange={(e) => setMp((d) => ({ ...d, name: e.target.value }))} aria-label={t("Nom du modpack")} />
      </label>
      <label className="field">
        {t("Version de Minecraft")}
        <select value={mp.mc} disabled={editing || !versions} onChange={(e) => setMp((d) => ({ ...d, mc: e.target.value }))} aria-label={t("Version de Minecraft")}>
          {(versions ?? (mp.mc ? [mp.mc] : [])).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        {t("Loader")}
        <div className="chips">
          {MOD_LOADERS.map((l) => (
            <button key={l} className="chip" aria-pressed={mp.loader === l ? "true" : "false"} disabled={editing} onClick={() => setMp((d) => ({ ...d, loader: l }))}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {mp.extras?.length ? (
        <div className="mp-rows">
          {mp.extras.map((x) => (
            <div key={x.project_id} className="mp-row">
              <span>
                {x.title}
                <small className="faint">{x.type === "shader" ? " shader" : ` ${t("pack de ressources")}`}</small>
              </span>
              <button className="ib" aria-label={t("Retirer {n}", { n: x.title })} onClick={() => setMp((d) => ({ ...d, extras: (d.extras ?? []).filter((m) => m.project_id !== x.project_id) }))} disabled={busy}>
                <Ic n="close" className="ico" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {mp.extras?.some((x) => x.type === "shader") && !editing ? (
        <small className={mp.loader === "Forge" ? "cr-bad" : "faint"}>
          {mp.loader === "Forge" ? t("Shaders : Iris requis, Forge non pris en charge") : t("Iris et Sodium ajoutés pour les shaders")}
        </small>
      ) : null}
      <div className="mp-rows">
        {rows.length ? (
          rows.map((r) => (
            <div key={r.id} className="mp-row">
              <span>
                {r.title}
                {r.note ? <small style={{ color: TONES[r.tone] }}>{` ${r.note}`}</small> : null}
              </span>
              {r.kind === "root" || r.kind === "missing" ? (
                <button className="ib" aria-label={t("Retirer {n}", { n: r.title })} onClick={() => p.onRemove(r.id)} disabled={busy}>
                  <Ic n="close" className="ico" />
                </button>
              ) : null}
            </div>
          ))
        ) : (
          <small className="faint">{mp.extras?.length ? t("Iris et Sodium seront ajoutés") : t("Aucun contenu pour l'instant")}</small>
        )}
      </div>
      {p.confirm ? (
        <div className="mp-notice">
          <p>{t("Chaque mod choisi est téléchargé dans sa dernière version sortie compatible avec Minecraft {v} ({l}), en version stable si possible.", { v: mp.mc, l: mp.loader })}</p>
          <p className="muted">{t("Autre version : à déposer toi-même dans « mods ».")}</p>
          <span className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
            <button className="btn sm" onClick={() => p.setConfirm(false)}>
              {t("Annuler")}
            </button>
            <button className="btn sm pri" onClick={p.go}>
              {editing ? t("Enregistrer") : t("Créer l'instance")}
            </button>
          </span>
        </div>
      ) : (
        <button className="btn pri" onClick={p.ask} disabled={busy}>
          {editing ? t("Enregistrer les modifications") : t("Créer l'instance")}
        </button>
      )}
      <JobView job={p.job} />
      {p.job?.phase === "termine" ? (
        <button className="btn sm" onClick={p.onSeeAll}>
          {t("Voir dans WeCraft")}
        </button>
      ) : null}
    </div>
  );
}

export const emptyDraft = (): MpDraft => ({ name: t("Mon modpack"), mc: "", loader: "Fabric", selected: [] as ModpackRoot[], edit: null, extras: [] });

/** Iris (+ Sodium) ajoutés aux mods d'un nouveau WePack qui contient des shaders (identifiants Modrinth). */
const IRIS: ModpackRoot = { project_id: "YL57xq9U", title: "Iris Shaders" };
const SODIUM: ModpackRoot = { project_id: "AANobbMI", title: "Sodium" };
export function withShaderMods(mp: MpDraft): ModpackRoot[] {
  if (mp.edit || !mp.extras?.some((x) => x.type === "shader") || mp.loader === "Forge") return mp.selected;
  const ids = new Set(mp.selected.map((m) => m.project_id));
  return [...mp.selected, ...[IRIS, SODIUM].filter((m) => !ids.has(m.project_id))];
}

/** Ajouter du contenu : ce qu'il faut savoir de l'instance modifiée. */
function InstInfoPanel({ id, refresh, job }: { id: string; refresh: number; job: ModpackJob | null }) {
  const { byId } = useApp();
  const x = byId(id);
  const [list, setList] = useState<ContentList | null>(null);
  useEffect(() => {
    void window.wecraft.content.list(id).then(setList, () => setList(null));
  }, [id, refresh]);
  if (!x) return null;
  const n = (k: string) => list?.items.filter((i) => i.kind === k).length ?? 0;
  const off = list?.items.filter((i) => i.disabled).length ?? 0;
  return (
    <div className="card mp-pack iinfo">
      <span className="row" style={{ justifyContent: "flex-start", gap: "12px" }}>
        <InstIcon icon={x.icon} fallback={x.c} name={x.n} size={52} />
        <span className="ic-txt">
          <b>{x.n}</b>
          <small className="faint">{x.ev ? t("Modpack d'événement") : x.mp ? "WePack" : x.s}</small>
        </span>
      </span>
      <dl className="iinfo-dl">
        <dt>{t("Minecraft")}</dt>
        <dd>{x.v || "?"}</dd>
        <dt>{t("Loader")}</dt>
        <dd>{[x.l, x.lv].filter(Boolean).join(" ")}</dd>
        <dt>{t("Mémoire")}</dt>
        <dd>{x.r ? t("{n} Go", { n: x.r }) : t("par défaut")}</dd>
        <dt>{t("Dernière partie")}</dt>
        <dd>{x.last ? ago(x.last) : t("jamais")}</dd>
        <dt>{t("Mods")}</dt>
        <dd>{list ? `${n("mod")}` : "…"}</dd>
        <dt>{t("Packs de ressources")}</dt>
        <dd>{list ? `${n("resourcepack")}` : "…"}</dd>
        <dt>{t("Shaders")}</dt>
        <dd>{list ? `${n("shader")}` : "…"}</dd>
        {off ? (
          <>
            <dt>{t("Désactivés")}</dt>
            <dd>{off}</dd>
          </>
        ) : null}
      </dl>
      {x.ev ? <small className="faint">{t("Event : mods imposés")}</small> : x.mp ? <small className="faint">{t("Ajouté au modpack, avec ses dépendances")}</small> : <small className="faint">{t("Dépendances ajoutées automatiquement")}</small>}
      <JobView job={job} />
      <span className="row" style={{ gap: "8px" }}>
        <button className="btn sm" data-act="openInst" data-id={x.id}>
          {t("Voir l'instance")}
        </button>
        <button className="btn sm pri" data-play={x.id}>
          {t("Jouer")}
        </button>
      </span>
    </div>
  );
}
export { TYPE_LABEL };
