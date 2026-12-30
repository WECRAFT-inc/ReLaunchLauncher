// Icône du prototype rendue comme un vrai <svg> (même balisage que le prototype, constantes du code uniquement).
import type { SVGProps } from "react";
import { IC } from "./icons";

const CAMEL: Record<string, string> = {
  viewBox: "viewBox",
  fill: "fill",
  stroke: "stroke",
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  width: "width",
  height: "height",
};
const parsed = new Map<string, { props: Record<string, string>; inner: string }>();

function parse(name: string): { props: Record<string, string>; inner: string } {
  const hit = parsed.get(name);
  if (hit) return hit;
  const src = IC[name] ?? "";
  const m = /^<svg([^>]*)>([\s\S]*)<\/svg>$/.exec(src);
  const props: Record<string, string> = {};
  if (m) for (const a of m[1]!.matchAll(/([\w-]+)="([^"]*)"/g)) props[CAMEL[a[1]!] ?? a[1]!] = a[2]!;
  const out = { props, inner: m ? m[2]! : "" };
  parsed.set(name, out);
  return out;
}

/** Symboles d'origine (émojis et signes), pour les petites actions : <Ic n="trash" className="ico" />. */
const GLYPH: Record<string, string> = {
  trash: "🗑",
  lock: "🔒",
  settings: "⚙",
  edit: "✎",
  close: "✕",
  check: "✓",
  favorites: "★",
  heart: "♡",
  music: "♪",
  flame: "🔥",
  folder: "📁",
  file: "📄",
  snow: "❄",
  refresh: "↻",
  back: "←",
  moon: "⏾",
  play: "▶",
  pause: "⏸",
  prev: "⏮",
  next: "⏭",
};

export function Ic({ n, ...extra }: { n: string } & SVGProps<SVGSVGElement>) {
  if (extra.className === "ico" && GLYPH[n])
    return (
      <span className="ico-g" aria-hidden="true">
        {GLYPH[n]}
      </span>
    );
  const { props, inner } = parse(n);
  return <svg {...(props as SVGProps<SVGSVGElement>)} {...extra} dangerouslySetInnerHTML={{ __html: inner }} />;
}

/** Un Éclat, la monnaie de ReLink : à afficher à côté de chaque montant. */
export function Eclat() {
  return <img className="eclat" src="assets/eclat.png" alt="" draggable={false} />;
}
