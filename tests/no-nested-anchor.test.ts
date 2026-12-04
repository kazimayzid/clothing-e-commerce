import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as ts from "typescript";
import test from "node:test";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.isFile() && /\.(tsx|jsx)$/.test(entry.name) ? [path] : [];
  });
}

function findNestedAnchors(path: string) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const errors: string[] = [];

  function visit(node: ts.Node, insideAnchor: boolean, insideLink: boolean) {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tagName = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
      const tag = tagName.getText(source);
      const isAnchor = tag === "a" || tag === "Link";
      if (isAnchor && insideAnchor) errors.push(`${path}: nested <${tag}> anchor`);
      if (tag === "Logo" && insideLink) errors.push(`${path}: Logo is inside a Link; Logo renders its own Link`);

      const nextInsideAnchor = insideAnchor || isAnchor;
      const nextInsideLink = insideLink || isAnchor;
      ts.forEachChild(node, (child) => visit(child, nextInsideAnchor, nextInsideLink));
      return;
    }

    ts.forEachChild(node, (child) => visit(child, insideAnchor, insideLink));
  }

  visit(source, false, false);
  return errors;
}

test("application JSX does not nest anchors or wrap Logo in another Link", () => {
  const files = [...sourceFiles("app"), ...sourceFiles("components")];
  const errors = files.flatMap(findNestedAnchors);
  assert.deepEqual(errors, []);
});

test("mobile menu closes from Logo's internal home Link without an outer Link", () => {
  const logo = readFileSync("components/shared/Logo.tsx", "utf8");
  const menu = readFileSync("components/localUI/MobileMenu.tsx", "utf8");
  assert.match(logo, /<Link href="\/" onClick=\{onClick\}/);
  assert.match(menu, /<Logo onClick=\{closeMenu\}/);
  assert.doesNotMatch(menu, /<Link[\s\S]{0,180}<Logo/);
});
