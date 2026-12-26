import type { Timestamp } from 'firebase/firestore';

/**
 * Normalizes common cloud hosting links (Google Drive, Dropbox) into direct
 * streamable/downloadable audio URLs when possible.
 */
export function normalizeAudioUrl(raw: string): string {
  const url = raw.trim();
  if (!url) return '';

  // Google Drive file link -> direct uc download/stream URL
  const driveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${driveMatch[1]}`;
  }

  const driveOpenMatch = url.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (driveOpenMatch?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${driveOpenMatch[1]}`;
  }

  // Dropbox share link -> direct raw URL
  if (url.includes('dropbox.com/')) {
    return url.replace(/[?&]dl=0\b/, '').replace(/\?$/, '') + (url.includes('?') ? '&raw=1' : '?raw=1');
  }

  return url;
}

export function isValidSafeUrl(url: string, allowRelativeAssets = false): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (
    allowRelativeAssets &&
    (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/assets/aistudio/'))
  ) {
    return true;
  }
  return /^https?:\/\/.+/.test(trimmed);
}

export function generateSafeId(prefix = 'item'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatPersianNumber(value: number): string {
  return new Intl.NumberFormat('fa-IR').format(Math.max(0, Math.floor(value || 0)));
}

export function formatPersianDate(ts: Timestamp | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return 'لحظاتی پیش';
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(ts.toDate());
  } catch {
    return 'تاریخ نامشخص';
  }
}

export function getSocialHref(value: string, type: 'instagram' | 'telegram' | 'youtube'): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//.test(trimmed)) return trimmed;
  const cleanHandle = trimmed.replace(/^@/, '');
  if (type === 'instagram') return `https://instagram.com/${cleanHandle}`;
  if (type === 'telegram') return `https://t.me/${cleanHandle}`;
  return `https://youtube.com/${cleanHandle.startsWith('UC') ? 'channel/' : '@'}${cleanHandle}`;
}

/**
 * Triggers a browser download for a direct audio file link.
 * Falls back cleanly to opening the file URL in a new tab if cross-origin headers block blob download.
 */
export function triggerTrackDownload(audioUrl: string, title: string, artist: string): boolean {
  const normalized = normalizeAudioUrl(audioUrl);
  if (!normalized) return false;
  const safeName = `${artist} - ${title}`.replace(/[\\/:*?"<>|]/g, '').trim() || 'track';
  const a = document.createElement('a');
  a.href = normalized;
  a.download = `${safeName}.mp3`;
  a.rel = 'noopener noreferrer';
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}

export function clampText(text: string, maxLen: number): string {
  return text.trim().slice(0, maxLen);
}

export function isValidDuration(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === '' || /^[0-9]{1,2}:[0-9]{2}$/.test(trimmed);
}
