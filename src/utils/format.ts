export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function charVisualWidth(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code <= 0x7f) {
    if ("ilI1.,:;'|!()[]-_/\\ ".includes(ch)) return 0.62;
    if ('WM@%'.includes(ch)) return 1.24;
    return 1;
  }
  // CJK Unified Ideographs, punctuation, Kana, Hangul, fullwidth forms, and Emoji
  if (code >= 0x2e80) return 1.82;
  return 1.05;
}

/**
 * Unicode-safe, CJK-width-aware middle truncation that preserves file extensions
 * and uses a single typographic ellipsis (…).
 */
export function middleTruncate(str: string, maxVisualCols = 28): string {
  if (!str) return '';
  const glyphs = Array.from(str);
  const widths = glyphs.map(charVisualWidth);
  const totalWidth = widths.reduce((sum, w) => sum + w, 0);

  if (totalWidth <= maxVisualCols) {
    return str;
  }

  const ellipsisWidth = 1;
  const budget = Math.max(4, maxVisualCols - ellipsisWidth);
  const startBudget = budget * 0.56;
  const endBudget = budget * 0.44;

  let startIdx = 0;
  let usedStart = 0;
  while (startIdx < glyphs.length && usedStart + widths[startIdx] <= startBudget) {
    usedStart += widths[startIdx];
    startIdx++;
  }
  if (startIdx === 0) startIdx = 1;

  let endIdx = glyphs.length - 1;
  let usedEnd = 0;
  while (endIdx >= startIdx && usedEnd + widths[endIdx] <= endBudget) {
    usedEnd += widths[endIdx];
    endIdx--;
  }
  if (endIdx === glyphs.length - 1 && glyphs.length > startIdx + 1) {
    endIdx = glyphs.length - 2;
  }

  if (startIdx > endIdx) {
    return str;
  }

  return `${glyphs.slice(0, startIdx).join('')}…${glyphs.slice(endIdx + 1).join('')}`;
}
