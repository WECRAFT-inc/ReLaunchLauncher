// Couleurs et textes d'une carte cadeau (sans affichage : testé à part).
import type { Gift } from "../../shared/api";

type Duo = readonly [string, string];
const COL: Record<string, Duo> = {
  money: ["#53c9b6", "#c6d77a"],
  badge: ["#8a1f3d", "#d4486a"],
  skin: ["#0f5f73", "#22a9c4"],
  pack: ["#4a1f7a", "#c04fa8"],
  vip: ["#3b2a06", "#976e10"],
  common: ["#bceae4", "#a2caf5"],
  special: ["#25aa96", "#60c96c"],
  uncommon: ["#25aa96", "#60c96c"],
  rare: ["#ff4d3a", "#ff7a47"],
  epic: ["#6272d2", "#22a488"],
  legendary: ["#ffc855", "#ffa350"],
};
const ECLATS: readonly [number, Duo][] = [
  [1000, ["#25aa96", "#60c96c"]],
  [500, ["#43b3d5", "#176dba"]],
  [250, ["#3c54bd", "#9b64d9"]],
  [100, ["#110f3e", "#28279f"]],
  [0, ["#ff4d3a", "#ff7a47"]],
];

export interface CardLook {
  colors: Duo;
  title: string;
  /** Petite ligne au-dessus du nom. */
  intro: string;
  main: string;
  sub: string;
  foot: string;
}
/** Couleurs et textes de la carte selon le cadeau. */
export function cardLook(g: Pick<Gift, "kind" | "name" | "detail" | "amount">, t: (fr: string) => string = (x) => x): CardLook {
  const base = { title: t("Carte cadeau"), intro: t("Tu as reçu :") };
  const many = g.amount > 1 ? ` × ${g.amount}` : "";
  const later = t("À utiliser quand tu veux sur RELINK !");
  if (g.kind === "eclats") return { ...base, colors: ECLATS.find(([min]) => g.amount >= min)![1], main: `${g.amount} ${t("Éclats")}`, sub: later, foot: t("CARTE CADEAU RELINK") };
  if (g.kind === "grade") return { ...base, colors: COL["badge"]!, main: g.name, sub: t("À afficher à côté de ton pseudo !"), foot: t("BADGE RELAUNCH") };
  if (g.kind === "skin") return { ...base, colors: COL["skin"]!, main: g.name, sub: t("Pour changer tout le look de ton launcher !"), foot: t("SKIN RELAUNCH") };
  if (g.kind === "cosmetic") return { ...base, colors: COL[g.detail] ?? COL["common"]!, main: g.name, sub: later, foot: t("ITEM RELINK") };
  if (g.detail === "vip") return { title: t("Bienvenue au club :"), intro: "", colors: COL["vip"]!, main: g.name + many, sub: t("Pour impressionner qui tu veux sur RELINK !"), foot: t("VIP ACCESS RELINK") };
  if (g.detail === "money_ig") return { ...base, colors: COL["money"]!, main: g.name + many, sub: t("À dépenser in game"), foot: t("CARTE CADEAU RELINK") };
  return { ...base, colors: g.detail === "event_item" ? COL["special"]! : COL["pack"]!, main: g.name + many, sub: later, foot: g.detail === "event_item" ? t("ITEM RELINK") : t("PACK RELINK") };
}
