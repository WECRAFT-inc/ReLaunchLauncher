// ── Grades (ReLaunch) ────────────────────────────────────────────────────────────────────────────────────
// À coller dans le Worker relink-auth JUSTE AVANT la ligne « const ROUTES = [ » suivie de « ...EXTRA_ROUTES, »,
// puis ajouter « ...RL_GRADE_ROUTES, » comme TOUTE PREMIÈRE entrée du tableau ROUTES. Voir docs/GRADES.md.
//
// Un grade s'obtient de trois façons (champ « kind ») :
// - code : avec un code de déblocage (même case que les skins), ou offert depuis l'administration ;
// - play : jouer « seconds » secondes entre les jours « from » et « to », inclus, heure de Paris ;
// - age  : compte ReLink créé depuis « months » mois.
// Tout est compté et attribué ici, jamais par le launcher. Le temps de jeu est celui de la série de jours
// (rlRecordPlaySignal) : ce module garde en plus le total de chaque jour.
// Tables créées toutes seules : grades, grade_grants, grade_codes, grade_playdays, grade_equipped.

const RL_GRADE_SEED = [
  {"id": "alpha-testeur", "name": "Alpha Testeur", "desc": "A testé ReLaunch pendant l'alpha.", "kind": "code", "image": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABlElEQVR4XmNgGOmAET0ArCR4/tMyUI69+IJiJ5wDsnhblQfJdl85dIFkPWVHXsAdwoKumxwDKQFMlGimBhhZDrj05AtGoNEtBLBZDgIYiZAQsF52HEXJ0ShLFD5MHlkcl+UgQHEIzDj3BqubYeL4LCcpBJB9hmzp4hu3wQahhwQIELKcJAfAAMjyDCMRDF/jEicESE4D6ADkc5DlyCGBK1qwAYodAALIIQKy3EqMg5DH4YBiB6DnClIBxbmAUkB0CKDHNQzAxGEAlham2+kS5TaiHYAe18i5AlucH3v1g6i0QJIDQADdx+gA5HOQ5cQClNYJrFFCTJuAmEIGHejJ8KA0RkAAJRGCmktebTsYdOwM8HqAWpZjOAAECDmCmpZjdQA+R1DbcpwOwOYIWliO1wHERAc+gC3BYQMES0JYmoiKsiE2ZxFtOQhgdExwAViHJUaBB69DljyAtPvQOyC4AMEQgAGQgSAMsgBbaICCHCQHU0d0cJEDQKHxYVLI/2kWEmB8JETlP7ldOrJdim4hsUE+6AAAX9PbkIDdRSkAAAAASUVORK5CYII="},
  {"id": "beta-testeur", "name": "Bêta Testeur", "desc": "A testé ReLaunch pendant la bêta.", "kind": "code", "image": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABhklEQVR4XmNgGOmAET0AhJTM/tMyUN7dO4ViJ5wDsrhq3gaS7d624xjJei6s6oI7hAVdNzkGUgKYKNFMDTCyHPDq3jWMQMNIA8SCvU32KEqd6w7i1YrNchCgWhTc2LcKpwNwWQ4CJIcAzOcgHyNb+vTIVLCB6CGBz3KyHAADIMs1nMIwfI0sTshyihwA8zEMoIcIMZZT5AB0QKrPYYDkNAAD0jbZKG6AhYhuzHS8uQEdkO0AEMCWBt49uMIgpKBDtCPIdgB6GgD5HGQ5qYBsB6ADUn1O9TRALqAoBEiJa1wApXUCa5QQahPASkBSHSCmpIXSGAEBrE0yUMsInyOILWSQATbLQQCjMgK12dqSAhi8PKywhho1LcfqABDA5QhqW47TAdgcQQvL8ToAX0gQA3DFOTog2CCBRUdCVgox9oIBsZZjzQW4AKzDImXig9chz85sgYceMS4mGAIwAAoJEAZZgC00QL4GycHUEWM5wTSADWCLElKCHB0Q7VJ0gN6HRO/zDRkAANkQyfm03TxSAAAAAElFTkSuQmCC"},
  {"id": "noel-2026", "name": "Noël 2026", "desc": "Jouer 30 minutes entre le 23 et le 26 décembre 2026.", "kind": "play", "from": "2026-12-23", "to": "2026-12-26", "seconds": 1800, "image": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABzElEQVR4XmNgGOmAET0AbLiE/tMyUI58e4diJ5wDsnhRmB/Jdp84dI5kPdNePIE7hAVdNzkGUgKYKNFMDUCxAyLXqFHkDoocALOcWEfc+vIFw7EUOWB5yC2wgTAaH8BmOQhQ5ICOEgUG/RO/wDQ5llPkAJilW1Z8ABuEyxG4fA4DZIUAsmU+EQJww9AdQchyskOgoucBw9tL71BCHcQHicMAMZaT7QCQT4X1hBguWrDBLQTxYSFArOVkOQA5mEEJEAYIpQVcgOQ0gC34QQCUFkDRENRwBadl2ADJDoAFP8zHyAAUDesadGjnAFypHzktgAApjiA6BGCWo1sGAtjSArGOwKiOcQFQ3Je68THIXMIfwpZaDAwMl94xpK57RlRUoLROYI0SYtoEoKz2zgCRDYUuIHIELqDGw4PSGMHIhqDmUtyqTQwWdkZ4XU9KPocBbJaDAEabEATwhQQ1LccIARjAFRLUthynA0AA3RG0sByvA7A5ghSAK87RAcFyABYScV52RNtPrOU4EyE2AOuwuPAg6n9sYM8XSAMFvQOCCxAMAeSECTIUZAG20AD5GiQHUkOs5QTTADaALUpICXJ0gLUcIAag9yFJ8fWgAgBpXeybPdOs6wAAAABJRU5ErkJggg=="},
  {"id": "nouvelle-annee-2027", "name": "Nouvelle Année 2027", "desc": "Jouer 30 minutes entre le 30 décembre 2026 et le 2 janvier 2027.", "kind": "play", "from": "2026-12-30", "to": "2027-01-02", "seconds": 1800, "image": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAB20lEQVR4XuWXv0vDQBTHT3EoGRwcHFLHVqR0EAcRkSJODh2cxFno5uif4dhNcBZnB3EQKR3EQRyKiJ0VcXBwCA5C5B194eVyv96dguAHSntJrt/vfe9dchHivzOlBrDZTvLfDOV6lJU0iwYInx512NobBzV2n4XaZWFkRu0d8ocxTMd0/gmiDYzPKiGyYBu4XVuyCtjOZ9lbpS/bwOrNo1EExOG8Dp04wDYAUBPN3S95LEQ82ACaAMYPx6W2imnkiHcFqcUGI0dx+G62epVr6t0XZ0F6G8CoKVJ0Ig7Qa1wjR4JqAOdcirZ6pTbgKx5cA7TgcGqwMDniQQZs1d6+GojRFu95wp4C1zoHExzYBlSg8LixU6INxIgDXsuQ3gPk+icPoHpXiOfztBgUrH21baNIAHYqe4cDMex/amNW7wP0JgO/bW0kSeZLm5FKAhMT+bDfKW1MXI9cOmIEjlFTOnHtMjQlAQnYCk5NgWISN94HdCYgBZqEOmpo65KwiQOVXTEFN6qwTwypdpe40wCAJlb2P6zVrOIjbpwCCk7H3cmstwFfca8EEHxheXpfthpZnLuX59UXEBPWGtBhmhLOqKMBE68X23marstPo7GTh77SsRNQpwTxjfzP8Q3H3fNTIgZlBwAAAABJRU5ErkJggg=="},
  {"id": "un-an-de-service", "name": "1 an de service", "desc": "Être inscrit depuis 1 an.", "kind": "age", "months": 12, "image": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABYElEQVR4XmNgGOmAET0AnPQ4/tMyUPZd+oFiJ5wDsnjvlgaS7X55YQPJeqJqLsAdwoKumxwDKQFMlGimBhjaDshpuQTGxII7t15gKKVKCIibZRB0AzbLQQAjERIDSPE1COCyHASoEgL4AD7LyXbAlBo9htWbphEMLEKWk+0AEHh5agZFPocBmkQBMT6nmQNIsZyiKMAGSLWcqg4gx3KqlQOhfllgwwrCxLCGDD5A1URoHUN6dU5WSQgqB4gpfokBKK0TWKOEmDYBOXGuoiaB0hjBSISg5pKzTwODuEEAVQoZZIDNcqy5gJAjqOVzvAURLkdQ23K85QC6I2hhOcGCiFB04AO44hwdECwHYI6wDiPc6oEBYi0HAYyOCS4A67A0xUngVAMCdYsg7T70DgguQLQDYABWVhxdhdoeIMXXFAOQI/4/6vh/pEcBjF9ssvhPbpeO5BBADglknxAb5IMOAACTGaxbDEXAOAAAAABJRU5ErkJggg=="},
];

const rlGradeSchemaByDb = new WeakMap();
function rlEnsureGradeSchema(env) {
  const db = env.relinkdb;
  let promise = rlGradeSchemaByDb.get(db);
  if (!promise) {
    promise = (async () => {
      await rlEnsureStreakSchema(env);
      await db.batch([
        db.prepare(`CREATE TABLE IF NOT EXISTS grades (
          id TEXT PRIMARY KEY, data TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
        db.prepare(`CREATE TABLE IF NOT EXISTS grade_grants (
          discord_id TEXT NOT NULL, grade_id TEXT NOT NULL, source TEXT NOT NULL, earned_at TEXT NOT NULL,
          revoked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (discord_id, grade_id))`),
        db.prepare(`CREATE TABLE IF NOT EXISTS grade_codes (
          hash TEXT PRIMARY KEY, grade_id TEXT NOT NULL, batch_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
          hint TEXT NOT NULL, uses INTEGER NOT NULL, uses_left INTEGER NOT NULL, expires_at TEXT,
          revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`),
        db.prepare(`CREATE TABLE IF NOT EXISTS grade_playdays (
          discord_id TEXT NOT NULL, day TEXT NOT NULL, seconds INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (discord_id, day))`),
        db.prepare(`CREATE TABLE IF NOT EXISTS grade_equipped (discord_id TEXT PRIMARY KEY, grade_id TEXT NOT NULL)`),
      ]);
      // Première installation seulement : grades de départ, et temps de jeu déjà compté pour la dernière journée jouée.
      const first = await db.prepare("INSERT OR IGNORE INTO kv_store (key, value, updated_at) VALUES ('grades:seeded', '1', datetime('now'))").run();
      if (first.meta?.changes) {
        const now = new Date().toISOString();
        await db.batch(RL_GRADE_SEED.map((g, i) => {
          const { id, ...data } = g;
          return db.prepare('INSERT OR IGNORE INTO grades (id, data, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, JSON.stringify({ active: true, secret: false, ...data }), i, now, now);
        }));
        const rows = await db.prepare(`SELECT s.discord_id, s.playtime_seconds_today AS seconds, a.last_signal_at FROM streaks s
          JOIN streak_activity a ON a.discord_id = s.discord_id WHERE s.playtime_seconds_today > 0 AND a.last_signal_at > 0
          ORDER BY a.last_signal_at DESC LIMIT 500`).all();
        const st = (rows.results || []).map(r => rlGradeDayStatement(db, r.discord_id, r));
        for (let i = 0; i < st.length; i += 50) await db.batch(st.slice(i, i + 50));
      }
    })();
    rlGradeSchemaByDb.set(db, promise);
    promise.catch(() => rlGradeSchemaByDb.delete(db));
  }
  return promise;
}

/** Total du jour (jamais diminué), d'après la série : { seconds, last_signal_at }. */
function rlGradeDayStatement(db, id, row) {
  return db.prepare(`INSERT INTO grade_playdays (discord_id, day, seconds) VALUES (?, ?, ?)
    ON CONFLICT(discord_id, day) DO UPDATE SET seconds = MAX(seconds, excluded.seconds)`)
    .bind(id, rlParisDate(Number(row.last_signal_at)), Number(row.seconds) || 0);
}
async function rlGradeRecordDay(env, id) {
  const db = env.relinkdb;
  const row = await db.prepare(`SELECT s.playtime_seconds_today AS seconds, a.last_signal_at FROM streaks s
    JOIN streak_activity a ON a.discord_id = s.discord_id WHERE s.discord_id = ?`).bind(id).first();
  if (row && Number(row.last_signal_at) > 0 && Number(row.seconds) > 0) await rlGradeDayStatement(db, id, row).run();
}

function rlGradeParse(row) {
  try { return { ...JSON.parse(row.data), id: row.id }; } catch { return null; }
}
async function rlGradeList(env) {
  const r = await env.relinkdb.prepare('SELECT id, data FROM grades ORDER BY position, created_at').all();
  return (r.results || []).map(rlGradeParse).filter(Boolean);
}
async function rlGradeGet(env, id) {
  const row = await env.relinkdb.prepare('SELECT id, data FROM grades WHERE id = ?').bind(id).first();
  return row ? rlGradeParse(row) : null;
}
/** Attribue un grade ; un grade retiré par l'administration n'est pas redonné automatiquement (temps de jeu, ancienneté). */
async function rlGradeGrant(env, id, gradeId, source) {
  const r = await env.relinkdb.prepare('INSERT OR IGNORE INTO grade_grants (discord_id, grade_id, source, earned_at) VALUES (?, ?, ?, ?)')
    .bind(id, gradeId, source, new Date().toISOString()).run();
  return !!r.meta?.changes;
}

/** Progression d'un joueur, et attribution des grades automatiques atteints. */
async function rlGradeEvaluate(env, id, only = null) {
  const db = env.relinkdb;
  const [grades, grants] = await Promise.all([
    rlGradeList(env),
    db.prepare('SELECT grade_id, earned_at, revoked FROM grade_grants WHERE discord_id = ?').bind(id).all(),
  ]);
  const have = new Map((grants.results || []).map(r => [r.grade_id, r]));
  const out = [];
  for (const g of grades) {
    if (only && g.kind !== only) continue;
    let grant = have.get(g.id) || null, progress = null;
    if (!grant && g.active !== false && g.kind === 'play') {
      const r = await db.prepare('SELECT COALESCE(SUM(seconds), 0) AS s FROM grade_playdays WHERE discord_id = ? AND day >= ? AND day <= ?').bind(id, g.from, g.to).first();
      progress = { value: Math.min(Number(r?.s) || 0, g.seconds), goal: g.seconds, unit: 'seconds' };
    } else if (!grant && g.active !== false && g.kind === 'age') {
      const r = await db.prepare(`SELECT CAST(julianday('now') - julianday(created_at) AS INTEGER) AS d,
        CAST(ROUND(julianday(created_at, ?1) - julianday(created_at)) AS INTEGER) AS goal,
        julianday('now') >= julianday(created_at, ?1) AS done FROM users WHERE discord_id = ?2`).bind(`+${g.months} months`, id).first();
      if (r && r.goal) progress = { value: r.done ? r.goal : Math.max(0, Math.min(r.d, r.goal - 1)), goal: r.goal, unit: 'days' };
    }
    if (progress && progress.value >= progress.goal) {
      await rlGradeGrant(env, id, g.id, g.kind);
      grant = { grade_id: g.id, earned_at: new Date().toISOString(), revoked: 0 };
    }
    out.push({ grade: g, earnedAt: grant && !grant.revoked ? grant.earned_at : null, progress: grant ? null : progress });
  }
  return out;
}

// ── joueur ──
/** GET /launcher/me/grades */
async function rlGradesMe(request, env, origin) {
  const payload = await requireAuth(request, env, origin);
  if (payload instanceof Response) return payload;
  try {
    await rlEnsureGradeSchema(env);
    const id = payload.discord_id, today = rlParisDate();
    await rlGradeRecordDay(env, id);
    const list = await rlGradeEvaluate(env, id);
    const eq = await env.relinkdb.prepare('SELECT grade_id FROM grade_equipped WHERE discord_id = ?').bind(id).first();
    const grades = [];
    for (const { grade: g, earnedAt, progress } of list) {
      if (!earnedAt && (g.active === false || g.secret)) continue; // désactivé ou secret : visible seulement si obtenu
      const window = g.kind === 'play' ? { from: g.from, to: g.to, state: today < g.from ? 'soon' : today > g.to ? 'over' : 'open' } : null;
      grades.push({ id: g.id, name: g.name, desc: g.desc || '', image: g.image || null, kind: g.kind, window, progress, earnedAt });
    }
    return json({ grades, equipped: eq && grades.some(g => g.id === eq.grade_id && g.earnedAt) ? eq.grade_id : null }, 200, origin);
  } catch (e) { return internalError(e, origin, 'grades_me'); }
}

/** PUT /launcher/me/grades  { equipped: id | null } : grade affiché à côté du pseudo (visible par les amis). */
async function rlGradesEquip(request, env, origin) {
  const payload = await requireAuth(request, env, origin);
  if (payload instanceof Response) return payload;
  try {
    await rlEnsureGradeSchema(env);
    const body = await readJson(request), id = payload.discord_id, g = body?.equipped;
    if (g === null) {
      await env.relinkdb.prepare('DELETE FROM grade_equipped WHERE discord_id = ?').bind(id).run();
      return json({ ok: true, equipped: null }, 200, origin);
    }
    if (typeof g !== 'string') return json({ error: 'Grade invalide.' }, 400, origin);
    const own = await env.relinkdb.prepare('SELECT 1 AS ok FROM grade_grants WHERE discord_id = ? AND grade_id = ? AND revoked = 0').bind(id, g).first();
    if (!own) return json({ error: 'Tu n’as pas encore ce grade.' }, 403, origin);
    await env.relinkdb.prepare('INSERT INTO grade_equipped (discord_id, grade_id) VALUES (?, ?) ON CONFLICT(discord_id) DO UPDATE SET grade_id = excluded.grade_id').bind(id, g).run();
    return json({ ok: true, equipped: g }, 200, origin);
  } catch (e) { return internalError(e, origin, 'grades_equip'); }
}

/** POST /launcher/skins/redeem : code de grade s'il est connu ici, sinon route d'origine (codes de skins, essais limités). */
async function rlGradesRedeem(request, env, origin) {
  const payload = await requireAuth(request, env, origin);
  if (payload instanceof Response) return payload;
  try {
    const body = await readJson(request.clone());
    const code = launcherNormalizeCode(body?.code), id = payload.discord_id;
    if (code.length === 12) {
      await ensureLauncherSchema(env);
      await rlEnsureGradeSchema(env);
      // même limite d'essais que les codes de skins : une fois atteinte, la route d'origine répond
      const att = await launcherGetRecord(env, 'skin_code_attempts', id);
      const blocked = att && att.n >= 10 && Date.now() - Date.parse(att.since) <= 10 * 60 * 1000;
      const db = env.relinkdb, hash = await launcherCodeHash(code);
      const rec = blocked ? null : await db.prepare('SELECT * FROM grade_codes WHERE hash = ? AND revoked = 0').bind(hash).first();
      const g = rec ? await rlGradeGet(env, rec.grade_id) : null;
      if (g && g.active !== false) {
        if (rec.expires_at && Date.parse(rec.expires_at) < Date.now()) return json({ error: 'Ce code a expiré.' }, 410, origin);
        // un grade retiré peut être repris avec un code, mais pas avec celui qui l'avait déjà donné à ce joueur
        const own = await db.prepare('SELECT revoked, source FROM grade_grants WHERE discord_id = ? AND grade_id = ?').bind(id, g.id).first();
        const source = `code:${hash.slice(0, 16)}`;
        if (own && !own.revoked) return json({ error: 'Tu as déjà ce grade.' }, 409, origin);
        if (own && own.source === source) return json({ error: 'Ce code t’a déjà servi : il en faut un autre.' }, 409, origin);
        const used = await db.prepare('UPDATE grade_codes SET uses_left = uses_left - 1 WHERE hash = ? AND uses_left > 0 AND revoked = 0').bind(hash).run();
        if (!used.meta?.changes) return json({ error: 'Ce code a déjà été utilisé autant de fois que prévu.' }, 410, origin);
        const got = await db.prepare(`INSERT INTO grade_grants (discord_id, grade_id, source, earned_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(discord_id, grade_id) DO UPDATE SET revoked = 0, source = excluded.source, earned_at = excluded.earned_at WHERE revoked = 1`)
          .bind(id, g.id, source, new Date().toISOString()).run();
        if (!got.meta?.changes) await db.prepare('UPDATE grade_codes SET uses_left = uses_left + 1 WHERE hash = ?').bind(hash).run();
        await writeAuditLog(env, { actorType: 'user', actorId: id, action: 'relaunch.grade.redeem', resourceType: 'grade', resourceId: g.id, service: 'relaunch', before: null, after: { batchId: rec.batch_id } });
        // skinName : les launchers sortis avant les grades affichent « … » débloqué avec ce champ
        return json({ ok: true, gradeId: g.id, gradeName: g.name, skinId: null, skinName: g.name }, 200, origin);
      }
    }
  } catch (e) { return internalError(e, origin, 'grades_redeem'); }
  return handleLauncherSkinRedeem(request, env, origin);
}

// ── routes d'origine, enveloppées ──
async function rlGradesAfterPlay(request, env) {
  try {
    const user = await getUser(request, env);
    if (!user) return;
    await rlEnsureGradeSchema(env);
    await rlGradeRecordDay(env, user.discord_id);
    await rlGradeEvaluate(env, user.discord_id, 'play');
  } catch (e) { console.error('[grades]', e); } // la série et la présence restent enregistrées
}
async function rlGradesPlaytick(request, env, origin) {
  const res = await handleLauncherPlaytick(request, env, origin);
  if (res.ok) await rlGradesAfterPlay(request, env);
  return res;
}
async function rlGradesPresence(request, env, origin) {
  const body = await readJson(request.clone());
  const res = await handleLauncherPresencePut(request, env, origin);
  if (res.ok && body?.game) await rlGradesAfterPlay(request, env);
  return res;
}
/** GET /launcher/friends : ajoute le grade choisi par chaque ami. */
async function rlGradesFriends(request, env, origin) {
  const res = await handleLauncherFriendsListWithPresence(request, env, origin);
  if (!res.ok) return res;
  try {
    const data = await res.clone().json();
    const list = Array.isArray(data.friends) ? data.friends : [];
    const ids = list.map(f => f?.id).filter(x => typeof x === 'string');
    if (!ids.length) return res;
    await rlEnsureGradeSchema(env);
    const by = new Map();
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const rows = await env.relinkdb.prepare(`SELECT e.discord_id, g.id, g.data FROM grade_equipped e JOIN grades g ON g.id = e.grade_id
        JOIN grade_grants r ON r.discord_id = e.discord_id AND r.grade_id = e.grade_id AND r.revoked = 0
        WHERE e.discord_id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all();
      for (const r of rows.results || []) { const g = rlGradeParse(r); if (g) by.set(r.discord_id, { id: g.id, name: g.name, image: g.image || null }); }
    }
    for (const f of list) if (by.has(f?.id)) f.grade = by.get(f.id);
    return json(data, 200, origin);
  } catch (e) { console.error('[grades]', e); return res; }
}

// ── administration (permission admin.access) ──
const RL_GRADE_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Vérifie une fiche ; renvoie { data } ou { error }. */
function rlGradeCheck(b) {
  const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
  const data = { name: text(b?.name, 40), desc: text(b?.desc, 200), kind: b?.kind, active: b?.active !== false, secret: b?.secret === true, image: null };
  if (!data.name) return { error: 'Nom du grade manquant.' };
  if (b.image) {
    if (typeof b.image !== 'string' || b.image.length > 4096 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(b.image)) return { error: 'Image : PNG de 3 Ko au plus (32 × 32 pixels conseillé).' };
    data.image = b.image;
  }
  if (data.kind === 'play') {
    data.from = b.from; data.to = b.to; data.seconds = Number(b.seconds);
    if (!RL_GRADE_DAY.test(data.from || '') || !RL_GRADE_DAY.test(data.to || '') || data.to < data.from) return { error: 'Dates de la période invalides.' };
    if (!Number.isInteger(data.seconds) || data.seconds < 60 || data.seconds > 10000 * 3600) return { error: 'Temps de jeu : 1 minute à 10 000 heures.' };
  } else if (data.kind === 'age') {
    data.months = Number(b.months);
    if (!Number.isInteger(data.months) || data.months < 1 || data.months > 240) return { error: 'Ancienneté : 1 à 240 mois.' };
  } else if (data.kind !== 'code') return { error: 'Condition inconnue (code, play ou age).' };
  return { data };
}
const rlGradeAudit = async (request, env, action, id, after) =>
  writeAuditLog(env, { actorType: 'user', actorId: await auditActorId(request, env), action: `relaunch.grade.${action}`, resourceType: 'grade', resourceId: id, service: 'relaunch', before: null, after });
/** Enveloppe commune : permission, tables, erreurs. */
const rlGradeAdmin = (fn) => async (request, env, origin, ...params) => {
  const deny = await adminGate(request, env, origin);
  if (deny) return deny;
  try {
    await ensureLauncherSchema(env);
    await rlEnsureGradeSchema(env);
    return await fn(request, env, origin, ...params);
  } catch (e) { return internalError(e, origin, 'admin_grades'); }
};

/** GET /admin/grades : fiches, nombre de joueurs, lots de codes. */
const rlGradesAdminList = rlGradeAdmin(async (request, env, origin) => {
  const db = env.relinkdb;
  const [grades, owners, codes] = await Promise.all([
    rlGradeList(env),
    db.prepare('SELECT grade_id, COUNT(*) AS n FROM grade_grants WHERE revoked = 0 GROUP BY grade_id').all(),
    db.prepare(`SELECT grade_id, batch_id AS batchId, label, COUNT(*) AS codes, SUM(uses) AS uses, SUM(uses_left) AS usesLeft,
      expires_at AS expiresAt, MAX(revoked) AS revoked, MIN(created_at) AS createdAt FROM grade_codes GROUP BY grade_id, batch_id ORDER BY createdAt DESC`).all(),
  ]);
  const n = new Map((owners.results || []).map(r => [r.grade_id, r.n]));
  return json({ grades: grades.map(g => ({ ...g, owners: n.get(g.id) || 0, codes: (codes.results || []).filter(c => c.grade_id === g.id).map(({ grade_id, ...c }) => ({ ...c, revoked: !!c.revoked })) })) }, 200, origin);
});
/** PUT /admin/grades/:id : crée ou modifie une fiche. */
const rlGradesAdminSave = rlGradeAdmin(async (request, env, origin, id) => {
  const { data, error } = rlGradeCheck(await readJson(request));
  if (error) return json({ error }, 400, origin);
  const db = env.relinkdb, now = new Date().toISOString();
  const count = await db.prepare('SELECT COUNT(*) AS n FROM grades WHERE id <> ?').bind(id).first();
  if (count.n >= 50) return json({ error: '50 grades au plus.' }, 409, origin);
  await db.prepare(`INSERT INTO grades (id, data, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).bind(id, JSON.stringify(data), count.n, now, now).run();
  await rlGradeAudit(request, env, 'save', id, { ...data, image: !!data.image });
  return json({ ok: true, grade: { ...data, id } }, 200, origin);
});
/** DELETE /admin/grades/:id : supprime un grade que personne n'a (sinon : le désactiver). */
const rlGradesAdminDelete = rlGradeAdmin(async (request, env, origin, id) => {
  const db = env.relinkdb;
  if (await db.prepare('SELECT 1 AS x FROM grade_grants WHERE grade_id = ? AND revoked = 0 LIMIT 1').bind(id).first()) return json({ error: 'Des joueurs ont ce grade : désactive-le plutôt.' }, 409, origin);
  await db.batch(['grade_codes', 'grade_grants', 'grade_equipped'].map(t => db.prepare(`DELETE FROM ${t} WHERE grade_id = ?`).bind(id)).concat(db.prepare('DELETE FROM grades WHERE id = ?').bind(id)));
  await rlGradeAudit(request, env, 'delete', id, null);
  return json({ ok: true }, 200, origin);
});
/** POST /admin/grades/:id/codes  { count, uses, label?, expiresAt? } : les codes ne sont montrés qu'une fois. */
const rlGradesAdminCodes = rlGradeAdmin(async (request, env, origin, id) => {
  if (!(await rlGradeGet(env, id))) return json({ error: 'Grade introuvable.' }, 404, origin);
  const body = (await readJson(request)) || {}, count = Number(body.count), uses = Number(body.uses);
  if (!Number.isInteger(count) || count < 1 || count > 200) return json({ error: 'Nombre de codes : 1 à 200.' }, 400, origin);
  if (!Number.isInteger(uses) || uses < 1 || uses > 10000) return json({ error: 'Utilisations par code : 1 à 10 000.' }, 400, origin);
  const exp = body.expiresAt ? new Date(body.expiresAt) : null;
  if (exp && Number.isNaN(exp.getTime())) return json({ error: 'Date d’expiration invalide.' }, 400, origin);
  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
  const db = env.relinkdb, now = new Date().toISOString(), batchId = crypto.randomUUID(), codes = [], st = [];
  for (let i = 0; i < count; i++) {
    const code = launcherMakeCode();
    codes.push(code);
    st.push(db.prepare('INSERT INTO grade_codes (hash, grade_id, batch_id, label, hint, uses, uses_left, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(await launcherCodeHash(code), id, batchId, label, code.slice(-4), uses, uses, exp ? exp.toISOString() : null, now));
  }
  await db.batch(st);
  await rlGradeAudit(request, env, 'codes', id, { count, uses, label, batchId });
  return json({ ok: true, codes, batchId }, 201, origin);
});
/** DELETE /admin/grade-codes/:batchId : désactive un lot de codes. */
const rlGradesAdminCodesRevoke = rlGradeAdmin(async (request, env, origin, batchId) => {
  const r = await env.relinkdb.prepare('UPDATE grade_codes SET revoked = 1 WHERE batch_id = ?').bind(batchId).run();
  await rlGradeAudit(request, env, 'codes.revoke', batchId, null);
  return json({ ok: true, revoked: r.meta?.changes || 0 }, 200, origin);
});
/** POST /admin/grades/:id/grant  { players: [...] } : identifiant Discord, pseudo ReLink ou pseudo Minecraft (100 au plus). */
const rlGradesAdminGrant = rlGradeAdmin(async (request, env, origin, id) => {
  if (!(await rlGradeGet(env, id))) return json({ error: 'Grade introuvable.' }, 404, origin);
  const body = await readJson(request), db = env.relinkdb, granted = [], already = [], unknown = [], ambiguous = [];
  const players = (Array.isArray(body?.players) ? body.players : []).filter(p => typeof p === 'string' && p.trim()).map(p => p.trim().slice(0, 64));
  if (!players.length || players.length > 100) return json({ error: 'Indique 1 à 100 joueurs.' }, 400, origin);
  for (const p of players) {
    const r = await db.prepare('SELECT discord_id FROM users WHERE discord_id = ?1 OR pseudo = ?1 COLLATE NOCASE OR minecraft_username = ?1 COLLATE NOCASE LIMIT 2').bind(p).all();
    const hit = r.results || [];
    if (hit.length !== 1) { (hit.length ? ambiguous : unknown).push(p); continue; }
    const w = await db.prepare(`INSERT INTO grade_grants (discord_id, grade_id, source, earned_at) VALUES (?, ?, 'admin', ?)
      ON CONFLICT(discord_id, grade_id) DO UPDATE SET revoked = 0, source = 'admin', earned_at = excluded.earned_at WHERE revoked = 1`).bind(hit[0].discord_id, id, new Date().toISOString()).run();
    (w.meta?.changes ? granted : already).push(p);
  }
  await rlGradeAudit(request, env, 'grant', id, { granted });
  return json({ ok: true, granted, already, unknown, ambiguous }, 200, origin);
});
/** DELETE /admin/grades/:id/grants/:discordId : retire le grade à un joueur. */
const rlGradesAdminUngrant = rlGradeAdmin(async (request, env, origin, id, player) => {
  const r = await env.relinkdb.prepare('UPDATE grade_grants SET revoked = 1 WHERE grade_id = ? AND discord_id = ? AND revoked = 0').bind(id, player).run();
  if (!r.meta?.changes) return json({ error: 'Ce joueur n’a pas ce grade.' }, 404, origin);
  await rlGradeAudit(request, env, 'ungrant', id, { player });
  return json({ ok: true }, 200, origin);
});

const RL_GRADE_ROUTES = [
  ['GET',    '/launcher/me/grades',      rlGradesMe],
  ['PUT',    '/launcher/me/grades',      rlGradesEquip],
  ['POST',   '/launcher/skins/redeem',   rlGradesRedeem],
  ['POST',   '/launcher/me/playtick',    rlGradesPlaytick],
  ['PUT',    '/launcher/me/presence',    rlGradesPresence],
  ['GET',    '/launcher/friends',        rlGradesFriends],
  ['GET',    '/admin/grades',            rlGradesAdminList],
  ['PUT',    /^\/admin\/grades\/([a-z0-9][a-z0-9-]{1,59})$/, rlGradesAdminSave],
  ['DELETE', /^\/admin\/grades\/([a-z0-9][a-z0-9-]{1,59})$/, rlGradesAdminDelete],
  ['POST',   /^\/admin\/grades\/([a-z0-9][a-z0-9-]{1,59})\/codes$/, rlGradesAdminCodes],
  ['POST',   /^\/admin\/grades\/([a-z0-9][a-z0-9-]{1,59})\/grant$/, rlGradesAdminGrant],
  ['DELETE', /^\/admin\/grades\/([a-z0-9][a-z0-9-]{1,59})\/grants\/(\d{5,25})$/, rlGradesAdminUngrant],
  ['DELETE', /^\/admin\/grade-codes\/([0-9a-f-]{36})$/, rlGradesAdminCodesRevoke],
];
