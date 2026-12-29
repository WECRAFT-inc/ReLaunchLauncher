// Carte cadeau dévoilée : même dessin que le générateur de cartes de l'équipe (1748 × 1240), sans case de code.
import type { Gift } from "../../shared/api";
import { FOUNDER, FOUNDER_IMG } from "./founder";
import { cardLook } from "./giftLook";
import { t } from "./i18n";

export const CARD_W = 1748;
export const CARD_H = 1240;
const SCRIPT = "Yellowtail, cursive";
const BIG = "Limelight, serif";
const load = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((ok) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ok(null);
    im.src = src;
  });

/** Dessine la carte. Les images ou polices manquantes n'empêchent pas le reste. */
export async function drawGiftCard(c: HTMLCanvasElement, g: Gift, pseudo: string): Promise<void> {
  const founder = g.kind === "grade" && g.ref === FOUNDER;
  const [phx, logo, badge] = await Promise.all([load("assets/cadeau/phenix.png"), load("assets/cadeau/logo.png"), founder ? load(FOUNDER_IMG) : g.image ? load(g.image) : null, document.fonts.load(`40px Limelight`).catch(() => []), document.fonts.load(`40px Yellowtail`).catch(() => [])]);
  const x = c.getContext("2d");
  if (!x) return;
  c.width = CARD_W;
  c.height = CARD_H;
  const look = cardLook(g, t);
  const txt = (s: string, px: number, y: number, size: number, max: number, font: string) => {
    do x.font = `${size}px ${font}`;
    while (x.measureText(s).width > max && --size > 14);
    x.fillText(s, px, y);
  };
  const lines = (p: readonly (readonly [number, number])[]) => {
    x.beginPath();
    p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
    x.stroke();
  };
  const fit = (im: HTMLImageElement, box: number, cx: number, cy: number) => {
    const k = box / Math.max(im.width, im.height);
    x.drawImage(im, cx - (im.width * k) / 2, cy - (im.height * k) / 2, im.width * k, im.height * k);
  };
  const grad = x.createLinearGradient(0, 0, CARD_W, 0);
  grad.addColorStop(0, look.colors[0]);
  grad.addColorStop(1, look.colors[1]);
  x.fillStyle = grad;
  x.fillRect(0, 0, CARD_W, CARD_H);
  x.fillStyle = "rgba(0,0,0,.2)";
  x.beginPath();
  x.arc(881, 632, 506, 0, 7);
  x.fill();
  if (phx) {
    x.globalAlpha = 0.35;
    fit(phx, 760, 881, 632);
    x.globalAlpha = 1;
  }
  if (logo) fit(logo, 160, 140, 130);
  x.strokeStyle = "#fff";
  x.lineWidth = 13;
  ([[722, 757, 248], [761, 787, 215], [822, 846, 191], [880, 899, 154], [942, 957, 126]] as const).forEach(([a, b, px], i) => lines([[0, a], [px, b], [600 - i * 67, 1250]]));
  ([[1566, 232, 1323], [1599, 315, 1370], [1637, 375, 1430]] as const).forEach(([px, y, end]) => lines([[1760, y + 69], [px, y], [end, 1230]]));
  x.fillStyle = "#fff";
  x.textAlign = "center";
  if (look.intro) {
    txt(look.title, 874, 290, 190, 1100, SCRIPT);
    txt(look.intro, 874, 420, 64, 1000, BIG);
  } else txt(look.title, 874, 330, 170, 1100, SCRIPT);
  if (badge) {
    // grade en pixel art : agrandi sans flou, à la place du sous-titre
    x.imageSmoothingEnabled = founder;
    x.drawImage(badge, 874 - 115, 446, 230, 230);
    x.imageSmoothingEnabled = true;
    txt(look.main, 874, 778, 112, 1000, BIG);
    txt(look.sub, 874, 842, 44, 950, BIG);
  } else {
    txt(look.main, 874, 660, 230, 1120, BIG);
    txt(look.sub, 874, 775, 56, 1050, BIG);
  }
  txt(`${t("Pour")} ${pseudo}`, 874, badge ? 926 : 895, 70, 850, SCRIPT);
  x.beginPath();
  x.roundRect(534, 975, 680, 110, 20);
  x.fill();
  x.fillStyle = "#1b1830";
  txt(`${t("De la part de")} ${g.from}`, 874, 1046, 48, 630, "Manrope, system-ui, sans-serif");
  x.fillStyle = "#fff";
  txt(look.foot, 874, 1190, 38, 900, "Manrope, system-ui, sans-serif");
}
