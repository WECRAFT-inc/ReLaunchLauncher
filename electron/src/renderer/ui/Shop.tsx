// Boutique : articles ReLink (livrés par l'équipe) et skins du launcher, payés en Éclats.
// Les articles se règlent dans le panel admin (Éclats & Boutique) ; prix, stock et débit sont décidés par le Worker.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { RelinkSkin, ShopItem, ShopPurchase, ShopState } from "../../shared/api";
import { useApp } from "./ctx";
import { Ic } from "./Ic";
import { t } from "./i18n";
import { buyable, maxQty } from "./shopRules";

/** Catégories du Worker (SHOP_CATEGORIES), dans l'ordre d'affichage. */
const CATS: Record<string, { l: string; c: string; ic: string }> = {
  skins: { l: "Skins du launcher", c: "#8b7bd8", ic: "paint" },
  vip: { l: "Premium", c: "#d3a23c", ic: "favorites" },
  lootbox: { l: "Lootbox", c: "#c0563f", ic: "mods" },
  event_item: { l: "Objets d'event", c: "#3f9a6b", ic: "quests" },
  money_ig: { l: "Argent en jeu", c: "#3d86b8", ic: "gem" },
  gift_card: { l: "Cartes cadeaux", c: "#b8527f", ic: "shop" },
  other: { l: "Autres", c: "#6b7488", ic: "shop" },
};
const catOf = (c: string) => (Object.hasOwn(CATS, c) ? c : "other");
const STATUS: Record<ShopPurchase["status"], string> = { pending: "En attente de livraison", fulfilled: "Livré", cancelled: "Annulé et remboursé" };

type Ask = { kind: "item"; item: ShopItem } | { kind: "skin"; skin: RelinkSkin };

export function ShopPage() {
  const { account, setAccount, relink, skins, reloadSkins, pref, toast } = useApp();
  const [st, setSt] = useState<ShopState | null>(null);
  const [cat, setCat] = useState("all");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const uid = account?.loggedIn ? (account.user?.id ?? "") : "";
  const eclats = account?.user?.eclats ?? 0;
  const loc = pref.lang === "en" ? "en-GB" : "fr-FR";
  const n = (v: number) => v.toLocaleString(loc);

  const seq = useRef(0);
  const load = useCallback(() => {
    const my = ++seq.current; // une réponse en retard (autre compte, avant l'achat) est ignorée
    return window.wecraft.account.shop().then(
      (r) => {
        if (my === seq.current) setSt((old) => (r.ok || !old?.ok ? r : old)); // coupure passagère : on garde ce qui est affiché
      },
      () => undefined,
    );
  }, []);
  useEffect(() => {
    setSt(null);
    setAsk(null);
    void load();
    if (uid) void window.wecraft.account.refresh().then(setAccount, () => undefined); // solde à jour (gains sur le site, remboursement…)
    const iv = window.setInterval(() => document.visibilityState === "visible" && void load(), 60_000);
    return () => {
      seq.current++;
      window.clearInterval(iv);
    };
  }, [uid, load, setAccount]);
  useEffect(() => {
    if (!ask) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && setAsk(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [ask, busy]);

  const owned = new Set(account?.launcherSkins ?? []);
  const paid = (relink?.data?.skins ?? []).filter((c) => c.unlock.shop > 0);
  const items = st?.items ?? [];
  const cats = Object.keys(CATS).filter((c) => (c === "skins" ? paid.length > 0 : items.some((i) => catOf(i.category) === c)));
  const cur = cats.includes(cat) ? cat : "all";
  const mine = st?.purchases ?? null;

  const open = (a: Ask) => {
    setQty(1);
    setAsk(a);
  };
  const buy = async () => {
    if (!ask || busy) return;
    setBusy(true);
    try {
      const r = ask.kind === "item" ? await window.wecraft.account.buyItem(ask.item.id, qty, ask.item.price * qty) : await window.wecraft.account.buySkin(ask.skin.id);
      if (r.ok) {
        setAccount(r.state);
        if (ask.kind === "skin") {
          const k = await window.wecraft.skins.install(ask.skin.id).catch(() => null);
          if (k?.ok) reloadSkins();
        }
      }
      if (r.message) toast(r.message, 6000);
    } catch {
      toast(t("Action impossible pour le moment."));
    } finally {
      setAsk(null);
      setBusy(false);
      void load();
    }
  };

  const price = (p: number, old?: number | null) => (
    <span className="shp-price" aria-label={`${n(p)} ${t("éclats")}`}>
      <i className="shp-gem" aria-hidden="true"></i>
      {n(p)}
      {old ? <s>{n(old)}</s> : null}
    </span>
  );
  const button = (label: string, off: boolean, act: () => void, a: string, name: string) => (
    <button className="btn sm pri" disabled={off || busy} onClick={act} data-a={a} aria-label={`${label} : ${name}`}>
      {label}
    </button>
  );
  const itemCard = (i: ShopItem) => {
    const c = CATS[catOf(i.category)]!;
    const why = buyable(i, uid ? eclats : null, mine);
    const label = { login: t("Acheter"), ok: t("Acheter"), stock: t("Épuisé"), limit: t("Limite atteinte"), poor: t("Acheter") }[why];
    return (
      <article key={i.id} className="shp-it" data-a={`shop-${i.id}`}>
        <span className="shp-pv" style={{ "--sc": c.c } as CSSProperties}>
          <Ic n={c.ic} />
          {i.oldPrice ? <span className="shp-tag">{`-${Math.round(100 - (100 * i.price) / i.oldPrice)} %`}</span> : null}
        </span>
        <b>{i.pack > 1 ? `${i.name} × ${i.pack}` : i.name}</b>
        {i.desc ? <small>{i.desc}</small> : null}
        {i.left !== null && i.left > 0 ? <small>{`${t("Stock restant")} : ${n(i.left)}`}</small> : null}
        {i.maxPerPlayer !== null ? <small>{`${t("Limite par joueur")} : ${n(i.maxPerPlayer)}`}</small> : null}
        {why === "poor" ? <small>{`${t("Il te manque")} ${n(i.price - eclats)} ${t("éclats")}`}</small> : null}
        <span className="shp-foot">
          {price(i.price, i.oldPrice)}
          {button(label, why !== "ok", () => open({ kind: "item", item: i }), `shop-buy-${i.id}`, i.name)}
        </span>
      </article>
    );
  };
  const skinCard = (c: RelinkSkin) => {
    const has = owned.has(c.id);
    const local = skins.find((k) => k.relinkId === c.id);
    const poor = !!uid && !has && eclats < c.unlock.shop;
    const pic = local?.manifest.background.layers[0];
    return (
      <article key={c.id} className="shp-it" data-a={`shop-${c.id}`}>
        <span className="shp-pv" style={{ "--sc": CATS["skins"]!.c, ...(local && pic ? { backgroundImage: `url("${local.base}${pic.image}")`, backgroundSize: "cover", backgroundPosition: "center" } : {}) } as CSSProperties}>
          {pic ? null : <Ic n="paint" />}
        </span>
        <b>{c.name}</b>
        {c.desc ? <small>{c.desc}</small> : null}
        {poor && c.file ? <small>{`${t("Il te manque")} ${n(c.unlock.shop - eclats)} ${t("éclats")}`}</small> : null}
        <span className="shp-foot">
          {has ? <span className="shp-price">{t("Possédé")}</span> : price(c.unlock.shop)}
          {has ? (
            <button className="btn sm" data-go="relink" data-rl="skins">
              {t("Mes skins")}
            </button>
          ) : (
            // sans fichier publié, le joueur paierait un skin qu'il ne peut pas installer
            button(c.file ? t("Acheter") : t("Bientôt"), !uid || !c.file || poor, () => open({ kind: "skin", skin: c }), `shop-buy-${c.id}`, c.name)
          )}
        </span>
      </article>
    );
  };

  const shownSkins = cur === "all" || cur === "skins" ? paid : [];
  const shownItems = items.filter((i) => cur === "all" || catOf(i.category) === cur).sort((a, b) => cats.indexOf(catOf(a.category)) - cats.indexOf(catOf(b.category)));
  const max = ask?.kind === "item" ? maxQty(ask.item, eclats, mine) : 1;
  const total = ask ? (ask.kind === "item" ? ask.item.price * qty : ask.skin.unlock.shop) : 0;
  const askName = ask ? (ask.kind === "item" ? ask.item.name : ask.skin.name) : "";
  return (
    <>
      <div className="vhead">
        <div>
          <h2>{t("Boutique")}</h2>
          <div className="sub">{t("Skins et articles en Éclats")}</div>
        </div>
      </div>
      <div className="shp-bar">
        <span className="chips">
          {cats.length > 1
            ? ["all", ...cats].map((c) => (
                <button key={c} className="chip" aria-pressed={cur === c ? "true" : "false"} onClick={() => setCat(c)}>
                  {c === "all" ? t("Tout") : t(CATS[c]!.l)}
                </button>
              ))
            : null}
        </span>
        {uid ? (
          <span className="shp-bal" data-a="shop-balance">
            <i className="shp-gem" aria-hidden="true"></i>
            {`${n(eclats)} ${t("éclats")}`}
          </span>
        ) : (
          <button className="btn pri" data-go="settings" data-set="compte">
            {t("Se connecter pour acheter")}
          </button>
        )}
      </div>
      {!st && !paid.length ? (
        <div className="faint">{t("Chargement de la boutique…")}</div>
      ) : shownItems.length + shownSkins.length ? (
        <div className="shp-grid">
          {shownSkins.map(skinCard)}
          {shownItems.map(itemCard)}
        </div>
      ) : null}
      {st && !st.ok ? (
        <div className="card rl-empty" style={{ marginTop: "12px" }}>
          <b>{t("Boutique injoignable")}</b>
          <p className="muted">{st.error}</p>
          <button className="btn sm" style={{ alignSelf: "flex-start" }} onClick={() => void load()}>
            {t("Réessayer")}
          </button>
        </div>
      ) : st && !items.length && !paid.length ? (
        <div className="card rl-empty">
          <b>{t("Rien en vente pour l'instant")}</b>
          <p className="muted">{t("Les prochains articles s'afficheront ici.")}</p>
        </div>
      ) : null}
      {uid && st?.ok ? (
        <>
          <h3 className="shp-h">{t("Mes achats")}</h3>
          {mine === null ? (
            <div className="faint">{t("Tes achats n'ont pas pu être lus.")}</div>
          ) : mine.length ? (
            <ul className="shp-buys">
              {mine.map((p) => (
                <li key={p.id}>
                  <span>
                    <b>{p.quantity > 1 ? `${p.name} × ${p.quantity}` : p.name}</b>
                    {p.at ? <small>{new Date(p.at).toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" })}</small> : null}
                  </span>
                  {p.spent ? price(p.spent) : <span className="shp-price">{t("Offert")}</span>}
                  <span className={`shp-st ${p.status}`}>{t(STATUS[p.status])}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="faint">{t("Aucun achat pour l'instant.")}</div>
          )}
        </>
      ) : null}
      {ask
        ? createPortal(
            <div className="overlay" data-a="shop-confirm">
              <div className="modal" role="dialog" aria-modal="true" aria-labelledby="shpTitle" style={{ width: "min(420px,100%)" }}>
                <header>
                  <h3 id="shpTitle">{`${t("Acheter")} « ${askName} »`}</h3>
                </header>
                <div className="shp-ask">
                  {ask.kind === "item" && max > 1 ? (
                    <div className="shp-qty">
                      {t("Quantité")}
                      <span>
                        <button className="ib" disabled={qty <= 1 || busy} onClick={() => setQty(qty - 1)} aria-label={t("Moins")}>
                          −
                        </button>
                        <output>{qty}</output>
                        <button className="ib" disabled={qty >= max || busy} onClick={() => setQty(qty + 1)} aria-label={t("Plus")}>
                          +
                        </button>
                      </span>
                    </div>
                  ) : null}
                  <dl>
                    <dt>{t("Prix")}</dt>
                    <dd>{`${n(total)} ${t("éclats")}`}</dd>
                    <dt>{t("Il te restera")}</dt>
                    <dd>{`${n(Math.max(0, eclats - total))} ${t("éclats")}`}</dd>
                  </dl>
                  <small className="muted">{ask.kind === "item" ? t("L'équipe livre ton achat ; suis-le dans « Mes achats ».") : t("Le skin s'ajoute tout de suite à « Mes skins ».")}</small>
                </div>
                <div className="mfoot">
                  <button className="btn" autoFocus disabled={busy} onClick={() => setAsk(null)}>
                    {t("Annuler")}
                  </button>
                  <button className="btn pri" disabled={busy || total > eclats} onClick={() => void buy()} data-a="shop-ok">
                    {busy ? t("Achat…") : t("Acheter")}
                  </button>
                </div>
              </div>
            </div>,
            document.querySelector(".app") ?? document.body,
          )
        : null}
    </>
  );
}
