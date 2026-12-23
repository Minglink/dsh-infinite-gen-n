// 官方桌面端自动升级（如 0.3.0-rc.4 → 0.3.0-rc.5）后的补丁自动回写调度。
// 标记文件由 official-update.wscript 在升级成功后写入；这里只负责检测与调度，
// 标记本身由 patchApplyAll 在宿主补丁真正应用成功后清除，避免应用失败后丢失重试机会。
import { findDesktopAppExecutable } from "./desktop.js";
import {
  isOfficialUpdateInProgress,
  upgradeMarkerExists,
} from "./official-update.js";

export function scheduleUpgradeReapply(options = {}) {
  const {
    core,
    ctx,
    applyAll,
    trace = () => {},
    setTimer = setTimeout,
    platform = process.platform,
    patchOn = true,
    findExe = findDesktopAppExecutable,
    initialDelayMs = 2500,
    restartDelayMs = 400,
  } = options;

  if (!patchOn || platform !== "win32") return false;
  if (globalThis.__gennUpgradeReapplyScheduled) return false;
  if (typeof applyAll !== "function") return false;

  let exe = "";
  try {
    exe = findExe();
  } catch {
    return false;
  }
  if (!exe || !upgradeMarkerExists(exe) || isOfficialUpdateInProgress(exe)) return false;

  globalThis.__gennUpgradeReapplyScheduled = true;
  trace("upgrade-reapply", "detected official upgrade marker for " + exe);
  setTimer(async () => {
    try {
      const out = await applyAll(core, { allowRestart: true });
      trace(
        "upgrade-reapply",
        "applied hosts=" + (out && Array.isArray(out.hosts) ? out.hosts.length : 0) +
          " restarting=" + Boolean(out && out.restarting),
      );
      if (out && out.restarting && typeof core.restartDesktopHost === "function") {
        setTimer(() => {
          try {
            core.restartDesktopHost({ ctx, requireClean: true });
          } catch (e) {
            trace("upgrade-reapply-ERR", String((e && e.message) || e));
          }
        }, restartDelayMs);
      }
    } catch (e) {
      trace("upgrade-reapply-ERR", String((e && e.message) || e));
    }
  }, initialDelayMs);
  return true;
}
