import test from "node:test";
import assert from "node:assert/strict";

import {
  ALL_PATCHES,
  applyReplacementsToText,
  validateJavaScriptSyntax,
} from "../lib/host-patch/core.js";

// DSH Desktop / Web 0.4.0-rc.2 compatibility guards.
//
// rc.2 rebuilds the client bundles (new CSS-module hashes) and updates the
// Electron shell. These fixtures use source fragments taken from the shipped
// rc.2 files; the desktop patches are chained (#45 -> #46/#95, #83 -> #84), so
// the tests apply each chain in order and check that a second pass settles.

const patchById = (id) => ALL_PATCHES.find((p) => String(p.id) === String(id));
const bundlePath = "dsh-client-ui-conversation/lib/client.js";
const shellPath = "main.js";

test("DSH 0.4.0-rc.2: rewind patches still match the rc.2 conversation client bundle", () => {
  // Minified fragments from @deepseek-ai/dsh-client-ui-conversation 0.4.0-rc.2.
  const bundle = [
    "function conversationMatch(input,role,location){return{event:input.event,role,location}}",
    "const NO_GROUPS={entries:()=>[],forTarget:()=>void 0};var ConversationNodeAssembler=class{",
    "eventDefinitions;viewDefinitions;groupDefinitions;",
    "replaceWindow(entries,hasMore){this.contexts.clear();this.contextsByKind.clear();",
    "append(record){const event=record.event;if(this.inputs.has(event.seq))return`none`;if(this.revised.size>0)this.revised.clear();this.inputs.set(event.seq,record);let publication=`none`;",
  ].join("");

  const hide = applyReplacementsToText(bundle, patchById(56), bundlePath);
  assert.equal(hide.changed, true);
  assert.match(hide.text, /function isRewindMarker\(event\)/);
  assert.match(hide.text, /function rewindVisibleEntries\(entries\)/);
  assert.match(hide.text, /replaceWindow\(entries,hasMore\)\{entries=rewindVisibleEntries\(entries\);this\.contexts\.clear\(\);/);
  assert.match(hide.text, /\[infinite-gen-n\] rewind hides the cut turn/);
  assert.equal(applyReplacementsToText(hide.text, patchById(56), bundlePath).changed, false);

  // Production applies #56 before #77; #77 relies on isRewindMarker injected by #56.
  const drop = applyReplacementsToText(hide.text, patchById(77), bundlePath);
  assert.equal(drop.changed, true);
  assert.match(drop.text, /replaceWindow\(entries,hasMore\)\{entries=rewindVisibleEntries\(entries\);this\.contexts\.clear\(\);/);
  assert.match(drop.text, /if\(isRewindMarker\(event\)\)\{const entries=\[\.\.\.this\.inputs\.values\(\),record\];return this\.replaceWindow\(entries,this\.hasMore\);/);
  assert.match(drop.text, /\[infinite-gen-n\] rewind drops sent messages in this conversation/);
  assert.equal(applyReplacementsToText(drop.text, patchById(77), bundlePath).changed, false);
});

test("DSH 0.4.0-rc.2: desktop host supervisor patches (#83 -> #84) match the rc.2 shell close handler", () => {
  // Close handler fragment from the 0.4.0-rc.2 Electron main.js, wrapped in a minimal class.
  const shell = [
    "class HostSupervisor {",
    "\tstart(child) {",
    "\t\tthis.exitPromise = new Promise((resolve) => {",
    "\t\t\tchild.once(\"close\", (code) => {",
    "\t\t\t\tconst suffix = this.stderr.trim() === \"\" ? \"\" : `: ${this.stderr.trim()}`;",
    "\t\t\t\tif (code !== 0 && code !== null) this.fail(/* @__PURE__ */ new Error(`dsh desktop host exited with ${String(code)}${suffix}`));",
    "\t\t\t\telse this.fail(/* @__PURE__ */ new Error(`dsh desktop host stopped${suffix}`));",
    "\t\t\t\tresolve();",
    "\t\t\t});",
    "\t\t});",
    "\t}",
    "}",
  ].join("\n");

  const noFatal = applyReplacementsToText(shell, patchById(83), shellPath);
  assert.equal(noFatal.changed, true);
  assert.match(noFatal.text, /\[infinite-gen-n\] signal kill/);
  assert.match(noFatal.text, /child\.once\("close", \(code, signal\) => \{/);

  const noFail = applyReplacementsToText(noFatal.text, patchById(84), shellPath);
  assert.equal(noFail.changed, true);
  assert.match(noFail.text, /\[infinite-gen-n\] close no-fail v2/);
  assert.match(noFail.text, /if \(code !== 0\) this\.fail/);
  assert.ok(!noFail.text.includes("else this.fail(/* @__PURE__ */ new Error(`dsh desktop host stopped"));
  assert.equal(applyReplacementsToText(noFail.text, patchById(83), shellPath).changed, false);
  assert.equal(applyReplacementsToText(noFail.text, patchById(84), shellPath).changed, false);
  assert.deepEqual(validateJavaScriptSyntax(shellPath, noFail.text, { execPath: process.execPath }), { ok: true });
});

test("DSH 0.4.0-rc.2: desktop shell patches (#45 -> #46/#95, #82) match rc.2 main.js fragments", () => {
  // Update handoff and top-level import fragments from the 0.4.0-rc.2 Electron main.js.
  const updater = [
    "class DesktopUpdateCoordinatorBase {}",
    "var DesktopUpdateCoordinator = class {",
    "\tconstructor(updater) { this.updater = updater; }",
    "\tasync install() {",
    "\t\t\t\tthis.updater.quitAndInstall(true, true);",
    "\t}",
    "};",
  ].join("\n");

  const handoff = applyReplacementsToText(updater, patchById(45), shellPath);
  assert.equal(handoff.changed, true);
  assert.match(handoff.text, /function gennHandoffDesktopUpdate\(owner\)/);
  assert.match(handoff.text, /gennHandoffDesktopUpdate\(this\);/);
  assert.match(handoff.text, /function gennWshLiteral\(value\)/);
  assert.match(handoff.text, /\[infinite-gen-n\] #95 update handoff hardening/);
  // The rc.2 path is already the hardened handoff, so the upgrade-only patches settle.
  assert.equal(applyReplacementsToText(handoff.text, patchById(46), shellPath).changed, false);
  assert.equal(applyReplacementsToText(handoff.text, patchById(95), shellPath).changed, false);

  const imports = [
    'import { REMOTE_STREAM_MUX_PATH, parseRemoteStreamServerMessage } from "@deepseek-ai/dsh-api-gateway/stream-protocol";',
    "//#region ../../node_modules/.pnpm/example/index.js",
    "export const native = true;",
  ].join("\n");
  const profileFallback = applyReplacementsToText(imports, patchById(82), shellPath);
  assert.equal(profileFallback.changed, true);
  assert.match(profileFallback.text, /\[infinite-gen-n-82\]/);
  assert.match(profileFallback.text, /!process\.env\.DSH_PROFILE\) process\.env\.DSH_PROFILE = "desktop";/);
  assert.equal(applyReplacementsToText(profileFallback.text, patchById(82), shellPath).changed, false);
  assert.deepEqual(validateJavaScriptSyntax(shellPath, profileFallback.text, { execPath: process.execPath }), { ok: true });
});
