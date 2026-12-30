// Paysages en pixels : image par défaut d'une instance, d'un event ou d'une vidéo qui n'en a pas.
// Un même identifiant donne toujours le même paysage. Aucune image du jeu : tout est dessiné ici.

/** Vignette (16:9) et grand format de l'accueil : même décor, avec plus de ciel et de terrain. */
const SIZES = { thumb: [32, 18], wide: [112, 70] } as const;
export type LandSize = keyof typeof SIZES;

type Deco = "arbre" | "sapin" | "cactus" | "cerisier" | "champignon" | "pilier" | "colonne" | "vague" | "aucun";
export interface Biome {
  /** Ciel, du haut vers l'horizon. */
  sky: [string, string, string];
  /** Soleil ou lune ; null : aucun. */
  sun: string | null;
  far: string;
  near: string;
  top: string;
  soil: string;
  deco: Deco;
  /** Feuillage (ou matière du décor), puis tronc (ou ombre). */
  a: string;
  b: string;
  stars?: boolean;
  /** Ce qui vit dans le décor (scene.ts). */
  life: "oiseaux" | "sable" | "neige" | "lucioles" | "petales" | "braises" | "ender";
  /** Couleur des nuages ; absent : pas de nuages. */
  cloud?: string;
}

export const BIOMES: Biome[] = [
  // plaines
  { sky: ["#6fa9d8", "#8fc0e2", "#b9d9ea"], sun: "#fff3c4", far: "#7fa7a0", near: "#5f8f5a", top: "#6fae45", soil: "#7a5436", deco: "arbre", a: "#3f7a34", b: "#5a3d26", life: "oiseaux", cloud: "#e6f0f5" },
  // désert
  { sky: ["#e0a765", "#ebbd7e", "#f4d7a3"], sun: "#fff1cf", far: "#c98f58", near: "#d6a868", top: "#e6c98a", soil: "#c9a263", deco: "cactus", a: "#4f7f3c", b: "#3c6430", life: "sable" },
  // toundra
  { sky: ["#8fa9bf", "#aec3d3", "#d3dfe6"], sun: "#ffffff", far: "#8ba0b0", near: "#a9bcc8", top: "#eef4f6", soil: "#7b5f4c", deco: "sapin", a: "#3d5f55", b: "#4a3629", life: "neige", cloud: "#e4ebef" },
  // taïga au crépuscule
  { sky: ["#3a3550", "#7a4a58", "#d5784a"], sun: "#ffd08a", far: "#46384c", near: "#33384a", top: "#3f6244", soil: "#4a3428", deco: "sapin", a: "#24433a", b: "#2f211a", life: "lucioles", cloud: "#8d5a60" },
  // cerisaie
  { sky: ["#9cc3dd", "#c3d9e6", "#f0dfe3"], sun: null, far: "#a9a7bd", near: "#8fb07a", top: "#86b85a", soil: "#7c5638", deco: "cerisier", a: "#eaa3bd", b: "#4b2b33", life: "petales", cloud: "#f3eef0" },
  // canyon
  { sky: ["#c7764a", "#dd9660", "#efc08a"], sun: "#ffe9bd", far: "#9c5236", near: "#b4643c", top: "#c97a44", soil: "#8f4630", deco: "colonne", a: "#a9552f", b: "#7d3b26", life: "sable", cloud: "#f3cfa2" },
  // Nether
  { sky: ["#2a0d0f", "#4a1512", "#7c2616"], sun: null, far: "#3a1212", near: "#561a16", top: "#7a2a20", soil: "#3d1312", deco: "champignon", a: "#c23a22", b: "#e8b27c", life: "braises" },
  // End
  { sky: ["#0f0c16", "#17121f", "#221a2c"], sun: null, far: "#2b2138", near: "#3a2f45", top: "#dfe0a4", soil: "#b9ba84", deco: "pilier", a: "#1a1523", b: "#8a5fa8", stars: true, life: "ender" },
  // océan
  { sky: ["#5c93b8", "#86b3cd", "#bcd6df"], sun: "#fff3c4", far: "#6f93a0", near: "#3f7694", top: "#2f6688", soil: "#234f6e", deco: "vague", a: "#4d86a5", b: "#8cb9cc", life: "oiseaux", cloud: "#d6e6ec" },
  // nuit en forêt
  { sky: ["#0e1626", "#16233a", "#22354e"], sun: "#e8ecf0", far: "#1b2c40", near: "#17303a", top: "#27513a", soil: "#33271f", deco: "arbre", a: "#1b3d2f", b: "#2a1e18", stars: true, life: "lucioles" },
];

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

export const biomeOf = (seed: string): Biome => BIOMES[hash(`${seed}#`) % BIOMES.length]!;
export const landSize = (size: LandSize): readonly [number, number] => SIZES[size];

/** Grille de couleurs, ligne par ligne. */
export function landscape(seed: string, size: LandSize = "thumb"): string[][] {
  const [W, H] = SIZES[size];
  const big = size === "wide";
  let r = hash(seed) || 1;
  const rnd = (): number => {
    r ^= r << 13;
    r >>>= 0;
    r ^= r >>> 17;
    r ^= r << 5;
    r >>>= 0;
    return r / 4294967296;
  };
  for (let i = 0; i < 4; i++) rnd();
  const b = biomeOf(seed);
  const g = Array.from({ length: H }, (_, y) => Array.from({ length: W }, () => b.sky[y < H * 0.27 ? 0 : y < H * 0.5 ? 1 : 2]!));
  const px = (x: number, y: number, c: string): void => {
    if (x >= 0 && x < W && y >= 0 && y < H) g[y]![x] = c;
  };
  if (b.stars) for (let i = 0; i < (big ? 90 : 14); i++) px(Math.floor(rnd() * W), Math.floor(rnd() * H * 0.45), i % 3 ? "#6f7688" : "#d9dde4");
  if (b.sun) {
    const d = big ? 7 : 3;
    const sx = big ? Math.floor(W * (0.5 + rnd() * 0.25)) : 4 + Math.floor(rnd() * 22);
    const sy = big ? 8 + Math.floor(rnd() * 8) : 1 + Math.floor(rnd() * 3);
    for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) px(sx + x, sy + y, b.sun);
  }
  /** Relief en marches, comme un terrain de blocs. */
  const relief = (base: number, amp: number, step: number): number[] => {
    const out: number[] = [];
    let y = base;
    while (out.length < W) {
      const n = step + Math.floor(rnd() * step);
      for (let i = 0; i < n; i++) out.push(y);
      y = Math.max(base - amp, Math.min(base + 1, y + (rnd() < 0.5 ? -1 : 1)));
    }
    return out;
  };
  const far = relief(big ? 38 : 9, big ? 14 : 3, 2);
  const near = relief(big ? 46 : 11, big ? 7 : 2, 3);
  const ground = relief(big ? 56 : 14, big ? 3 : 1, 5);
  for (let x = 0; x < W; x++) {
    for (let y = far[x]!; y < H; y++) px(x, y, b.far);
    for (let y = near[x]!; y < H; y++) px(x, y, b.near);
    for (let y = ground[x]!; y < H; y++) px(x, y, y === ground[x] ? b.top : b.soil);
  }
  const put = (x: number): void => {
    const y = ground[Math.max(0, Math.min(W - 1, x))]!;
    if (b.deco === "arbre" || b.deco === "cerisier") {
      const h = 2 + Math.floor(rnd() * 2);
      for (let i = 1; i <= h; i++) px(x, y - i, b.b);
      for (let dy = 0; dy < 3; dy++) for (let dx = -2; dx <= 2; dx++) if (dy > 0 || Math.abs(dx) < 2) px(x + dx, y - h - 3 + dy, b.a);
    } else if (b.deco === "sapin") {
      px(x, y - 1, b.b);
      for (let i = 0; i < 3; i++) for (let dx = -(2 - i); dx <= 2 - i; dx++) for (let k = 0; k < 2; k++) if (k === 0 || i < 2) px(x + dx, y - 2 - i * 2 - k, b.a);
    } else if (b.deco === "cactus") {
      for (let i = 1; i <= 4; i++) px(x, y - i, b.a);
      px(x - 1, y - 2, b.a);
      px(x - 1, y - 3, b.b);
      px(x + 1, y - 3, b.a);
    } else if (b.deco === "champignon") {
      for (let i = 1; i <= 3; i++) px(x, y - i, b.b);
      for (let dx = -2; dx <= 2; dx++) px(x + dx, y - 4, b.a);
      for (let dx = -1; dx <= 1; dx++) px(x + dx, y - 5, b.a);
      px(x, y - 4, b.b);
    } else if (b.deco === "pilier") {
      const h = 5 + Math.floor(rnd() * 4);
      for (let i = 1; i <= h; i++) for (let dx = 0; dx < 2; dx++) px(x + dx, y - i, b.a);
      px(x, y - h - 1, b.b);
    } else if (b.deco === "colonne") {
      const h = 3 + Math.floor(rnd() * 4);
      for (let i = 1; i <= h; i++) for (let dx = 0; dx < 3; dx++) px(x + dx, y - i, i % 3 === 0 ? b.b : b.a);
    } else if (b.deco === "vague") {
      for (let dx = 0; dx < 4; dx++) px(x + dx, y + 1 + (x % 2), dx % 3 ? b.a : b.b);
    }
  };
  for (let x = 2 + Math.floor(rnd() * 4); x < W - 1; x += 5 + Math.floor(rnd() * 6)) put(x);
  return g;
}

const cache = new Map<string, string>();

/** Paysage d'un identifiant, en adresse `data:` SVG (quelques Ko). */
export function landscapeUrl(seed: string, size: LandSize = "thumb"): string {
  const [W, H] = SIZES[size];
  const key = `${size}:${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const g = landscape(seed, size);
  const by = new Map<string, string>();
  g.forEach((row, y) => {
    for (let x = 0; x < W; x++) {
      const c = row[x]!;
      let w = 1;
      while (row[x + w] === c) w++;
      by.set(c, `${by.get(c) ?? ""}M${x} ${y}h${w}v1h-${w}z`);
      x += w - 1;
    }
  });
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${W} ${H}' shape-rendering='crispEdges'>${[...by].map(([c, d]) => `<path fill='${c}' d='${d}'/>`).join("")}</svg>`;
  const url = `data:image/svg+xml,${encodeURIComponent(svg).replace(/%20/g, " ").replace(/%3D/g, "=").replace(/%2F/g, "/").replace(/'/g, "%27")}`;
  if (cache.size > 400) cache.clear();
  cache.set(key, url);
  return url;
}
