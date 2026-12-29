// Cadeaux de l'équipe : à la connexion, « Tu as reçu un cadeau », puis le ruban s'ouvre et la carte se retourne.
// Le joueur possède déjà le cadeau : fermer la fenêtre ne lui fait rien perdre, il est remontré au prochain démarrage.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { Gift } from "../../shared/api";
import { useApp } from "./ctx";
import { drawGiftCard } from "./giftCard";
import { startGiftFx } from "./giftFx";
import { cardLook } from "./giftLook";
import { giftSoundOn, isBig } from "./giftScore";
import { playGiftSound, stopGiftSound } from "./giftSound";
import { markGradeSeen } from "./Grades";
import { Ic } from "./Ic";
import { t } from "./i18n";
import { useEscapeLayer } from "./keys";
import { chooseSkin } from "./season";
import { allSkins } from "./shopRules";

/** Durée de l'ouverture (la carte se charge, silence, explosion, révélation), comme dans wecraft.css. */
const OPEN_MS = 3600;

/** `hold` : ne rien afficher pour l'instant (démarrage, lancement du jeu, autre fenêtre). */
export function Gifts({ hold }: { hold: boolean }) {
  const { account, setAccount, relink, pref, editPref, reloadSkins, toast } = useApp();
  const uid = account?.loggedIn ? (account.user?.id ?? null) : null;
  const [queue, setQueue] = useState<Gift[]>([]);
  const [total, setTotal] = useState(0);
  const [phase, setPhase] = useState<"closed" | "opening" | "shown">("closed");
  const [busy, setBusy] = useState(false);
  /** Déjà vus ou repoussés depuis le démarrage : pas remontrés avant le prochain. */
  const done = useRef(new Set<string>());
  const canvas = useRef<HTMLCanvasElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const dust = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const fx = useRef<ReturnType<typeof startGiftFx> | null>(null);
  const g = queue[0];
  const open = !!g && (!hold || phase !== "closed");
  const still = pref.anim === false || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    setQueue([]);
    setTotal(0);
    setPhase("closed");
    if (!uid) return;
    let alive = true;
    const load = () =>
      void window.wecraft.account.gifts().then(
        (list) => {
          if (!alive) return;
          setQueue((q) => {
            const fresh = list.filter((x) => !done.current.has(x.id) && !q.some((y) => y.id === x.id));
            if (!fresh.length) return q;
            setTotal((n) => (q.length ? n : 0) + fresh.length);
            return [...q, ...fresh];
          });
        },
        () => undefined,
      );
    load();
    const iv = window.setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
  }, [uid]);

  useEffect(() => {
    if (g && canvas.current) void drawGiftCard(canvas.current, g, account?.user?.pseudo ?? "");
    // la carte est dessinée d'avance, cachée : elle est prête quand elle se retourne
  }, [g?.id, open]);
  useEffect(() => {
    if (open && phase !== "opening") main.current?.focus();
  }, [open, phase, g?.id]);
  useEffect(() => {
    if (phase !== "opening") return;
    const id = window.setTimeout(() => setPhase("shown"), still ? 0 : OPEN_MS);
    return () => window.clearTimeout(id);
  }, [phase, still]);

  // étincelles : rien si les animations sont coupées
  useEffect(() => {
    if (!open || still || !g || !dust.current) return;
    fx.current = startGiftFx(dust.current, cardLook(g).colors, isBig(g), () => {
      const r = stage.current?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 } : { x: innerWidth / 2, y: innerHeight / 2, r: 200 };
    });
    return () => {
      fx.current?.stop();
      fx.current = null;
    };
  }, [open, still, g?.id]);
  useEffect(() => fx.current?.phase(phase), [phase, open, g?.id]);

  const sound = giftSoundOn(pref);
  // un seul son à l'arrivée, même s'il y a plusieurs cadeaux ; rien si la fenêtre est réduite
  const rung = useRef(false);
  useEffect(() => {
    if (!open) rung.current = false;
    else if (g && !rung.current) {
      rung.current = true;
      if (sound && document.visibilityState === "visible") playGiftSound("arrive", g);
    }
  }, [open]);

  const next = useCallback(() => {
    setQueue((q) => {
      if (q[0]) done.current.add(q[0].id);
      return q.slice(1);
    });
    setPhase("closed");
  }, []);
  const later = () => {
    for (const x of queue) done.current.add(x.id);
    setQueue([]);
    setPhase("closed");
  };
  const unwrap = () => {
    if (!g || !uid) return;
    setPhase("opening");
    if (sound) playGiftSound(still ? "reveal" : "open", g);
    done.current.add(g.id);
    if (g.kind === "grade") markGradeSeen(uid, g.ref);
    void window.wecraft.account.openGift(g.id);
    // solde d'Éclats et skins possédés à jour
    void window.wecraft.account.refresh().then(setAccount, () => undefined);
  };
  /** Montrer le cadeau tout de suite. */
  const skip = () => {
    if (sound && g) playGiftSound("reveal", g);
    setPhase("shown");
  };
  useEscapeLayer(open, () => (phase === "closed" ? later() : phase === "shown" ? next() : skip()));
  if (!g || !open) return null;

  const skin = g.kind === "skin" ? allSkins(relink?.data?.skins, account?.codeSkins).find((c) => c.id === g.ref) : undefined;
  const canEquip = g.kind === "grade" || !!skin?.file;
  const equip = async () => {
    setBusy(true);
    try {
      if (g.kind === "grade") {
        const r = await window.wecraft.account.equipGrade(g.ref);
        if (!r.ok) return toast(r.message ?? t("Action impossible pour le moment."));
        toast(`${t("Grade affiché")} : ${g.name}`);
      } else {
        const r = await window.wecraft.skins.install(g.ref);
        if (!r.ok) return toast(("message" in r && r.message) || t("Skin refusé."));
        reloadSkins();
        editPref((p) => Object.assign(p, chooseSkin(p, r.skin.key)));
        toast(`${t("Skin appliqué")} : ${r.skin.manifest.name}`);
      }
      if (sound) playGiftSound("equip", g);
      next();
    } catch {
      toast(t("Action impossible pour le moment."));
    } finally {
      setBusy(false);
    }
  };
  const shown = phase === "shown";
  const look = cardLook(g, t);
  return (
    <div className={`overlay gift-ov ${phase}${still ? " still" : ""}${isBig(g) ? " big" : ""}`} data-a="m-gift" data-name="Cadeau" style={{ "--g1": look.colors[0], "--g2": look.colors[1] } as CSSProperties}>
      <canvas ref={dust} className="gift-dust" aria-hidden="true"></canvas>
      <div className={`gift ${phase}`} role="dialog" aria-modal="true" aria-labelledby="giftTitle">
        <button
          className="gift-snd"
          aria-pressed={sound}
          aria-label={sound ? t("Couper le son des cadeaux") : t("Activer le son des cadeaux")}
          title={sound ? t("Couper le son des cadeaux") : t("Activer le son des cadeaux")}
          onClick={() => {
            if (sound) stopGiftSound();
            editPref((p) => (p["giftSnd"] = !sound));
          }}
        >
          <Ic n={sound ? "vol" : "mute"} />
        </button>
        <div className="gift-head">
          <h3 id="giftTitle">{shown ? look.main : t("Tu as reçu un cadeau !")}</h3>
          <p>
            {t("De la part de")} <b>{g.from}</b>
          </p>
        </div>
        <div className="gift-stage" ref={stage}>
          <span className="gift-aura" aria-hidden="true"></span>
          <span className="gift-rays" aria-hidden="true"></span>
          <span className="gift-wave" aria-hidden="true"></span>
          <div className="gift-card">
            <div className="gift-back" aria-hidden="true">
              <img src="assets/cadeau/phenix.png" alt="" />
              <i className="rb-v"></i>
              <i className="rb-h"></i>
              <i className="rb-k"></i>
            </div>
            <canvas ref={canvas} className="gift-front" role="img" aria-label={shown ? `${t("Carte cadeau")} : ${look.main}` : ""} aria-hidden={!shown}></canvas>
          </div>
        </div>
        <p className="gift-msg">{shown && g.message ? `« ${g.message} »` : ""}</p>
        <div className="gift-acts">
          {shown ? (
            <>
              {canEquip ? (
                <button className="btn pri" ref={main} disabled={busy} onClick={() => void equip()}>
                  {busy ? t("Un instant…") : t("Équiper")}
                </button>
              ) : null}
              <button className={`btn${canEquip ? "" : " pri"}`} ref={canEquip ? undefined : main} disabled={busy} onClick={next}>
                {t("Continuer")}
              </button>
            </>
          ) : phase === "opening" ? (
            <button className="btn gift-skip" onClick={skip}>
              {t("Passer")}
            </button>
          ) : (
            <>
              <button className="btn pri" ref={main} onClick={unwrap}>
                {t("Ouvrir")}
              </button>
              <button className="btn" onClick={later}>
                {t("Plus tard")}
              </button>
            </>
          )}
        </div>
        {total > 1 ? <small className="gift-n">{`${Math.min(total, total - queue.length + 1)} / ${total}`}</small> : null}
      </div>
      <span className="gift-flash" aria-hidden="true"></span>
    </div>
  );
}
