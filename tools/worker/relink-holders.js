// ── Qui possède quoi (panel ReLaunch) ────────────────────────────────────────────────────────────────────
// À coller dans le Worker relink-auth JUSTE AVANT la ligne « const ROUTES = [ » suivie de « ...RL_GIFT_ROUTES, »
// (donc APRÈS le module des cadeaux), puis ajouter « ...RL_HOLDER_ROUTES, » comme TOUTE PREMIÈRE entrée du tableau.
// Voir docs/CADEAUX.md.
//
// GET    /admin/launcher-skins/holders          joueurs qui ont chaque skin du launcher
// GET    /admin/grades/holders                  joueurs qui ont chaque grade
// POST   /admin/launcher-skins/:id/grant        accepte en plus { players: [...] } (100 au plus), comme les grades
// DELETE /admin/launcher-skins/:id/grants/:id   retire un skin à un joueur (identifiant Discord)
// Aucune table : tout est lu dans skin_grants et grade_grants.

const RL_HOLDERS_MAX = 5000;

/** Un joueur par ligne et par skin, même s'il l'a eu de deux façons ; un achat prime, car il a été payé. */
const rlHoldersSkins = rlGradeAdmin(async (request, env, origin) => {
  const rows = await env.relinkdb.prepare(`SELECT json_extract(r.data, '$.skinId') AS ref, json_extract(r.data, '$.discordId') AS player, json_extract(r.data, '$.player') AS typed,
      json_extract(r.data, '$.source') AS via, COALESCE(json_extract(r.data, '$.createdAt'), r.created_at) AS at, u.pseudo, u.minecraft_username AS mc
    FROM launcher_records r LEFT JOIN users u ON u.discord_id = json_extract(r.data, '$.discordId')
    WHERE r.collection = 'skin_grants' ORDER BY at DESC LIMIT ?`).bind(RL_HOLDERS_MAX).all();
  const by = new Map();
  for (const { typed, ...r } of rows.results || []) {
    const key = `${r.ref} ${r.player}`, old = by.get(key);
    if (!old) by.set(key, { ...r, pseudo: r.pseudo || typed || null });
    else if (r.via === 'shop') old.via = 'shop';
  }
  return json({ holders: [...by.values()] }, 200, origin);
});
const rlHoldersGrades = rlGradeAdmin(async (request, env, origin) => {
  const rows = await env.relinkdb.prepare(`SELECT r.grade_id AS ref, r.discord_id AS player, r.source AS via, r.earned_at AS at, u.pseudo, u.minecraft_username AS mc
    FROM grade_grants r LEFT JOIN users u ON u.discord_id = r.discord_id WHERE r.revoked = 0 ORDER BY r.earned_at DESC LIMIT ?`).bind(RL_HOLDERS_MAX).all();
  // « code:… » : lot d'où vient le code, inutile au panel
  return json({ holders: (rows.results || []).map(r => ({ ...r, via: String(r.via).split(':')[0] })) }, 200, origin);
});

/** Don à plusieurs joueurs. Sans « players », la route d'origine (un joueur) répond comme avant. */
async function rlHoldersGrantSkin(request, env, origin, id) {
  const body = await readJson(request.clone());
  if (!Array.isArray(body?.players)) return rlGiftSkin(request, env, origin, id);
  return rlHoldersGrantMany(request, env, origin, id);
}
const rlHoldersGrantMany = rlGradeAdmin(async (request, env, origin, id) => {
  const body = await readJson(request), db = env.relinkdb, granted = [], already = [], unknown = [], ambiguous = [];
  const skin = await launcherGetRecord(env, 'skins', id);
  if (!skin) return json({ error: 'Skin introuvable' }, 404, origin);
  const players = [...new Set(body.players.filter(p => typeof p === 'string' && p.trim()).map(p => p.trim().slice(0, 64)))];
  if (!players.length || players.length > 100) return json({ error: 'Indique 1 à 100 joueurs.' }, 400, origin);
  const own = await db.prepare(`SELECT json_extract(data, '$.discordId') AS d FROM launcher_records WHERE collection = 'skin_grants' AND json_extract(data, '$.skinId') = ?`).bind(id).all();
  const have = new Set((own.results || []).map(r => r.d));
  const now = new Date().toISOString(), actorId = await auditActorId(request, env), ids = [], st = [];
  const reason = rlGiftText(body.reason, 500) || 'Offert depuis le panel';
  for (const p of players) {
    const r = await db.prepare('SELECT discord_id FROM users WHERE discord_id = ?1 OR pseudo = ?1 COLLATE NOCASE OR minecraft_username = ?1 COLLATE NOCASE LIMIT 2').bind(p).all();
    const hit = r.results || [];
    if (hit.length !== 1) { (hit.length ? ambiguous : unknown).push(p); continue; }
    const d = hit[0].discord_id;
    if (have.has(d)) { already.push(p); continue; }
    have.add(d); ids.push(d); granted.push(p);
    const grantId = `staff_${id}_${d}`.slice(0, 100);
    st.push(db.prepare('INSERT OR IGNORE INTO launcher_records (collection, id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind('skin_grants', grantId, JSON.stringify({ id: grantId, skinId: id, discordId: d, player: p, source: 'staff', reason, createdAt: now, actorId }), now, now));
  }
  if (st.length) {
    await db.batch(st);
    await writeAuditLog(env, { actorType: 'user', actorId, action: 'relaunch.skin.grant', resourceType: 'launcher_skin', resourceId: id, service: 'relaunch', before: null, after: { granted, reason } });
    // déjà attribué : si l'annonce échoue, seule l'animation manquera
    if (body.gift !== false) await rlGiftAdd(env, ids, { kind: 'skin', ref: id, name: skin.n || skin.name }, body).catch(e => console.error('[gifts]', e));
  }
  return json({ ok: true, granted, already, unknown, ambiguous }, 200, origin);
});
/** Retire toutes les attributions de ce skin au joueur. Les Éclats d'un achat ne sont pas rendus. */
const rlHoldersUngrantSkin = rlGradeAdmin(async (request, env, origin, id, player) => {
  const r = await env.relinkdb.prepare(`DELETE FROM launcher_records WHERE collection = 'skin_grants' AND json_extract(data, '$.skinId') = ? AND json_extract(data, '$.discordId') = ?`).bind(id, player).run();
  if (!r.meta?.changes) return json({ error: 'Ce joueur n’a pas ce skin.' }, 404, origin);
  await writeAuditLog(env, { actorType: 'user', actorId: await auditActorId(request, env), action: 'relaunch.skin.ungrant', resourceType: 'launcher_skin', resourceId: id, service: 'relaunch', before: { player }, after: null });
  return json({ ok: true }, 200, origin);
});

const RL_HOLDER_ROUTES = [
  ['GET',    '/admin/launcher-skins/holders', rlHoldersSkins],
  ['GET',    '/admin/grades/holders',         rlHoldersGrades],
  ['POST',   /^\/admin\/launcher-skins\/([A-Za-z0-9_-]+)\/grant$/, rlHoldersGrantSkin],
  ['DELETE', /^\/admin\/launcher-skins\/([A-Za-z0-9_-]+)\/grants\/(\d{5,25})$/, rlHoldersUngrantSkin],
];
