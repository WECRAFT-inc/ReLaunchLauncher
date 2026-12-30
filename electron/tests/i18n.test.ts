// Chaque texte passé à t() dans l'interface doit avoir sa traduction anglaise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { EN } from "../src/renderer/ui/i18n";

// compilé dans dist/tests : la racine du projet est deux niveaux plus haut
const UI = path.join(__dirname, "..", "..", "src", "renderer", "ui");

/** Littéraux que peut valoir le premier argument de t() : "a", c ? "a" : "b", x ?? "a". */
function literals(e: ts.Expression): string[] {
  if (ts.isStringLiteralLike(e)) return [e.text];
  if (ts.isParenthesizedExpression(e)) return literals(e.expression);
  if (ts.isConditionalExpression(e)) return [...literals(e.whenTrue), ...literals(e.whenFalse)];
  if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
    return [...literals(e.left), ...literals(e.right)];
  }
  return [];
}

function keys(): { file: string; key: string }[] {
  const out: { file: string; key: string }[] = [];
  for (const file of readdirSync(UI).filter((f) => /\.tsx?$/.test(f))) {
    const source = ts.createSourceFile(file, readFileSync(path.join(UI, file), "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "t" && n.arguments[0]) {
        for (const key of literals(n.arguments[0])) out.push({ file, key });
      }
      ts.forEachChild(n, visit);
    };
    visit(source);
  }
  return out;
}

test("tous les textes passés à t() ont une traduction anglaise", () => {
  const found = keys();
  assert.ok(found.length > 500, `extraction suspecte : ${found.length} textes`);
  const missing = [...new Set(found.filter(({ key }) => !Object.hasOwn(EN, key)).map(({ file, key }) => `${file} : ${key}`))];
  assert.deepEqual(missing, []);
});

test("les variables {nom} sont les mêmes en français et en anglais", () => {
  const vars = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join();
  assert.deepEqual(Object.entries(EN).filter(([fr, en]) => vars(fr) !== vars(en)), []);
});
