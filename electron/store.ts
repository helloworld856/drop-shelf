import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { DockSide } from '../src/types/shelf';

export interface UserPreferences {
  dockSide: DockSide;
  isPinned: boolean;
  shakeToWake: boolean;
  captureEnabled: boolean;
  showEdgeHandle: boolean;
}

const DEFAULT_PREFS: UserPreferences = {
  dockSide: 'right',
  isPinned: false,
  shakeToWake: true,
  captureEnabled: false,
  showEdgeHandle: true,
};

function getPrefsPath(): string {
  return path.join(app.getPath('userData'), 'preferences.json');
}

export function loadPreferences(): UserPreferences {
  try {
    const filePath = getPrefsPath();
    if (!fs.existsSync(filePath)) return { ...DEFAULT_PREFS };
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return {
      dockSide: raw?.dockSide === 'left' ? 'left' : 'right',
      isPinned: Boolean(raw?.isPinned),
      shakeToWake:
        typeof raw?.shakeToWake === 'boolean'
          ? raw.shakeToWake
          : DEFAULT_PREFS.shakeToWake,
      captureEnabled: raw?.captureEnabled === true,
      showEdgeHandle: raw?.showEdgeHandle !== false,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    const filePath = getPrefsPath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(prefs, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Ignore disk write errors on read-only environments
  }
}
