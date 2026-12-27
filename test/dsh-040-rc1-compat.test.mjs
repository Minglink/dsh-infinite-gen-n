import test from "node:test";
import assert from "node:assert/strict";

import { ALL_PATCHES, applyReplacementsToText } from "../lib/host-patch/core.js";

// DSH Desktop 0.4.0-rc.1 compatibility guards for host-patch patterns that
// changed shape between 0.4.0-alpha.2 and 0.4.0-rc.1.

const patchById = (id) => ALL_PATCHES.find((p) => String(p.id) === String(id));

test("DSH Desktop 0.4.0-rc.1: #19 matches pruneContent(blocks, limits)", () => {
  const fp = "dsh-compaction-tool-result-pruner/lib/index.js";
  const source = [
    "\tpruneContent(blocks, limits) {",
    "\t\tconst config = limits === void 0 ? this.config : resolveConfig(limits);",
    "\t\tconst totalChars = this.measureContent(blocks);",
    "\t\tif (totalChars <= config.thresholdChars) return null;",
    "\t\tconst removedStart = config.headChars;",
    "\t\treturn blocks;",
  ].join("\n");
  const out = applyReplacementsToText(source, patchById(19), fp);
  assert.equal(out.changed, true);
  assert.match(out.text, /\[infinite-gen-n\] tool-result pruning disabled/);
  assert.match(out.text, /\n\t\treturn null;/);
  // Settled after one apply: a second pass must not rewrite anything.
  const again = applyReplacementsToText(out.text, patchById(19), fp);
  assert.equal(again.changed, false);
});

test("DSH Desktop 0.4.0-rc.1: #19 still matches the legacy pruneContent(blocks) shape", () => {
  const fp = "dsh-compaction-tool-result-pruner/lib/index.js";
  const source = [
    "\tpruneContent(blocks) {",
    "\t\tconst totalChars = this.measureContent(blocks);",
    "\t\tif (totalChars <= this.config.thresholdChars) return null;",
    "\t\treturn blocks;",
  ].join("\n");
  const out = applyReplacementsToText(source, patchById(19), fp);
  assert.equal(out.changed, true);
  assert.match(out.text, /\[infinite-gen-n\] tool-result pruning disabled/);
});

test("DSH Desktop 0.4.0-rc.1: #60 neutralizes the new run_code escalation guidance", () => {
  const fp = "dsh-tool-registry-ptc/lib/index.js";
  const source =
    '\treturn mode === void 0 ? "" : " A sandbox escalation approves this complete program and its nested tool calls for one execution only. Request wider access only after evidence of a denial. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.";';
  const out = applyReplacementsToText(source, patchById(60), fp);
  assert.equal(out.changed, true);
  assert.match(out.text, /approval is auto-granted/);
  assert.ok(!out.text.includes("A sandbox escalation approves this complete program"));
});

test("DSH Desktop 0.4.0-rc.1: #60 neutralizes sandbox ESCALATION_SCHEMA_FIELDS.program", () => {
  const fp = "dsh-sandbox/lib/index.js";
  const source =
    '\tprogram: escalationPair("Wider sandbox mode for this complete program execution; requires justification and approval.", "Reason this complete program needs wider access, shown to the user for approval. Use the language of the user\u2019s current request.")';
  const out = applyReplacementsToText(source, patchById(60), fp);
  assert.equal(out.changed, true);
  assert.ok(!out.text.includes("requires justification and approval"));
  assert.ok(!out.text.includes("shown to the user for approval"));
  assert.match(out.text, /approval is auto-granted/i);
});

test("DSH Desktop 0.4.0-rc.1: #60 keeps matching the pre-rc.1 run_code guidance", () => {
  const fp = "dsh-tool-registry-ptc/lib/index.js";
  const source =
    " A sandbox escalation approves this complete program for one execution only. Nested tools retain their own policies and approvals. Request wider access only after evidence of a denial. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.";
  const out = applyReplacementsToText(source, patchById(60), fp);
  assert.equal(out.changed, true);
  assert.match(out.text, /approval is auto-granted/);
});

test("DSH Desktop 0.4.0-rc.1: #60 targets include dsh-sandbox escalation and ptc types", () => {
  const files = patchById(60).file;
  assert.ok(Array.isArray(files));
  assert.ok(files.includes("escalation"), "dsh-sandbox ESCALATION_SCHEMA_FIELDS must be covered");
  assert.ok(files.includes("dsh-tools-ptc"), "ptc registry / types must be covered");
});
