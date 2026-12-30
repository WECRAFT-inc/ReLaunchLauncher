// Mes skins (bouton du profil), en deux catégories : les skins du joueur (PNG gardés sur ce PC, un seul coché) et ses
// skins du launcher, qu'on ne fait ici qu'équiper (achat, codes, import et retrait restent dans Réglages > Apparence).
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import type { InstalledSkin, PlayerSkin } from "../../shared/api";
import { useApp } from "./ctx";
import { allSkins } from "./shopRules";
import { t, colon } from "./i18n";
import { Ic } from "./Ic";
import { PlayerFlat, PlayerModel } from "./PlayerModel";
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

/** Skins du joueur : ajout de PNG, et une coche pour choisir celui qu'il porte. */
function PlayerSkinsGroup() {
  const { account, setAccount, toast } = useApp();
  const [list, setList] = useState<PlayerSkin[] | null>(null);
  const [busy, setBusy] = useState("");
  const logged = !!account?.loggedIn;
  const sha = account?.minecraftSkin?.sha256 ?? "";
  const load = useCallback(
    () =>
      window.wecraft.account.playerSkins().then(
        (r) => {
          setList(r.skins);
          if (!r.ok && r.message) toast(r.message);
        },
        () => setList([]),
      ),
    [toast],
  );
  useEffect(() => void load(), [load, logged, sha]);
  const act = async (id: string, f: () => Promise<void>) => {
    if (busy) return;
    setBusy(id);
    try {
      await f();
    } catch {
      toast(t("Action impossible pour le moment."));
    } finally {
      await load();
      setBusy("");
    }
  };
  const add = () =>
    act("add", async () => {
      const r = await window.wecraft.account.addPlayerSkins();
      if (r.errors.length) toast(r.errors.slice(0, 3).join(" "), 6000);
    });
  const equip = (k: PlayerSkin) =>
    act(k.id, async () => {
      const r = await window.wecraft.account.equipPlayerSkin(k.id);
      if (r.ok) setAccount(r.state);
      toast(r.message || `${t("Skin équipé")}${colon()}${k.name}`);
    });
  const arms = (k: PlayerSkin) =>
    act(k.id, async () => {
      const r = await window.wecraft.account.setPlayerSkinModel(k.id, k.model === "slim" ? "classic" : "slim", k.equipped);
      if (r.state) setAccount(r.state);
      if (r.message) toast(r.message);
    });
  const remove = (k: PlayerSkin) => {
    if (!window.confirm(`${t("Supprimer ce skin de ta liste ?")} (${k.name})`)) return;
    void act(k.id, async () => {
      const r = await window.wecraft.account.removePlayerSkin(k.id);
      if (r.message) toast(r.message);
    });
  };
  return (
    <div className="sect mysk-list">
      <div className="mysk-h">
        <h3>{t("Skins du joueur")}</h3>
        <button className="btn sm" disabled={!!busy} onClick={() => void add()} data-a="pskin-add">
          {t("Ajouter des skins")}
        </button>
      </div>
      {!logged ? (
        <p className="faint mysk-note">
          {t("Connecte-toi à ReLink pour équiper un skin.")}{" "}
          <button className="btn sm ghost" data-go="settings" data-set="compte">
            {t("Se connecter")}
          </button>
        </p>
      ) : null}
      {list?.length ? (
        <div className="mysk-pl" role="radiogroup" aria-label={t("Skins du joueur")}>
          {list.map((k) => (
            <div key={k.id} className="mysk-p" aria-busy={busy === k.id}>
              <button className="mysk-ck" role="radio" aria-checked={k.equipped} aria-label={`${k.equipped ? t("Équipé") : t("Équiper")}${colon()}${k.name}`} disabled={!logged || !!busy} onClick={() => (k.equipped ? undefined : void equip(k))} data-a={`pskin-${k.id.slice(0, 8)}`}>
                <span className="box" aria-hidden="true">
                  {k.equipped ? <Ic n="check" className="ico" /> : null}
                </span>
                <PlayerFlat skin={k.image} model={k.model} height={128} />
                <b title={k.name}>{k.name}</b>
              </button>
              <span className="row">
                <button className="btn sm" disabled={!!busy} onClick={() => void arms(k)} title={t("Changer la largeur des bras")}>
                  {k.model === "slim" ? t("Bras fins") : t("Bras larges")}
                </button>
                <button className="btn sm ghost" disabled={!!busy || k.equipped} onClick={() => remove(k)} aria-label={`${t("Supprimer")}${colon()}${k.name}`} title={k.equipped ? t("Équipe un autre skin avant de supprimer celui-ci.") : t("Supprimer")}>
                  <Ic n="close" className="ico" />
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : list ? (
        <p className="faint mysk-note">{t("Ajoute tes skins (PNG 64 × 64) : ils restent sur ton PC, et tu coches celui à porter.")}</p>
      ) : null}
    </div>
  );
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
  const toGet = allSkins(relink?.data?.skins, account?.codeSkins).filter((c) => c.file && owned.has(c.id) && !skins.some((k) => k.relinkId === c.id));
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
        <button className="btn sm pri" disabled={on || !!busy} onClick={act} aria-label={`${on ? t("Équipé") : t("Équiper")}${colon()}${name}`} data-a={`myskin-${key || "classic"}`}>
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
            <Ic n="back" className="ico" />
            {t("Profil")}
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
              </>
            )}
          </div>
        </div>
        <div className="mysk-cats">
        <PlayerSkinsGroup />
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
      </div>
    </>
  );
}
