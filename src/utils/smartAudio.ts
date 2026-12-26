import JSZip from 'jszip';

export interface ParsedId3Tags {
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: string;
  lyrics: string;
  coverDataUrl: string;
  coverBase64: string;
  coverMimeType: string;
}

export interface ExtractedBundle {
  audioFile: File | null;
  audioPreviewUrl: string;
  audioFileName: string;
  audioMimeType: string;
  duration: string;
  coverPreviewUrl: string;
  coverBase64: string;
  coverMimeType: string;
  lyricsFileText: string;
  zipFileNames: string[];
  id3: ParsedId3Tags;
}

const AUDIO_EXT_RE = /\.(mp3|wav|m4a|ogg|flac|aac)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const LYRICS_EXT_RE = /\.(txt|lrc)$/i;

function synchsafeToInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function uint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function decodeTextFrame(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const encoding = bytes[0];
  const payload = bytes.slice(1);
  try {
    if (encoding === 0) {
      return new TextDecoder('iso-8859-1').decode(payload).replace(/\0/g, '').trim();
    }
    if (encoding === 1) {
      // UTF-16 with BOM
      if (payload.length >= 2 && payload[0] === 0xff && payload[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(payload.slice(2)).replace(/\0/g, '').trim();
      }
      if (payload.length >= 2 && payload[0] === 0xfe && payload[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(payload.slice(2)).replace(/\0/g, '').trim();
      }
      return new TextDecoder('utf-16le').decode(payload).replace(/\0/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(payload).replace(/\0/g, '').trim();
    }
    return new TextDecoder('utf-8').decode(payload).replace(/\0/g, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(payload).replace(/\0/g, '').trim();
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function fileToBase64(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  return bytesToBase64(new Uint8Array(buf));
}

export function cleanFileTitle(filename: string): string {
  return filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(320|128|192|256|mp3|wav|flac|final|master|mix|remix|www|com|ir|net)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseId3FromBuffer(buffer: ArrayBuffer): ParsedId3Tags {
  const empty: ParsedId3Tags = {
    title: '',
    artist: '',
    album: '',
    genre: '',
    year: '',
    lyrics: '',
    coverDataUrl: '',
    coverBase64: '',
    coverMimeType: '',
  };

  const bytes = new Uint8Array(buffer);
  if (bytes.length < 10) return empty;

  // Check ID3v2 header
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const version = bytes[3];
    const tagSize = synchsafeToInt(bytes, 6);
    const limit = Math.min(bytes.length, 10 + tagSize);
    let offset = 10;

    while (offset + 10 <= limit) {
      const frameId = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
      );
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

      const frameSize =
        version === 4 ? synchsafeToInt(bytes, offset + 4) : uint32BE(bytes, offset + 4);
      if (frameSize <= 0 || offset + 10 + frameSize > bytes.length) break;

      const frameData = bytes.slice(offset + 10, offset + 10 + frameSize);

      if (frameId === 'TIT2') empty.title = decodeTextFrame(frameData);
      else if (frameId === 'TPE1') empty.artist = decodeTextFrame(frameData);
      else if (frameId === 'TALB') empty.album = decodeTextFrame(frameData);
      else if (frameId === 'TCON') empty.genre = decodeTextFrame(frameData).replace(/^\(\d+\)\s*/, '');
      else if (frameId === 'TYER' || frameId === 'TDRC') {
        const y = decodeTextFrame(frameData).match(/\d{4}/);
        if (y) empty.year = y[0];
      } else if (frameId === 'USLT' && frameData.length > 4) {
        const encoding = frameData[0];
        let idx = 4; // skip encoding + 3-byte lang
        if (encoding === 1 || encoding === 2) {
          while (idx + 1 < frameData.length && !(frameData[idx] === 0 && frameData[idx + 1] === 0)) {
            idx += 2;
          }
          idx += 2;
        } else {
          while (idx < frameData.length && frameData[idx] !== 0) idx += 1;
          idx += 1;
        }
        const lyricsBytes = new Uint8Array([encoding, ...frameData.slice(idx)]);
        empty.lyrics = decodeTextFrame(lyricsBytes);
      } else if (frameId === 'APIC' && frameData.length > 4 && !empty.coverBase64) {
        const encoding = frameData[0];
        let idx = 1;
        while (idx < frameData.length && frameData[idx] !== 0) idx += 1;
        const mimeRaw = new TextDecoder('iso-8859-1').decode(frameData.slice(1, idx)).toLowerCase();
        idx += 2; // null + picture type
        if (encoding === 1 || encoding === 2) {
          while (idx + 1 < frameData.length && !(frameData[idx] === 0 && frameData[idx + 1] === 0)) {
            idx += 2;
          }
          idx += 2;
        } else {
          while (idx < frameData.length && frameData[idx] !== 0) idx += 1;
          idx += 1;
        }
        const imgBytes = frameData.slice(idx);
        if (imgBytes.length > 200) {
          const mime = mimeRaw === 'image/png' ? 'image/png' : mimeRaw === 'image/webp' ? 'image/webp' : 'image/jpeg';
          const b64 = bytesToBase64(imgBytes);
          empty.coverMimeType = mime;
          empty.coverBase64 = b64;
          empty.coverDataUrl = `data:${mime};base64,${b64}`;
        }
      }

      offset += 10 + frameSize;
    }
  }

  // Fallback ID3v1 at end of file
  if (!empty.title && bytes.length >= 128) {
    const start = bytes.length - 128;
    if (bytes[start] === 0x54 && bytes[start + 1] === 0x41 && bytes[start + 2] === 0x47) {
      const dec = new TextDecoder('utf-8', { fatal: false });
      empty.title = dec.decode(bytes.slice(start + 3, start + 33)).replace(/\0/g, '').trim();
      empty.artist = dec.decode(bytes.slice(start + 33, start + 63)).replace(/\0/g, '').trim();
      empty.album = dec.decode(bytes.slice(start + 63, start + 93)).replace(/\0/g, '').trim();
      empty.year = dec.decode(bytes.slice(start + 93, start + 97)).replace(/\0/g, '').trim();
    }
  }

  return empty;
}

export function getAudioDurationFromUrl(objectUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const done = (val: string) => {
      audio.src = '';
      resolve(val);
    };
    const timer = setTimeout(() => done(''), 5000);
    audio.onloadedmetadata = () => {
      clearTimeout(timer);
      const secs = audio.duration;
      if (!Number.isFinite(secs) || secs <= 0) {
        done('');
        return;
      }
      const m = Math.floor(secs / 60);
      const s = Math.floor(secs % 60);
      done(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    };
    audio.onerror = () => {
      clearTimeout(timer);
      done('');
    };
    audio.src = objectUrl;
  });
}

export async function compressImageToBase64(
  file: Blob,
  maxDim = 768,
): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64 = dataUrl.split(',')[1] || '';
      resolve({ base64, mimeType: 'image/jpeg', dataUrl });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image decode failed'));
    };
    img.src = url;
  });
}

function guessMimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'audio/mp3';
}

export async function extractSmartFiles(files: File[]): Promise<ExtractedBundle> {
  let audioFile: File | null = null;
  let coverBlob: Blob | null = null;
  let lyricsFileText = '';
  const zipFileNames: string[] = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.zip')) {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files).filter((e) => !e.dir && !e.name.startsWith('__MACOSX/'));
      for (const entry of entries) {
        const cleanName = entry.name.split('/').pop() || entry.name;
        zipFileNames.push(cleanName);
        if (!audioFile && AUDIO_EXT_RE.test(cleanName)) {
          const blob = await entry.async('blob');
          audioFile = new File([blob], cleanName, { type: guessMimeFromName(cleanName) });
        } else if (!coverBlob && IMAGE_EXT_RE.test(cleanName)) {
          coverBlob = await entry.async('blob');
        } else if (!lyricsFileText && LYRICS_EXT_RE.test(cleanName)) {
          const text = await entry.async('text');
          // Strip LRC timestamps like [01:23.45]
          lyricsFileText = text.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
        }
      }
    } else if (!audioFile && AUDIO_EXT_RE.test(file.name)) {
      audioFile = file;
    } else if (!coverBlob && IMAGE_EXT_RE.test(file.name)) {
      coverBlob = file;
    } else if (!lyricsFileText && LYRICS_EXT_RE.test(file.name)) {
      const text = await file.text();
      lyricsFileText = text.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
    }
  }

  let audioPreviewUrl = '';
  let duration = '';
  let id3: ParsedId3Tags = {
    title: '',
    artist: '',
    album: '',
    genre: '',
    year: '',
    lyrics: '',
    coverDataUrl: '',
    coverBase64: '',
    coverMimeType: '',
  };

  if (audioFile) {
    audioPreviewUrl = URL.createObjectURL(audioFile);
    // Read ID3 tags from the first 2.5MB (covers almost all ID3v2 headers + embedded covers)
    const slice = audioFile.slice(0, Math.min(audioFile.size, 2_500_000));
    const buf = await slice.arrayBuffer();
    id3 = parseId3FromBuffer(buf);
    // Fallback ID3v1 tail read
    if (!id3.title && audioFile.size > 128) {
      const tail = await audioFile.slice(audioFile.size - 128).arrayBuffer();
      const tailTags = parseId3FromBuffer(tail);
      if (tailTags.title) {
        id3.title = id3.title || tailTags.title;
        id3.artist = id3.artist || tailTags.artist;
        id3.album = id3.album || tailTags.album;
        id3.year = id3.year || tailTags.year;
      }
    }
    duration = await getAudioDurationFromUrl(audioPreviewUrl);
  }

  let coverPreviewUrl = '';
  let coverBase64 = '';
  let coverMimeType = '';

  if (coverBlob) {
    try {
      const compressed = await compressImageToBase64(coverBlob, 768);
      coverPreviewUrl = compressed.dataUrl;
      coverBase64 = compressed.base64;
      coverMimeType = compressed.mimeType;
    } catch {
      coverPreviewUrl = URL.createObjectURL(coverBlob);
    }
  } else if (id3.coverDataUrl) {
    coverPreviewUrl = id3.coverDataUrl;
    coverBase64 = id3.coverBase64;
    coverMimeType = id3.coverMimeType;
  }

  return {
    audioFile,
    audioPreviewUrl,
    audioFileName: audioFile?.name || files[0]?.name || '',
    audioMimeType: audioFile?.type || guessMimeFromName(audioFile?.name || ''),
    duration,
    coverPreviewUrl,
    coverBase64,
    coverMimeType,
    lyricsFileText,
    zipFileNames,
    id3,
  };
}

export interface BulkCoverCandidate {
  id: string;
  name: string;
  folder: string;
  previewUrl: string;
  base64: string;
  mimeType: string;
}

export interface BulkTrackDraft {
  id: string;
  audioFile: File;
  audioFileName: string;
  audioMimeType: string;
  audioPreviewUrl: string;
  folder: string;
  duration: string;
  id3: ParsedId3Tags;
  lyricsFileText: string;
  matchedCoverName: string;
  coverPreviewUrl: string;
  coverBase64: string;
  coverMimeType: string;
  coverMatchSource: 'filename' | 'folder' | 'embedded' | 'single-cover' | 'ai' | 'preset' | 'none';
  // Editable metadata fields
  title: string;
  titleEn: string;
  artist: string;
  category: 'single' | 'album' | 'live';
  genre: string;
  releaseYear: number;
  description: string;
  seoTitle: string;
  seoDescription: string;
  tags: string[];
  lyrics: string;
  lyricist: string;
  composer: string;
  arranger: string;
  audioUrl: string;
  coverUrl: string;
  published: boolean;
  status: 'pending' | 'analyzing' | 'ready' | 'saving' | 'saved' | 'error';
  errorText?: string;
}

function normalizeMatchKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/\b(cover|artwork|art|front|folder|thumb|thumbnail|320|128|192|256|mp3|wav|flac|final|master|mix|remix|www|com|ir|net|song|track|official|audio)\b/gi, ' ')
    .replace(/[_\-.,()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchScore(aRaw: string, bRaw: string): number {
  const a = normalizeMatchKey(aRaw);
  const b = normalizeMatchKey(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (a.includes(b) || b.includes(a)) return 82;
  const tokA = new Set(a.split(' ').filter((t) => t.length > 1));
  const tokB = new Set(b.split(' ').filter((t) => t.length > 1));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let overlap = 0;
  tokA.forEach((t) => {
    if (tokB.has(t)) overlap += 1;
  });
  return overlap === 0 ? 0 : Math.round((overlap / Math.max(tokA.size, tokB.size)) * 75);
}

export async function extractBulkSmartBundles(
  files: File[],
  defaultArtist = 'جواد آبادیان',
): Promise<{ items: BulkTrackDraft[]; covers: BulkCoverCandidate[] }> {
  const audioEntries: Array<{ file: File; name: string; folder: string }> = [];
  const rawCovers: Array<{ blob: Blob; name: string; folder: string }> = [];
  const lyricsEntries: Array<{ text: string; name: string; folder: string }> = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files).filter(
        (e) => !e.dir && !e.name.startsWith('__MACOSX/'),
      );
      for (const entry of entries) {
        const parts = entry.name.split('/');
        const cleanName = parts.pop() || entry.name;
        const folder = parts.join('/').toLowerCase();
        if (AUDIO_EXT_RE.test(cleanName)) {
          const blob = await entry.async('blob');
          audioEntries.push({
            file: new File([blob], cleanName, { type: guessMimeFromName(cleanName) }),
            name: cleanName,
            folder,
          });
        } else if (IMAGE_EXT_RE.test(cleanName)) {
          const blob = await entry.async('blob');
          rawCovers.push({ blob, name: cleanName, folder });
        } else if (LYRICS_EXT_RE.test(cleanName)) {
          const rawText = await entry.async('text');
          lyricsEntries.push({
            text: rawText.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim(),
            name: cleanName,
            folder,
          });
        }
      }
    } else if (AUDIO_EXT_RE.test(file.name)) {
      audioEntries.push({ file, name: file.name, folder: '' });
    } else if (IMAGE_EXT_RE.test(file.name)) {
      rawCovers.push({ blob: file, name: file.name, folder: '' });
    } else if (LYRICS_EXT_RE.test(file.name)) {
      const rawText = await file.text();
      lyricsEntries.push({
        text: rawText.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim(),
        name: file.name,
        folder: '',
      });
    }
  }

  // Compress uploaded covers into fast thumbnails for preview & AI inspection
  const covers: BulkCoverCandidate[] = [];
  for (let i = 0; i < rawCovers.length; i += 1) {
    const c = rawCovers[i];
    try {
      const compressed = await compressImageToBase64(c.blob, 640);
      covers.push({
        id: `cov_${i}_${Date.now().toString(36)}`,
        name: c.name,
        folder: c.folder,
        previewUrl: compressed.dataUrl,
        base64: compressed.base64,
        mimeType: compressed.mimeType,
      });
    } catch {
      covers.push({
        id: `cov_${i}_${Date.now().toString(36)}`,
        name: c.name,
        folder: c.folder,
        previewUrl: URL.createObjectURL(c.blob),
        base64: '',
        mimeType: guessMimeFromName(c.name),
      });
    }
  }

  const items: BulkTrackDraft[] = [];
  for (let i = 0; i < audioEntries.length; i += 1) {
    const entry = audioEntries[i];
    const audioPreviewUrl = URL.createObjectURL(entry.file);
    const slice = entry.file.slice(0, Math.min(entry.file.size, 2_500_000));
    const buf = await slice.arrayBuffer();
    const id3 = parseId3FromBuffer(buf);

    if (!id3.title && entry.file.size > 128) {
      const tail = await entry.file.slice(entry.file.size - 128).arrayBuffer();
      const tailTags = parseId3FromBuffer(tail);
      if (tailTags.title) {
        id3.title = id3.title || tailTags.title;
        id3.artist = id3.artist || tailTags.artist;
        id3.album = id3.album || tailTags.album;
        id3.year = id3.year || tailTags.year;
      }
    }

    const duration = await getAudioDurationFromUrl(audioPreviewUrl);

    // Match best cover by filename/title score, then same folder, then embedded ID3 APIC, then single cover
    let bestCover: BulkCoverCandidate | null = null;
    let bestScore = 0;
    for (const cov of covers) {
      const score = Math.max(
        matchScore(entry.name, cov.name),
        id3.title ? matchScore(id3.title, cov.name) : 0,
      );
      if (score > bestScore) {
        bestScore = score;
        bestCover = cov;
      }
    }

    let matchedCoverName = '';
    let coverPreviewUrl = '';
    let coverBase64 = '';
    let coverMimeType = '';
    let coverMatchSource: BulkTrackDraft['coverMatchSource'] = 'none';

    if (bestCover && bestScore >= 45) {
      matchedCoverName = bestCover.name;
      coverPreviewUrl = bestCover.previewUrl;
      coverBase64 = bestCover.base64;
      coverMimeType = bestCover.mimeType;
      coverMatchSource = 'filename';
    } else if (
      entry.folder &&
      covers.some((c) => c.folder === entry.folder)
    ) {
      const sameFolderCover = covers.find((c) => c.folder === entry.folder)!;
      matchedCoverName = sameFolderCover.name;
      coverPreviewUrl = sameFolderCover.previewUrl;
      coverBase64 = sameFolderCover.base64;
      coverMimeType = sameFolderCover.mimeType;
      coverMatchSource = 'folder';
    } else if (id3.coverDataUrl) {
      coverPreviewUrl = id3.coverDataUrl;
      coverBase64 = id3.coverBase64;
      coverMimeType = id3.coverMimeType;
      coverMatchSource = 'embedded';
    } else if (covers.length === 1) {
      matchedCoverName = covers[0].name;
      coverPreviewUrl = covers[0].previewUrl;
      coverBase64 = covers[0].base64;
      coverMimeType = covers[0].mimeType;
      coverMatchSource = 'single-cover';
    }

    // Match best lyrics file
    let lyricsFileText = '';
    let bestLyricScore = 0;
    for (const lyr of lyricsEntries) {
      const score = Math.max(
        matchScore(entry.name, lyr.name),
        id3.title ? matchScore(id3.title, lyr.name) : 0,
      );
      if (score > bestLyricScore) {
        bestLyricScore = score;
        lyricsFileText = lyr.text;
      }
    }
    if (bestLyricScore < 40 && lyricsEntries.length === 1 && audioEntries.length === 1) {
      lyricsFileText = lyricsEntries[0].text;
    }

    const baseTitle = id3.title || cleanFileTitle(entry.name);
    const hasLatinOnly = /^[a-zA-Z0-9\s\-_'()]+$/.test(baseTitle);

    items.push({
      id: `bulk_${i}_${Math.random().toString(36).slice(2, 7)}`,
      audioFile: entry.file,
      audioFileName: entry.name,
      audioMimeType: entry.file.type || guessMimeFromName(entry.name),
      audioPreviewUrl,
      folder: entry.folder,
      duration,
      id3,
      lyricsFileText,
      matchedCoverName,
      coverPreviewUrl,
      coverBase64,
      coverMimeType,
      coverMatchSource,
      title: baseTitle,
      titleEn: hasLatinOnly ? baseTitle : '',
      artist: id3.artist || defaultArtist,
      category: 'single',
      genre: id3.genre || 'پاپ احساسی',
      releaseYear: Number(id3.year) >= 1300 && Number(id3.year) <= 2100 ? Number(id3.year) : 1405,
      description: '',
      seoTitle: '',
      seoDescription: '',
      tags: [],
      lyrics: lyricsFileText || id3.lyrics || '',
      lyricist: defaultArtist,
      composer: defaultArtist,
      arranger: '',
      audioUrl: '',
      coverUrl: '',
      published: true,
      status: 'pending',
    });
  }

  return { items, covers };
}
