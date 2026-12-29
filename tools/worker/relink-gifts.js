// ── Cadeaux (ReLaunch) ───────────────────────────────────────────────────────────────────────────────────
// À coller dans le Worker relink-auth JUSTE AVANT la ligne « const ROUTES = [ » suivie de « ...RL_GRADE_ROUTES, »
// (donc APRÈS le module des grades), puis ajouter « ...RL_GIFT_ROUTES, » comme TOUTE PREMIÈRE entrée du tableau.
// Voir docs/CADEAUX.md.
//
// Quand l'équipe offre quelque chose depuis le panel, la route d'origine l'attribue comme avant ; ce module note
// en plus un « cadeau » que le launcher montre avec une animation, une seule fois. L'attribution ne dépend jamais
// de l'ouverture : le joueur possède déjà ce qu'on lui a donné.
// Corps accepté en plus sur les routes « offrir » : "gift": { "from": "Rexi", "message": "GG" }, ou "gift": false (aucune animation).
// Table créée toute seule : launcher_gifts.

const RL_GIFT_FROM = 'L’équipe ReLaunch';
const rlGiftSchemaByDb = new WeakMap();
function rlEnsureGiftSchema(env) {
  const db = env.relinkdb;
  let promise = rlGiftSchemaByDb.get(db);
  if (!promise) {
    promise = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS launcher_gifts (
        id TEXT PRIMARY KEY, discord_id TEXT NOT NULL, kind TEXT NOT NULL, ref_id TEXT NOT NULL, name TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '', amount INTEGER NOT NULL DEFAULT 1, sender TEXT NOT NULL, message TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, opened_at TEXT)`),
      db.prepare('CREATE INDEX IF NOT EXISTS launcher_gifts_player ON launcher_gifts (discord_id, opened_at)'),
    ]);
    rlGiftSchemaByDb.set(db, promise);
    promise.catch(() => rlGiftSchemaByDb.delete(db));
  }
  return promise;
}
const rlGiftText = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

async function rlGiftAdd(env, players, gift, body) {
  if (!players.length) return;
  await rlEnsureGiftSchema(env);
  const db = env.relinkdb, now = new Date().toISOString();
  const from = rlGiftText(body.gift?.from, 40) || RL_GIFT_FROM, message = rlGiftText(body.gift?.message, 140);
  await db.batch(players.map(p => db.prepare(`INSERT INTO launcher_gifts (id, discord_id, kind, ref_id, name, detail, amount, sender, message, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), String(p), gift.kind, String(gift.ref), rlGiftText(gift.name, 80) || 'Cadeau', gift.detail || '', gift.amount || 1, from, message, now)));
}

/**
 * Enveloppe une route « offrir ». `make` reçoit la réponse d'origine et renvoie { players, kind, ref, name, detail?, amount? } ou null.
 * `before` (facultatif) lit l'état d'avant, pour ne pas refêter ce que le joueur avait déjà.
 */
const rlGiftWrap = (handler, make, before) => async (request, env, origin, ...params) => {
  const copy = request.clone();
  const body = (await readJson(copy)) || {};
  let had = null;
  if (before && body.gift !== false) try { had = await before(env, body, params); } catch { /* tant pis : cadeau montré */ }
  const res = await handler(request, env, origin, ...params);
  if (!res.ok || body.gift === false) return res;
  try {
    const g = await make({ env, body, params, had, data: await res.clone().json() });
    if (g) await rlGiftAdd(env, g.players, g, body);
  } catch (e) { console.error('[gifts]', e); } // déjà attribué : seule l'animation manquera
  return res;
};

const rlGiftSkin = rlGiftWrap(launcherRouteCollection('skins', 'grant'), async ({ env, params, had, data }) => {
  const player = data.grant?.discordId;
  if (!player || had) return null;
  const skin = await launcherGetRecord(env, 'skins', params[0]);
  return { players: [player], kind: 'skin', ref: params[0], name: skin?.n };
}, async (env, body, params) => {
  const p = await launcherResolvePlayer(env, body.player);
  return p ? env.relinkdb.prepare(`SELECT 1 AS x FROM launcher_records WHERE collection = 'skin_grants' AND json_extract(data, '$.skinId') = ? AND json_extract(data, '$.discordId') = ? LIMIT 1`).bind(params[0], p.discord_id).first() : null;
});

const rlGiftGrade = rlGiftWrap(rlGradesAdminGrant, async ({ env, params, data }) => {
  const g = await rlGradeGet(env, params[0]), players = new Set();
  for (const p of data.granted || []) {
    const r = await env.relinkdb.prepare('SELECT discord_id FROM users WHERE discord_id = ?1 OR pseudo = ?1 COLLATE NOCASE OR minecraft_username = ?1 COLLATE NOCASE LIMIT 2').bind(p).all();
    if (r.results?.length === 1) players.add(r.results[0].discord_id);
  }
  return g ? { players: [...players], kind: 'grade', ref: g.id, name: g.name } : null;
});

// Éclats : seulement si le panel le demande (« gift » présent) ; une correction ou un script reste silencieux
const rlGiftEclats = rlGiftWrap(handleAdminGrantEclats, async ({ body, data }) =>
  body.gift && data.amount > 0 ? { players: [data.discord_id], kind: 'eclats', ref: 'eclats', name: 'Éclats', amount: data.amount } : null);

const rlGiftShop = rlGiftWrap(handleAdminGrantShopItem, async ({ env, params, data }) => {
  const it = await env.relinkdb.prepare('SELECT category FROM shop_items WHERE id = ?').bind(params[0]).first();
  return { players: [data.discord_id], kind: 'shop', ref: params[0], name: data.item, detail: it?.category || '', amount: data.quantity };
});

const rlGiftCosmetic = rlGiftWrap(handleAdminRelinkedCosmeticGrant, async ({ env, body, params, had }) => {
  if (had) return null;
  const c = await env.relinkdb.prepare('SELECT name, rarity FROM relinked_cosmetics WHERE id = ?').bind(params[0]).first();
  return { players: [body.discordId], kind: 'cosmetic', ref: params[0], name: c?.name, detail: c?.rarity || '' };
}, async (env, body, params) => env.relinkdb.prepare('SELECT 1 AS x FROM relinked_cosmetic_owned WHERE discord_id = ? AND cosmetic_id = ?').bind(String(body.discordId || ''), params[0]).first());

// ── joueur ──
/** GET /launcher/me/gifts : cadeaux pas encore ouverts, du plus ancien au plus récent. */
async function rlGiftsMe(request, env, origin) {
  const payload = await requireAuth(request, env, origin);
  if (payload instanceof Response) return payload;
  try {
    await rlEnsureGiftSchema(env);
    const db = env.relinkdb, id = payload.discord_id, gifts = [];
    const rows = await db.prepare('SELECT * FROM launcher_gifts WHERE discord_id = ? AND opened_at IS NULL ORDER BY created_at LIMIT 20').bind(id).all();
    for (const r of rows.results || []) {
      let image = null;
      // retiré entre-temps par l'administration : on n'annonce pas ce que le joueur n'a plus
      if (r.kind === 'grade') {
        const own = await db.prepare('SELECT g.data FROM grade_grants o JOIN grades g ON g.id = o.grade_id WHERE o.discord_id = ? AND o.grade_id = ? AND o.revoked = 0').bind(id, r.ref_id).first();
        if (!own) continue;
        image = launcherParseJson(own.data, 'grade')?.image || null;
      } else if (r.kind === 'skin') {
        const own = await db.prepare(`SELECT 1 AS x FROM launcher_records WHERE collection = 'skin_grants' AND json_extract(data, '$.skinId') = ? AND json_extract(data, '$.discordId') = ? LIMIT 1`).bind(r.ref_id, id).first();
        if (!own) continue;
      }
      gifts.push({ id: r.id, kind: r.kind, ref: r.ref_id, name: r.name, detail: r.detail, amount: r.amount, from: r.sender, message: r.message, image, at: r.created_at });
    }
    return json({ gifts }, 200, origin);
  } catch (e) { return internalError(e, origin, 'gifts_me'); }
}
/** POST /launcher/me/gifts/:id/open : cadeau ouvert, il ne sera plus montré. */
async function rlGiftOpen(request, env, origin, giftId) {
  const payload = await requireAuth(request, env, origin);
  if (payload instanceof Response) return payload;
  try {
    await rlEnsureGiftSchema(env);
    await env.relinkdb.prepare('UPDATE launcher_gifts SET opened_at = ? WHERE id = ? AND discord_id = ? AND opened_at IS NULL').bind(new Date().toISOString(), giftId, payload.discord_id).run();
    return json({ ok: true }, 200, origin);
  } catch (e) { return internalError(e, origin, 'gift_open'); }
}

const RL_GIFT_ROUTES = [
  ['GET',  '/launcher/me/gifts',         rlGiftsMe],
  ['POST', /^\/launcher\/me\/gifts\/([0-9a-f-]{36})\/open$/, rlGiftOpen],
  ['POST', /^\/admin\/launcher-skins\/([A-Za-z0-9_-]+)\/grant$/, rlGiftSkin],
  ['POST', /^\/admin\/grades\/([a-z0-9][a-z0-9-]{1,59})\/grant$/, rlGiftGrade],
  ['POST', '/admin/eclats/grant',        rlGiftEclats],
  ['POST', /^\/admin\/shop\/(\d+)\/grant$/, rlGiftShop],
  ['POST', /^\/admin\/relinked\/cosmetics\/([a-z0-9][a-z0-9_-]{1,47})\/grant$/, rlGiftCosmetic],
];
