// Données du service ReLink (Worker, lecture seule) dans l'interface : actualités et encarts, serveurs,
// events, partenaires, notifications, maintenance et politique de version. Rien n'est inventé : sans
// réponse du service, la page le dit (et garde le dernier état connu, signalé comme ancien).
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { Friend, FriendsState, OfficialInstalled, RelinkEvent, RelinkModpack, RelinkNews, RelinkPartner, RelinkState, WeliveVideoView } from "../../shared/api";
import { JobView, useJob } from "./Import";
import { carouselOf, extraLabel, newsImages } from "./carousel";
import { useApp } from "./ctx";
import { Ic } from "./Ic";
import { t, lang, colon } from "./i18n";
import { landscapeUrl, type LandSize } from "./pixelArt";

type Css = CSSProperties & Record<`--${string}`, string>;
const fmtDate = (iso: string) => (iso ? new Date(iso).toLocaleString(lang() === "en" ? "en-GB" : "fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "");
const ago = (ms: number | null) => {
  if (!ms) return "";
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? t("à l'instant") : m < 60 ? t("il y a {n} min", { n: m }) : m < 1440 ? t("il y a {n} h", { n: Math.round(m / 60) }) : t("il y a {n} j", { n: Math.round(m / 1440) });
};
/** Couleur d'accent d'un élément sans image (déterministe d'après son identifiant). */
const hue = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const coverOf = (id: string, size: LandSize = "thumb"): Css => ({ "--c1": `hsl(${hue(id)} 70% 55%)`, "--c2": `hsl(${(hue(id) + 40) % 360} 30% 22%)`, "--px": `url("${landscapeUrl(id, size)}")` });

// Bannières du panel : jamais chargées directement par l'interface (CSP), le processus principal les télécharge et les
// renvoie en data: (RelinkClient.cardImage). Gardées pour toute la session : l'accueil, les actualités et les
// notifications montrent les mêmes. Un échec est retenté à la prochaine ouverture de la page.
const bannerCache = new Map<string, string>();
function useBanners(ids: (string | null | undefined)[]): (id: string | null | undefined) => string | null {
  const [, redraw] = useState(0);
  const key = [...new Set(ids.filter(Boolean))].join(",");
  useEffect(() => {
    let alive = true;
    for (const id of key.split(",")) {
      if (!id || bannerCache.has(id)) continue;
      void window.wecraft.relink.cardImage(id).then((data) => {
        if (!data) return;
        if (bannerCache.size > 40) bannerCache.clear();
        bannerCache.set(id, data);
        if (alive) redraw((x) => x + 1);
      }, () => undefined);
    }
    return () => {
      alive = false;
    };
  }, [key]);
  return (id) => (id ? bannerCache.get(id) ?? null : null);
}
/** Image d'un encart ou d'un article : entière, sans recadrage, sur la même image floutée ; à défaut, un dégradé. */
function Pic({ id, src }: { id: string; src: string | null }) {
  return (
    <span className="npic" style={coverOf(id)}>
      {src ? <img className="npic-bg" src={src} alt="" aria-hidden="true" /> : null}
      {src ? <img src={src} alt="" /> : null}
    </span>
  );
}

/** Compteur de lives, au singulier ou au pluriel. */
export const livesLabel = (n: number): string => (n === 0 ? t("Aucun live en cours") : n === 1 ? t("1 live en cours") : t("{n} lives en cours", { n }));

/** Bandeau d'état du service (hors ligne, données anciennes). */
export function RelinkStatus({ st, what }: { st: RelinkState | null; what: string }) {
  const { refreshRelink } = useApp();
  if (st && st.ok && !st.stale) return null;
  return (
    <div className="card rl-status">
      <span>
        <b>{!st ? t("Connexion au service ReLink…") : st.ok ? t("Données ReLink peut-être anciennes") : t("Service ReLink injoignable")}</b>
        <small className="muted">
          {st?.error ? `${st.error} ` : ""}
          {st?.ok && st.fetchedAt ? `${t("Dernière mise à jour")} ${ago(st.fetchedAt)}. ` : ""}
          {!st?.ok ? `${what} ${t("s'afficheront dès que le service répondra.")}` : ""}
        </small>
      </span>
      <button className="btn sm" onClick={() => refreshRelink(true)}>
        <Ic n="refresh" className="ico" />
        {t("Réessayer")}
      </button>
    </div>
  );
}

/** Maintenance annoncée par l'administration (et lancement bloqué si demandé). */
export function MaintenanceBanner() {
  const { relink } = useApp();
  const m = relink?.data?.maintenance;
  if (!m?.enabled) return null;
  return (
    <div className={`rl-maint lv-${m.level}`} role="status">
      <b>{m.blockLaunch ? t("Maintenance : lancements suspendus") : t("Maintenance en cours")}</b>
      {m.text ? <span>{m.text}</span> : null}
    </div>
  );
}

const cmpVer = (a: string, b: string) => {
  const p = (v: string) => v.replace(/^v/i, "").split(/[.+-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : 0));
  const x = p(a);
  const y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
/** Version minimale imposée depuis le panneau (politique « blockOld »). */
export function VersionBanner() {
  const { relink, appVer } = useApp();
  const u = relink?.data?.updates;
  if (!u?.minVersion || !appVer || cmpVer(appVer, u.minVersion) >= 0) return null;
  return (
    <div className="rl-maint lv-warn" role="status">
      <b>{u.blockOld ? t("Version de ReLaunch plus prise en charge") : t("Mise à jour recommandée")}</b>
      <span>{`${t("Version minimale")}${colon()}${u.minVersion} (${t("installée")}${colon()}${appVer}).`}</span>
      <button className="btn sm" data-go="settings" data-set="maj">
        {t("Rechercher une mise à jour")}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- Info & News
export function NewsPage() {
  const { relink, seen, markSeen, show, ui, setUi } = useApp();
  const news = relink?.data?.news ?? [];
  // Renvoi depuis un encart de l'accueil lié à un article précis (HomeCarousel) : ouvert une fois, puis oublié
  // (sinon il resterait collé indéfiniment sur cet article à chaque retour sur Info & News).
  const [sel, setSel] = useState<string | null>(ui.newsSel);
  useEffect(() => {
    if (ui.newsSel) setUi({ newsSel: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [cat, setCat] = useState("Tout");
  const cats = ["Tout", ...[...new Set(news.flatMap((n) => n.tags.map((x) => x.label)))].slice(0, 8)];
  const list = news.filter((n) => cat === "Tout" || n.tags.some((x) => x.label === cat));
  const cur = list.find((n) => n.id === sel) ?? list[0];
  const imgOf = newsImages(relink?.data?.cards ?? []);
  const banner = useBanners(news.map((n) => imgOf[n.id]));
  const hero = cur ? banner(imgOf[cur.id]) : null;
  useEffect(() => {
    if (cur) markSeen([cur.id]);
  }, [cur, markSeen]);
  return (
    <>
      <div className="vhead">
        <div>
          <h2>{t("Actus")}</h2>
          <div className="sub">{t("Annonces de l'équipe")}</div>
        </div>
        {news.length ? (
          <button className="btn sm" onClick={() => markSeen(news.map((n) => n.id))}>
            {t("Tout marquer comme lu")}
          </button>
        ) : null}
      </div>
      <RelinkStatus st={relink} what={t("Les actualités")} />
      {cur ? (
        <>
          <article className={`nhero${hero ? " has-img" : ""}`} data-a="news-hero">
            <span className="sc" style={coverOf(cur.id, "wide")}></span>
            {hero ? <Pic id={cur.id} src={hero} /> : null}
            <div className="nhbody">
              <NTags n={cur} />
              <h3>{cur.title}</h3>
              {cur.date ? <small className="faint">{cur.date}</small> : null}
              <p className="nbody">{cur.body}</p>
              {cur.cta && cur.open ? (
                <button className="btn pri" onClick={() => show(cur.open)}>
                  {cur.cta}
                </button>
              ) : null}
            </div>
          </article>
          <div className="tabs">
            {cats.map((c) => (
              <button key={c} className="chip" aria-pressed={cat === c ? "true" : "false"} onClick={() => setCat(c)}>
                {t(c)}
              </button>
            ))}
          </div>
          <div className="ngrid">
            {list.map((n) => (
              <button key={n.id} className="ncard pic" aria-current={n.id === cur.id ? "true" : "false"} onClick={() => setSel(n.id)}>
                <Pic id={n.id} src={banner(imgOf[n.id])} />
                {!seen.has(n.id) ? <span className="unread" aria-label={t("Non lu")}></span> : null}
                <span className="ntxt">
                  <NTags n={n} />
                  <b>{n.title}</b>
                  {n.date ? <small>{n.date}</small> : null}
                </span>
              </button>
            ))}
          </div>
        </>
      ) : relink?.ok ? (
        <div className="empty">{t("Aucune actualité publiée pour l'instant.")}</div>
      ) : null}
    </>
  );
}
const CARD_TYPES = ["Event", "Shop", "Video", "Contenu", "Maj", "à découvrir", "réseaux"] as const;
const CARD_TYPE_COLORS: Record<string, string> = {
  event: "#ea580c",
  shop: "#ca8a04",
  video: "#dc2626",
  contenu: "#7c3aed",
  maj: "#16a34a",
  "a decouvrir": "#0284c7",
  reseaux: "#db2777",
};
const normalizeCardType = (value: string) => value.trim().toLocaleLowerCase("fr-FR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
// Le panneau peut envoyer le type en anglais (« social », « discover »…) : il est ramené au type français.
const CARD_TYPE_ALIASES: Record<string, string> = {
  social: "réseaux", socials: "réseaux", "social media": "réseaux", reseau: "réseaux", "reseaux sociaux": "réseaux",
  discover: "à découvrir", discovery: "à découvrir", decouverte: "à découvrir", decouvrir: "à découvrir",
  update: "Maj", updates: "Maj", "mise a jour": "Maj",
  content: "Contenu", store: "Shop", videos: "Video", events: "Event",
};
const canonicalType = (v: string): string => {
  const n = normalizeCardType(v);
  return CARD_TYPES.find((item) => normalizeCardType(item) === n) ?? CARD_TYPE_ALIASES[n] ?? v;
};
function CardTypeTag({ type, label = "" }: { type: string; label?: string }) {
  const knownType = canonicalType(type);
  const normalized = normalizeCardType(knownType);
  const color = CARD_TYPE_COLORS[normalized] ?? CARD_TYPE_COLORS.contenu;
  const extra = extraLabel(knownType, label);
  return (
    <span className="ntags card-labels" style={{ "--card-type-color": color } as Css}>
      <span className="ntag card-type">
        {t(knownType)}
        {extra ? <><span className="card-label-separator" aria-hidden="true">:</span><span className="card-extra-label">{extra}</span></> : null}
      </span>
    </span>
  );
}
function NTags({ n }: { n: RelinkNews }) {
  return n.tags.length ? (
    <span className="ntags">
      {n.tags.map((x) => (
        <span key={x.label} className="ntag" style={{ "--tc": x.color || "var(--acc-deep)" } as Css}>
          {x.label}
        </span>
      ))}
    </span>
  ) : null;
}

// ---------------------------------------------------------------- encarts de l'accueil (carrousel)
export function HomeCarousel() {
  const { relink, car, show } = useApp();
  const cards = relink?.data?.cards ?? [];
  const news = relink?.data?.news ?? [];
  const imgOf = newsImages(cards);
  // encarts du panneau d'abord ; à défaut, les actualités (chacune ouvre alors directement SON article, pas juste la page)
  const items = cards.length
    ? cards.map((c) => {
        const legacyType = CARD_TYPES.find((item) => normalizeCardType(item) === normalizeCardType(c.tag));
        return { id: c.id, title: c.title, sub: c.text, type: c.type || legacyType || "Contenu", tags: legacyType && !c.type ? "" : c.tag, open: c.open, img: c.img, newsId: c.newsId, url: c.url ?? "" };
      })
    : news.map((n) => {
        const firstTag = n.tags[0]?.label ?? "";
        const legacyType = CARD_TYPES.find((item) => normalizeCardType(item) === normalizeCardType(firstTag));
        return { id: n.id, title: n.title, sub: n.date, type: legacyType || "Contenu", tags: legacyType ? n.tags.slice(1).map((x) => x.label).join(", ") : firstTag, open: "news", img: imgOf[n.id] ?? null, newsId: n.id as string | null, url: "" };
      });
  const banner = useBanners(items.map((i) => i.img));
  // nombre d'encarts visibles, défilement et vitesse : réglés dans le panel admin (Accueil > Carrousel)
  const { n, auto, seconds } = carouselOf(relink?.data?.carousel, car.auto);
  const max = Math.max(0, items.length - n);
  const [pos, setPos] = useState(0);
  const paused = useRef(false);
  useEffect(() => {
    if (!auto || max < 1) return;
    const id = window.setInterval(() => !paused.current && setPos((p) => (p >= max ? 0 : p + 1)), seconds * 1000);
    return () => window.clearInterval(id);
  }, [auto, seconds, max]);
  if (!items.length) return null;
  const p = Math.min(pos, max);
  return (
    <div className="carousel rl-car" style={{ "--n": String(n) } as Css} aria-roledescription="carrousel" aria-label={t("Actualités")} onMouseEnter={() => (paused.current = true)} onMouseLeave={() => (paused.current = false)}>
      <div className="ctrack">
        <div className="cinner" style={{ transform: `translateX(calc(-${p} * (100% + 12px) / ${n}))` }}>
          {items.map((x) => (
            <button key={x.id} className="ncard pic" title={x.title} onClick={() => (x.newsId ? show("news", { newsSel: x.newsId }) : x.url ? void window.wecraft.relink.cardLink(x.id) : show(x.open || "news"))}>
              <Pic id={x.id} src={banner(x.img)} />
              <span className="ntxt">
                <CardTypeTag type={x.type} label={x.tags} />
                <b>{x.title}</b>
                {x.sub ? <small>{x.sub}</small> : null}
              </span>
            </button>
          ))}
        </div>
        {max ? (
          <>
            <button className="carr prev" onClick={() => setPos(p <= 0 ? max : p - 1)} aria-label={t("Précédent")}>
              ‹
            </button>
            <button className="carr next" onClick={() => setPos(p >= max ? 0 : p + 1)} aria-label={t("Suivant")}>
              ›
            </button>
          </>
        ) : null}
      </div>
      {max ? <div className="cfoot">
        <div className="cdots">
          {max
            ? Array.from({ length: max + 1 }, (_, i) => (
                <button key={i} aria-current={i === p ? "true" : "false"} aria-label={`${t("Position")} ${i + 1}`} onClick={() => setPos(i)}></button>
              ))
            : null}
        </div>
        <span className="ccount">{`${p + 1}${n > 1 ? `–${Math.min(items.length, p + n)}` : ""} ${t("sur")} ${items.length}`}</span>
      </div> : null}
    </div>
  );
}

// ---------------------------------------------------------------- ReLaunch : serveurs et events
export function RelinkServersEvents() {
  const { relink } = useApp();
  const d = relink?.data;
  const servers = d?.servers ?? [];
  const events = d?.events ?? [];
  const packs = d?.modpacks ?? [];
  const online = servers.reduce((a, s) => a + (s.state === "online" ? s.players : 0), 0);
  const next = events.filter((e) => e.start && Date.parse(e.start) > Date.now()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0] ?? events[0];
  return (
    <>
      <RelinkStatus st={relink} what={t("Les serveurs et les events")} />
      {servers.length ? <p className="faint" style={{ margin: "0 0 10px", fontSize: "13px" }}>{`${online} ${t(online > 1 ? "joueurs en ligne sur les serveurs ReLaunch" : "joueur en ligne sur les serveurs ReLaunch")}`}</p> : null}
      {next ? <EventHero ev={next} /> : null}
      <div className="two">
        <div className="sect">
          <h3>{t("Serveurs")}</h3>
          {servers.length ? (
            servers.map((s) => (
              <div key={s.id} className="srv" data-a={`srv-${s.id}`}>
                <div className="cover" style={coverOf(s.id)}></div>
                <div style={{ minWidth: 0 }}>
                  <b>{s.name}</b>
                  <small>
                    {[s.desc, s.version].filter(Boolean).join(", ")}
                    {s.desc || s.version ? ", " : ""}
                    {s.state === "online" ? <span className="ok">{`${s.players} / ${s.max} ${t("joueurs")}`}</span> : s.state === "maintenance" ? t("En maintenance") : s.state === "offline" ? t("Hors ligne") : t("État inconnu")}
                  </small>
                  {s.host ? <small className="faint">{s.host}</small> : null}
                </div>
                <span className="row">
                  <PlayButton kind="server" id={s.id} label={t("Rejoindre")} off={s.state === "offline" || s.state === "maintenance"} />
                </span>
              </div>
            ))
          ) : relink?.ok ? (
            <div className="empty">{t("Aucun serveur publié.")}</div>
          ) : null}
        </div>
        <div className="sect">
          <h3>{t("Prochains events")}</h3>
          {events.length ? (
            events.map((e) => {
              const dt = e.start ? new Date(e.start) : null;
              return (
                <div key={e.id} className="cal" data-a={`cal-${e.id}`}>
                  <div className="d">
                    <b>{dt ? String(dt.getDate()).padStart(2, "0") : "?"}</b>
                    <span>{dt ? dt.toLocaleString(lang() === "en" ? "en-GB" : "fr-FR", { month: "short" }) : ""}</span>
                  </div>
                  <div>
                    <b>{e.name}</b>
                    <small>{[dt ? fmtDate(e.start) : "", e.status, e.requireMicrosoft ? t("Compte Microsoft requis") : "", e.allowOffline ? t("Comptes hors-ligne acceptés") : ""].filter(Boolean).join(", ")}</small>
                  </div>
                  <span className="row cal-acts">
                    <button className="btn sm" data-go="quests" data-qev={e.id} aria-label={`${t("Quêtes de l'event")} : ${e.name}`}>
                      <Ic n="quests" />
                      {t("Quêtes")}
                    </button>
                    <EventPlay ev={e} />
                  </span>
                </div>
              );
            })
          ) : relink?.ok ? (
            <div className="empty">{t("Aucun event annoncé.")}</div>
          ) : null}
        </div>
      </div>
      {packs.length ? <OfficialPacks packs={packs} /> : null}
    </>
  );
}
/** Modpacks officiels : installation et mise à jour (fichiers signés, vérifiés dans le processus principal). */
function OfficialPacks({ packs }: { packs: RelinkModpack[] }) {
  const { refreshInstances, toast } = useApp();
  const [installed, setInstalled] = useState<OfficialInstalled[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const load = () => void window.wecraft.modpacks.officialInstalled().then(setInstalled, () => undefined);
  useEffect(load, []);
  const job = useJob((s) => {
    setRunning(null);
    load();
    if (s.phase === "termine") refreshInstances();
  });
  const start = (m: RelinkModpack) => {
    setRunning(m.id);
    void window.wecraft.modpacks.installOfficial(m.id).then(
      (r) => {
        if (r.ok) job.follow(r.job);
        else {
          setRunning(null);
          toast(r.reason === "busy" ? t("Une installation ou un lancement est déjà en cours.") : t("Installation impossible."));
        }
      },
      () => setRunning(null),
    );
  };
  const busy = job.job?.phase === "en-cours";
  return (
    <div className="sect">
      <h3>{t("Modpacks ReLaunch")}</h3>
      <div className="mp-results">
        {packs.map((m) => {
          const inst = installed.find((x) => x.packId === m.id);
          const v = m.latest;
          const upToDate = !!inst && !!v && inst.version === v.version;
          return (
            <div key={m.id} className="card imp-row">
              <span className="imp-txt">
                <b>
                  {m.name}
                  {v?.locked ? <span className="tag" style={{ marginLeft: "8px" }}>{t("Event : shaders seulement")}</span> : null}
                </b>
                <small className="muted">{[[m.loader, m.mc].filter(Boolean).join(" "), v ? `v${v.version}` : m.version].filter(Boolean).join(", ") || m.desc}</small>
                {inst ? <small className="faint">{upToDate ? `${t("Installé")} (${inst.folderName})` : `${t("Installé en")} v${inst.version}, ${t("mise à jour disponible")}`}</small> : null}
              </span>
              <button className={`btn sm${inst && !upToDate ? " pri" : ""}`} disabled={!v || upToDate || busy || running === m.id} onClick={() => start(m)} title={!v ? t("Pas encore de version publiée.") : ""}>
                {running === m.id ? t("Installation…") : !v ? t("Bientôt") : upToDate ? t("À jour") : inst ? t("Mettre à jour") : t("Installer")}
              </button>
            </div>
          );
        })}
      </div>
      <JobView job={job.job} />
    </div>
  );
}

/** Bouton à un clic : téléchargement affiché dans le bouton, puis lancement. */
function PlayButton({ kind, id, label, off, big, why }: { kind: "event" | "server"; id: string; label: string; off?: boolean; big?: boolean; why?: string }) {
  const { playRelaunch, prep } = useApp();
  const mine = prep?.key === `${kind}:${id}`;
  const pct = mine && prep.part !== null ? ` ${Math.round(prep.part * 100)} %` : "";
  return (
    <button className={`btn pri${big ? "" : " sm"}`} disabled={off || !!prep} title={why ?? t("Télécharge ce qu'il faut, lance le jeu et rejoint le serveur.")} onClick={() => playRelaunch(kind, id)} data-a={`play-${kind}-${id}`}>
      {mine ? `${t("Préparation…")}${pct}` : label}
    </button>
  );
}
/** « Jouer » d'un event ; « Bientôt » tant que son modpack n'est pas publié ; rien une fois l'event passé. */
function EventPlay({ ev, big }: { ev: RelinkEvent; big?: boolean }) {
  const d = useApp().relink?.data;
  if (ev.end && Date.parse(ev.end) < Date.now()) return null;
  const srv = d?.servers.find((s) => s.id === ev.server) ?? d?.servers.find((s) => s.event === ev.id);
  const ready = !!d?.modpacks.some((m) => m.latest && (m.id === ev.pack || m.event === ev.id || m.id === srv?.pack));
  return <PlayButton kind="event" id={ev.id} label={ready ? t("Jouer") : t("Bientôt")} off={!ready} big={!!big} {...(ready ? {} : { why: t("Le modpack de cet event n'est pas encore publié.") })} />;
}

function EventHero({ ev }: { ev: RelinkEvent }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);
  const d = ev.start ? Math.max(0, Date.parse(ev.start) - now) : 0;
  return (
    <div className="evhero" data-a="rl-hero" style={coverOf(ev.id, "wide")}>
      <div>
        <span className="eyebrow">{ev.status || t("Event ReLaunch")}</span>
        <h3>{ev.name}</h3>
        {ev.desc ? <p className="muted" style={{ maxWidth: "52ch", fontSize: "14px" }}>{ev.desc}</p> : null}
        <div className="row" style={{ marginTop: "12px", justifyContent: "flex-start", gap: "8px" }}>
          <EventPlay ev={ev} big />
          <button className="btn" data-go="quests" data-qev={ev.id}>
            <Ic n="quests" />
            {t("Quêtes de l'event")}
          </button>
        </div>
      </div>
      {d ? (
        <div className="count" aria-label={t("Compte à rebours")}>
          <div>
            <b>{Math.floor(d / 864e5)}</b>
            <span>{t("jours")}</span>
          </div>
          <div>
            <b>{Math.floor(d / 36e5) % 24}</b>
            <span>{t("heures")}</span>
          </div>
          <div>
            <b>{Math.floor(d / 6e4) % 60}</b>
            <span>{t("min")}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Diffusion Partenaires
// Disposition du prototype (lecteur + « autres lives » + grille), avec trois filtres : Tous, Partenaires, Mes amis.
// Le lecteur Twitch intégré ne se charge QU'APRÈS un clic (rien n'est contacté à l'ouverture de la page).
type StreamKind = "partner" | "friend";
interface Stream {
  key: string;
  kind: StreamKind;
  name: string;
  /** Catégorie du partenaire, ou partie en cours de l'ami. */
  sub: string;
  channel: string;
  live: boolean;
  viewers: number;
  featured: boolean;
  /** Une miniature peut être relevée (direct confirmé). */
  hasThumb: boolean;
  partnerId: string;
}
type LiveFilter = "all" | StreamKind;
const LOGIN_RE = /^[A-Za-z0-9_]{1,40}$/;
/**
 * Lecteur Twitch : une vue native (processus principal, session isolée) est posée par-dessus l'emplacement `slot`.
 * Elle suit l'emplacement (défilement, redimensionnement), est rognée aux limites de la zone principale, et se masque
 * quand un panneau, un menu ou une fenêtre s'ouvre par-dessus (une vue native passerait sinon devant).
 */
function useNativePlayer(channel: string | null, slot: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    if (!channel) return;
    const main = document.getElementById("main");
    let raf = 0;
    const send = () => {
      const el = slot.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const m = main?.getBoundingClientRect();
      let x1 = r.left;
      let y1 = r.top;
      let x2 = r.right;
      let y2 = r.bottom;
      if (m) {
        x1 = Math.max(x1, m.left);
        y1 = Math.max(y1, m.top);
        x2 = Math.min(x2, m.right);
        y2 = Math.min(y2, m.bottom);
      }
      const covered = !!document.querySelector(".overlay:not([hidden]), .drawer:not([hidden]), .menu");
      const visible = !covered && x2 - x1 > 8 && y2 - y1 > 8;
      void window.wecraft.relink.setPlayer({ channel, rect: visible ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null }).catch(() => undefined);
    };
    const tick = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(send);
    };
    tick();
    const ro = new ResizeObserver(tick);
    if (slot.current) ro.observe(slot.current);
    main?.addEventListener("scroll", tick, { passive: true });
    window.addEventListener("resize", tick);
    const poll = window.setInterval(tick, 400); // filet : animations, panneaux ouverts ou fermés
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearInterval(poll);
      ro.disconnect();
      main?.removeEventListener("scroll", tick);
      window.removeEventListener("resize", tick);
      void window.wecraft.relink.setPlayer({ channel: null, rect: null }).catch(() => undefined); // quitter la page ou arrêter = la lecture s'arrête
    };
  }, [channel, slot]);
}

function partnerStream(p: RelinkPartner): Stream {
  return { key: `p:${p.id}`, kind: "partner", name: p.name, sub: p.category, channel: p.channel, live: p.live, viewers: p.viewers, featured: p.featured, hasThumb: !!p.thumb, partnerId: p.id };
}
function friendStream(f: Friend): Stream | null {
  if (!f.channel) return null; // un ami sans chaîne renseignée ne diffuse rien de visible ici
  return { key: `f:${f.id}`, kind: "friend", name: f.pseudo, sub: f.game?.name ?? "", channel: f.channel, live: f.live === true, viewers: 0, featured: false, hasThumb: f.live === true, partnerId: "" };
}
const streamInfo = (s: Stream): string => (s.live ? (s.viewers > 0 ? `${s.viewers.toLocaleString(lang() === "en" ? "en-GB" : "fr-FR")} ${t("spectateurs")}` : t("En direct")) : t("Hors ligne"));
const kindLabel = (s: Stream): string => (s.kind === "friend" ? t("Ami") : t("Partenaire"));

/** Aperçu du direct (miniature relayée par le Worker ou relevée sur Twitch, rafraîchie toutes les 2 minutes), sinon dégradé. */
function useThumb(s: Stream): string | null {
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => {
    if (!s.live || !s.hasThumb) {
      setImg(null);
      return;
    }
    let alive = true;
    const load = () =>
      void (s.partnerId ? window.wecraft.relink.partnerImage(s.partnerId) : window.wecraft.relink.channelImage(s.channel)).then(
        (d) => {
          if (alive && d) setImg(d);
        },
        () => undefined,
      );
    load();
    const timer = window.setInterval(load, 120_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [s.key, s.live, s.hasThumb, s.partnerId, s.channel]);
  return img;
}
/** Logo (avatar Twitch) de la chaîne, quand il n'y a pas d'aperçu de direct. */
function useAvatar(s: Stream, want: boolean): string | null {
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => {
    if (!want || !LOGIN_RE.test(s.channel)) return setImg(null);
    let alive = true;
    void window.wecraft.relink.channelAvatar(s.channel).then(
      (d) => alive && setImg(d),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [s.channel, want]);
  return img;
}
/** Clic sur une carte « Hors ligne » : page du partenaire (lien renseigné, sinon Twitch), chaîne Twitch d'un ami. */
function openOffline(s: Stream): void {
  if (s.kind === "partner" && s.partnerId) void window.wecraft.relink.openPartner(s.partnerId);
  else if (LOGIN_RE.test(s.channel)) void window.wecraft.relink.openChannel(s.channel);
}

/** Image d'une carte « Hors ligne » : logo (avatar Twitch) de la chaîne sur un fond flouté, sinon dégradé. */
function OfflineCover({ s }: { s: Stream }) {
  const logo = useAvatar(s, true);
  return (
    <div className={`cover live-cover${logo ? " has-logo" : ""}`} style={logo ? ({ ...coverOf(s.key), "--logo": `url("${logo}")` } as CSSProperties) : coverOf(s.key)}>
      {logo ? <img className="sc-logo" src={logo} alt="" /> : null}
    </div>
  );
}
function Sc({ s }: { s: Stream }) {
  const img = useThumb(s);
  const logo = useAvatar(s, !img);
  if (img) return <span className="sc live-sc" style={{ ...coverOf(s.key), backgroundImage: `url("${img}")` }}></span>;
  return (
    <span className={`sc live-sc${logo ? " has-logo" : ""}`} style={logo ? { ...coverOf(s.key), "--logo": `url("${logo}")` } as CSSProperties : coverOf(s.key)}>
      {logo ? <img className="sc-logo" src={logo} alt="" /> : null}
    </span>
  );
}

function LivePlayer({ s, playing, onPlay, onStop }: { s: Stream; playing: boolean; onPlay: () => void; onStop: () => void }) {
  const canEmbed = LOGIN_RE.test(s.channel);
  const slot = useRef<HTMLDivElement | null>(null);
  useNativePlayer(playing && canEmbed ? s.channel : null, slot);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: 0 }}>
      <div className="screen" data-a="live-player">
        {playing && canEmbed ? (
          <div className="live-slot" ref={slot} aria-label={`${t("Direct de")} ${s.name}`} />
        ) : (
          <>
            <Sc s={s} />
            <div className="ov">
              <span className="row" style={{ justifyContent: "flex-start" }}>
                {s.live ? <span className="livebadge">LIVE</span> : null}
                <span className="viewers">{streamInfo(s)}</span>
                <span className="viewers">Twitch</span>
              </span>
              <span className="streamer">
                <span className="fa">{s.name.slice(0, 1).toUpperCase()}</span>
                <span>
                  <b>{s.name}</b>
                  {s.sub ? <small>{s.sub}</small> : null}
                </span>
              </span>
            </div>
            {canEmbed && s.live ? (
              <button className="bigplay" onClick={onPlay} aria-label={t("Lancer le direct")}>
                <Ic n="play" />
              </button>
            ) : null}
          </>
        )}
      </div>
      <span className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
        {playing && canEmbed ? (
          <button className="btn pri" onClick={onStop}>
            {t("Arrêter le lecteur")}
          </button>
        ) : canEmbed && s.live ? (
          <button className="btn pri" onClick={onPlay}>
            <Ic n="play" />
            {t("Regarder dans l'application")}
          </button>
        ) : null}
        {canEmbed ? (
          <button className="btn" onClick={() => void window.wecraft.relink.openChannel(s.channel)}>
            <Ic n="ext" />
            {t("Ouvrir sur Twitch")}
          </button>
        ) : null}
        <span className="tag">{kindLabel(s)}</span>
        {!canEmbed ? <small className="faint">{t("Pas de chaîne Twitch")}</small> : null}
      </span>
    </div>
  );
}

/** Vidéos WeLive publiées depuis le site (titre, créateur, catégorie, durée), filtrables par catégorie. */
function WeliveVideos() {
  const [v, setV] = useState<{ items: WeliveVideoView[]; error: string | null } | null>(null);
  const [cat, setCat] = useState("");
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  useEffect(() => {
    let alive = true;
    void window.wecraft.relink.videos().then(
      (r) => {
        if (!alive) return;
        setV(r);
        for (const x of r.items)
          if (x.thumb)
            void window.wecraft.relink.videoImage(x.i).then((img) => {
              if (alive && img) setThumbs((m) => ({ ...m, [x.i]: img }));
            });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  if (!v || (!v.items.length && !v.error)) return null;
  const cats = [...new Set(v.items.map((x) => x.cat).filter(Boolean))];
  const shown = v.items.filter((x) => !cat || x.cat === cat);
  return (
    <div className="sect welive">
      <h3>{t("WeLive : vidéos recommandées")}</h3>
      {cats.length > 1 ? (
        <div className="tabs">
          {["", ...cats].map((c) => (
            <button key={c || "all"} className="chip" aria-pressed={cat === c ? "true" : "false"} onClick={() => setCat(c)}>
              {c || t("Tout")}
            </button>
          ))}
        </div>
      ) : null}
      {v.items.length ? (
        <div className="lgrid">
          {shown.map((x) => (
            <button key={x.i} className="lcard wl-card" onClick={() => void window.wecraft.relink.openVideo(x.i)} title={`${t("Ouvrir sur")} ${x.site}`} data-a={`welive-${x.i}`}>
              <span className="th" style={thumbs[x.i] ? { backgroundImage: `url("${thumbs[x.i]}")` } : coverOf(`wl-${x.title}`)}>
                {x.dur ? <span className="viewers">{x.dur}</span> : null}
                <span className="tag">{x.site}</span>
              </span>
              <b>{x.title}</b>
              <small>{[x.by, x.cat].filter(Boolean).join(", ")}</small>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty">{v.error ?? ""}</div>
      )}
    </div>
  );
}

export function LivePage() {
  const { relink } = useApp();
  const [filter, setFilter] = useState<LiveFilter>("all");
  const [sel, setSel] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [friends, setFriends] = useState<FriendsState | null>(null);

  // Amis : état relevé à l'ouverture puis toutes les 2 minutes (même rythme que les partenaires).
  useEffect(() => {
    let alive = true;
    const load = () =>
      void window.wecraft.friends.state().then(
        (st) => {
          if (alive) setFriends(st);
        },
        () => undefined,
      );
    load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && load(), 120_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const order = (a: Stream, b: Stream) => Number(b.live) - Number(a.live) || Number(b.featured) - Number(a.featured) || b.viewers - a.viewers;
  const partners = (relink?.data?.partners ?? []).map(partnerStream);
  const friendList = (friends?.friends ?? []).map(friendStream).filter((x): x is Stream => !!x);
  const all = [...(filter === "friend" ? [] : partners), ...(filter === "partner" ? [] : friendList)].sort(order);
  const lives = all.filter((x) => x.live);
  const offline = all.filter((x) => !x.live);
  const liveCount = [...partners, ...friendList].filter((x) => x.live).length;
  const cur = lives.find((x) => x.key === sel) ?? lives[0] ?? null;
  const choose = (x: Stream) => {
    setSel(x.key);
    setPlaying(LOGIN_RE.test(x.channel) ? x.key : null); // un clic sur un live le lance directement
  };

  const emptyText =
    filter === "friend"
      ? !friends?.loggedIn
        ? t("Connecte-toi à ReLink pour voir tes amis qui diffusent.")
        : friendList.length
          ? t("Aucun ami en direct pour l'instant.")
          : t("Aucun de tes amis n'a renseigné sa chaîne Twitch.")
      : relink?.ok
        ? t("Aucun live pour l'instant.")
        : "";
  const tabs: [LiveFilter, string][] = [
    ["all", t("Tous")],
    ["partner", t("Partenaires")],
    ["friend", t("Mes amis")],
  ];

  return (
    <>
      <div className="vhead">
        <div>
          <div className="vtitle-row">
            <h2>WeLive</h2>
            <span className={`online${liveCount ? "" : " none"}`}>{livesLabel(liveCount)}</span>
          </div>
        </div>
      </div>
      <RelinkStatus st={relink} what={t("Les partenaires")} />
      <div className="tabs" id="liveTabs">
        {tabs.map(([k, label]) => (
          <button key={k} className="chip" aria-pressed={filter === k ? "true" : "false"} onClick={() => setFilter(k)}>
            {label}
          </button>
        ))}
      </div>
      {cur ? (
        <div className="player">
          <LivePlayer s={cur} playing={playing === cur.key} onPlay={() => setPlaying(cur.key)} onStop={() => setPlaying(null)} />
          <div className="side3">
            <h3 className="live-h3">{t("Autres lives")}</h3>
            {lives
              .filter((x) => x.key !== cur.key)
              .map((x) => (
                <button key={x.key} className="mini3" onClick={() => choose(x)} data-a={`mini-${x.key}`}>
                  <span className="th">
                    <Sc s={x} />
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <b>{x.name}</b>
                    <small>{[streamInfo(x), kindLabel(x)].join(", ")}</small>
                  </span>
                </button>
              ))}
          </div>
        </div>
      ) : emptyText ? (
        <div className="empty">{emptyText}</div>
      ) : null}
      {lives.length ? (
        <div className="sect">
          <h3>{t("En direct maintenant")}</h3>
          <div className="lgrid">
            {lives.map((x) => (
              <button key={x.key} className="lcard" onClick={() => choose(x)} data-a={`live-${x.key}`}>
                <span className="th">
                  <Sc s={x} />
                  <span className="livebadge">LIVE</span>
                  <span className="tag">{kindLabel(x)}</span>
                  <span className="viewers">{streamInfo(x)}</span>
                </span>
                <b>{x.sub || x.name}</b>
                <small>{x.channel ? `${x.name} (@${x.channel})` : x.name}</small>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <WeliveVideos />
      {offline.length ? (
        <div className="sect">
          <h3>{t("Hors ligne")}</h3>
          <div className="favgrid">
            {offline.map((x) => (
              <div
                key={x.key}
                className="favc off-open"
                data-a={`offline-${x.key}`}
                role="button"
                tabIndex={0}
                title={t("Ouvrir sa page")}
                onClick={() => openOffline(x)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), openOffline(x))}
              >
                <OfflineCover s={x} />
                <span className="row">
                  <b>{x.name}</b>
                  {x.featured ? <span className="tag">{t("À la une")}</span> : null}
                </span>
                <small>{[kindLabel(x), x.sub, x.channel ? `@${x.channel}` : "", t("Hors ligne")].filter(Boolean).join(", ")}</small>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {filter !== "friend" && !partners.length && relink?.ok ? <div className="empty">{t("Aucun partenaire publié.")}</div> : null}
      <p className="faint" style={{ fontSize: "12.5px" }}>
        {t("Twitch est détecté automatiquement. Pas de lecteur pour YouTube.")}
      </p>
    </>
  );
}

// ---------------------------------------------------------------- notifications (cloche)
export function NotifList() {
  const { notifs, dismissNotif, seen, markSeen, show, relink } = useApp();
  const news = relink?.data?.news ?? []; // pas de croix : une actualité ne se supprime pas
  const imgOf = newsImages(relink?.data?.cards ?? []);
  const banner = useBanners(news.slice(0, 6).map((n) => imgOf[n.id]));
  useEffect(() => {
    if (notifs.length) markSeen(notifs.map((n) => n.id)); // vues à l'ouverture du panneau
  }, [notifs, markSeen]);
  return (
    <div className="rl-notifs">
      {notifs.length ? (
        notifs.map((n) => (
          // deux boutons côte à côte (pas un bouton imbriqué dans un autre) : le contenu ouvre l'article/page visé,
          // la croix supprime la notification pour de bon.
          <div key={n.id} className="nitem rl-nitem" data-a={`notif-${n.id}`}>
            <button className="rl-nitem-open" onClick={() => n.open && show(n.open)} disabled={!n.open}>
              <span className="rl-nic">
                <Ic n="bell" />
              </span>
              <span style={{ minWidth: 0 }}>
                <b>{n.title}</b>
                {n.body ? <small>{n.body}</small> : null}
                <small className="faint">{n.at ? fmtDate(n.at) : ""}</small>
              </span>
              {!seen.has(n.id) ? <span className="unread"></span> : null}
            </button>
            <button className="ib" aria-label={t("Supprimer la notification")} title={t("Supprimer")} onClick={() => dismissNotif(n.id)}>
              <Ic n="close" className="ico" />
            </button>
          </div>
        ))
      ) : (
        <div className="empty">{t("Aucune notification pour l'instant.")}</div>
      )}
      {news.length ? (
        <>
          <div className="row" style={{ justifyContent: "space-between", marginTop: "10px" }}>
            <h4 className="rl-h4">{t("Actualités")}</h4>
            <button className="btn sm" data-go="news" data-act="closeDrawer">
              {t("Toutes les actus")}
            </button>
          </div>
          {news.slice(0, 6).map((n) => (
            <button key={n.id} className="nitem" onClick={() => show("news")}>
              <span className="th">
                {banner(imgOf[n.id]) ? <img src={banner(imgOf[n.id])!} alt="" /> : <span className="sc" style={coverOf(n.id)}></span>}
              </span>
              <span style={{ minWidth: 0 }}>
                <b>{n.title}</b>
                <small>{[...n.tags.map((x) => x.label), n.date].filter(Boolean).join(", ")}</small>
              </span>
              {!seen.has(n.id) ? <span className="unread"></span> : null}
            </button>
          ))}
        </>
      ) : null}
    </div>
  );
}

/** Nombre d'éléments non vus (pastille de la cloche). */
export function useUnread(): number {
  const { notifs, relink, seen } = useApp();
  return notifs.filter((n) => !seen.has(n.id)).length + (relink?.data?.news ?? []).filter((n) => !seen.has(n.id)).length;
}
