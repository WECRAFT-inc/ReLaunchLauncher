// Skins à code : cachés du catalogue, visibles et installables seulement par leurs propriétaires.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { RelinkAccount } from "../src/main/relink/account";
import { decodeSkin } from "../src/main/relink/worker";
import { allSkins, inCatalog } from "../src/renderer/ui/shopRules";
import { tempDir } from "./helpers";

const raw = (id: string, unlock: object) => ({ id, n: id, status: "published", unlock, versions: {}, file: { id: `${id}_1`, sha256: "a".repeat(64), size: 10, version: "1.0.0" } });

test("un skin à code seul n'apparaît que chez son propriétaire", () => {
  const code = decodeSkin(raw("s_code", { event: false, shop: false, code: true }))!;
  const both = decodeSkin(raw("s_both", { shop: 200, code: true }))!;
  const free = decodeSkin(raw("s_free", {}))!;
  assert.deepEqual([code.unlock.code, both.unlock.code, free.unlock.code], [true, true, false]);
  const seen = (owned: string[], mine = [] as (typeof code)[]) => allSkins([both, free], mine).filter((c) => inCatalog(c, new Set(owned))).map((c) => c.id);
  assert.deepEqual(seen([]), ["s_both", "s_free"]);
  assert.deepEqual(seen(["s_code"], [code]), ["s_both", "s_free", "s_code"]);
  assert.equal(inCatalog(code, new Set()), false, "même si le Worker l'annonçait à tous");
  assert.equal(allSkins([code], [code]).length, 1);
});

test("compte : skins à code reçus après le code, gardés hors ligne, jamais ceux d'un autre", async () => {
  const { dir, cleanup } = tempDir("codeskins");
  try {
    mkdirSync(dir, { recursive: true });
    const user = { id: "123456789", pseudo: "Test", eclats: 0 };
    writeFileSync(path.join(dir, "relink_session.bin"), JSON.stringify({ token: "x".repeat(40), user, expiresAt: null, me: null, checkedAt: null, team: false }));
    let got = false;
    const net = async (url: string) => {
      const p = new URL(url).pathname;
      if (p === "/launcher/skins/redeem") got = true;
      const body = p === "/launcher/skins/redeem" ? { ok: true, skinId: "s_code", skinName: "Bêta" } : { user, launcherSkins: got ? ["s_code"] : [], codeSkins: [...(got ? [raw("s_code", { code: true })] : []), raw("s_autre", { code: true })] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const make = () => new RelinkAccount({ dataDir: dir, userAgent: "t", openExternal: async () => undefined, secrets: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() }, net: { fetch: net } as never });
    const a = make();
    assert.deepEqual((await a.refresh()).codeSkins, []);
    const r = await a.redeemCode("ABCD-EFGH-JKLM");
    assert.deepEqual(r.state.codeSkins.map((c) => [c.id, c.file?.id]), [["s_code", "s_code_1"]]);
    assert.deepEqual((await make().state()).codeSkins.map((c) => c.id), ["s_code"], "relu du disque");
  } finally {
    cleanup();
  }
});
