import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  clearUpgradeMarker,
  officialUpdateLockPath,
  upgradeMarkerExists,
  upgradeMarkerPath,
} from "../lib/host-patch/official-update.js";
import { scheduleUpgradeReapply } from "../lib/host-patch/upgrade-reapply.js";

function makeInstall() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "genn-rc5-reapply-"));
  const exe = path.join(root, "DeepSeek Harness.exe");
  const resources = path.join(root, "resources");
  const appBase = path.join(resources, "app", "dsh", "node_modules", "@deepseek-ai");
  fs.mkdirSync(path.join(appBase, "dsh-agent-instructions", "lib"), { recursive: true });
  fs.writeFileSync(exe, "", "utf8");
  fs.writeFileSync(upgradeMarkerPath(exe), "1\n", "utf8");
  return { root, exe, resources, appBase };
}

test("upgrade reapply keeps the marker until applyAll actually runs", async () => {
  const oldFlag = globalThis.__gennUpgradeReapplyScheduled;
  const { root, exe, appBase } = makeInstall();
  try {
    globalThis.__gennUpgradeReapplyScheduled = undefined;
    const timers = [];
    let markerSeenByApply = false;
    let restarts = 0;
    const scheduled = scheduleUpgradeReapply({
      core: { restartDesktopHost: () => { restarts += 1; } },
      ctx: {},
      applyAll: async () => {
        markerSeenByApply = upgradeMarkerExists(exe);
        clearUpgradeMarker(exe);
        return { hosts: [{ base: appBase }], restarting: true };
      },
      setTimer: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
      findExe: () => exe,
      platform: "win32",
      patchOn: true,
      initialDelayMs: 10,
      restartDelayMs: 20,
    });
    assert.equal(scheduled, true);
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 10);
    assert.equal(upgradeMarkerExists(exe), true, "marker must not be cleared before applyAll runs");

    await timers[0].fn();
    assert.equal(markerSeenByApply, true);
    assert.equal(upgradeMarkerExists(exe), false);
    assert.equal(timers.length, 2);
    assert.equal(timers[1].ms, 20);
    timers[1].fn();
    assert.equal(restarts, 1);

    // 同一进程内不重复调度自动回写。
    const again = scheduleUpgradeReapply({
      core: {},
      applyAll: async () => ({ hosts: [], restarting: false }),
      setTimer: () => { throw new Error("should not schedule again"); },
      findExe: () => exe,
      platform: "win32",
      patchOn: true,
    });
    assert.equal(again, false);
  } finally {
    globalThis.__gennUpgradeReapplyScheduled = oldFlag;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("upgrade reapply waits while the official update lock is active", () => {
  const oldFlag = globalThis.__gennUpgradeReapplyScheduled;
  const { root, exe } = makeInstall();
  try {
    globalThis.__gennUpgradeReapplyScheduled = undefined;
    fs.writeFileSync(officialUpdateLockPath(exe), "lock\n", "utf8");
    let calls = 0;
    const scheduled = scheduleUpgradeReapply({
      core: {},
      applyAll: async () => ({ hosts: [], restarting: false }),
      setTimer: () => { calls += 1; },
      findExe: () => exe,
      platform: "win32",
      patchOn: true,
    });
    assert.equal(scheduled, false);
    assert.equal(calls, 0);
    assert.equal(upgradeMarkerExists(exe), true);
  } finally {
    globalThis.__gennUpgradeReapplyScheduled = oldFlag;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("patchApplyAll clears marker only after a clean desktop apply", async () => {
  const { root, exe, resources, appBase } = makeInstall();
  const home = path.join(root, "home");
  fs.mkdirSync(home, { recursive: true });
  const prevCwd = process.cwd();
  const prevInstall = process.env.DSH_DESKTOP_INSTALL;
  const prevHome = process.env.DSH_HOME;
  process.env.DSH_DESKTOP_INSTALL = root;
  process.env.DSH_HOME = home;
  process.chdir(root);
  try {
    const { patchApplyAll } = await import("../index.js");
    const staleDir = path.join(resources, "app.infinite-gen-n-prev-123");
    const makeCore = (rows, softOk) => ({
      desktopAsarStillSealed: () => false,
      applyPatchesAllHosts: async () => ({ hosts: [{ aiBase: appBase, report: rows }] }),
      isPatchResultSoftOk: () => softOk,
      canRestartDesktop: () => true,
      restartDesktopHost: () => ({}),
      findDshHome: () => home,
    });

    fs.mkdirSync(staleDir, { recursive: true });
    fs.writeFileSync(path.join(staleDir, "dummy.txt"), "x", "utf8");
    const ok = await patchApplyAll(
      makeCore([{ patch_id: 1, status: "applied", applied: 1, already: 0, missing: 0 }], true),
      { allowRestart: true },
    );
    assert.equal(ok.restarting, true);
    assert.equal(upgradeMarkerExists(exe), false);
    assert.equal(fs.existsSync(staleDir), false);

    // 硬失败时保留标记和旧目录，并且不允许自动重启，等待下次启动重试。
    fs.writeFileSync(upgradeMarkerPath(exe), "1\n", "utf8");
    fs.mkdirSync(staleDir, { recursive: true });
    const failed = await patchApplyAll(
      makeCore([{ patch_id: 1, status: "failed", applied: 0, already: 0, missing: 0 }], false),
      { allowRestart: true },
    );
    assert.equal(failed.restarting, false);
    assert.equal(upgradeMarkerExists(exe), true);
    assert.equal(fs.existsSync(staleDir), true);

    // 解包/应用直接抛错时同样不能提前清标记。
    fs.rmSync(staleDir, { recursive: true, force: true });
    await assert.rejects(
      patchApplyAll(
        {
          ...makeCore([], true),
          applyPatchesAllHosts: async () => { throw new Error("locked"); },
        },
        { allowRestart: true },
      ),
      /locked/,
    );
    assert.equal(upgradeMarkerExists(exe), true);
  } finally {
    process.chdir(prevCwd);
    if (prevInstall === undefined) delete process.env.DSH_DESKTOP_INSTALL;
    else process.env.DSH_DESKTOP_INSTALL = prevInstall;
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("package declares the supported DSH engine range for 0.3.0-rc.5", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.engines.dsh, ">=0.2.0-rc.1 <0.4.0-0");
});
