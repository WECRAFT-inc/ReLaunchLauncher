// Grades (bouton du profil) : grades obtenus, progression des autres, grade affiché à côté du pseudo.
// Tout vient de ReLink (Worker) : conditions, progression et attribution. Rien n'est calculé ici.
import { useCallback, useEffect, useState } from "react";
import type { Grade, GradesState } from "../../shared/api";
import { CARD_MAX, pickCardGrades, saveCardGrades, savedCardGrades } from "./cardGrades";
import { useApp } from "./ctx";
import { Ic } from "./Ic";
import { FOUNDER, FOUNDER_IMG } from "./founder";
import { t, colon } from "./i18n";

const SEEN_KEY = "relaunch-grades-seen";
/** Grades obtenus pas encore signalés sur ce PC (et les marque comme vus). */
function unseen(uid: string, grades: Grade[]): Grade[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as unknown;
    const seen = new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    const fresh = grades.filter((g) => g.earnedAt && !seen.has(`${uid}:${g.id}`));
    if (fresh.length) localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, ...fresh.map((g) => `${uid}:${g.id}`)].slice(-500)));
    return fresh;
  } catch {
    return []; // stockage indisponible : rien n'est signalé
  }
}

/** Grade déjà fêté autrement (cadeau ouvert) : pas de second message. */
export function markGradeSeen(uid: string, id: string): void {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as unknown;
    localStorage.setItem(SEEN_KEY, JSON.stringify([...(Array.isArray(v) ? (v as unknown[]) : []), `${uid}:${id}`].slice(-500)));
  } catch {
    // stockage indisponible : un message de plus, sans gravité
  }
}

/** Grades du joueur, relus toutes les minutes ; signale une fois les nouveaux. */
export function useGrades(): { st: GradesState | null; setSt: (s: GradesState) => void; reload: () => void } {
  const { account, toast } = useApp();
  const uid = account?.loggedIn ? (account.user?.id ?? null) : null;
  const [st, setSt] = useState<GradesState | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    setSt(null);
  }, [uid]);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const load = () =>
      void window.wecraft.account.grades().then(
        (r) => {
          if (!alive) return;
          setSt((old) => (r.ok || !old?.ok ? r : old)); // coupure passagère : on garde ce qui est affiché
          const fresh = r.ok ? unseen(uid, r.grades) : [];
          if (fresh.length) toast(`${fresh.length > 1 ? t("Nouveaux badges") : t("Nouveau badge")}${colon()}${fresh.map((g) => g.name).join(", ")}`);
        },
        () => undefined,
      );
    load();
    const iv = window.setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      alive = false;
      window.clearInterval(iv);
    };
  }, [uid, n, toast]);
  return { st, setSt, reload: useCallback(() => setN((x) => x + 1), []) };
}

/** Fondateur : seul grade avec son propre affichage (vrai logo, pastille dorée). Les autres sont en pixel art. */
export const gradeClass = (id: string | undefined): string => (id === FOUNDER ? " founder" : "");

export function GradeIcon({ g, size }: { g: { id?: string; name: string; image: string | null }; size: number }) {
  if (g.id === FOUNDER) return <img className="gr-img gr-founder" src={FOUNDER_IMG} width={size} height={size} alt="" draggable={false} />;
  return g.image ? (
    <img className="gr-img" src={g.image} width={size} height={size} alt="" />
  ) : (
    <span className="gr-img gr-ph" style={{ width: size, height: size, fontSize: size * 0.45 }} aria-hidden="true">
      {g.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function GradesPage() {
  const { account, pref, toast, setAccount } = useApp();
  const { st, setSt, reload } = useGrades();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const uid = account?.loggedIn ? (account.user?.id ?? "") : "";
  const [saved, setSaved] = useState<string[] | null>(() => savedCardGrades(uid));
  useEffect(() => setSaved(savedCardGrades(uid)), [uid]);
  const onCard = st ? pickCardGrades(st.grades, st.equipped, saved).map((g) => g.id) : [];
  const toggleCard = (id: string) => {
    if (!onCard.includes(id) && onCard.length >= CARD_MAX) return toast(t("5 badges au plus sur la carte : retires-en un d'abord."));
    const next = onCard.includes(id) ? onCard.filter((x) => x !== id) : [...onCard, id];
    saveCardGrades(uid, next);
    setSaved(next);
  };
  const loc = pref.lang === "en" ? "en-GB" : "fr-FR";
  const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" });
  const equip = (id: string | null) => {
    setBusy(true);
    void window.wecraft.account
      .equipGrade(id)
      .then(
        (r) => (r.ok && st ? setSt({ ...st, equipped: id }) : toast(r.message ?? t("Action impossible pour le moment."))),
        () => toast(t("Action impossible pour le moment.")),
      )
      .finally(() => setBusy(false));
  };
  const redeem = () => {
    setBusy(true);
    void window.wecraft.account
      .redeemCode(code)
      .then(
        (r) => {
          if (r.ok) {
            setCode("");
            setAccount(r.state);
            reload();
          }
          if (r.message) toast(r.message);
        },
        () => toast(t("Action impossible pour le moment.")),
      )
      .finally(() => setBusy(false));
  };
  const progress = (g: Grade): string => {
    if (g.kind === "code") return t("Avec un code de l'équipe");
    if (g.window?.state === "over") return t("Période terminée");
    if (g.window?.state === "soon") return `${t("À partir du")} ${day(g.window.from)}`;
    const p = g.progress;
    if (!p) return "";
    if (p.unit === "days") return `${p.value} / ${p.goal} ${t("jours")}`;
    const min = (s: number) => Math.floor(s / 60);
    return p.goal >= 7200 ? `${Math.floor(p.value / 3600)} h ${String(min(p.value % 3600)).padStart(2, "0")} / ${Math.round(p.goal / 3600)} h` : `${min(p.value)} / ${min(p.goal)} min`;
  };
  const card = (g: Grade) => {
    const on = st?.equipped === g.id;
    const bar = !g.earnedAt && g.progress && g.window?.state !== "over" && g.window?.state !== "soon" ? Math.round((g.progress.value / Math.max(1, g.progress.goal)) * 100) : null;
    return (
      <div key={g.id} className={`gr-card${g.earnedAt ? "" : " off"}${gradeClass(g.id)}`} aria-current={on ? "true" : undefined}>
        <GradeIcon g={g} size={64} />
        <span className="gr-txt">
          <b>{g.name}</b>
          <small>{g.desc}</small>
          <small className="faint">{g.earnedAt ? `${t("Obtenu le")} ${day(g.earnedAt)}` : progress(g)}</small>
          {bar !== null ? (
            <span className="st-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar} aria-label={g.name}>
              <i style={{ width: `${bar}%` }}></i>
            </span>
          ) : null}
          {g.earnedAt ? (
            <span className="row gr-acts">
              <button className={`btn sm${on ? "" : " pri"}`} disabled={busy} onClick={() => equip(on ? null : g.id)} aria-label={`${on ? t("Ne plus afficher") : t("Afficher")}${colon()}${g.name}`} data-a={`grade-${g.id}`}>
                {on ? t("Ne plus afficher") : t("Afficher")}
              </button>
              <label className="gr-oncard">
                <input type="checkbox" checked={onCard.includes(g.id)} onChange={() => toggleCard(g.id)} aria-label={`${t("Sur ma carte")}${colon()}${g.name}`} data-a={`card-${g.id}`} />
                {t("Sur ma carte")}
              </label>
            </span>
          ) : null}
        </span>
      </div>
    );
  };
  const got = st?.grades.filter((g) => g.earnedAt) ?? [];
  const todo = st?.grades.filter((g) => !g.earnedAt) ?? [];
  return (
    <>
      <div className="vhead">
        <div>
          <button className="btn sm ghost pf-back" data-go="relink" data-rl="profil" data-a="grades-back">
            <Ic n="back" className="ico" width={12} height={12} /> {t("Profil")}
          </button>
          <h2>{t("Badges")}</h2>
          <div className="sub">{t("Le badge affiché est visible par tes amis")}</div>
        </div>
      </div>
      {!account?.loggedIn ? (
        <div className="empty">
          {t("Connecte-toi à ReLink pour voir tes badges.")}{" "}
          <button className="btn sm" data-go="settings" data-set="compte">
            {t("Se connecter")}
          </button>
        </div>
      ) : !st ? (
        <div className="empty">{t("Chargement…")}</div>
      ) : !st.ok ? (
        <div className="empty">{st.error}</div>
      ) : (
        <>
          <div className="sect">
            <h3>{`${t("Obtenus")} (${got.length})`}</h3>
            {got.length ? <small className="faint gr-hint">{`${t("Sur ta carte « Partager mes stats »")}${colon()}${onCard.length} / ${CARD_MAX}`}</small> : null}
            {got.length ? <div className="gr-grid">{got.map(card)}</div> : <div className="empty">{t("Aucun badge pour l'instant")}</div>}
          </div>
          {todo.length ? (
            <div className="sect">
              <h3>{t("À obtenir")}</h3>
              <div className="gr-grid">{todo.map(card)}</div>
            </div>
          ) : null}
          <form
            className="row gr-code"
            onSubmit={(e) => {
              e.preventDefault();
              redeem();
            }}
          >
            <label htmlFor="grCode">{t("Code de déblocage")}</label>
            <input id="grCode" type="text" className="mono" value={code} maxLength={20} placeholder="ABCD-EFGH-JKLM" autoComplete="off" onChange={(e) => setCode(e.target.value)} />
            <button className="btn sm pri" disabled={busy || code.replace(/[^A-Za-z0-9]/g, "").length !== 12}>
              {t("Débloquer")}
            </button>
          </form>
        </>
      )}
    </>
  );
}
