// Fenêtres et encarts : épingles (pop), panneau latéral, lancement, RAM, mise à jour, bandeau d'avertissement.
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Friend, FriendsState, FriendStatus, LaunchStatus, UpdateCheck } from "../../shared/api";
import { Minis } from "./Bars";
import { useApp } from "./ctx";
import { NotifList } from "./Relink";
import { useEscapeLayer } from "./keys";
import { Ic } from "./Ic";
import { FriendProfile } from "./Profile";
import { MusicPanel } from "./Music";
import { detail, gById, type Inst } from "./model";
import { GradeIcon } from "./Grades";
import { t, colon } from "./i18n";
import { InstIcon } from "./symbols";

/** Entrée ou Espace sur un faux bouton = clic (glisser-déposer impossible depuis un vrai <button>). */
const keyClick = (e: import("react").KeyboardEvent<HTMLElement>) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    e.currentTarget.click();
  }
};


export function Pop() {
  const { ui, nav, byId, editNav, setUi } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const pop = ui.pop;
  const g = pop?.kind === "group" ? gById(nav, pop.gid ?? "") : undefined;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !pop) return;
    const appRoot = el.closest(".app")!;
    const ar = appRoot.getBoundingClientRect();
    const pr = el.getBoundingClientRect();
    const an = ui.popAnchor ? document.querySelector(`[data-a="${ui.popAnchor}"]`) : null;
    let x: number;
    let y: number;
    if (!an || !an.getClientRects().length) {
      x = (ar.width - pr.width) / 2;
      y = 80;
    } else {
      const r = an.getBoundingClientRect();
      const box = an.closest(".bar,.dock");
      const vert = box && box.classList.contains("v");
      if (vert) {
        const right = r.left - ar.left > ar.width / 2;
        x = right ? r.left - ar.left - pr.width - 10 : r.right - ar.left + 10;
        y = r.top - ar.top - 10;
      } else {
        const bottom = r.top - ar.top > ar.height / 2;
        x = r.left - ar.left + r.width / 2 - pr.width / 2;
        y = bottom ? r.top - ar.top - pr.height - 10 : r.bottom - ar.top + 10;
      }
    }
    x = Math.max(8, Math.min(x, ar.width - pr.width - 8));
    y = Math.max(8, Math.min(y, ar.height - pr.height - 8));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  });
  useEffect(() => {
    if (pop?.rename && nameRef.current) {
      nameRef.current.focus();
      nameRef.current.select();
      setUi({ pop: { ...pop, rename: false } });
    }
  }, [pop, setUi]);
  if (pop?.kind === "group" && !g) {
    queueMicrotask(() => setUi({ pop: null }));
  }
  return (
    <div className="pop" id="pop" hidden={!pop || (pop.kind === "group" && !g)} data-a="pin-pop" data-name="Épingles" role="dialog" aria-label={t("Instances épinglées")} ref={ref}>
      {pop && pop.kind === "group" && g ? (
        <>
          <div className="phead">
            {pop.back ? (
              <button className="ib" data-act="popBack" aria-label={t("Retour")}>
                <Ic n="back" className="ico" />
              </button>
            ) : null}
            <input
              type="text"
              id="popName"
              ref={nameRef}
              defaultValue={g.name}
              aria-label={t("Nom du groupe")}
              onInput={(e) => {
                const v = (e.target as HTMLInputElement).value;
                editNav((n) => {
                  const gg = gById(n, g.id);
                  if (gg) gg.name = v.trim() || t("Groupe");
                });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
            <button className="ib" data-act="closePop" aria-label={t("Fermer")}>
              <Ic n="close" className="ico" />
            </button>
          </div>
          <div className="plist" data-pin-drop={`g:${g.id}`}>
            {g.items
              .map(byId)
              .filter((x): x is Inst => !!x)
              .map((x) => (
                <div key={x.id} className="pitem" draggable="true" data-pin-drag={`i:${x.id}`} data-pin-drop={`i:${x.id}`} data-a={`pgi-${x.id}`}>
                  <InstIcon icon={x.icon} fallback={x.c} name={x.n} size={34} />
                  <span style={{ minWidth: 0 }}>
                    <b>{x.n}</b>
                    <small>{detail(x)}</small>
                  </span>
                  <span className="acts">
                    <button className="btn sm pri" data-play={x.id}>
                      {t("Jouer")}
                    </button>
                    <button className="ib" data-act="ungroup" data-id={x.id} aria-label={t("Sortir du groupe")} title={t("Sortir du groupe")}>
                      ↗
                    </button>
                  </span>
                </div>
              ))}
          </div>
          <div className="pfoot">
            <small>{t("Glisse hors du groupe pour sortir")}</small>
            <button className="btn sm" data-act="dissolve" data-gid={g.id}>
              {t("Dissoudre")}
            </button>
          </div>
        </>
      ) : pop ? (
        <>
          <div className="phead">
            <b>{t("Instances épinglées")}</b>
            <button className="ib" data-act="closePop" aria-label={t("Fermer")}>
              <Ic n="close" className="ico" />
            </button>
          </div>
          <div className="pgrid" data-pin-zone="1">
            {nav.pins.length ? (
              nav.pins.map((p) => {
                if (p.t === "i") {
                  const x = byId(p.id);
                  if (!x) return null;
                  return (
                    <div key={p.id} role="button" tabIndex={0} onKeyDown={keyClick} className="ptile" draggable="true" data-pin-drag={`i:${x.id}`} data-pin-drop={`i:${x.id}`} data-play={x.id} data-a={`pt-${x.id}`}>
                      <InstIcon icon={x.icon} fallback={x.c} name={x.n} size={52} />
                      <small>{x.n}</small>
                    </div>
                  );
                }
                return (
                  <div key={p.id} role="button" tabIndex={0} onKeyDown={keyClick} className="ptile" draggable="true" data-pin-drag={`g:${p.id}`} data-pin-drop={`g:${p.id}`} data-act="openGroupIn" data-gid={p.id} data-a={`ptg-${p.id}`}>
                    <span className="gmini">
                      <Minis g={p} byId={byId} />
                    </span>
                    <small>{`${p.name} (${p.items.length})`}</small>
                  </div>
                );
              })
            ) : (
              <span className="faint" style={{ fontSize: "12.5px", gridColumn: "1/-1" }}>
                {t("Aucune épingle pour l'instant.")}
              </span>
            )}
          </div>
          <small className="faint">{t("Glisse sur une autre pour grouper")}</small>
        </>
      ) : null}
    </div>
  );
}

const FRIEND_LABEL: Record<FriendStatus, string> = { online: "En ligne", away: "Absent", offline: "Hors ligne" };

/** « il y a 5 min » : dernière présence d'un ami hors ligne. */
function ago(ms: number | null): string {
  if (ms === null) return "";
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 60) return t("Vu il y a {n} min", { n: Math.max(1, m) });
  if (m < 60 * 48) return t("Vu il y a {n} h", { n: Math.round(m / 60) });
  return t("Vu il y a {n} j", { n: Math.round(m / 1440) });
}

/** Amis ReLink : statut (en ligne / absent / hors ligne), partie en cours et « Rejoindre ». */
function FriendsPanel() {
  const { account, toast, joinFriend, setUi } = useApp();
  const [st, setSt] = useState<FriendsState | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // fiche d'un ami (clic sur son nom)
  const [openId, setOpenId] = useState<string | null>(null);
  const loggedIn = account?.loggedIn === true;
  const load = () => void window.wecraft.friends.state().then(setSt, () => undefined);
  useEffect(() => {
    load();
    const id = window.setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    window.addEventListener("focus", load);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", load);
    };
  }, [loggedIn]);
  const act = (p: Promise<import("../../shared/api").FriendsActionResult>, after?: () => void) => {
    setBusy(true);
    void p
      .then((r) => {
        if (r.ok) {
          setSt(r.state);
          if (r.message) toast(r.message, 3500);
          after?.();
        } else toast(r.message);
      })
      .catch(() => toast(t("Action impossible pour le moment.")))
      .finally(() => setBusy(false));
  };
  if (account === null || st === null) return <div className="empty">{t("Chargement…")}</div>;
  if (!loggedIn || !st.loggedIn) {
    return (
      <div className="empty">
        {t("Connecte-toi à ReLink pour voir tes amis et leur statut.")}{" "}
        <button className="btn sm" onClick={() => setUi({ view: "settings", setTab: "compte", drawer: null })}>
          {t("Se connecter")}
        </button>
      </div>
    );
  }
  const opened = openId ? st.friends.find((f) => f.id === openId) : null;
  if (opened) return <FriendProfile f={opened} onBack={() => setOpenId(null)} />;
  const online = st.friends.filter((f) => f.status !== "offline").length;
  const row = (f: Friend) => {
    const g = f.game;
    const sub = g ? `${t("Joue à")} ${g.name}${g.mc ? ` (${g.mc})` : ""}` : f.status === "offline" ? ago(f.lastSeen) : t(FRIEND_LABEL[f.status]);
    return (
      <div className={`fr-row ${f.status}`} key={f.id}>
        <span className={`fr-st ${f.status}`} role="img" aria-label={t(FRIEND_LABEL[f.status])} title={t(FRIEND_LABEL[f.status])}></span>
        <span className="fr-who fr-open" role="button" tabIndex={0} title={t("Voir son profil")} onClick={() => setOpenId(f.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpenId(f.id))}>
          <b>
            {f.pseudo}
            {f.grade ? (
              <span title={`${t("Grade")}${colon()}${f.grade.name}`}>
                <GradeIcon g={f.grade} size={18} />
              </span>
            ) : null}
            {f.streak && f.streak.current > 0 ? (
              <span className={`fr-streak${f.streak.validatedToday ? " on" : ""}`} title={`${t("Série de jours de jeu")}${colon()}${f.streak.current}${f.streak.validatedToday ? ` (${t("validée aujourd'hui")})` : ""}`}>
                <Ic n="flame" />
                {f.streak.current}
              </span>
            ) : null}
          </b>
          <small className="faint">{g ? `${t(FRIEND_LABEL[f.status])}. ${sub}` : sub}</small>
          {f.music && f.status !== "offline" ? <small className="faint fr-music" title={f.music.app}><Ic n="music" className="ico" />{` ${t("Écoute")} ${f.music.title}${f.music.artist ? `, ${f.music.artist}` : ""}`}</small> : null}
        </span>
        {g && g.id ? (
          <button className="btn sm pri" disabled={!f.joinable || busy} title={f.joinable ? t("Lancer la même instance et te connecter à son serveur") : g.kind === "event" ? t("Tu n'as pas cet event") : t("Tu n'as pas ce modpack")} onClick={() => joinFriend(f.id)}>
            {t("Rejoindre")}
          </button>
        ) : null}
        <button className="xbtn" disabled={busy} aria-label={`${t("Retirer")} ${f.pseudo}`} title={t("Retirer des amis")} onClick={() => act(window.wecraft.friends.remove(f.id))}>
          <Ic n="close" className="ico" />
        </button>
      </div>
    );
  };
  return (
    <>
      <form
        className="fr-add"
        onSubmit={(e) => {
          e.preventDefault();
          const p = name.trim();
          if (p && !busy) act(window.wecraft.friends.request(p), () => setName(""));
        }}
      >
        <input type="text" value={name} maxLength={32} placeholder={t("Pseudo ReLink d'un ami")} aria-label={t("Pseudo ReLink d'un ami")} autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} />
        <button className="btn sm pri" type="submit" disabled={busy || !name.trim()}>
          {t("Ajouter")}
        </button>
      </form>
      {st.error ? <p className="faint" role="alert">{st.error}</p> : null}
      {st.incoming.length ? (
        <div className="dsec">
          <h4>{t("Demandes reçues")}</h4>
          {st.incoming.map((r) => (
            <div className="fr-row" key={r.id}>
              <span className="fr-who">
                <b>{r.pseudo}</b>
              </span>
              <button className="btn sm pri" disabled={busy} onClick={() => act(window.wecraft.friends.accept(r.id))}>
                {t("Accepter")}
              </button>
              <button className="btn sm" disabled={busy} onClick={() => act(window.wecraft.friends.remove(r.id))}>
                {t("Refuser")}
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="dsec">
        <h4>{`${t("Amis")} (${online}/${st.friends.length})`}</h4>
        {st.friends.length ? st.friends.map(row) : <p className="faint">{t("Aucun ami pour l'instant : ajoute-en avec leur pseudo ReLink.")}</p>}
      </div>
      {st.outgoing.length ? (
        <div className="dsec">
          <h4>{t("Demandes envoyées")}</h4>
          {st.outgoing.map((r) => (
            <div className="fr-row" key={r.id}>
              <span className="fr-who">
                <b>{r.pseudo}</b>
                <small className="faint">{t("En attente de réponse")}</small>
              </span>
              <button className="btn sm" disabled={busy} onClick={() => act(window.wecraft.friends.remove(r.id))}>
                {t("Annuler")}
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="fr-share">
        <span>
          <b>{t("Montrer mon statut à mes amis")}</b>
          <small className="faint">{t("Tes amis voient ton statut et ton jeu. Coupé, tu apparais hors ligne.")}</small>
        </span>
        <button
          className="toggle"
          role="switch"
          aria-checked={st.share ? "true" : "false"}
          aria-label={t("Montrer mon statut à mes amis")}
          disabled={busy}
          onClick={() => {
            const next = !st.share;
            setSt({ ...st, share: next });
            void window.wecraft.friends.setShare(next).then((ok) => !ok && load(), load);
          }}
        ></button>
      </div>
    </>
  );
}

const DRAWERS: Record<string, [string, string, string]> = {
  downloads: ["downloads", "Téléchargements", "Aucun téléchargement en cours."],
  friends: ["friends", "Amis", ""],
  music: ["music", "Musique", ""],
  news: ["bell", "Nouveautés", "Aucune notification pour l'instant."],
  staff: ["staff", "Menu staff", "Pas encore disponible."],
};

export function Drawer() {
  const { ui } = useApp();
  const T = ui.drawer ? DRAWERS[ui.drawer] : undefined;
  return (
    <aside className={`drawer${ui.drawer === "staff" ? " staff" : ""}`} id="drawer" hidden={!T} aria-label={t("Panneau latéral")} data-name={T ? T[1] : "Panneau"} {...(T ? { "data-a": `drawer-${ui.drawer}` } : {})}>
      {T ? (
        <>
          <header>
            <h3>
              <Ic n={T[0]} />
              {t(T[1])}
            </h3>
            <button className="xbtn" data-act="closeDrawer" aria-label={t("Fermer")}>
              <Ic n="close" className="ico" />
            </button>
          </header>
          <div className="dbody">{ui.drawer === "news" ? <NotifList /> : ui.drawer === "friends" ? <FriendsPanel /> : ui.drawer === "music" ? <MusicPanel /> : <div className="empty">{t(T[2])}</div>}</div>
        </>
      ) : null}
    </aside>
  );
}

// ---------------------------------------------------------------- lancement (lot E4)
export interface LaunchUi {
  box: boolean;
  name: string;
  status: LaunchStatus | null;
  error: string | null;
}

export function LaunchBox({ st, onClose, onAnswer }: { st: LaunchUi; onClose: () => void; onAnswer: (force: boolean) => void }) {
  const s = st.status;
  let width = "0";
  if (s?.phase === "termine") width = "100%";
  else if (s?.progress && s.progress.total > 0) width = `${Math.round((100 * s.progress.done) / s.progress.total)}%`;
  let msg = st.error ?? t("Préparation…");
  if (s) {
    msg = [s.progress && s.phase === "installation" ? `${s.message} (${s.progress.done}/${s.progress.total})` : s.message, ...s.notes].join("\n");
    if (s.phase === "accord")
      msg = `${s.message}\n${t("Le forcer à se fermer ? Une partie en cours n'est pas concernée ; s'il était en train d'enregistrer, cet enregistrement pourrait être perdu.")}`;
  }
  return (
    <div className="launch" id="launchBox" hidden={!st.box} data-a="launch">
      <div className="row">
        <b id="lName">{st.name || t("Lancement")}</b>
        <button className="xbtn" id="lClose" aria-label={t("Fermer")} style={{ width: "28px", height: "28px", fontSize: "13px" }} onClick={onClose}>
          <Ic n="close" className="ico" />
        </button>
      </div>
      <div className="lbar">
        <i id="lBar" {...(s || st.error ? { style: { width } } : {})}></i>
      </div>
      <small id="lMsg" style={{ whiteSpace: "pre-line" }}>
        {msg}
      </small>
      <div className="row" id="lAsk" hidden={s?.phase !== "accord"} style={{ justifyContent: "flex-end", gap: "8px" }}>
        <button className="btn sm" id="lNo" onClick={() => onAnswer(false)}>
          {t("Annuler le lancement")}
        </button>
        <button className="btn sm danger" id="lForce" onClick={() => onAnswer(true)}>
          {t("Forcer la fermeture")}
        </button>
      </div>
    </div>
  );
}

export function RamDialog({ open, name, ram, onCancel, onGo }: { open: boolean; name: string; ram: number; onCancel: () => void; onGo: (ram: number, repair: boolean) => void }) {
  const [value, setValue] = useState(ram);
  const [repair, setRepair] = useState(false);
  const goRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) {
      setValue(ram);
      setRepair(false);
      goRef.current?.focus();
    }
  }, [open, ram]);
  useEscapeLayer(open, onCancel);
  return (
    <div className="overlay" id="ramOv" hidden={!open} data-a="m-ram" data-name="Lancer" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ramTitle" style={{ width: "min(420px,100%)" }}>
        <header>
          <h3 id="ramTitle">{t("Mémoire (RAM)")}</h3>
          <button className="xbtn" id="ramClose" aria-label={t("Fermer")} style={{ width: "28px", height: "28px", fontSize: "13px" }} onClick={onCancel}>
            <Ic n="close" className="ico" />
          </button>
        </header>
        <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "14px" }}>
          <small className="muted" id="ramName">
            {name}
          </small>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <input type="range" id="ramRange" min="1" max="16" step="1" value={value} aria-label={t("Mémoire en Go")} style={{ flex: 1 }} onChange={(e) => setValue(Number(e.target.value))} />
            <b id="ramVal" style={{ minWidth: "52px", textAlign: "right" }}>
              {t("{n} Go", { n: value })}
            </b>
          </div>
          <label style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "13px" }}>
            <input type="checkbox" id="ramRepair" checked={repair} onChange={(e) => setRepair(e.target.checked)} />
            <span>{t("Réparer : tout réinstaller avant de lancer")}</span>
          </label>
        </div>
        <div className="mfoot">
          <button className="btn" id="ramCancel" onClick={onCancel}>
            {t("Annuler")}
          </button>
          <button className="btn pri" id="ramGo" ref={goRef} onClick={() => onGo(value, repair)}>
            {t("Lancer")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- mise à jour (lot E5)
export function UpdateDialog({ check, onClose }: { check: Extract<UpdateCheck, { state: "available" }> | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [bar, setBar] = useState<number | null>(null);
  const poll = useRef<number | null>(null);
  useEffect(() => {
    setBusy(false);
    setBar(null);
    setMsg(check && !check.auto ? t("Installation automatique indisponible ici : la page de la mise à jour va s'ouvrir.") : "");
  }, [check]);
  useEffect(() => () => void (poll.current !== null && window.clearInterval(poll.current)), []);
  const close = () => {
    if (poll.current === null) onClose();
  };
  const go = () => {
    if (!check) return;
    if (!check.auto) {
      void window.wecraft.update.openPage();
      onClose();
      return;
    }
    setBusy(true);
    void window.wecraft.update.install().then((started) => {
      if (!started) {
        setMsg(t("La mise à jour n'a pas pu démarrer."));
        setBusy(false);
        return;
      }
      setBar(0);
      poll.current = window.setInterval(() => {
        void window.wecraft.update.status().then((s) => {
          setBar(s.total > 0 ? Math.min(100, Math.round((100 * s.done) / s.total)) : 0);
          setMsg(s.phase === "download" && s.total > 0 ? t("Téléchargement... {n} %", { n: Math.floor((100 * s.done) / s.total) }) : s.message);
          if (s.phase === "error" && poll.current !== null) {
            window.clearInterval(poll.current);
            poll.current = null;
            setBusy(false);
          }
        });
      }, 300);
    });
  };
  return (
    <div className="overlay" id="updOv" hidden={!check} data-a="m-update" data-name="Mise à jour">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="updTitle" style={{ width: "min(460px,100%)" }}>
        <header>
          <h3 id="updTitle">{t(check?.beta ? "Version bêta disponible" : "Mise à jour disponible")}</h3>
          <button className="xbtn" id="updClose" aria-label={t("Fermer")} style={{ width: "28px", height: "28px", fontSize: "13px" }} onClick={close}>
            <Ic n="close" className="ico" />
          </button>
        </header>
        <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <b id="updVer" style={{ fontFamily: "var(--f-mono)" }}>
            {check ? `v${check.current}  →  v${check.latest}` : ""}
            {check?.beta ? <span className="beta-tag">{t("Bêta")}</span> : null}
          </b>
          {check?.beta ? <p className="beta-note">{t("Version de test : elle peut contenir des bugs. Tu la reçois parce que « Participer à la bêta » est activé dans les paramètres.")}</p> : null}
          <p className="muted" id="updNotes" style={{ whiteSpace: "pre-line", fontSize: "13px", maxHeight: "180px", overflow: "auto" }}>
            {check ? check.notes || t("Nouvelle version du launcher.") : ""}
          </p>
          <div className="lbar" id="updBarBox" hidden={bar === null} style={{ height: "6px", borderRadius: "999px", background: "rgba(255,255,255,.08)", overflow: "hidden" }}>
            <i id="updBar" style={{ display: "block", height: "100%", width: bar ? `${bar}%` : "0", background: "linear-gradient(90deg,var(--acc),var(--acc-2))" }}></i>
          </div>
          <small className="muted" id="updMsg" style={{ whiteSpace: "pre-line" }}>
            {msg}
          </small>
        </div>
        <div className="mfoot">
          <button className="btn" id="updLater" disabled={busy} onClick={close}>
            {t("Plus tard")}
          </button>
          <button className="btn pri" id="updGo" disabled={busy} onClick={go}>
            {check && !check.auto ? t("Voir la mise à jour") : t("Mettre à jour")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Notice({ lines, onClose }: { lines: string[]; onClose: () => void }) {
  return (
    <div className="wc-notice" id="wc-notice" role="alert" hidden={lines.length === 0}>
      <p id="wc-notice-text">
        {lines.map((l, i) => (
          <Fragment key={i}>
            {i > 0 ? <br /> : null}
            {l}
          </Fragment>
        ))}
      </p>
      <button className="btn sm" type="button" id="wc-notice-close" onClick={onClose}>
        {t("Compris")}
      </button>
    </div>
  );
}

/** Question du premier démarrage de chaque version (comme la version Python) ; « Non » est le choix par défaut. */
export function DiscordAsk({ open, onAnswer }: { open: boolean; onAnswer: (on: boolean) => void }) {
  const noRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) noRef.current?.focus();
  }, [open]);
  return (
    <div className="overlay" id="discordOv" hidden={!open} data-a="m-discord" data-name="Statut Discord">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dcTitle" style={{ width: "min(460px,100%)" }}>
        <header>
          <h3 id="dcTitle">{t("Statut Discord")}</h3>
        </header>
        <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <p style={{ fontSize: "13.5px" }}>{t("Afficher sur ton profil Discord ce que tu fais dans ReLaunch ?")}</p>
          <p className="muted" style={{ fontSize: "13px" }}>
            {t("Tes amis Discord verraient l'instance, sa version et ta durée de jeu. Modifiable dans Paramètres.")}
          </p>
        </div>
        <div className="mfoot">
          <button className="btn" ref={noRef} onClick={() => onAnswer(false)}>
            {t("Non")}
          </button>
          <button className="btn pri" onClick={() => onAnswer(true)}>
            {t("Oui, afficher")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Confirmation de suppression d'une instance, affichée quelle que soit la page (WeCraft, instance, accueil). */
export function DeleteConfirm() {
  const { ui, setUi, byId, confirmDelete } = useApp();
  const del = ui.delId ? byId(ui.delId) : undefined;
  const noRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (del) noRef.current?.focus();
  }, [del]);
  return (
    <div className="overlay" hidden={!del} data-a="m-delete" data-name="Supprimer l'instance">
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="delTitle" style={{ width: "min(480px,100%)" }}>
        <header>
          <h3 id="delTitle">{t("Supprimer « {n} » ?", { n: del?.n ?? "" })}</h3>
        </header>
        <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "10px", fontSize: "13.5px" }}>
          <p>{t("Tout le dossier part à la corbeille (récupérable).")}</p>
          {del && del.s !== "WeCraft" ? <p className="muted">{`${t("Cette instance vient de")} ${del.s}${colon()}${t("elle disparaîtra aussi de")} ${del.s}.`}</p> : null}
        </div>
        <div className="mfoot">
          <button className="btn" ref={noRef} onClick={() => setUi({ delId: null })}>
            {t("Annuler")}
          </button>
          <button className="btn danger" onClick={() => confirmDelete()}>
            {t("Supprimer")}
          </button>
        </div>
      </div>
    </div>
  );
}
