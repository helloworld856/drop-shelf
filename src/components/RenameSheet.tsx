import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ShelfItem } from '../types/shelf';
import { numberedName, originalExtension, sanitizeFileBaseName } from '../utils/fileNames';
import { middleTruncate } from '../utils/format';

interface Props {
  items: ShelfItem[];
  isDark: boolean;
  progress: number;
  onClose: () => void;
  onSubmit: (names: string[]) => void;
}

export function RenameSheet({ items, isDark, progress, onClose, onSubmit }: Props) {
  const batch = items.length > 1;
  const busy = progress > 0;
  const ext = originalExtension(items[0]);
  const [prefix, setPrefix] = useState(batch ? '副本' : items[0].name.slice(0, items[0].name.length - ext.length));
  const [start, setStart] = useState('01');
  const [separator, setSeparator] = useState('-');
  const input = useRef<HTMLInputElement>(null);
  const valid = Boolean(sanitizeFileBaseName(prefix, batch ? undefined : ext)) &&
    (!batch || /^\d{1,6}$/.test(start));
  const field = 'min-w-0 w-full px-2.5 py-1.5 rounded-[9px] text-[12.5px] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/55 ' +
    (isDark ? 'bg-black/40 text-white' : 'bg-black/[0.055] text-[#1D1D1F]');
  const muted = isDark ? 'text-[#98989D]' : 'text-[#6E6E73]';
  const getName = (item: ShelfItem, i: number) => numberedName(item, prefix, separator, start, i);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/25"
    >
      <form
        role="dialog" aria-modal="true" aria-labelledby="rename-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !busy) onSubmit(batch ? items.map(getName) : [prefix.trim()]);
        }}
        className={`apple-item-enter w-full p-3.5 rounded-[16px] shadow-[0_14px_36px_rgba(0,0,0,0.28)] border space-y-3 ${
          isDark ? 'bg-[#2C2C2E]/[0.99] border-white/[0.14] text-[#F5F5F7]' : 'bg-white/[0.99] border-black/[0.09] text-[#1D1D1F]'
        }`}
      >
        <div>
          <h2 id="rename-title" className="text-[13px] font-semibold tracking-[-0.01em]">
            {batch ? `批量重命名副本 · ${items.length} 项` : '重命名副本'}
          </h2>
          <p className={`text-[11px] mt-0.5 ${muted}`}>
            {batch ? '按列表顺序编号，保留原扩展名' : '生成新副本，不修改原文件'}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            ref={input} type="text" aria-label={batch ? '文件名前缀' : '新名称'}
            value={prefix} disabled={busy} onChange={(e) => setPrefix(e.target.value)}
            placeholder={batch ? '文件名前缀' : '输入新名称'} className={field}
          />
          {!batch && ext && <span className={`text-[12px] shrink-0 ${muted}`}>{ext}</span>}
        </div>
        {batch && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <label className={`text-[11px] space-y-1 ${muted}`}>
                <span>起始序号</span>
                <input
                  aria-label="起始序号" inputMode="numeric" type="text" value={start} disabled={busy}
                  maxLength={6} onChange={(e) => setStart(e.target.value.replace(/\D/g, ''))}
                  className={field + ' tabular-nums'}
                />
              </label>
              <label className={`text-[11px] space-y-1 ${muted}`}>
                <span>分隔符</span>
                <select
                  value={separator} disabled={busy} onChange={(e) => setSeparator(e.target.value)}
                  className={field} style={{ colorScheme: isDark ? 'dark' : 'light' }}
                >
                  <option value="-">短横线 -</option>
                  <option value="_">下划线 _</option>
                  <option value=" ">空格</option>
                  <option value="">无</option>
                </select>
              </label>
            </div>
            <div className={`rounded-[10px] px-2.5 py-2 text-[11.5px] space-y-1 tabular-nums ${isDark ? 'bg-white/[0.06]' : 'bg-black/[0.035]'}`}>
              <div className={`text-[10.5px] ${muted}`}>文件名预览</div>
              {valid ? items.slice(0, 3).map((item, i) => (
                <p key={item.id} className="truncate" title={getName(item, i)}>
                  {middleTruncate(getName(item, i), 32)}
                </p>
              )) : <p className={muted}>请填写前缀和起始序号</p>}
              {valid && items.length > 3 && <p className={muted}>另有 {items.length - 3} 项</p>}
            </div>
          </>
        )}
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button" disabled={busy} onClick={onClose}
            className={`h-7 px-3 rounded-full text-[12px] font-medium transition-colors ${isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/[0.06] hover:bg-black/10'}`}
          >取消</button>
          <button
            type="submit" disabled={busy || !valid}
            className="h-7 px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0071EB] active:scale-[0.98] disabled:opacity-50 text-white text-[12px] font-medium shadow-sm inline-flex items-center gap-1 transition-[background-color,transform,opacity]"
          >
            {busy && <Loader2 className="w-3 h-3 animate-spin" />}
            {busy && batch ? `正在生成 ${progress}/${items.length}` : '生成副本'}
          </button>
        </div>
      </form>
    </div>
  );
}
