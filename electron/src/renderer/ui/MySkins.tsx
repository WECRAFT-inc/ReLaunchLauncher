// Mes skins (bouton du profil) : le skin ReLaunch du joueur (son personnage) et ses skins du launcher.
// On ne fait ici qu'équiper : achat, codes, import et retrait restent dans Réglages > Apparence.
import { useState, type CSSProperties } from "react";
import type { InstalledSkin } from "../../shared/api";
import { useApp } from "./ctx";
import { t } from "./i18n";
import { PlayerModel } from "./PlayerModel";
import { chooseSkin } from "./season";
import { usePlayerSkin } from "./SkinHead";

/** Aperçu du décor : calques visibles qui couvrent tout le fond, empilés comme dans le launcher (le premier est au fond). */
function preview(k: InstalledSkin): CSSProperties {
  const all = k.manifest.background.layers;
  const full = all.filter((l) => l.size === "cover" && l.opacity > 0);
  const layers = (full.length ? full : all.slice(0, 1)).slice().reverse();
  if (!layers.length) return {};
  return {
    backgroundImage: layers.map((l) => `url("${k.base}${l.image}")`).join(", "),
    backgroundPosition: layers.map((l) => l.position).join(", "),
    backgroundBlendMode: layers.map((l) => l.blend).join(", "),
  };
}

export function MySkinsPage() {
  const { pref, editPref, skins, reloadSkins, relink, account, toast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const player = usePlayerSkin();
  const sent = account?.minecraftSkin ?? null;
  const saved = typeof pref["lskin"] === "string" ? pref["lskin"] : "";
  const cur = skins.some((k) => k.key === saved) ? saved : ""; // skin retiré du PC : le launcher est en Classique
  const equip = (key: string) => editPref((p) => Object.assign(p, chooseSkin(p, key)));
  // skins débloqués sur le compte mais pas encore téléchargés sur ce PC
  const owned = new Set(account?.launcherSkins ?? []);
  const toGet = (relink?.data?.skins ?? []).filter((c) => c.file && owned.has(c.id) && !skins.some((k) => k.relinkId === c.id));
  const getAndEquip = (id: string) => {
    setBusy(id);
    void window.wecraft.skins
      .install(id)
      .then(
        (r) => {
          if (r.ok) {
            reloadSkins();
            equip(r.skin.key);
          } else if (!r.canceled) toast(r.message || t("Skin refusé."));
        },
        () => toast(t("Action impossible pour le moment.")),
      )
      .finally(() => setBusy(null));
  };
  const until = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(pref.lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long" });
  const card = (key: string, name: string, sub: string, on: boolean, act: () => void, pv?: CSSProperties, loading = false) => (
    <div key={key || "classic"} className="skinc" aria-pressed={on ? "true" : "false"}>
      <span className="pv" style={pv}></span>
      <b>{name}</b>
      {sub ? <small>{sub}</small> : null}
      <span className="row">
        <button className="btn sm pri" disabled={on || !!busy} onClick={act} aria-label={`${on ? t("Équipé") : t("Équiper")} : ${name}`} data-a={`myskin-${key || "classic"}`}>
          {loading ? t("Téléchargement…") : on ? t("Équipé") : t("Équiper")}
        </button>
      </span>
    </div>
  );
  return (
    <>
      <div className="vhead">
        <div>
          <button className="btn sm ghost pf-back" data-go="relink" data-rl="profil" data-a="skins-back">
            ← {t("Profil")}
          </button>
          <h2>{t("Mes skins")}</h2>
        </div>
      </div>
      <div className="mysk">
        <div className="sect mysk-me">
          <h3>{t("Skin ReLaunch")}</h3>
          <div className="mysk-fig">
            {player ? (
              <>
                <PlayerModel skin={player} {...(sent ? { model: sent.model } : {})} height={250} />
                <small>{sent ? t("Ton skin envoyé sur ReLaunch") : t("Skin de ton compte Minecraft")}</small>
              </>
            ) : (
              <>
                <small>{t("Aucun skin pour l'instant")}</small>
                <button className="btn sm" data-go="settings" data-set="compte">
                  {t("Ajouter un skin")}
                </button>
              </>
            )}
          </div>
        </div>
        <div className="sect mysk-list">
          <h3>{t("Skins du launcher")}</h3>
          <div className="skins">
            {card("", t("Classique"), t("Le launcher de base"), !cur, () => equip(""))}
            {skins.map((k) => {
              const pv = { ...preview(k), "--c1": k.manifest.tokens["acc"] ?? "#333", "--c2": k.manifest.tokens["night"] ?? "#111" } as CSSProperties;
              return card(k.key, k.manifest.name, k.season ? `${t("Skin de saison, jusqu'au")} ${until(k.season.until)}` : k.manifest.author, cur === k.key, () => equip(k.key), pv);
            })}
            {toGet.map((c) => card(c.id, c.name, c.desc, false, () => getAndEquip(c.id), undefined, busy === c.id))}
          </div>
        </div>
      </div>
    </>
  );
}
