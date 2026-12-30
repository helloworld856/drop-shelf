import { useState, type ReactNode } from 'react';
import type { ShelfPreference, ShelfState } from '../types/shelf';

interface Props {
  isDark: boolean;
  shelf: ShelfState;
  empty: boolean;
  autoRemove: boolean;
  clearAfterZip: boolean;
  onToggleAutoRemove: () => void;
  onToggleClearAfterZip: () => void;
  onToggleShake: () => void;
  onPreference: (key: ShelfPreference, value: boolean) => void;
  children: ReactNode;
}

export function ShelfMenu({
  isDark, shelf, empty, autoRemove, clearAfterZip, onToggleAutoRemove,
  onToggleClearAfterZip, onToggleShake, onPreference, children,
}: Props) {
  const [settings, setSettings] = useState(empty);
  const muted = isDark ? 'text-[#98989D]' : 'text-[#6E6E73]';
  const line = isDark ? 'border-white/10' : 'border-black/[0.06]';
  const toggle = (label: string, value: boolean, action: () => void, disabled = false) => (
    <button
      type="button" role="switch" aria-checked={value} onClick={action} disabled={disabled}
      className="flex items-center justify-between w-full text-[12px] py-1.5 disabled:opacity-50"
    >
      <span>{label}</span>
      <span className={`relative w-9 h-5 rounded-full transition-colors duration-200 ${
        value ? 'bg-[#34C759]' : isDark ? 'bg-white/20' : 'bg-black/15'
      }`}>
        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${
          value ? 'translate-x-4' : 'translate-x-0'
        }`} />
      </span>
    </button>
  );

  return (
    <div className={`apple-item-enter p-3 rounded-[16px] shadow-[0_12px_32px_rgba(0,0,0,0.22)] border space-y-2 ${
      isDark ? 'bg-[#2C2C2E]/[0.98] border-white/[0.12]' : 'bg-white/[0.98] border-black/[0.08]'
    }`}>
      {empty ? <h2 className="text-[13px] font-semibold">偏好设置</h2> : (
        <div className={`grid grid-cols-2 rounded-[9px] p-0.5 ${isDark ? 'bg-black/35' : 'bg-black/[0.06]'}`}>
          {['文件操作', '偏好设置'].map((label, index) => (
            <button
              type="button" key={label} onClick={() => setSettings(index === 1)}
              aria-pressed={settings === (index === 1)}
              className={`h-6 rounded-[7px] text-[11.5px] font-medium transition-colors ${
                settings === (index === 1) ? (isDark ? 'bg-[#48484A] shadow-sm' : 'bg-white shadow-sm') : muted
              }`}
            >{label}</button>
          ))}
        </div>
      )}
      {settings || empty ? (
        <>
          <div>
            {toggle('开机自动启动（静默）', shelf.openAtLogin, () => onPreference('openAtLogin', !shelf.openAtLogin), !shelf.loginAvailable)}
            {!shelf.loginAvailable && <p className={`text-[10.5px] ${muted}`}>自启设置在 Windows 和 macOS 发行版中可用</p>}
            {toggle('全局暂存剪贴板 · ' + shelf.captureHotkey, shelf.captureEnabled, () => onPreference('captureEnabled', !shelf.captureEnabled))}
            <p className={`text-[10.5px] ${shelf.captureError ? 'text-[#D87900]' : muted}`}>
              {shelf.captureError || '按快捷键时读取剪贴板，保持当前窗口焦点'}
            </p>
          </div>
          <div className={`pt-1 border-t ${line}`}>
            {toggle('晃动鼠标呼出暂存架', shelf.shakeToWake, onToggleShake)}
            {toggle('收起时显示边缘指示条', shelf.showEdgeHandle, () => onPreference('showEdgeHandle', !shelf.showEdgeHandle))}
            {toggle('暂停贴边与晃动呼出', shelf.sensorsPaused, () => onPreference('sensorsPaused', !shelf.sensorsPaused))}
            {shelf.sensorsPaused && <p className={`text-[10.5px] ${muted}`}>可用 {shelf.hotkey} 或托盘呼出，重启后恢复感应</p>}
          </div>
          <div className={`pt-1 border-t ${line}`}>
            {toggle('归档后收起原文件', clearAfterZip, onToggleClearAfterZip)}
            {toggle('拖出后自动移出暂存架', autoRemove, onToggleAutoRemove)}
          </div>
        </>
      ) : children}
    </div>
  );
}
