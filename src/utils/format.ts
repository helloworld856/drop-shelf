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

export function middleTruncate(str: string, maxLen = 28): string {
  if (str.length <= maxLen) return str;
  const keepStart = Math.ceil((maxLen - 3) * 0.58);
  const keepEnd = Math.floor((maxLen - 3) * 0.42);
  return `${str.slice(0, keepStart)}...${str.slice(-keepEnd)}`;
}
