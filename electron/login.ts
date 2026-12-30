import { app } from 'electron';
import type { FileActionResult } from '../src/types/shelf';

// A development login item would start the shared Electron binary without Vite.
export const loginAvailable = app.isPackaged &&
  (process.platform === 'win32' || process.platform === 'darwin');

function loginOptions(): Pick<Electron.LoginItemSettingsOptions, 'path' | 'args'> {
  if (process.platform !== 'win32') return {};
  // NSIS portable extracts process.execPath to a different temp directory on each run.
  return {
    path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
    args: ['--hidden'],
  };
}

export function readLoginSettings() {
  if (loginAvailable) {
    try {
      const settings = app.getLoginItemSettings(loginOptions());
      return {
        openAtLogin: settings.openAtLogin &&
          (process.platform !== 'win32' || settings.executableWillLaunchAtLogin),
        launchedAtLogin: process.platform === 'darwin' && settings.wasOpenedAtLogin,
        needsApproval: settings.status === 'requires-approval',
      };
    } catch {
      // Keep the shelf usable even when the OS login item service is unavailable.
    }
  }
  return { openAtLogin: false, launchedAtLogin: false, needsApproval: false };
}

export function changeLoginSettings(enabled: boolean): FileActionResult {
  if (!loginAvailable) return { ok: false, error: '请在 Windows 或 macOS 发行版中设置自启' };
  try {
    app.setLoginItemSettings({
      ...loginOptions(),
      openAtLogin: enabled,
      ...(process.platform === 'win32' ? { enabled } : {}),
    });
    const actual = readLoginSettings();
    if (enabled && actual.needsApproval) {
      return { ok: false, error: '请在系统设置的“登录项”中允许 DropShelf' };
    }
    if (actual.openAtLogin === enabled) return { ok: true };
  } catch {
    // Fall through to a message shared by the tray and the renderer.
  }
  return { ok: false, error: '无法更改自启，请检查系统启动项设置' };
}
