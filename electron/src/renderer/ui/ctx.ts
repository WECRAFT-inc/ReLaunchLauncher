// État partagé de l'interface (lot E6).
import { createContext, useContext } from "react";
import type { AccountState, ContentExtra, InstalledSkin, ModpackEditInfo, ModpackRoot, RelinkNotification, RelinkState } from "../../shared/api";
import type { Car, HomePref, Inst, InstGroup, NavConfig, Pref, View } from "./model";

/** Modpack en préparation dans Découvrir (lot E7) : création, ou modification d'un WePack existant. */
export interface MpDraft {
  name: string;
  mc: string;
  loader: string;
  selected: ModpackRoot[];
  edit: ModpackEditInfo | null;
  /** Packs de ressources et shaders ajoutés au nouveau WePack (installés après les mods). */
  extras?: ContentExtra[];
}

export interface PopState {
  kind: "group" | "section";
  gid?: string;
  back?: boolean;
  rename?: boolean;
}

export interface Ui {
  view: View;
  sel: string;
  wcSrc: string;
  wcQ: string;
  delId: string | null;
  setTab: string;
  fold: Record<string, boolean>;
  pop: PopState | null;
  popAnchor: string | null;
  drawer: string | null;
  skin: number;
  rlTab: string;
  /** Découvrir : recherche et onglet demandés en ouvrant la page (fenêtre « Créer un WePack »). */
  dq: string;
  dtab: string;
  /** Page d'une instance : identifiant et onglet. */
  page: string | null;
  /** « Ajouter du contenu » : projet Modrinth (slug) à ouvrir directement, depuis la liste des mods de l'instance. */
  proj?: string | null;
  itab: string;
  /** Avantages & Quêtes : event mis en avant (renvoi depuis la fiche d'un event). */
  qEv: string | null;
    /** ReLink : actualité sélectionnée à l'ouverture de la page. */
  newsSel: string | null;
}

export interface AppCtx {
  inst: Inst[];
  hidden: number;
  loaded: boolean;
  byId: (id: string) => Inst | undefined;
  ui: Ui;
  nav: NavConfig;
  pref: Pref;
  car: Car;
  home: HomePref;
  appVer: string;
  defaultRam: number;
  setUi: (patch: Partial<Ui>) => void;
  show: (v: string, opts?: Partial<Ui>) => void;
  reclick: () => void;
  launch: (id: string) => void;
  toggleFav: (id: string) => void;
  togglePin: (id: string) => void;
  /** Modifie la navigation (copie), l'enregistre ; `flip` : clé de la ligne déplacée (animation). */
  editNav: (fn: (n: NavConfig) => void, opts?: { pins?: boolean; flip?: string }) => void;
  applyPreset: (k: string) => void;
  editPref: (fn: (p: Pref) => void) => void;
  editCar: (fn: (c: Car) => void) => void;
  editHome: (fn: (h: HomePref) => void) => void;
  setSkin: (s: string) => void;
  toast: (m: string, ms?: number) => void;
  toggleDrawer: (k: string) => void;
  askDelete: (id: string) => void;
  confirmDelete: () => void;
  checkUpdates: (manual: boolean) => void;
  setDefaultRam: (r: number) => void;
  openDataDir: () => void;
  mp: MpDraft;
  setMp: (fn: (d: MpDraft) => MpDraft) => void;
  editModpack: (id: string) => void;
  refreshInstances: () => void;
  /** Statut Discord activé (réglage partagé avec la version Python). */
  discordOn: boolean;
  /** Groupes d'instances de la page WeCraft (affichage seulement). */
  groups: InstGroup[];
  setGroups: (fn: (g: InstGroup[]) => InstGroup[]) => void;
  /** Range l'instance dans « Inactives » (groupe créé s'il n'existe pas) ou l'en sort. */
  toggleInactive: (id: string) => void;
  openInstance: (id: string, tab?: string) => void;
  /** Service ReLink : dernier état connu (null avant la première lecture). */
  relink: RelinkState | null;
  refreshRelink: (force?: boolean) => void;
  notifs: RelinkNotification[];
    /** Ferme une notification ReLink. */
  dismissNotif: (id: string) => void;
  /** Identifiants déjà vus (actualités et notifications), gardés sur ce PC. */
  seen: Set<string>;
  markSeen: (ids: string[]) => void;
  /** Skins installés et skin appliqué (clé, ou null = Classique). */
  skins: InstalledSkin[];
  reloadSkins: () => void;
  /** Compte ReLink (null tant qu'il n'est pas lu). */
  account: AccountState | null;
  setAccount: (a: AccountState) => void;
  /** Relit l'état du compte ReLink dans le processus principal (session perdue, connexion faite ailleurs…). */
  syncAccount: () => void;
  /** Rejoindre un ami : lance l'instance (event ou modpack) où il joue, si tu l'as. */
  joinFriend: (friendId: string) => void;
  /** « Jouer » (event) ou « Rejoindre » (serveur) : installe ou met à jour le modpack si besoin, lance le jeu, s'y connecte. */
  playRelaunch: (kind: "event" | "server", id: string) => void;
  /** Installation en cours pour « Jouer » (« event:<id> »), et son avancement (0 à 1, ou null). */
  prep: { key: string; part: number | null } | null;
}

export const Ctx = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("Contexte de l'interface absent");
  return c;
}
