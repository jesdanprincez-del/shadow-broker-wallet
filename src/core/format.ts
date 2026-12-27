export function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} · ${formatTime(timestamp)}`;
}

export function formatTimeAgo(timestamp: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) {
    return 'just now';
  }
  const min = Math.floor(sec / 60);
  if (min < 60) {
    return `${min} min ago`;
  }
  const hr = Math.floor(min / 60);
  if (hr < 24) {
    return `${hr} hr ago`;
  }
  const day = Math.floor(hr / 24);
  if (day < 7) {
    return `${day} day${day === 1 ? '' : 's'} ago`;
  }
  return formatDateTime(timestamp);
}

/** Deterministic pastel-from-address accent used for account avatars. */
export function addressColor(address: string): string {
  const hex = (address || '').toLowerCase().replace(/^0x/, '');
  let hash = 0;
  for (let i = 0; i < hex.length; i++) {
    hash = (hash * 31 + hex.charCodeAt(i)) >>> 0;
  }
  const palette = ['#E8B44A', '#4CC9F0', '#7BE495', '#B392F0', '#FF8FA3', '#FFB86B', '#59C3C3', '#8AB4F8'];
  return palette[hash % palette.length];
}

export function initialsOf(label: string): string {
  const parts = (label || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'A';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function looksLikeHttps(url: string): boolean {
  return /^https:\/\//.test(url);
}
