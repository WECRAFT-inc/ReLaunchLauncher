// « Créer un WePack » (maquette v5) : recherche directe, ou trois façons de commencer.
// - Sur mesure : instance vide (nom, icône, loader, version de Minecraft, version du loader), créée par le
//   processus principal ; la combinaison est vérifiée en ligne avant de pouvoir créer.
// - Depuis un modpack : page Découvrir, onglet Modpacks.
// - Importer : fichier .mrpack (format Modrinth) ou instances des autres launchers (détectées automatiquement).
import { useEffect, useState } from "react";
import type { IconChoice, InstanceIcon, LoaderVersionItem } from "../../shared/api";
import { useApp } from "./ctx";
import { Ic } from "./Ic";
import { IconEditor } from "./IconEditor";
import { useEscapeLayer } from "./keys";
import { InstIcon, randomIcon } from "./symbols";
import { t, colon } from "./i18n";

export const CREATE_LOADERS = ["Vanilla", "Fabric", "NeoForge", "Forge", "Quilt"] as const;
type Loader = (typeof CREATE_LOADERS)[number];
type LvMode = "Stable" | "Dernière" | "Autre";
const FALLBACK: [string, string] = ["#ff8a3d", "#c2410c"];

export function CreateModal({ open, onClose, onImport }: { open: boolean; onClose: () => void; onImport: () => void }) {
  const { show, toast, refreshInstances } = useApp();
  const [step, setStep] = useState<"choose" | "custom">("choose");
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [loader, setLoader] = useState<Loader>("Fabric");
  const [versions, setVersions] = useState<string[] | null>(null);
  const [mc, setMc] = useState("");
  const [lvMode, setLvMode] = useState<LvMode>("Stable");
  const [lvList, setLvList] = useState<LoaderVersionItem[] | null>(null);
  const [lvErr, setLvErr] = useState<string | null>(null);
  const [lvOther, setLvOther] = useState("");
  const [icon, setIcon] = useState<{ choice: IconChoice; view: InstanceIcon } | null>(null);
  const [editIcon, setEditIcon] = useState(false);
  const [busy, setBusy] = useState(false);
  useEscapeLayer(open && !editIcon, onClose);

  useEffect(() => {
    if (!open) return;
    setStep("choose");
    setQ("");
    setName("");
    setLoader("Fabric");
    setLvMode("Stable");
    setIcon(null);
    setBusy(false);
    if (!versions)
      void window.wecraft.modpacks.versions().then((v) => {
        setVersions(v);
        if (v?.length) setMc((m) => m || v[0]!);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // combinaison loader + version vérifiée en ligne (liste réelle des versions du loader)
  useEffect(() => {
    if (!open || step !== "custom" || loader === "Vanilla" || !mc) {
      setLvList(null);
      setLvErr(null);
      return;
    }
    let alive = true;
    setLvList(null);
    setLvErr(null);
    void window.wecraft.instances.loaderVersions(loader, mc).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setLvList(r.versions);
        setLvOther(r.versions[0]?.version ?? "");
      } else setLvErr(r.message);
    });
    return () => {
      alive = false;
    };
  }, [open, step, loader, mc]);

  const placeholder = `${loader} ${mc}`.trim();
  const display = name.trim() || placeholder;
  const loaderVersion = (): string | null => {
    if (loader === "Vanilla" || lvMode === "Stable") return null; // choisie au lancement (recommandée ou stable)
    if (lvMode === "Dernière") return lvList?.[0]?.version ?? null;
    return lvOther || null;
  };
  const canCreate = !!mc && !busy && (loader === "Vanilla" || (!!lvList && !lvErr));

  const create = () => {
    if (!canCreate) return;
    setBusy(true);
    void window.wecraft.instances.create({ name: display, mc, loader, loaderVersion: loaderVersion(), icon: icon?.choice ?? null }).then((r) => {
      setBusy(false);
      if (!r.ok) {
        toast(r.reason === "exists" ? t("Une instance « {n} » existe déjà : choisis un autre nom.", { n: r.name ?? display }) : r.reason === "invalid" ? t("Informations invalides : vérifie le nom et les versions.") : t("Impossible de créer le dossier de l'instance."));
        return;
      }
      refreshInstances();
      toast(t("Instance « {n} » créée : Minecraft et {l} seront installés au premier lancement.", { n: display, l: loader === "Vanilla" ? t("le jeu") : loader }));
      onClose();
      show("wecraft");
    });
  };

  if (!open) return null;
  return (
    <>
      <div className="overlay" id="createOv" data-a="m-create" data-name="Créer un WePack" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cTitle" id="createModal">
          <header>
            <h3 id="cTitle">{t("Créer un WePack")}</h3>
            <button className="xbtn" aria-label={t("Fermer")} onClick={onClose}>
              <Ic n="close" className="ico" />
            </button>
          </header>
          {step === "choose" ? (
            <div className="mbody">
              <label className="lbl" htmlFor="cSearch">
                {t("Tu sais déjà à quoi tu veux jouer ?")}
              </label>
              <input
                type="search"
                id="cSearch"
                autoFocus
                placeholder={t("Rechercher des mods, modpacks…")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && q.trim()) {
                    onClose();
                    show("discover", { dq: q.trim(), dtab: "modpack" });
                  }
                }}
              />
              <span className="or">{t("ou")}</span>
              <label className="lbl">{t("Choisis le type d'instance")}</label>
              <div className="opts3">
                <button className="opt3" data-a="cr-custom" onClick={() => setStep("custom")}>
                  <span className="oi">
                    <Ic n="tune" />
                  </span>
                  <b>{t("Sur mesure")}</b>
                  <small>{t("Choisis le loader et la version du jeu")}</small>
                </button>
                <button
                  className="opt3"
                  data-a="cr-from"
                  onClick={() => {
                    onClose();
                    show("discover", { dtab: "modpack" });
                  }}
                >
                  <span className="oi">
                    <Ic n="mods" />
                  </span>
                  <b>{t("Depuis un modpack")}</b>
                  <small>{t("Pars d'un mod ou d'un modpack existant")}</small>
                </button>
                <button className="opt3" data-a="cr-import" onClick={onImport}>
                  <span className="oi">
                    <Ic n="upload" />
                  </span>
                  <b>{t("Importer")}</b>
                  <small>{t("Depuis un autre launcher")}</small>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="mbody">
                <div className="iconpick">
                  <InstIcon icon={icon?.view ?? null} fallback={FALLBACK} name={display} size={88} />
                  <span className="col">
                    <button className="btn sm" onClick={() => setEditIcon(true)}>
                      <Ic n="paint" />
                      {t("Personnaliser")}
                    </button>
                    <button
                      className="btn sm"
                      onClick={() => {
                        const r = randomIcon();
                        setIcon({ choice: r, view: { kind: "gen", ...r } });
                      }}
                    >
                      <Ic n="refresh" className="ico" />
                      {t("Aléatoire")}
                    </button>
                    {icon ? (
                      <button className="btn sm" onClick={() => setIcon(null)}>
                        <Ic n="close" className="ico" />
                        {t("Par défaut")}
                      </button>
                    ) : null}
                  </span>
                </div>
                <label className="field">
                  <span className="lbl strong">{t("Nom")}</span>
                  <input type="text" maxLength={60} placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <div className="field">
                  <span className="lbl strong">{t("Loader")}</span>
                  <div className="chips">
                    {CREATE_LOADERS.map((l) => (
                      <button key={l} className="chip" aria-pressed={loader === l ? "true" : "false"} onClick={() => setLoader(l)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="field">
                  <span className="lbl strong">{t("Version du jeu")}</span>
                  <select value={mc} disabled={!versions} onChange={(e) => setMc(e.target.value)}>
                    {(versions ?? []).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                  {!versions ? <small className="faint">{t("Versions indisponibles : vérifie ta connexion.")}</small> : null}
                </label>
                {loader !== "Vanilla" ? (
                  <div className="field">
                    <span className="lbl strong">{t("Version du loader")}</span>
                    <div className="chips">
                      {(["Stable", "Dernière", "Autre"] as const).map((m) => (
                        <button key={m} className="chip" aria-pressed={lvMode === m ? "true" : "false"} disabled={!lvList} onClick={() => setLvMode(m)}>
                          {t(m)}
                        </button>
                      ))}
                    </div>
                    {lvErr ? <small className="cr-bad">{lvErr}</small> : !lvList ? <small className="faint">{t("Vérification des versions de {l}…", { l: loader })}</small> : null}
                    {lvList && lvMode === "Autre" ? (
                      <select value={lvOther} onChange={(e) => setLvOther(e.target.value)} aria-label={t("Version de {l}", { l: loader })}>
                        {lvList.map((v) => (
                          <option key={v.version} value={v.version}>
                            {`${v.version}${v.recommended ? ` ${t("(recommandée)")}` : v.stable ? "" : " (test)"}`}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    {lvList && lvMode === "Stable" ? <small className="faint">{t("Version recommandée au lancement : {v}", { v: lvList.find((v) => v.recommended)?.version ?? lvList[0]?.version ?? "?" })}</small> : null}
                    {lvList && lvMode === "Dernière" ? <small className="faint">{`${lvList[0]?.version ?? "?"}${lvList[0] && !lvList[0].stable ? `${colon()}${t("version de test, peut être instable")}` : ""}`}</small> : null}
                  </div>
                ) : null}
              </div>
              <div className="mfoot">
                <button className="btn" onClick={() => setStep("choose")}>
                  <Ic n="back" className="ico" />
                  {t("Retour")}
                </button>
                <button className="btn pri" onClick={create} disabled={!canCreate}>
                  {busy ? t("Création…") : t("Créer l'instance")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <IconEditor
        open={editIcon}
        name={display}
        current={icon?.view ?? null}
        fallback={FALLBACK}
        onCancel={() => setEditIcon(false)}
        onSave={(choice, view) => {
          setEditIcon(false);
          setIcon(choice && view ? { choice, view } : null);
        }}
      />
    </>
  );
}
