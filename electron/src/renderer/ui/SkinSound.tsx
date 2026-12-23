// Son du skin actif : question posée une fois, bouton muet de la barre, réglages, et moment où la musique se tait.
import { useEffect, useRef, useState } from "react";
import type { InstalledSkin, LaunchPhase } from "../../shared/api";
import { useApp } from "./ctx";
import { Ic } from "./Ic";
import { t } from "./i18n";
import { useMusic, watchInBackground } from "./Music";
import { useActiveSkin } from "./Skin";
import { SkinPlayer } from "./skinAudio";
import { gainOf, musicAllowed, soundPrefs } from "./soundRules";

const hasSound = (s: InstalledSkin | null): s is InstalledSkin => !!s && !!(s.manifest.sound.music.length || s.manifest.sound.play);

let launchSound: (() => void) | null = null;
/** Son du skin au lancement d'une instance (rien si le skin est muet ou le son coupé). */
export function playLaunchSound(): void {
  launchSound?.();
}

export function SkinSound({ skin, launch, busy }: { skin: InstalledSkin | null; launch: LaunchPhase | null; busy: boolean }) {
  const { pref, editPref } = useApp();
  const [bg, setBg] = useState(false);
  if (!hasSound(skin)) return null;
  const { on } = soundPrefs(pref);
  if (on) return <Playing key={`${skin.key}|${skin.sha256}`} skin={skin} launch={launch} />;
  if (on === false || busy) return null;
  return (
    <div className="skask" role="dialog" aria-label={t("Son du skin")}>
      <b>{t("Ce skin a une ambiance sonore")}</b>
      <small>{t("Tu pourras la couper avec le haut-parleur, dans la barre.")}</small>
      {skin.manifest.sound.music.length ? (
        <label>
          <input type="checkbox" checked={bg} onChange={(e) => setBg(e.target.checked)} /> {t("Garder la musique en arrière-plan")}
        </label>
      ) : null}
      <span className="row">
        <button className="btn sm" onClick={() => editPref((p) => (p["skSnd"] = false))}>
          {t("Non merci")}
        </button>
        <button className="btn sm pri" onClick={() => editPref((p) => Object.assign(p, { skSnd: true, skBg: bg }))}>
          {t("Activer")}
        </button>
      </span>
    </div>
  );
}

function Playing({ skin, launch }: { skin: InstalledSkin; launch: LaunchPhase | null }) {
  const { pref } = useApp();
  const { music, play, background, inGame, yields } = soundPrefs(pref);
  const snd = skin.manifest.sound;
  // ReLaunch lui-même ne compte pas comme une autre appli
  const other = useMusic().sessions.some((s) => s.playing && !/relaunch/i.test(s.id));
  const visible = useVisible();
  const game = useGame(launch);
  const player = useRef<SkinPlayer | null>(null);
  useEffect(() => {
    const p = new SkinPlayer((kind, track) => window.wecraft.skins.sound(skin.key, kind, track), skin.manifest.sound.music.map((x) => x.volume));
    player.current = p;
    return () => {
      player.current = null;
      p.close();
    };
  }, [skin]);
  const m = gainOf(music, 1);
  useEffect(() => {
    player.current?.setMusic(musicAllowed({ on: true, visible, other, game, background, inGame, yields }), m);
  }, [skin, visible, other, game, background, inGame, yields, m]);
  const watch = yields && (background || inGame);
  useEffect(() => {
    watchInBackground(watch);
    return () => watchInBackground(false);
  }, [watch]);
  const fx = snd.play ? gainOf(play, snd.play.volume) : 0;
  useEffect(() => {
    const f = () => void player.current?.play(fx);
    launchSound = f;
    return () => {
      if (launchSound === f) launchSound = null;
    };
  }, [fx]);
  return null;
}

function useVisible(): boolean {
  const [v, setV] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const f = () => setV(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  return v;
}

/** Lancement ou partie en cours. Après un lancement réussi, on laisse au jeu le temps d'être détecté. */
function useGame(launch: LaunchPhase | null): boolean {
  const [playing, setPlaying] = useState(false);
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (!launch || launch === "erreur") return setStarting(false);
    setStarting(true);
    if (launch !== "termine") return;
    const id = window.setTimeout(() => setStarting(false), 60_000);
    return () => window.clearTimeout(id);
  }, [launch]);
  useEffect(() => {
    const read = () => void window.wecraft.account.playStats().then((s) => setPlaying(s.playing), () => undefined);
    read();
    const id = window.setInterval(read, 5000);
    return () => window.clearInterval(id);
  }, []);
  return playing || starting;
}

/** Haut-parleur de la barre : visible seulement si le skin a du son. */
export function SkinMuteButton() {
  const { pref, editPref } = useApp();
  const skin = useActiveSkin();
  if (!hasSound(skin)) return null;
  const on = soundPrefs(pref).on === true;
  const tip = on ? t("Couper le son du skin") : t("Activer le son du skin");
  return (
    <button className="nb" data-a="nav-skin-sound" data-tip={tip} aria-label={tip} onClick={() => editPref((p) => (p["skSnd"] = !on))}>
      <Ic n={on ? "vol" : "mute"} />
    </button>
  );
}

/** Réglages > Apparence, sous la liste des skins (seulement si le skin actif a du son). */
export function SkinSoundRows() {
  const { pref, editPref } = useApp();
  const skin = useActiveSkin();
  if (!hasSound(skin)) return null;
  const s = soundPrefs(pref);
  const slider = (key: "skMus" | "skPlay", value: number, label: string, sub?: string) => (
    <div className="setrow">
      <span>
        <b>{label}</b>
        {sub ? <small>{sub}</small> : null}
      </span>
      <span className="row" style={{ gap: "10px" }}>
        <input type="range" min={0} max={100} step={5} value={value} disabled={!s.on} aria-label={label} onChange={(e) => editPref((p) => (p[key] = Number(e.target.value)))} />
        <span className="mono" style={{ minWidth: "4ch", textAlign: "right" }}>{`${value} %`}</span>
      </span>
    </div>
  );
  const toggle = (key: "skBg" | "skGame" | "skYield", value: boolean, label: string, sub: string) => (
    <div className="setrow">
      <span>
        <b>{label}</b>
        <small>{sub}</small>
      </span>
      <button className="toggle" role="switch" aria-checked={value ? "true" : "false"} disabled={!s.on} onClick={() => editPref((p) => (p[key] = !value))} aria-label={label}></button>
    </div>
  );
  return (
    <>
      <div className="setrow">
        <span>
          <b>{t("Son du skin")}</b>
          <small>{t("Musique d'ambiance et son au lancement")}</small>
        </span>
        <button className="toggle" role="switch" aria-checked={s.on === true ? "true" : "false"} onClick={() => editPref((p) => (p["skSnd"] = s.on !== true))} aria-label={t("Son du skin")}></button>
      </div>
      {skin.manifest.sound.music.length ? slider("skMus", s.music, t("Volume de la musique")) : null}
      {skin.manifest.sound.music.length ? toggle("skBg", s.background, t("Musique en arrière-plan"), t("Continue quand le launcher est réduit")) : null}
      {skin.manifest.sound.music.length ? toggle("skGame", s.inGame, t("Musique en jeu"), t("Continue pendant la partie")) : null}
      {skin.manifest.sound.music.length ? toggle("skYield", s.yields, t("Laisser la place aux autres applis"), t("Se tait quand Spotify, une vidéo… joue")) : null}
      {skin.manifest.sound.play ? slider("skPlay", s.play, t("Volume du son de lancement")) : null}
    </>
  );
}
