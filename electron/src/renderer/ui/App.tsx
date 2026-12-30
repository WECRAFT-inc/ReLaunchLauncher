// Application ReLaunch en React (lot E6, décision D4). Reprend le prototype « ReLaunch × WeCraft » (référence
// visuelle D8) et le pont vers le processus principal (ancien app.ts). Aucune donnée lue dans un fichier n'est
// insérée comme HTML : React l'affiche toujours comme du texte.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as RMouseEvent, type RefObject } from "react";
import type { AccountState, AppInfo, DeleteResult, InstalledSkin, InstanceList, RelinkNotification, RelinkState, SettingResult, ThemeKey, UpdateCheck } from "../../shared/api";
import { useBarsModel } from "./Bars";
import { Ctx, useApp, type AppCtx, type Ui } from "./ctx";
import {
  BARSIZES,
  bgFmtOf,
  clone,
  gapsOf,
  INACTIVE_ID,
  isPinned,
  loadCar,
  loadGroups,
  saveGroups,
  loadPref,
  load,
  NAVDEF,
  keepSettings,
  normPins,
  pinDrop,
  PRESET_NAMES,
  PRESETS,
  pullRaw,
  gById,
  store,
  THEMES,
  tidy,
  toInst,
  VIEWS,
  type Car,
  type Inst,
  type InstGroup,
  type NavConfig,
  type Pref,
  type View,
} from "./model";
import { DeleteConfirm, DiscordAsk, Drawer, LaunchBox, Notice, Pop, RamDialog, UpdateDialog, type LaunchUi } from "./Overlays";
import { handleEscape, useEscapeLayer } from "./keys";
import { BASE_THEMES, cleanRotation, previewRotation, useThemeRotation } from "./theme";
import { setLang, t, colon } from "./i18n";
import { moveNav, playFlip, Settings, snapPos } from "./Settings";
import { Discover, emptyDraft } from "./Discover";
import { CreateModal } from "./Create";
import { ImportModal } from "./Import";
import { InstanceEditor } from "./InstanceEditor";
import { EventEditor, RelaunchEvents } from "./EventEditor";
import { ShopPage } from "./Shop";
import { LiveScene } from "./LiveScene";
import { Favorites, Home, homeBg, homeList, PinsPage, Soon, SOON, Wecraft } from "./Views";
import { InstancePage } from "./InstancePage";
import { LoadingScreen } from "./Loading";
import { TitleBar } from "./TitleBar";
import { QuestsPage } from "./Quests";
import { GradesPage } from "./Grades";
import { MySkinsPage } from "./MySkins";
import { Gifts } from "./Gifts";
import { ProfilePage, StatsPage } from "./Profile";
import { LivePage, MaintenanceBanner, NewsPage, VersionBanner } from "./Relink";
import { SkinLayers, useActiveSkin, useSkinMotion, useSkinVars } from "./Skin";
import { seasonPatch } from "./season";
import { playLaunchSound, SkinSound } from "./SkinSound";
import type { MpDraft } from "./ctx";

const SECTION_NAMES: Record<View, string> = {
  home: "Accueil",
  wecraft: "WeCraft",
  relaunch: "ReLaunch",
  welive: "WeLive",
  relink: "ReLink",
  settings: "Réglages",
  favorites: "Favoris",
  discover: "Découvrir",
  live: "WeLive",
  news: "Actus",
  instance: "Instance",
  pins: "Instances épinglées",
  addcontent: "Ajouter du contenu",
  quests: "Avantages et quêtes",
};
const SECTION_ORDER: View[] = ["home", "wecraft", "relaunch", "welive", "relink", "settings", "favorites", "discover", "live", "news", "instance", "pins", "addcontent", "quests"];

type FailureReason = Extract<SettingResult, { ok: false }>["reason"];
const SAVE_ERRORS: Record<FailureReason, string> = {
  invalid: "Thème inconnu : rien n'a été enregistré.",
  unreadable: "Thème appliqué pour cette session : le fichier de réglages est utilisé par un autre programme. Il n'a pas été modifié.",
  "not-backed-up": "Thème appliqué pour cette session : le fichier de réglages est abîmé et n'a pas pu être copié de côté, il n'a donc pas été modifié.",
  "write-failed": "Thème appliqué pour cette session : l'enregistrement a échoué.",
  locked: "Modpack d'événement : ce réglage est imposé par l'événement.",
};
const START_ERRORS = {
  busy: "Un lancement ou un téléchargement de mods est déjà en cours.",
  invalid: "Instance introuvable : la liste a peut-être changé. Réessaie.",
  "no-version": "Version de Minecraft inconnue pour cette instance : règle-la d'abord.",
  maintenance: "Lancement suspendu : maintenance en cours annoncée par ReLaunch.",
  login: "Connecte-toi à ReLink pour jouer (Réglages > Compte ReLink).",
  pack: "Pack d'event : la remise en état des mods officiels a échoué (connexion ?). Réessaie dans un instant.",
  minecraft: "Compte Minecraft officiel requis : connecte-toi à Microsoft dans ReLaunch, ou laisse le launcher officiel s'ouvrir.",
  microsoft: "Connecte ton compte Microsoft dans Réglages > Compte ReLink (ou active « Ouvrir le launcher officiel pour jouer », ou un compte hors-ligne).",
  "pack-integrity": "Pack d'event modifié ou impossible à vérifier : mets-le à jour depuis la page ReLaunch.",
  "event-microsoft": "Cet event exige ton compte Microsoft connecté dans ReLaunch (et lié à ton compte ReLink) : Réglages > Compte ReLink.",
  "event-relink": "Cet event exige ton compte ReLink : connecte-toi dans Réglages > Compte ReLink.",
  "offline-event-only": "Un compte hors-ligne ne peut jouer que dans les events qui l'acceptent. Pour cette instance, repasse sur ton compte Microsoft (Réglages > Compte ReLink).",
  "offline-not-allowed": "Cet event n'accepte pas les comptes hors-ligne. Repasse sur ton compte Microsoft (Réglages > Compte ReLink).",
} as const;
const DELETE_ERRORS: Record<Extract<DeleteResult, { ok: false }>["reason"], string> = {
  invalid: "Instance introuvable : la liste a peut-être changé.",
  refused: "Ce dossier ne peut pas être supprimé ici (il n'est pas dans un dossier d'instances connu).",
  busy: "Un lancement ou un téléchargement de mods est en cours : réessaie dans un instant.",
  "trash-failed": "La corbeille de Windows a refusé ce dossier : rien n'a été supprimé.",
};
const isTheme = (v: unknown): v is ThemeKey => typeof v === "string" && (THEMES as readonly string[]).includes(v);

/** Page d'ouverture : celle choisie dans Réglages (« Ouvrir l'appli sur »), ou la dernière visitée si c'est le choix. */
function startView(pref: Pref): View {
  let vw = pref.start || "home";
  if (vw === "last") {
    vw = "home";
    try {
      vw = localStorage.getItem("proto-view2") || vw;
    } catch {
      // stockage indisponible
    }
  }
  if (vw === "instance" || vw === "addcontent") vw = "wecraft"; // la page d'une instance ne se rouvre pas au démarrage
  return (VIEWS as readonly string[]).includes(vw) ? (vw as View) : "home";
}

export function App() {
  // ------------------------------------------------------------ état
  const [inst, setInst] = useState<Inst[]>([]);
  const [hidden, setHidden] = useState(0);
  const [loaded, setLoaded] = useState(false);
  /** Premier chargement terminé (réussi ou non) : fin de l'écran de chargement. */
  const [booted, setBooted] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setBooted(true), 15_000); // sécurité : jamais bloqué sur l'écran de chargement
    return () => window.clearTimeout(id);
  }, []);
  const [pref, setPref] = useState<Pref>(loadPref);
  const [car, setCar] = useState<Car>(loadCar);
  const [nav, setNav] = useState<NavConfig>(() => {
    const n = load<NavConfig | null>("proto-nav5", null) ?? clone(NAVDEF);
    // entrées ajoutées depuis (ex. « Avantages & Quêtes ») : insérées à leur place par défaut, activées
    if (Array.isArray(n.items))
      NAVDEF.items.forEach((d, i) => {
        if (n.items.some((x) => x.id === d.id)) return;
        const prev = NAVDEF.items[i - 1];
        const at = prev ? n.items.findIndex((x) => x.id === prev.id) : -1;
        n.items.splice(at + 1, 0, { ...d });
      });
    normPins(n, () => true);
    keepSettings(n);
    return n;
  });
  const [ui, setUiState] = useState<Ui>(() => {
    let skin = 0;
    try {
      const ss = Number(localStorage.getItem("proto-skinsel"));
      if (ss >= 0 && ss < 10) skin = ss;
    } catch {
      // stockage indisponible
    }
    return { view: startView(loadPref()), sel: "i1", wcSrc: "all", wcQ: "", delId: null, setTab: "nav", fold: { orga: true, pins: true }, pop: null, popAnchor: null, drawer: null, skin, rlTab: "profil", dq: "", dtab: "", page: null, itab: "content", qEv: null, newsSel: null};
  });
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [tip, setTip] = useState<{ text: string; el: HTMLElement } | null>(null);
  const [appVer, setAppVer] = useState("");
  const [defaultRam, setDefaultRamState] = useState(4);
  const [notice, setNotice] = useState<string[]>([]);
  const [launchUi, setLaunchUi] = useState<LaunchUi>({ box: false, name: "", status: null, error: null });
  const [ram, setRam] = useState<{ id: string; name: string; ram: number } | null>(null);
  const [mp, setMpState] = useState<MpDraft>(emptyDraft);
  const setMp = useCallback((fn: (d: MpDraft) => MpDraft) => setMpState(fn), []);
  const [upd, setUpd] = useState<Extract<UpdateCheck, { state: "available" }> | null>(null);
  const [discordOn, setDiscordOn] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editInst, setEditInst] = useState<string | null>(null);
  const [editEvent, setEditEvent] = useState<string | null>(null);
  const [discordAsk, setDiscordAsk] = useState(false);
  const [groups, setGroupsState] = useState<InstGroup[]>(loadGroups);
  // ---- service ReLink (lecture seule) et skins
  const [relink, setRelink] = useState<RelinkState | null>(null);
  const [notifs, setNotifs] = useState<RelinkNotification[]>([]);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [seen, setSeen] = useState<Set<string>>(() => new Set(load<string[]>("rl-seen", [])));
  const [skinList, setSkinList] = useState<InstalledSkin[]>([]);
  const [skinsRead, setSkinsRead] = useState(false);
  const [account, setAccount] = useState<AccountState | null>(null);
  const markSeen = useCallback((ids: string[]) => {
    setSeen((s0) => {
      if (ids.every((i) => s0.has(i))) return s0;
      const s = new Set([...s0, ...ids]);
      store("rl-seen", [...s].slice(-500));
      return s;
    });
  }, []);
  const refreshRelink = useCallback((force = false) => {
    void window.wecraft.relink?.state(force).then(setRelink, () => undefined);
  }, []);
  const reloadSkins = useCallback(() => {
    void window.wecraft.skins?.list().then((l) => {
      // même liste : même référence (le skin actif n'est pas réappliqué pour rien)
      setSkinList((l0) => (JSON.stringify(l0) === JSON.stringify(l) ? l0 : l));
      setSkinsRead(true);
    }, () => undefined);
  }, []);
  // aperçus locaux : visibles seulement avec un compte de l'équipe
  const team = account?.team === true;
  useEffect(() => reloadSkins(), [team, reloadSkins]);
  // Le processus principal est la seule source de vérité du compte ReLink (session expirée, déconnectée depuis le site,
  // connexion terminée…) : l'interface n'en garde qu'une copie, relue ici sans réseau.
  const syncAccount = useCallback(() => {
    void window.wecraft.account?.state().then(setAccount, () => undefined);
  }, []);
  useEffect(() => {
    // compte ReLink : état enregistré tout de suite, puis relu auprès du service
    void window.wecraft.account?.state().then((a) => {
      setAccount(a);
      if (a.loggedIn) void window.wecraft.account.refresh().then(setAccount, () => undefined);
    }, () => undefined);
    // au retour sur la fenêtre et toutes les minutes : la copie suit l'état réel
    const onVisible = () => document.visibilityState === "visible" && syncAccount();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", syncAccount);
    const t = window.setInterval(onVisible, 60_000);
    // activité sur le launcher (statut « absent » des amis après 30 min sans rien faire) : un signal toutes les 20 s au plus
    let lastPing = 0;
    const ping = () => {
      const n = Date.now();
      if (n - lastPing < 20_000) return;
      lastPing = n;
      void window.wecraft.friends?.ping().catch(() => undefined);
    };
    const evs = ["pointerdown", "keydown", "wheel", "mousemove"] as const;
    evs.forEach((e) => window.addEventListener(e, ping, { passive: true }));
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", syncAccount);
      window.clearInterval(t);
      evs.forEach((e) => window.removeEventListener(e, ping));
    };
  }, [syncAccount]);
  useEffect(() => {
    refreshRelink();
    reloadSkins();
    const pull = () => void window.wecraft.relink?.notifications().then((r) => {
      setNotifs(r.items);
      setGone((g) => new Set([...g, ...r.dismissed]));
    }, () => undefined);
    pull();
    // bootstrap toutes les 2 min, notifications toutes les 3 min (fenêtre visible seulement)
    const a = window.setInterval(() => document.visibilityState === "visible" && refreshRelink(), 30_000); // lives des partenaires : relevé toutes les 30s (le client limite à 1 requête / 30 s)
    const b = window.setInterval(() => document.visibilityState === "visible" && pull(), 180_000);
    // skins de saison : début ou fin de période pendant que le launcher est ouvert
    const c = window.setInterval(() => document.visibilityState === "visible" && reloadSkins(), 60_000);
    return () => {
      window.clearInterval(a);
      window.clearInterval(b);
      window.clearInterval(c);
    };
  }, [refreshRelink, reloadSkins]);
  const setGroups = useCallback(
    (fn: (g: InstGroup[]) => InstGroup[]) =>
      setGroupsState((g0) => {
        const g = fn(g0);
        saveGroups(g);
        return g;
      }),
    [],
  );
  const hist = useRef<string[]>([]);
  const back = useRef(false);
  const flip = useRef<{ before: Record<string, DOMRect>; key?: string } | null>(null);
  const toastT = useRef<number | null>(null);
  const job = useRef<string | null>(null);
  const polling = useRef<number | null>(null);
  const lastLoad = useRef(0);
  const loading = useRef<Promise<void> | null>(null);
  const applyingSaved = useRef(false);
  const mainRef = useRef<HTMLElement>(null);

  const byIdMap = useMemo(() => new Map(inst.map((x) => [x.id, x])), [inst]);
  const byId = useCallback((id: string) => byIdMap.get(id), [byIdMap]);
  const setUi = useCallback((patch: Partial<Ui>) => setUiState((u) => ({ ...u, ...patch })), []);

  const toast = useCallback((m: string, ms = 2400) => {
    setToastMsg(m);
    if (toastT.current !== null) window.clearTimeout(toastT.current);
    toastT.current = window.setTimeout(() => setToastMsg(null), ms);
  }, []);

  // ------------------------------------------------------------ navigation entre pages
  const show = useCallback(
    (v0: string, opts?: Partial<Ui>) => {
      const v = ((VIEWS as readonly string[]).includes(v0) ? v0 : "home") as View;
      setUiState((u) => {
        const prevKey = `${u.view}|${u.view === "relink" ? u.rlTab : ""}`;
        const next: Ui = { ...u, ...opts, view: v };
        const newKey = `${v}|${v === "relink" ? next.rlTab : ""}`;
        if (!back.current && prevKey !== newKey) {
          hist.current.push(prevKey);
          if (hist.current.length > 30) hist.current.shift();
        }
        back.current = false;
        return next;
      });
      try {
        localStorage.setItem("proto-view2", v);
      } catch {
        // stockage indisponible
      }
      if (mainRef.current) mainRef.current.scrollTop = 0;
    },
    [],
  );
  const reclick = useCallback(() => {
    const m = pref.reclick || "back";
    if (m === "none") return;
    const cur = `${ui.view}|${ui.view === "relink" ? ui.rlTab : ""}`;
    if (m === "home") {
      if (ui.view !== "home") show("home");
      return;
    }
    while (hist.current.length && hist.current[hist.current.length - 1] === cur) hist.current.pop();
    const k = hist.current.pop() || "home|";
    const p = k.split("|");
    back.current = true;
    show(p[0]!, p[0] === "relink" ? { rlTab: p[1] || "profil" } : undefined);
  }, [pref.reclick, ui.view, ui.rlTab, show]);

  // ------------------------------------------------------------ préférences et navigation enregistrées
  const editNav = useCallback((fn: (n: NavConfig) => void, opts?: { pins?: boolean; flip?: string }) => {
    if (opts?.flip !== undefined) flip.current = { before: snapPos(), key: opts.flip };
    setNav((n0) => {
      const n = clone(n0);
      fn(n);
      if (opts?.pins) tidy(n);
      keepSettings(n);
      store("proto-nav5", n);
      return n;
    });
  }, []);
  useLayoutEffect(() => {
    if (flip.current) {
      playFlip(flip.current.before, flip.current.key);
      flip.current = null;
    }
  }, [nav]);
  const editPref = useCallback((fn: (p: Pref) => void) => {
    setPref((p0) => {
      const p = clone(p0);
      fn(p);
      store("proto-pref2", p);
      return p;
    });
  }, []);
  const editCar = useCallback((fn: (c: Car) => void) => {
    setCar((c0) => {
      const c = { ...c0 };
      fn(c);
      store("proto-car", c);
      return c;
    });
  }, []);

  // Thème : attribut sur <html>, enregistré dans launcher_config.json (4 thèmes de base)
  const setSkin = useCallback(
    (s0: string) => {
      const s = isTheme(s0) ? s0 : "phenix";
      const root = document.documentElement;
      for (const v of ["--acc", "--acc-2", "--acc-deep", "--spark"]) root.style.removeProperty(v);
      if (s === "phenix") root.removeAttribute("data-skin");
      else root.setAttribute("data-skin", s);
      editPref((p) => (p.skin = s));
      if (applyingSaved.current) return;
      void window.wecraft.settings
        .setTheme(s)
        .catch((): SettingResult => ({ ok: false, reason: "write-failed" }))
        .then((r) => {
          if (!r.ok) toast(t(SAVE_ERRORS[r.reason]), 4000);
          else if (r.reset)
            setNotice([
              t("Thème enregistré, mais {name} était abîmé : il a été copié dans {copy} puis remplacé. Tes autres réglages sont revenus aux valeurs par défaut (ils restent dans la copie).", { name: r.reset.name, copy: r.reset.copyName }),
            ]);
        });
    },
    [editPref, toast],
  );
  useEffect(() => {
    // thème mémorisé localement appliqué tout de suite (sans réécrire le fichier de réglages)
    applyingSaved.current = true;
    setSkin(pref.skin);
    applyingSaved.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Langue de l'interface : appliquée avant le rendu des pages (sans redémarrer)
  setLang(pref.lang);

  // Thème dégradé automatique (affichage seulement) et animations réduites
  const rot = useMemo(() => cleanRotation(pref["rot"]), [pref]);
  // skins de saison : appliqués au début de leur période, puis retour au skin d'avant
  useEffect(() => {
    const patch = skinsRead ? seasonPatch(pref, skinList) : null;
    if (patch) editPref((p) => Object.assign(p, patch));
  }, [pref, skinList, skinsRead, editPref]);
  // un skin qui impose ses couleurs met la rotation des thèmes en pause
  const skinColors = skinList.some((k) => k.key === pref["lskin"] && !k.manifest.followsTheme);
  useThemeRotation(skinColors ? { ...rot, on: false } : rot, pref.skin, pref.anim);
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", pref.anim === false);
  }, [pref.anim]);
  const previewStop = useRef<(() => void) | null>(null);

  // ------------------------------------------------------------ instances (lot E2)
  const loadInstances = useCallback(
    (rescan = false): Promise<void> => {
      if (loading.current) return loading.current;
      lastLoad.current = Date.now();
      loading.current = window.wecraft.instances
        .list(rescan)
        .then((d: InstanceList) => {
          const list = (d.instances || []).map(toInst);
          setInst(list);
          setHidden(d.hidden || 0);
          setLoaded(true);
          setUiState((u) => (list.some((x) => x.id === u.sel) || !list[0] ? u : { ...u, sel: list[0].id }));
          const known = new Set(list.map((x) => x.id));
          setNav((n0) => {
            const n = clone(n0);
            normPins(n, (id) => known.has(id));
            if (JSON.stringify(n) !== JSON.stringify(n0)) store("proto-nav5", n);
            return n;
          });
        })
        .catch(() => toast(t("Impossible de lire la liste des instances."), 4000))
        .finally(() => {
          loading.current = null;
          setBooted(true);
        });
      return loading.current;
    },
    [toast],
  );
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current > 5000) void loadInstances();
    }, 5000);
    const f = () => {
      if (Date.now() - lastLoad.current > 2000) void loadInstances();
    };
    window.addEventListener("focus", f);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", f);
    };
  }, [loadInstances]);

  const toggleFav = useCallback(
    (id: string) => {
      const x = byId(id);
      if (!x) return;
      const fav = !x.fav;
      setInst((l) => l.map((i) => (i.id === id ? { ...i, fav } : i)));
      void window.wecraft.instances
        .setFavorite(id, fav)
        .catch((): SettingResult => ({ ok: false, reason: "write-failed" }))
        .then((r) => {
          if (!r.ok) {
            toast(t("Favori non enregistré : {m}", { m: t(SAVE_ERRORS[r.reason]).replace(/^(Thème|Theme|Unknown theme)[^:]*: /, "") }), 4000);
            void loadInstances();
          }
        });
    },
    [byId, toast, loadInstances],
  );

  // ------------------------------------------------------------ épingles
  const togglePin = useCallback(
    (id: string) => {
      const was = isPinned(nav, id);
      editNav((n) => (was ? pullRaw(n, id) : void n.pins.push({ t: "i", id })), { pins: true });
      toast(was ? t("Retiré des épingles") : t("Épinglé"));
    },
    [nav, editNav, toast],
  );
  const toggleInactive = useCallback(
    (id: string) => {
      const was = groups.some((g) => g.id === INACTIVE_ID && g.ids.includes(id));
      setGroups((gs) => {
        const out = gs.map((g) => ({ ...g, ids: g.ids.filter((x) => x !== id) }));
        if (was) return out;
        const ina = out.find((g) => g.id === INACTIVE_ID);
        if (ina) ina.ids.push(id);
        else out.push({ id: INACTIVE_ID, name: "Inactives", ids: [id] });
        return out;
      });
      toast(was ? t("Instance sortie des inactives") : t("Rangée dans « Inactives »"));
    },
    [groups, setGroups, toast],
  );
  const applyPreset = useCallback(
    (k: string) => {
      const p = PRESETS[k]!();
      editNav((n) => {
        n.joined = p.cfg.joined !== false;
        for (const f of ["mode", "single", "h", "v", "junction"] as const) if (p.cfg[f] !== undefined) (n as unknown as Record<string, unknown>)[f] = p.cfg[f];
        n.items = p.items;
        n.pinMode = p.pinMode;
        if (p.dock) n.dock = p.dock;
      });
      setUi({ pop: null });
      toast(t("Configuration « {n} » appliquée", { n: t(PRESET_NAMES[k]!) }));
    },
    [editNav, setUi, toast],
  );

  // ------------------------------------------------------------ lancement (lot E4)
  const pollJob = useCallback(
    (id: string) => {
      if (polling.current !== null) window.clearInterval(polling.current);
      job.current = id;
      const tick = () => {
        void window.wecraft.launch
          .status(id)
          .then((s) => {
            if (!s) throw new Error("perdu");
            setLaunchUi((l) => ({ ...l, box: true, status: s, error: null }));
            if ((s.phase === "termine" || s.phase === "erreur") && polling.current !== null) {
              window.clearInterval(polling.current);
              polling.current = null;
              void loadInstances(true);
            }
          })
          .catch(() => {
            if (polling.current !== null) window.clearInterval(polling.current);
            polling.current = null;
            setLaunchUi((l) => ({ ...l, status: null, error: t("Suivi du lancement interrompu.") }));
          });
      };
      polling.current = window.setInterval(tick, 400);
      tick();
    },
    [loadInstances],
  );
  const launch = useCallback(
    (id: string) => {
      const x = byId(id);
      if (!x) return;
      if (!x.v) {
        toast(t("Version de Minecraft inconnue pour cette instance : règle-la d'abord."));
        return;
      }
      if (polling.current !== null) {
        setLaunchUi((l) => ({ ...l, box: true }));
        toast(t("Un lancement est déjà en cours."), 4000);
        return;
      }
      setRam({ id: x.id, name: x.n, ram: x.r && x.r >= 1 && x.r <= 16 ? x.r : defaultRam });
    },
    [byId, toast, defaultRam],
  );
  const joinFriend = useCallback(
    (friendId: string) => {
      void window.wecraft.friends.join(friendId).then(
        (r) => {
          if (!r.ok) {
            toast(r.message, 4500);
            return;
          }
          setUi({ sel: r.instanceId, drawer: null });
          toast(r.address ? t("Tu rejoins {f} : le jeu se connecte à {a} au démarrage.", { f: r.friend, a: r.address }) : t("Tu rejoins {f} : lance le jeu puis rejoins le même serveur (aucune adresse connue).", { f: r.friend }), 5000);
          launch(r.instanceId);
        },
        () => toast(t("Impossible de rejoindre pour le moment."), 4000),
      );
    },
    [launch, setUi, toast],
  );
  const runLaunch = useCallback(
    (id: string, name: string, r: number, repair: boolean) =>
      window.wecraft.launch
        .start(id, { ram: r, repair })
        .then((res) => {
          if (!res.ok) {
            toast(t(START_ERRORS[res.reason]), 4000);
            if (res.reason === "login" || res.reason === "minecraft" || res.reason === "microsoft" || res.reason === "event-microsoft" || res.reason === "event-relink" || res.reason === "offline-event-only" || res.reason === "offline-not-allowed") setUi({ view: "settings", setTab: "compte" });
            return;
          }
          if (res.join) toast(t("Le launcher officiel ne peut pas te connecter seul : dans Minecraft, rejoins le serveur {s}.", { s: res.join }), 8000);
          if (res.viaOfficial) toast(t("Lancement par le launcher officiel (connexion Microsoft directe indisponible ou non faite)."), 5000);
          if (res.offline) toast(t("Service ReLink injoignable : le jeu se lance, mais les serveurs d'event refuseront la connexion tant que ta session ReLink n'est pas vérifiée."), 7000);
          setLaunchUi({ box: true, name: name || t("Lancement"), status: null, error: null });
          playLaunchSound();
          pollJob(res.job);
        })
        .catch(() => toast(t("Le lancement n'a pas pu démarrer."), 4000)),
    [toast, pollJob, setUi],
  );
  const startLaunch = (r: number, repair: boolean) => {
    const req = ram;
    setRam(null);
    if (!req) return;
    setDefaultRamState(r);
    void runLaunch(req.id, req.name, r, repair);
  };
  /** « Jouer » sur un event : un clic installe ou met à jour le modpack, puis lance le jeu, sans autre question. */
  const [prep, setPrep] = useState<{ key: string; part: number | null } | null>(null);
  const prepping = useRef(false);
  const playRelaunch = useCallback(
    (kind: "event" | "server", id: string) => {
      if (prepping.current || polling.current !== null) {
        toast(t("Une installation ou un lancement est déjà en cours."), 4000);
        return;
      }
      prepping.current = true;
      const key = `${kind}:${id}`;
      setPrep({ key, part: null });
      const go = async (): Promise<void> => {
        // au plus : une installation, puis le lancement
        for (let pass = 0; pass < 2; pass++) {
          const r = await (kind === "event" ? window.wecraft.relink.playEvent(id) : window.wecraft.relink.joinServer(id));
          if (!r.ok) return toast(r.message, 6000);
          if (!r.install) {
            const x = (await window.wecraft.instances.list(false)).instances.map(toInst).find((i) => i.id === r.instanceId);
            await loadInstances(true);
            setUi({ sel: r.instanceId, drawer: null });
            toast(r.address ? t("« {s} » : le jeu se connecte tout seul à {a}.", { s: r.server, a: r.address }) : t("« {s} » : le jeu démarre.", { s: r.server }), 5000);
            return runLaunch(r.instanceId, x?.n ?? r.server, x?.r && x.r >= 1 && x.r <= 16 ? x.r : defaultRam, false);
          }
          for (;;) {
            const s = await window.wecraft.modpacks.status(r.job);
            if (!s) throw new Error("suivi perdu");
            if (s.phase === "erreur") return toast(t("Installation impossible : {m}", { m: s.message }), 8000);
            if (s.phase === "termine") break;
            setPrep({ key, part: s.total ? s.done / s.total : null });
            await new Promise((ok) => window.setTimeout(ok, 300));
          }
        }
        toast(t("Le modpack vient de changer : réessaie."), 5000);
      };
      void go()
        .catch(() => toast(t("Impossible de rejoindre pour le moment."), 4000))
        .finally(() => {
          prepping.current = false;
          setPrep(null);
        });
    },
    [toast, loadInstances, setUi, runLaunch, defaultRam],
  );

  // ------------------------------------------------------------ suppression (lot E8)
  const askDelete = useCallback((id: string) => setUi({ delId: id }), [setUi]);
  const confirmDelete = useCallback(() => {
    const id = ui.delId;
    if (!id) return;
    const name = byId(id)?.n ?? "l'instance";
    setUi({ delId: null });
    void window.wecraft.instances
      .remove(id, true)
      .catch((): DeleteResult => ({ ok: false, reason: "trash-failed" }))
      .then((r) => {
        if (r.ok) toast(`${t("« {n} » est dans la corbeille.", { n: name })}${r.metaForgotten ? "" : ` ${t("Ses réglages n'ont pas pu être oubliés.")}`}`, 4000);
        else toast(t(DELETE_ERRORS[r.reason]), 4000);
        void loadInstances(true);
      });
  }, [ui.delId, byId, setUi, toast, loadInstances]);

  // ------------------------------------------------------------ mises à jour (lot E5)
  const checkUpdates = useCallback(
    (manual: boolean) => {
      void window.wecraft.update
        .check(manual)
        .catch((): UpdateCheck => ({ state: "error", message: t("Vérification impossible.") }))
        .then((c) => {
          if (c.state === "available") setUpd(c);
          else if (manual && c.state === "none") toast(`${t("ReLaunch est à jour (v{v}).", { v: c.current })}${c.latest ? ` ${t("Dernière version publiée : v{v}.", { v: c.latest })}` : ""}`, 4000);
          else if (manual && c.state === "error") toast(c.message, 4000);
        });
    },
    [toast],
  );

  const setDefaultRam = useCallback((r: number) => {
    setDefaultRamState(r);
    void window.wecraft.settings.setRam(r).catch(() => false);
  }, []);
  const openDataDir = useCallback(() => {
    void window.wecraft.app.openDataDir().then((ok) => {
      if (!ok) toast(t("Le dossier de données n'a pas pu être ouvert."));
    });
  }, [toast]);

  const editModpack = useCallback(
    (id: string) => {
      void window.wecraft.modpacks.editInfo(id).then((info) => {
        if (!info) {
          toast(t("Les informations de ce modpack sont illisibles (wecraft_modpack.json) : il ne peut pas être modifié ici."), 4000);
          return;
        }
        setMpState({ name: info.name, mc: info.mc, loader: info.loader, selected: info.selected, edit: info });
        show("discover");
      });
    },
    [toast, show],
  );

  /** Statut Discord : `answer` = réponse à la question du premier démarrage de cette version. */
  const setDiscord = useCallback(
    (on: boolean, answer = false) => {
      void window.wecraft.discord.set(on, answer).then(
        (ok) => {
          if (ok) setDiscordOn(on);
          else toast(t("Réglage Discord non enregistré."), 4000);
        },
        () => toast(t("Réglage Discord non enregistré."), 4000),
      );
    },
    [toast],
  );

  const openInstance = useCallback((id: string, tab = "content") => show("instance", { page: id, itab: tab }), [show]);
  const toggleDrawer = useCallback((k: string) => setUiState((u) => ({ ...u, drawer: u.drawer === k ? null : k })), []);

  // ------------------------------------------------------------ démarrage
  useEffect(() => {
    void (async () => {
      await loadInstances(); // avant getInfo : un instances_meta.json abîmé est ainsi signalé dans le bandeau
      let info: AppInfo;
      try {
        info = await window.wecraft.app.getInfo();
      } catch {
        toast(t("Informations de l'application indisponibles."), 4000);
        return;
      }
      setAppVer(info.version);
      setDefaultRamState(info.ram);
      void window.wecraft.discord.state().then(
        (d) => {
          setDiscordOn(d.enabled);
          setDiscordAsk(d.askNow);
        },
        () => undefined, // statut Discord facultatif
      );
      if (info.savedTheme) {
        applyingSaved.current = true;
        setSkin(info.savedTheme);
        applyingSaved.current = false;
      }
      const lines: string[] = [];
      if (info.invalidFiles.length > 0) {
        lines.push(
          t("Certains fichiers de réglages étaient illisibles. Ils n'ont pas été effacés : une copie a été conservée dans le dossier des réglages, et des valeurs par défaut sont utilisées."),
        );
        for (const f of info.invalidFiles) lines.push(`${f.name}${colon()}${f.copyName ? t("copie sous {n}", { n: f.copyName }) : t("copie impossible (fichier laissé tel quel)")}`);
      }
      if (info.migrated.length > 0) lines.push(t("Réglages repris d'un ancien dossier WeCraft (copie) : {l}.", { l: info.migrated.join(", ") }));
      if (lines.length) setNotice(lines);
      // premier rendu réellement affiché : la mise à jour en attente peut être validée
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          void window.wecraft.app.rendered().catch(() => undefined);
          checkUpdates(false);
        }),
      );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ actions (délégation, comme le prototype)
  const onClick = (e: RMouseEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    if (ui.pop && !el.closest("#pop") && !el.closest("[data-popbtn]")) setUi({ pop: null });
    if (ui.drawer && !el.closest("#drawer") && !el.closest("[data-drawer]")) setUi({ drawer: null });
    const go = el.closest<HTMLElement>("[data-go]");
    if (go) {
      if (go.closest("#bars") && go.getAttribute("aria-current") === "page") {
        reclick();
        return;
      }
      const o: Partial<Ui> = {};
      if (go.dataset["rl"]) o.rlTab = go.dataset["rl"];
      else if (go.dataset["go"] === "relink") o.rlTab = "profil"; // bouton du profil : toujours la page d'accueil du compte
      if (go.dataset["set"]) o.setTab = go.dataset["set"];
      if (go.dataset["go"] === "quests") o.qEv = go.dataset["qev"] ?? null;
      show(go.dataset["go"]!, o);
      return;
    }
    const pl = el.closest<HTMLElement>("[data-play]");
    if (pl) {
      launch(pl.dataset["play"]!);
      return;
    }
    const st = el.closest<HTMLElement>("[data-settab]");
    if (st) {
      setUi({ setTab: st.dataset["settab"]! });
      return;
    }
    const th = el.closest<HTMLElement>("[data-theme]");
    if (th) {
      setSkin(th.dataset["theme"]!);
      return;
    }
    const ly = el.closest<HTMLElement>("[data-lay]");
    if (ly) {
      const c = JSON.parse(ly.dataset["lay"]!) as Partial<NavConfig>;
      editNav((n) => Object.assign(n, c));
      return;
    }
    const a = el.closest<HTMLElement>("[data-act]");
    if (!a) return;
    const act = a.dataset["act"]!;
    const i = Number(a.dataset["i"]);
    switch (act) {
      case "create":
        setCreateOpen(true);
        break;
      case "import":
        setImportOpen(true);
        break;
      case "addContent":
        show("addcontent", { page: a.dataset["id"]! });
        break;
      case "openInst":
        openInstance(a.dataset["id"]!, a.dataset["tab"]);
        break;
      case "inactive":
        toggleInactive(a.dataset["id"]!);
        break;
      case "instExport":
        toast(t("Export en cours : recherche des mods sur Modrinth…"), 3000);
        void window.wecraft.modpacks.exportShared(a.dataset["id"]!).then(
          (r) => !r.canceled && toast(r.message, 6000),
          () => toast(t("Export impossible.")),
        );
        break;
      case "instFolder":
        void window.wecraft.instances.openFolder(a.dataset["id"]!, a.dataset["sub"] ?? "").then((ok) => !ok && toast(t("Ce dossier n'a pas pu être ouvert.")));
        break;
      case "bgFmt":
        editPref((p) => {
          p.bgFmt = a.dataset["v"] as NonNullable<Pref["bgFmt"]>;
          p.imgs = a.dataset["v"] !== "off";
        });
        break;
      case "instEdit":
        setEditInst(a.dataset["id"]!);
        break;
      case "evEdit":
        setEditEvent(a.dataset["id"]!);
        break;
      case "mpEdit":
        editModpack(a.dataset["id"]!);
        break;
      case "noInst":
        toast(t("Aucune instance à lancer pour l'instant."));
        break;
      case "reclickPref":
        editPref((p) => (p.reclick = a.dataset["v"]!));
        break;
      case "carAuto":
        editCar((c) => (c.auto = a.getAttribute("aria-checked") !== "true"));
        break;
      case "drawer":
        toggleDrawer(a.dataset["drawer"]!);
        break;
      case "closeDrawer":
        setUi({ drawer: null });
        break;
      case "pin":
        togglePin(a.dataset["id"]!);
        break;
      case "openGroup":
        setUiState((u) => (u.pop && u.pop.gid === a.dataset["gid"] ? { ...u, pop: null } : { ...u, pop: { kind: "group", gid: a.dataset["gid"]! }, popAnchor: a.dataset["a"] ?? null }));
        break;
      case "openSection":
        setUiState((u) => (u.pop && u.pop.kind === "section" ? { ...u, pop: null } : { ...u, pop: { kind: "section" }, popAnchor: "nav-pins" }));
        break;
      case "openGroupIn":
        setUi({ pop: { kind: "group", gid: a.dataset["gid"]!, back: true } });
        break;
      case "popBack":
        setUi({ pop: { kind: "section" } });
        break;
      case "closePop":
        setUi({ pop: null });
        break;
      case "ungroup": {
        const id = a.dataset["id"]!;
        editNav(
          (n) => {
            pullRaw(n, id);
            n.pins.push({ t: "i", id });
          },
          { pins: true },
        );
        break;
      }
      case "dissolve": {
        const gid = a.dataset["gid"]!;
        editNav(
          (n) => {
            const dg = gById(n, gid);
            if (!dg) return;
            const di = n.pins.indexOf(dg);
            n.pins.splice(di, 1, ...dg.items.map((id) => ({ t: "i" as const, id })));
          },
          { pins: true },
        );
        if (ui.pop && ui.pop.gid === gid) setUi({ pop: null });
        break;
      }
      case "bgMode":
        editPref((p) => (p.bg = a.dataset["v"]!));
        break;
      case "style":
        editPref((p) => (p.style = a.dataset["v"]!));
        toast(a.dataset["v"] === "lg" ? t("Style Liquid Glass activé") : t("Style standard activé"));
        break;
      case "pinMode":
        editNav((n) => (n.pinMode = a.dataset["m"] as NavConfig["pinMode"]));
        setUi({ pop: null });
        break;
      case "dockSide":
        editNav((n) => (n.dock.side = a.dataset["s"] as NavConfig["dock"]["side"]));
        break;
      case "dockAlign":
        editNav((n) => (n.dock.align = a.dataset["al"] as NavConfig["dock"]["align"]));
        break;
      case "fav":
        toggleFav(a.dataset["id"]!);
        break;
      case "del":
        askDelete(a.dataset["id"]!);
        break;
      case "delNo":
        setUi({ delId: null });
        break;
      case "delYes":
        confirmDelete();
        break;
      case "updCheck":
        checkUpdates(true);
        break;
      case "folder":
        openDataDir();
        break;
      case "navOn":
        if (nav.items[i]?.id === "settings") break; // toujours affiché
        editNav((n) => (n.items[i]!.on = !n.items[i]!.on));
        break;
      case "navUp":
        moveNav(editNav, nav, i, i - 1);
        break;
      case "navDown":
        moveNav(editNav, nav, i, i + 1);
        break;
      case "navCount":
        editNav((n) => {
          if (a.dataset["n"] === "1") {
            n.mode = "single";
            n.single = n.single || "left";
          } else {
            n.mode = "double";
            if (n.joined !== false && !(["top", "bottom"].includes(n.h) && ["left", "right"].includes(n.v))) {
              n.h = "top";
              n.v = "left";
              n.junction = "logo";
            }
          }
        });
        break;
      case "navJoin":
        editNav((n) => {
          n.joined = n.joined === false;
          if (n.joined && !(["top", "bottom"].includes(n.h) && ["left", "right"].includes(n.v))) {
            n.h = "top";
            n.v = "left";
            n.junction = "logo";
          }
        });
        break;
      case "fold":
        setUiState((u) => ({ ...u, fold: { ...u.fold, [a.dataset["k"]!]: !u.fold[a.dataset["k"]!] } }));
        break;
      case "preset":
        applyPreset(a.dataset["p"]!);
        break;
      case "navBar":
        editNav((n) => (n.items[i]!.bar = a.dataset["b"] as "h" | "v"));
        break;
      case "navReset":
        editNav((n) => Object.assign(n, clone(NAVDEF)));
        break;
      case "barSize":
        if (BARSIZES[a.dataset["v"]!]) editNav((n) => (n.size = a.dataset["v"]!));
        break;
      case "pref":
        editPref((p) => (p[a.dataset["k"]!] = !p[a.dataset["k"]!]));
        break;
      case "lang":
        editPref((p) => (p.lang = a.dataset["v"] === "en" ? "en" : "fr"));
        break;
      case "animTgl":
        editPref((p) => (p.anim = p.anim === false));
        break;
      case "rotTgl":
      case "rotTheme":
      case "rotUp":
      case "rotDown":
      case "rotSec":
      case "rotFade": {
        const v = a.dataset["v"] ?? "";
        editPref((p) => {
          const r = cleanRotation(p["rot"]);
          if (act === "rotTgl") r.on = !r.on;
          if (act === "rotTheme") r.list = r.list.includes(v) ? r.list.filter((t) => t !== v) : [...r.list, v];
          if (act === "rotUp" || act === "rotDown") {
            const i = r.list.indexOf(v);
            const j = act === "rotUp" ? i - 1 : i + 1;
            if (i >= 0 && j >= 0 && j < r.list.length) [r.list[i], r.list[j]] = [r.list[j]!, r.list[i]!];
          }
          if (act === "rotSec") r.sec = Number(v);
          if (act === "rotFade") r.fade = Number(v);
          p["rot"] = cleanRotation(r);
        });
        break;
      }
      case "rotPreview": {
        previewStop.current?.();
        const list = rot.list.length >= 2 ? rot.list : [...BASE_THEMES];
        previewStop.current = previewRotation(list, rot.fade, pref.anim, () => (previewStop.current = null));
        break;
      }
      case "discord":
        setDiscord(!discordOn);
        break;
      default:
        toast(t("Pas encore disponible dans cette version."));
    }
  };

  // Glisser-déposer des épingles (barre, barre séparée, section, réglages)
  const pinDrag = useRef<string | null>(null);
  const clearDrop = () => document.querySelectorAll(".dropon,.dragging").forEach((x) => x.classList.remove("dropon", "dragging"));
  const dnd = {
    onDragStart: (e: DragEvent) => {
      const d = (e.target as HTMLElement).closest?.<HTMLElement>("[data-pin-drag]");
      if (!d) return;
      pinDrag.current = d.dataset["pinDrag"]!;
      setTip(null);
      d.classList.add("dragging");
      try {
        e.dataTransfer.setData("text/plain", pinDrag.current);
        e.dataTransfer.effectAllowed = "move";
      } catch {
        // glisser indisponible
      }
      e.stopPropagation();
    },
    onDragOver: (e: DragEvent) => {
      if (!pinDrag.current) return;
      const t = (e.target as HTMLElement).closest("[data-pin-drop],[data-pin-zone]");
      if (!t) return;
      e.preventDefault();
      if (!t.classList.contains("dropon")) {
        document.querySelectorAll(".dropon").forEach((x) => x.classList.remove("dropon"));
        t.classList.add("dropon");
      }
    },
    onDrop: (e: DragEvent) => {
      if (!pinDrag.current) return;
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-pin-drop]") ?? (e.target as HTMLElement).closest<HTMLElement>("[data-pin-zone]");
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      const d = pinDrag.current;
      pinDrag.current = null;
      clearDrop();
      // calculé tout de suite sur une copie (le résultat décide du message et de la fenêtre à ouvrir)
      const n = clone(nav);
      const r = pinDrop(n, d, t.dataset["pinDrop"] || "zone");
      tidy(n);
      store("proto-nav5", n);
      setNav(n);
      if (r?.toast) toast(r.toast);
      if (r?.pop) setUi({ pop: { kind: "group", gid: r.pop.gid, rename: true }, popAnchor: r.pop.anchor });
    },
    onDragEnd: () => {
      pinDrag.current = null;
      clearDrop();
    },
  };

  // Échap (gestion centralisée, keys.ts) : ferme d'abord la dernière fenêtre ou le dernier panneau ouvert,
  // sinon revient à l'accueil. Jamais de fermeture de ReLaunch, jamais d'opération interrompue.
  useEscapeLayer(!!ui.drawer, () => setUi({ drawer: null }));
  useEscapeLayer(!!ui.pop, () => setUi({ pop: null }));
  useEscapeLayer(!!ui.delId, () => setUi({ delId: null }));
  useEscapeLayer(launchUi.box, () => setLaunchUi((l) => ({ ...l, box: false })));
  useEscapeLayer(!!upd, () => setUpd(null));
  useEscapeLayer(discordAsk && !upd, () => {
    setDiscordAsk(false);
    setDiscord(false, true); // comme la version Python : fermer la question = « Non »
  });
  const viewRef = useRef(ui.view);
  viewRef.current = ui.view;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      handleEscape(e.target, () => {
        if (viewRef.current !== "home") show("home");
      });
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [show]);

  /** Supprimée pour de bon : enregistré par le processus principal, qui ne la renverra plus. */
  const dismissNotif = useCallback((id: string) => {
    setGone((g) => new Set([...g, id]));
    const failed = () => toast(t("Suppression non enregistrée : l'annonce reviendra au prochain démarrage."), 4000);
    void window.wecraft.relink.dismiss(id).then((ok) => ok || failed(), failed);
  }, [toast]);

  const ctx: AppCtx = {
    inst,
    hidden,
    loaded,
    byId,
    ui,
    nav,
    pref,
    car,
    appVer,
    defaultRam,
    setUi,
    show,
    reclick,
    launch,
    toggleFav,
    togglePin,
    editNav,
    applyPreset,
    editPref,
    editCar,
    setSkin,
    toast,
    toggleDrawer,
    askDelete,
    confirmDelete,
    checkUpdates,
    setDefaultRam,
    openDataDir,
    mp,
    setMp,
    editModpack,
    refreshInstances: () => void loadInstances(true),
    discordOn,
    groups,
    setGroups,
    toggleInactive,
    openInstance,
    relink,
    refreshRelink,
    notifs: notifs.filter((n) => !gone.has(n.id)),
    dismissNotif,
    seen,
    markSeen,
    skins: skinList,
    reloadSkins,
    account,
    setAccount,
    syncAccount,
    joinFriend,
    playRelaunch,
    prep,
  };

  const extras: ExtrasProps = { toastMsg, tip, launchUi, setLaunchUi, ram, setRam, startLaunch, upd, setUpd, job };
  return (
    <Ctx.Provider value={ctx}>
      <TitleBar />
      <LoadingScreen done={booted} />
      <Notice lines={notice} onClose={() => setNotice([])} />
      <CreateModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onImport={() => {
          setCreateOpen(false);
          setImportOpen(true);
        }}
      />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
      <InstanceEditor x={editInst ? (byId(editInst) ?? null) : null} onClose={() => setEditInst(null)} />
      <EventEditor id={editEvent} onClose={() => setEditEvent(null)} />
      <DeleteConfirm />
      <DiscordAsk
        open={discordAsk && !upd}
        onAnswer={(on) => {
          setDiscordAsk(false);
          setDiscord(on, true);
        }}
      />
      <Gifts hold={!booted || createOpen || importOpen || !!editInst || !!editEvent || !!upd || discordAsk || !!ram || launchUi.box || !!prep} />
      <Shell dnd={dnd} onClick={onClick} mainRef={mainRef} setTip={setTip} extras={extras} />
    </Ctx.Provider>
  );
}

interface ExtrasProps {
  toastMsg: string | null;
  tip: { text: string; el: HTMLElement } | null;
  launchUi: LaunchUi;
  setLaunchUi: (f: (l: LaunchUi) => LaunchUi) => void;
  ram: { id: string; name: string; ram: number } | null;
  setRam: (r: null) => void;
  startLaunch: (ram: number, repair: boolean) => void;
  upd: Extract<UpdateCheck, { state: "available" }> | null;
  setUpd: (u: null) => void;
  job: RefObject<string | null>;
}

function Shell({
  dnd,
  onClick,
  mainRef,
  setTip,
  extras: p,
}: {
  dnd: Record<string, (e: DragEvent) => void>;
  onClick: (e: RMouseEvent<HTMLDivElement>) => void;
  mainRef: RefObject<HTMLElement | null>;
  setTip: (t: { text: string; el: HTMLElement } | null) => void;
  extras: ExtrasProps;
}) {
  const { ui, pref, nav, inst } = useApp();
  const bars = useBarsModel();
  const gaps = gapsOf(pref);
  const skin = useActiveSkin();
  // format « Remplissage » : l'image de l'instance choisie couvre toute la fenêtre (accueil seulement)
  const hl = homeList(inst);
  const hb = ui.view === "home" ? homeBg(hl.find((x) => x.id === ui.sel) ?? hl[0], bgFmtOf(pref)) : null;
  const fill = hb?.url && hb.fmt === "fill" ? hb.url : null;
  const rootRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const lastTip = useRef("");
  if (p.tip) lastTip.current = p.tip.text;
  // le bloc flottant (cloche, téléchargements, profil) recouvre le haut à droite de la page :
  // on réserve sa largeur aux en-têtes de page pour que leurs boutons restent visibles.
  // La place réservée est mesurée sur chaque en-tête (pas sur la fenêtre) : une page moins large que la fenêtre
  // n'est réduite que de ce qui passe vraiment sous le bloc.
  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const pf = rootRef.current?.querySelector<HTMLElement>(".pfloat") ?? null;
    const heads = () => [...main.querySelectorAll<HTMLElement>(":scope > .view > .vhead:first-child, :scope > .rl-maint:first-child, .ipage > .ipage-head:first-child")];
    const upd = () => {
      const r = pf?.getBoundingClientRect();
      for (const h of heads()) {
        // page d'instance : en-tête décalé sous le bloc (le réduire écraserait le titre et les boutons) ;
        // autres pages : place réservée à droite. La marge intérieure ne change pas le cadre : mesure stable.
        const top = h.classList.contains("ipage-head");
        const b = h.getBoundingClientRect();
        const over = r && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
        const need = !over ? 0 : top ? Math.ceil(r.bottom - b.top + 12) : Math.ceil(b.right - r.left + 10);
        const v = need > 0 ? `${need}px` : "";
        if (top) {
          if (h.style.paddingTop !== v) h.style.paddingTop = v;
        } else if (h.style.paddingRight !== v) h.style.paddingRight = v;
      }
    };
    upd();
    if (!pf) return;
    const ro = new ResizeObserver(upd);
    ro.observe(pf);
    ro.observe(main);
    for (const h of heads()) ro.observe(h);
    return () => ro.disconnect();
  });
  const cls = [
    "app",
    ui.view === "home" ? "on-home" : "",
    bars.pf ? "pf" : "",
    bars.dock ? `dk-${bars.dock}` : "",
    pref.style === "lg" ? "lg" : "",
    pref.bg === "plain" ? "bg-plain" : "",
    pref.bg === "flat" ? "bg-flat" : "",
    fill ? "bg-fill" : "",
    skin ? `has-skin${skin.manifest.followsTheme ? " skin-theme" : ""}${skin.season ? " skin-season" : ""}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  useSkinVars(skin, pref.style, rootRef);
  useSkinMotion(skin, ui.view, mainRef);
  const showTip = (b: HTMLElement | null) => {
    if (b && b.dataset["tip"]) setTip({ text: b.dataset["tip"], el: b });
  };
  // Info-bulle des barres : placée à côté du bouton, dans la fenêtre
  useLayoutEffect(() => {
    const tip = tipRef.current;
    const host = rootRef.current;
    const b = p.tip?.el;
    if (!tip || !b || !host) return;
    const bar = b.closest(".bar,.dock");
    const ar = host.getBoundingClientRect();
    const r = b.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let x: number;
    let y: number;
    if (!bar) {
      x = r.right - ar.left - tr.width;
      y = r.bottom - ar.top + 8;
    } else {
      const vert = bar.classList.contains("v");
      const right = vert && r.left - ar.left > ar.width / 2;
      const bottom = !vert && r.top - ar.top > ar.height / 2;
      if (vert) {
        y = r.top - ar.top + r.height / 2 - tr.height / 2;
        x = right ? r.left - ar.left - tr.width - 10 : r.right - ar.left + 10;
      } else {
        x = r.left - ar.left + r.width / 2 - tr.width / 2;
        y = bottom ? r.top - ar.top - tr.height - 10 : r.bottom - ar.top + 10;
      }
    }
    x = Math.max(6, Math.min(x, ar.width - tr.width - 6));
    y = Math.max(6, Math.min(y, ar.height - tr.height - 6));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  });
  return (
    <div
      ref={rootRef}
      className={cls}
      id="appRoot"
      style={{ ["--nb" as string]: `${(nav.size && BARSIZES[nav.size] ? BARSIZES[nav.size]! : BARSIZES["m"]!).b}px`, ["--gap-main" as string]: `${gaps.main}px`, ["--gap-dock" as string]: `${gaps.dock}px`, ["--gap-util" as string]: `${gaps.util}px`, gridTemplateColumns: bars.grid[0], gridTemplateRows: bars.grid[1], gridTemplateAreas: bars.grid[2] }}
      onClick={onClick}
      {...dnd}
    >
      <div className="bg" aria-hidden="true" style={fill ? { backgroundImage: `linear-gradient(90deg, rgba(8,9,14,.78), rgba(8,9,14,.25)), url("${fill}")` } : undefined}>
        {fill ? null : <SkinLayers skin={skin} />}
        {fill || skin || pref.bg === "flat" || ui.view === "home" ? null : <LiveScene seed="fond" embers />}
      </div>
      <div
        id="bars"
        style={{ display: "contents" }}
        onMouseOver={(e) => showTip((e.target as HTMLElement).closest<HTMLElement>("[data-tip]"))}
        onMouseOut={(e) => {
          if ((e.target as HTMLElement).closest("[data-tip]")) setTip(null);
        }}
        onFocus={(e) => showTip((e.target as HTMLElement).closest<HTMLElement>("[data-tip]"))}
        onBlur={() => setTip(null)}
      >
        {bars.node}
      </div>
      <main className="main" id="main" ref={mainRef}>
        <MaintenanceBanner />
        <VersionBanner />
        {SECTION_ORDER.map((v) => (
          <section key={v} className="view" id={`v-${v}`} data-a={`v-${v}`} data-name={SECTION_NAMES[v]} hidden={ui.view !== v}>
            {ui.view === v ? <ViewBody skinOn={!!skin} v={v} /> : null}
          </section>
        ))}
      </main>
      
      <div className="overlay lightbox" id="shotOv" hidden data-a="m-shot" data-name="Capture">
        <div className="modal" role="dialog" aria-modal="true" id="shotModal"></div>
      </div>
      <LaunchBox
        st={p.launchUi}
        onClose={() => p.setLaunchUi((l) => ({ ...l, box: false }))}
        onAnswer={(force) => {
          if (p.job.current) void window.wecraft.launch.answer(p.job.current, force);
        }}
      />
      <SkinSound skin={skin} launch={p.launchUi.error ? null : (p.launchUi.status?.phase ?? null)} busy={p.launchUi.box} />
      <UpdateDialog check={p.upd} onClose={() => p.setUpd(null)} />
      <RamDialog open={!!p.ram} name={p.ram?.name ?? ""} ram={p.ram?.ram ?? 4} onCancel={() => p.setRam(null)} onGo={p.startLaunch} />
      <Drawer />
      <Pop />
      <div className="toast" id="toast" hidden={!p.toastMsg} role="status">
        {p.toastMsg ?? ""}
      </div>
      <div className="tip" id="tip" hidden={!p.tip} ref={tipRef}>
        {lastTip.current}
      </div>
    </div>
  );
}

function AddContent() {
  const { ui } = useApp();
  return <Discover key={ui.page ?? ""} forInst={ui.page ?? ""} />;
}

function ViewBody({ v, skinOn }: { v: View; skinOn: boolean }) {
  const { ui } = useApp();
  if (v === "home") return <Home skinOn={skinOn} />;
  if (v === "instance") return <InstancePage />;
  if (v === "pins") return <PinsPage />;
  if (v === "addcontent") return <AddContent />;
  if (v === "wecraft") return <Wecraft />;
  if (v === "favorites") return <Favorites />;
  if (v === "settings") return <Settings />;
  if (v === "discover") return <Discover />;
  if (v === "relaunch") return <RelaunchEvents />;
  if (v === "news") return <NewsPage />;
  if (v === "live" || v === "welive") return <LivePage />; // WeLive (ex-« Diffusion Partenaires ») : lives et vidéos
  if (v === "quests") return <QuestsPage />;
  if (v === "relink" && ui.rlTab === "stats") return <StatsPage />;
  if (v === "relink" && ui.rlTab === "skins") return <MySkinsPage />;
  if (v === "relink" && ui.rlTab === "grades") return <GradesPage />;
  if (v === "relink" && ui.rlTab === "shop") return <ShopPage />;
  if (v === "relink") return <ProfilePage />;
  const s = SOON[v]!;
  return <Soon title={s.title} sub={s.sub} text={s.text} />;
}
