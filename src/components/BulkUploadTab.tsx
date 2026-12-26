import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { createTrack } from '../services/musicService';
import {
  BLUEPRINT_LIMITS,
  CATEGORY_LABELS,
  GENERATED_ASSETS,
  PRESET_COVERS,
  type TrackCategory,
} from '../types';
import {
  formatPersianNumber,
  isValidDuration,
  isValidSafeUrl,
  normalizeAudioUrl,
} from '../utils/media';
import {
  extractBulkSmartBundles,
  fileToBase64,
  type BulkCoverCandidate,
  type BulkTrackDraft,
} from '../utils/smartAudio';

interface BulkUploadTabProps {
  user: User | null;
  isGoogleAdmin: boolean;
  artistDefault: string;
  onSignInGoogle: () => void;
  onNotify: (msg: { type: 'ok' | 'err'; text: string }) => void;
}

const MATCH_SOURCE_LABELS: Record<BulkTrackDraft['coverMatchSource'], string> = {
  filename: 'هماهنگ با نام فایل',
  folder: 'هماهنگ با پوشه',
  embedded: 'کاور داخلی MP3',
  'single-cover': 'تک‌کاور آپلودی',
  ai: 'تطبیق هوشمند AI',
  preset: 'کاور انتخابی',
  none: 'کاور پیش‌فرض',
};

const FALLBACK_COVERS = [
  GENERATED_ASSETS.coverShab,
  GENERATED_ASSETS.coverAvay,
  GENERATED_ASSETS.coverKavir,
];

function revokeIfBlob(url: string | undefined) {
  if (url && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke failure
    }
  }
}

export function BulkUploadTab({
  user,
  isGoogleAdmin,
  artistDefault,
  onSignInGoogle,
  onNotify,
}: BulkUploadTabProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [analyzingAll, setAnalyzingAll] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [items, setItems] = useState<BulkTrackDraft[]>([]);
  const [covers, setCovers] = useState<BulkCoverCandidate[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [transcribingId, setTranscribingId] = useState<string | null>(null);

  const itemsRef = useRef<BulkTrackDraft[]>([]);
  const coversRef = useRef<BulkCoverCandidate[]>([]);
  itemsRef.current = items;
  coversRef.current = covers;

  useEffect(() => {
    return () => {
      previewAudioRef.current?.pause();
      itemsRef.current.forEach((it) => {
        revokeIfBlob(it.audioPreviewUrl);
      });
      coversRef.current.forEach((c) => {
        revokeIfBlob(c.previewUrl);
      });
    };
  }, []);

  const updateItem = (id: string, patch: Partial<BulkTrackDraft>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.removeAttribute('src');
    }
    setPlayingId(null);
  };

  const togglePreview = (item: BulkTrackDraft) => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (playingId === item.id) {
      audio.pause();
      setPlayingId(null);
      return;
    }
    audio.src = item.audioPreviewUrl;
    audio.load();
    audio
      .play()
      .then(() => setPlayingId(item.id))
      .catch(() => {
        setPlayingId(null);
        onNotify({ type: 'err', text: `پخش پیش‌نمایش «${item.title || item.audioFileName}» ممکن نشد.` });
      });
  };

  const runBatchAnalyze = async (
    targetItems: BulkTrackDraft[],
    availableCovers: BulkCoverCandidate[],
  ) => {
    const unsaved = targetItems.filter((it) => it.status !== 'saved');
    if (unsaved.length === 0) return;

    setAnalyzingAll(true);
    setProgressText(
      `در حال تحلیل هوشمند و تطبیق دو‌زبانه فارسی و انگلیسی (${formatPersianNumber(unsaved.length)} اثر)...`,
    );

    const unsavedIds = new Set(unsaved.map((it) => it.id));
    setItems((prev) =>
      prev.map((it) =>
        unsavedIds.has(it.id) ? { ...it, status: 'analyzing', errorText: undefined } : it,
      ),
    );

    const coverFileNames = availableCovers.map((c) => c.name);
    const coverByLower = new Map<string, BulkCoverCandidate>();
    availableCovers.forEach((c) => coverByLower.set(c.name.trim().toLowerCase(), c));

    const chunkSize = 12;
    let totalMatched = 0;
    let hadError = false;

    for (let start = 0; start < unsaved.length; start += chunkSize) {
      const chunk = unsaved.slice(start, start + chunkSize);
      setProgressText(
        `در حال شناسایی هوشمند بسته ${formatPersianNumber(Math.floor(start / chunkSize) + 1)} از ${formatPersianNumber(Math.ceil(unsaved.length / chunkSize))}...`,
      );

      try {
        const res = await fetch('/api/smart-analyze-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            artistDefault: artistDefault || 'جواد آبادیان',
            coverFileNames,
            items: chunk.map((it) => ({
              id: it.id,
              fileName: it.audioFileName,
              id3Title: it.id3.title,
              id3Artist: it.id3.artist,
              id3Album: it.id3.album,
              id3Genre: it.id3.genre,
              id3Year: it.id3.year,
              duration: it.duration,
              matchedCoverName: it.matchedCoverName,
            })),
          }),
        });

        const data = (await res.json()) as {
          error?: string;
          results?: Array<{
            id: string;
            title: string;
            titleEn: string;
            artist: string;
            category: TrackCategory;
            genre: string;
            releaseYear: number;
            description: string;
            seoTitle: string;
            seoDescription: string;
            tags: string[];
            suggestedCoverFileName: string;
          }>;
        };

        if (!res.ok) {
          hadError = true;
          const errText = data?.error || 'سرویس تحلیل هوشمند گروهی در دسترس نیست.';
          setItems((prev) =>
            prev.map((it) =>
              chunk.some((c) => c.id === it.id)
                ? { ...it, status: 'ready', errorText: errText }
                : it,
            ),
          );
          onNotify({ type: 'err', text: errText });
          continue;
        }

        const resultMap = new Map((data.results ?? []).map((r) => [r.id, r]));
        totalMatched += resultMap.size;

        setItems((prev) =>
          prev.map((it) => {
            const match = resultMap.get(it.id);
            if (!match) {
              return chunk.some((c) => c.id === it.id)
                ? { ...it, status: 'ready' }
                : it;
            }

            let nextCoverName = it.matchedCoverName;
            let nextCoverPreview = it.coverPreviewUrl;
            let nextCoverBase64 = it.coverBase64;
            let nextCoverMime = it.coverMimeType;
            let nextCoverSource = it.coverMatchSource;

            if (match.suggestedCoverFileName) {
              const found = coverByLower.get(match.suggestedCoverFileName.trim().toLowerCase());
              if (found && (it.coverMatchSource === 'none' || it.coverMatchSource === 'single-cover' || it.coverMatchSource === 'filename' || it.coverMatchSource === 'ai')) {
                nextCoverName = found.name;
                nextCoverPreview = found.previewUrl;
                nextCoverBase64 = found.base64;
                nextCoverMime = found.mimeType;
                nextCoverSource = 'ai';
              }
            }

            return {
              ...it,
              title: match.title || it.title,
              titleEn: match.titleEn || it.titleEn,
              artist: match.artist || it.artist || artistDefault || 'جواد آبادیان',
              category: match.category || it.category,
              genre: match.genre || it.genre,
              releaseYear: match.releaseYear || it.releaseYear,
              description: match.description || it.description,
              seoTitle: match.seoTitle || it.seoTitle,
              seoDescription: match.seoDescription || it.seoDescription,
              tags:
                Array.isArray(match.tags) && match.tags.length > 0
                  ? match.tags.slice(0, BLUEPRINT_LIMITS.maxTags)
                  : it.tags,
              matchedCoverName: nextCoverName,
              coverPreviewUrl: nextCoverPreview,
              coverBase64: nextCoverBase64,
              coverMimeType: nextCoverMime,
              coverMatchSource: nextCoverSource,
              status: 'ready',
              errorText: undefined,
            };
          }),
        );
      } catch {
        hadError = true;
        setItems((prev) =>
          prev.map((it) =>
            chunk.some((c) => c.id === it.id)
              ? { ...it, status: 'ready', errorText: 'خطای ارتباط با سرویس هوش مصنوعی.' }
              : it,
          ),
        );
      }
    }

    setAnalyzingAll(false);
    setProgressText('');

    if (totalMatched > 0 && !hadError) {
      onNotify({
        type: 'ok',
        text: `${formatPersianNumber(totalMatched)} آهنگ با نام فارسی و انگلیسی، تگ‌های سئو و تطبیق کاور هوشمند شناسایی شد.`,
      });
    } else if (totalMatched > 0 && hadError) {
      onNotify({
        type: 'ok',
        text: `تحلیل برای ${formatPersianNumber(totalMatched)} اثر انجام شد؛ موارد دارای خطا را می‌توانید مجدد بررسی کنید.`,
      });
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setExtracting(true);
    setProgressText('در حال بازکردن فایل‌ها و زیپ‌ها، خواندن تگ‌های ID3 و تطبیق اولیه کاورها...');

    try {
      const { items: extractedItems, covers: extractedCovers } = await extractBulkSmartBundles(
        files,
        artistDefault || 'جواد آبادیان',
      );

      if (extractedItems.length === 0 && extractedCovers.length === 0) {
        onNotify({
          type: 'err',
          text: 'فایل صوتی یا تصویری معتبری یافت نشد. فرمت‌های مجاز: MP3, WAV, M4A, OGG, FLAC, ZIP, JPG, PNG, WEBP.',
        });
        return;
      }

      // Assign fallback studio coverUrl (external-safe, never storing huge base64 inside Firestore)
      const normalizedNewItems = extractedItems.map((it, idx) => ({
        ...it,
        coverUrl: it.coverUrl || FALLBACK_COVERS[(itemsRef.current.length + idx) % FALLBACK_COVERS.length],
      }));

      const mergedCovers = [...coversRef.current, ...extractedCovers];
      const mergedItems = [...itemsRef.current, ...normalizedNewItems];

      setCovers(mergedCovers);
      setItems(mergedItems);

      if (normalizedNewItems.length > 0) {
        await runBatchAnalyze(normalizedNewItems, mergedCovers);
      } else {
        onNotify({
          type: 'ok',
          text: `${formatPersianNumber(extractedCovers.length)} تصویر کاور به لیست اضافه شد. می‌توانید دکمه «تحلیل و تطبیق هوشمند همه» را بزنید.`,
        });
      }
    } catch {
      onNotify({
        type: 'err',
        text: 'خواندن بعضی از فایل‌ها یا آرشیو ZIP ممکن نشد. از سالم بودن فایل‌ها مطمئن شوید.',
      });
    } finally {
      setExtracting(false);
      setProgressText('');
    }
  };

  const handleSelectCoverOption = (itemId: string, value: string) => {
    if (value.startsWith('cov:')) {
      const covId = value.slice(4);
      const found = covers.find((c) => c.id === covId);
      if (found) {
        updateItem(itemId, {
          matchedCoverName: found.name,
          coverPreviewUrl: found.previewUrl,
          coverBase64: found.base64,
          coverMimeType: found.mimeType,
          coverMatchSource: 'filename',
        });
      }
      return;
    }
    if (value.startsWith('preset:')) {
      const url = value.slice(7);
      updateItem(itemId, {
        matchedCoverName: '',
        coverPreviewUrl: url,
        coverBase64: '',
        coverMimeType: '',
        coverUrl: url,
        coverMatchSource: 'preset',
      });
      return;
    }
    if (value === 'embedded') {
      const item = items.find((i) => i.id === itemId);
      if (item?.id3.coverDataUrl) {
        updateItem(itemId, {
          matchedCoverName: '',
          coverPreviewUrl: item.id3.coverDataUrl,
          coverBase64: item.id3.coverBase64,
          coverMimeType: item.id3.coverMimeType,
          coverMatchSource: 'embedded',
        });
      }
    }
  };

  const handleRemoveItem = (id: string) => {
    if (playingId === id) stopPreview();
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target) revokeIfBlob(target.audioPreviewUrl);
      return prev.filter((it) => it.id !== id);
    });
    if (expandedId === id) setExpandedId(null);
  };

  const handleClearQueue = () => {
    stopPreview();
    items.forEach((it) => revokeIfBlob(it.audioPreviewUrl));
    covers.forEach((c) => revokeIfBlob(c.previewUrl));
    setItems([]);
    setCovers([]);
    setExpandedId(null);
    setTagDrafts({});
    setProgressText('');
  };

  const handleAddTag = (itemId: string) => {
    const clean = (tagDrafts[itemId] || '').trim().slice(0, BLUEPRINT_LIMITS.tagLen);
    if (!clean) return;
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        if (it.tags.includes(clean) || it.tags.length >= BLUEPRINT_LIMITS.maxTags) return it;
        return { ...it, tags: [...it.tags, clean] };
      }),
    );
    setTagDrafts((prev) => ({ ...prev, [itemId]: '' }));
  };

  const handleRemoveTag = (itemId: string, tag: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === itemId ? { ...it, tags: it.tags.filter((t) => t !== tag) } : it,
      ),
    );
  };

  const handleTranscribeRow = async (item: BulkTrackDraft) => {
    if (item.audioFile.size > 10 * 1024 * 1024) {
      onNotify({
        type: 'err',
        text: `حجم «${item.audioFileName}» بیش از ۱۰ مگابایت است و برای استخراج خودکار متن ترانه مناسب نیست.`,
      });
      return;
    }
    setTranscribingId(item.id);
    try {
      const audioBase64 = await fileToBase64(item.audioFile);
      const res = await fetch('/api/transcribe-lyrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: item.audioMimeType || 'audio/mp3',
        }),
      });
      const data = (await res.json()) as { lyrics?: string; error?: string };
      if (!res.ok) {
        onNotify({ type: 'err', text: data?.error || 'استخراج متن ترانه انجام نشد.' });
        return;
      }
      updateItem(item.id, { lyrics: data.lyrics || item.lyrics });
      onNotify({ type: 'ok', text: `متن ترانه «${item.title || item.audioFileName}» استخراج شد.` });
    } catch {
      onNotify({ type: 'err', text: 'خطا در ارتباط با سرویس پیاده‌سازی صدا.' });
    } finally {
      setTranscribingId(null);
    }
  };

  const handleSaveAll = async () => {
    if (!user || !isGoogleAdmin) {
      onNotify({
        type: 'err',
        text: 'برای ثبت گروهی در دیتابیس ابری Firebase، ابتدا دکمه «اتصال حساب گوگل مدیر» را بزنید.',
      });
      onSignInGoogle();
      return;
    }

    const targets = items.filter((it) => it.status !== 'saved');
    if (targets.length === 0) return;

    setSavingAll(true);
    let savedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < targets.length; i += 1) {
      const item = targets[i];
      setProgressText(
        `در حال ثبت اثر ${formatPersianNumber(i + 1)} از ${formatPersianNumber(targets.length)}: ${item.title || item.audioFileName}`,
      );

      const cleanTitle = item.title.trim();
      if (!cleanTitle) {
        failedCount += 1;
        updateItem(item.id, { status: 'error', errorText: 'نام فارسی آهنگ الزامی است.' });
        continue;
      }
      if (item.duration.trim() && !isValidDuration(item.duration)) {
        failedCount += 1;
        updateItem(item.id, { status: 'error', errorText: 'فرمت مدت زمان باید MM:SS باشد.' });
        continue;
      }
      const normalizedAudio = normalizeAudioUrl(item.audioUrl);
      if (normalizedAudio && !isValidSafeUrl(normalizedAudio, false)) {
        failedCount += 1;
        updateItem(item.id, {
          status: 'error',
          errorText: 'لینک صوتی باید با https:// یا http:// شروع شود.',
        });
        continue;
      }

      // Never store raw base64 images inside Firestore (1MB document cap)
      const safeCoverUrl =
        item.coverUrl && !item.coverUrl.startsWith('data:') && isValidSafeUrl(item.coverUrl, true)
          ? item.coverUrl
          : FALLBACK_COVERS[i % FALLBACK_COVERS.length];

      updateItem(item.id, { status: 'saving', errorText: undefined });

      const cleanEn = item.titleEn.trim();
      const artistName = item.artist.trim() || artistDefault || 'جواد آبادیان';

      try {
        await createTrack(user, {
          title: cleanTitle,
          titleEn: cleanEn,
          artist: artistName,
          category: item.category,
          genre: item.genre.trim() || 'پاپ احساسی',
          releaseYear: Number(item.releaseYear) || 1405,
          duration: item.duration.trim(),
          audioUrl: normalizedAudio,
          coverUrl: safeCoverUrl,
          lyrics: item.lyrics,
          lyricist: item.lyricist.trim() || artistName,
          composer: item.composer.trim() || artistName,
          arranger: item.arranger.trim(),
          description: item.description.trim(),
          tags: item.tags.slice(0, BLUEPRINT_LIMITS.maxTags),
          seoTitle:
            item.seoTitle.trim() ||
            `دانلود آهنگ ${cleanTitle}${cleanEn ? ` (${cleanEn})` : ''} از ${artistName}`,
          seoDescription:
            item.seoDescription.trim() ||
            item.description.trim() ||
            `شنیدن آنلاین و دانلود مستقیم آهنگ ${cleanTitle}${cleanEn ? ` (${cleanEn})` : ''} با صدای ${artistName} / Javad Abadian به همراه متن ترانه.`,
          published: item.published,
        });
        savedCount += 1;
        updateItem(item.id, { status: 'saved', errorText: undefined });
      } catch (err) {
        failedCount += 1;
        const msg =
          err instanceof Error && err.message.includes('Quota exceeded')
            ? 'سهمیه روزانه دیتابیس پر شده است.'
            : 'خطا در ذخیره در دیتابیس.';
        updateItem(item.id, { status: 'error', errorText: msg });
      }
    }

    setSavingAll(false);
    setProgressText('');

    if (savedCount > 0 && failedCount === 0) {
      onNotify({
        type: 'ok',
        text: `${formatPersianNumber(savedCount)} اثر با نام فارسی و انگلیسی و تگ‌های سئو با موفقیت ثبت و منتشر شد.`,
      });
    } else if (savedCount > 0) {
      onNotify({
        type: 'ok',
        text: `${formatPersianNumber(savedCount)} اثر ثبت شد و ${formatPersianNumber(failedCount)} اثر نیاز به بررسی دارد.`,
      });
    } else {
      onNotify({
        type: 'err',
        text: 'هیچ اثری ثبت نشد. خطاهای کنار هر ردیف را بررسی کنید.',
      });
    }
  };

  const unsavedCount = items.filter((it) => it.status !== 'saved').length;
  const savedCount = items.filter((it) => it.status === 'saved').length;
  const busy = extracting || analyzingAll || savingAll;

  return (
    <div className="space-y-5">
      <audio
        ref={previewAudioRef}
        preload="none"
        onEnded={() => setPlayingId(null)}
        onError={() => setPlayingId(null)}
      />

      {/* Bulk Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleFilesSelected(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed p-5 sm:p-7 text-center transition-colors ${
          dragActive
            ? 'border-[#E5A93C] bg-[#E5A93C]/10'
            : 'border-white/15 hover:border-[#E5A93C]/60 bg-[#09090B]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".mp3,.wav,.m4a,.ogg,.flac,.aac,.zip,.jpg,.jpeg,.png,.webp,.txt,.lrc"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-[#E5A93C]/15 text-[#E5A93C] flex items-center justify-center">
            {extracting || analyzingAll ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <Layers className="w-6 h-6" />
            )}
          </div>

          <div className="space-y-1">
            <p className="text-sm sm:text-base font-semibold text-[#F4F4F5]">
              چندین آهنگ، تصویر کاور، متن ترانه یا آرشیو ZIP را یکجا اینجا رها کنید
            </p>
            <p className="text-xs text-[#A1A1AA] leading-6 max-w-2xl mx-auto">
              هوش مصنوعی به‌صورت گروهی نام فارسی و انگلیسی هر آهنگ را استخراج می‌کند، کاورها را حتی با تطبیق فارسی و فینگلیش به آهنگ درست متصل می‌کند و تگ‌های سئو گوگل را برای همه می‌سازد.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] disabled:opacity-50 transition-colors px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              افزودن فایل‌های گروهی (آهنگ / کاور / ZIP)
            </button>

            {items.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={busy || unsavedCount === 0}
                  onClick={() => void runBatchAnalyze(items, covers)}
                  className="inline-flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/15 text-[#F4F4F5] disabled:opacity-50 transition-colors px-4 py-2.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#E5A93C] ${analyzingAll ? 'animate-spin' : ''}`} />
                  تحلیل و تطبیق هوشمند همه
                </button>

                <button
                  type="button"
                  disabled={busy || unsavedCount === 0}
                  onClick={() => void handleSaveAll()}
                  className="inline-flex items-center gap-2 bg-[#E5A93C]/20 hover:bg-[#E5A93C]/30 border border-[#E5A93C]/40 text-[#F4F4F5] disabled:opacity-50 transition-colors px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#E5A93C]" />
                  ثبت و انتشار همه ({formatPersianNumber(unsavedCount)})
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleClearQueue}
                  className="text-xs text-[#71717A] hover:text-red-400 px-2.5 py-2 cursor-pointer whitespace-nowrap"
                >
                  پاک‌کردن لیست
                </button>
              </>
            )}
          </div>

          {progressText && (
            <p className="text-xs text-[#E5A93C] pt-1">{progressText}</p>
          )}
        </div>
      </div>

      {/* Uploaded Covers Strip */}
      {covers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#09090B] border border-white/10">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA] shrink-0">
            <ImageIcon className="w-3.5 h-3.5 text-[#E5A93C]" />
            کاورهای شناسایی‌شده ({formatPersianNumber(covers.length)}):
          </span>
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            {covers.map((cov) => (
              <div
                key={cov.id}
                className="flex items-center gap-1.5 bg-[#111114] border border-white/10 rounded-md pl-2 pr-1 py-1 shrink-0"
                title={cov.name}
              >
                <img
                  src={cov.previewUrl}
                  alt={cov.name}
                  className="w-6 h-6 rounded object-cover"
                />
                <span className="text-[11px] text-[#D4D4D8] max-w-[110px] truncate" dir="ltr">
                  {cov.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Queue Summary */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A1A1AA]">
          <div className="flex items-center gap-2">
            <span className="tabular-nums">کل صف: {formatPersianNumber(items.length)} آهنگ</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums text-[#E5A93C]">
              ثبت‌شده: {formatPersianNumber(savedCount)}
            </span>
            {unsavedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">آماده ثبت: {formatPersianNumber(unsavedCount)}</span>
              </>
            )}
          </div>
          <p className="text-[11px] text-[#71717A]">
            کاورهای آپلودی برای پیش‌نمایش و تشخیص هوشمند هستند؛ برای نمایش دائمی در سایت از کاورهای استودیویی یا لینک مستقیم تصویر استفاده کنید.
          </p>
        </div>
      )}

      {/* Editable Queue Rows */}
      {items.length > 0 && (
        <div className="space-y-3">
          {items.map((item) => {
            const expanded = expandedId === item.id;
            const isPlaying = playingId === item.id;
            const isSaved = item.status === 'saved';
            const isRowBusy = item.status === 'analyzing' || item.status === 'saving';
            const previewSrc = item.coverPreviewUrl || item.coverUrl || GENERATED_ASSETS.coverShab;

            let selectedCoverKey = `preset:${item.coverUrl || GENERATED_ASSETS.coverShab}`;
            if (item.coverMatchSource === 'embedded' && item.id3.coverDataUrl) {
              selectedCoverKey = 'embedded';
            } else if (item.matchedCoverName) {
              const matched = covers.find((c) => c.name === item.matchedCoverName);
              if (matched) selectedCoverKey = `cov:${matched.id}`;
            }

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-4 transition-colors ${
                  isSaved
                    ? 'bg-[#0D1410] border-emerald-500/30'
                    : item.status === 'error'
                      ? 'bg-[#170F0F] border-red-500/35'
                      : 'bg-[#09090B] border-white/10'
                }`}
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Cover Thumbnail + Matcher */}
                  <div className="lg:col-span-3 flex items-start gap-3">
                    <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-white/10 shrink-0 bg-[#111114]">
                      <img
                        src={previewSrc}
                        alt={item.title || item.audioFileName}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => togglePreview(item)}
                        aria-label={isPlaying ? 'توقف پیش‌نمایش' : 'پخش پیش‌نمایش'}
                        className="absolute inset-0 bg-black/40 hover:bg-black/55 flex items-center justify-center text-[#F4F4F5] transition-colors cursor-pointer"
                      >
                        {isPlaying ? (
                          <Pause className="w-4 h-4 fill-current text-[#E5A93C]" />
                        ) : (
                          <Play className="w-4 h-4 fill-current" />
                        )}
                      </button>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-[11px] text-[#71717A] truncate" dir="ltr" title={item.audioFileName}>
                        {item.audioFileName}
                      </p>
                      <select
                        disabled={isSaved}
                        value={selectedCoverKey}
                        onChange={(e) => handleSelectCoverOption(item.id, e.target.value)}
                        aria-label="انتخاب کاور هماهنگ"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2 py-1 text-[11px] text-[#E4E4E7] outline-none"
                      >
                        {covers.length > 0 && (
                          <optgroup label="کاورهای آپلودشده">
                            {covers.map((c) => (
                              <option key={c.id} value={`cov:${c.id}`}>
                                {c.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {item.id3.coverDataUrl && (
                          <optgroup label="کاور داخلی فایل">
                            <option value="embedded">کاور داخلی MP3</option>
                          </optgroup>
                        )}
                        <optgroup label="کاورهای استودیویی آماده">
                          {PRESET_COVERS.map((p) => (
                            <option key={p.url} value={`preset:${p.url}`}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <p className="text-[10px] text-[#E5A93C]/90">
                        {MATCH_SOURCE_LABELS[item.coverMatchSource]}
                        {item.duration ? ` · ${item.duration}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Bilingual Titles & Primary Metadata */}
                  <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="sm:col-span-2 lg:col-span-2">
                      <label className="block text-[10px] text-[#A1A1AA] mb-1">نام فارسی آهنگ *</label>
                      <input
                        type="text"
                        disabled={isSaved}
                        maxLength={BLUEPRINT_LIMITS.trackTitle}
                        value={item.title}
                        onChange={(e) => updateItem(item.id, { title: e.target.value })}
                        placeholder="مثلاً: شب باران"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none disabled:opacity-60"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-2">
                      <label className="block text-[10px] text-[#A1A1AA] mb-1">نام انگلیسی (English Title)</label>
                      <input
                        type="text"
                        dir="ltr"
                        disabled={isSaved}
                        maxLength={BLUEPRINT_LIMITS.trackTitleEn}
                        value={item.titleEn}
                        onChange={(e) => updateItem(item.id, { titleEn: e.target.value })}
                        placeholder="e.g. Shab-e Baran"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] font-mono outline-none disabled:opacity-60"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#A1A1AA] mb-1">دسته</label>
                      <select
                        disabled={isSaved}
                        value={item.category}
                        onChange={(e) =>
                          updateItem(item.id, { category: e.target.value as TrackCategory })
                        }
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2 py-1.5 text-xs text-[#F4F4F5] outline-none disabled:opacity-60"
                      >
                        <option value="single">{CATEGORY_LABELS.single}</option>
                        <option value="album">{CATEGORY_LABELS.album}</option>
                        <option value="live">{CATEGORY_LABELS.live}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#A1A1AA] mb-1">سبک</label>
                      <input
                        type="text"
                        disabled={isSaved}
                        maxLength={BLUEPRINT_LIMITS.genre}
                        value={item.genre}
                        onChange={(e) => updateItem(item.id, { genre: e.target.value })}
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2 py-1.5 text-xs text-[#F4F4F5] outline-none disabled:opacity-60"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#A1A1AA] mb-1">سال</label>
                      <input
                        type="number"
                        disabled={isSaved}
                        min={1300}
                        max={2100}
                        value={item.releaseYear}
                        onChange={(e) =>
                          updateItem(item.id, { releaseYear: Number(e.target.value) })
                        }
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2 py-1.5 text-xs text-[#F4F4F5] tabular-nums outline-none disabled:opacity-60"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#A1A1AA] mb-1">مدت</label>
                      <input
                        type="text"
                        dir="ltr"
                        disabled={isSaved}
                        maxLength={BLUEPRINT_LIMITS.duration}
                        value={item.duration}
                        onChange={(e) => updateItem(item.id, { duration: e.target.value })}
                        placeholder="03:45"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2 py-1.5 text-xs text-[#F4F4F5] font-mono outline-none disabled:opacity-60"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-4">
                      <input
                        type="url"
                        dir="ltr"
                        disabled={isSaved}
                        maxLength={BLUEPRINT_LIMITS.url}
                        value={item.audioUrl}
                        onChange={(e) => updateItem(item.id, { audioUrl: e.target.value })}
                        placeholder="لینک عمومی MP3 (اختیاری — Archive.org / Google Drive / Dropbox)"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-[11px] text-[#D4D4D8] font-mono outline-none disabled:opacity-60"
                      />
                    </div>
                  </div>

                  {/* Row Status + Actions */}
                  <div className="lg:col-span-2 flex lg:flex-col items-center lg:items-end justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {isRowBusy && (
                        <span className="inline-flex items-center gap-1 text-[#E5A93C]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {item.status === 'analyzing' ? 'تحلیل...' : 'ثبت...'}
                        </span>
                      )}
                      {isSaved && (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          ثبت شد
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span className="inline-flex items-center gap-1 text-red-400">
                          <AlertCircle className="w-3.5 h-3.5" />
                          خطا
                        </span>
                      )}
                      {item.status === 'ready' && item.tags.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[#A1A1AA]">
                          <Sparkles className="w-3 h-3 text-[#E5A93C]" />
                          {formatPersianNumber(item.tags.length)} تگ
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : item.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-[#E4E4E7] cursor-pointer whitespace-nowrap"
                      >
                        سئو و متن
                        {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemoveItem(item.id)}
                        aria-label={`حذف ${item.title || item.audioFileName} از صف`}
                        className="p-1.5 rounded-md text-[#71717A] hover:text-red-400 hover:bg-white/5 cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {item.errorText && (
                  <p className="mt-2.5 text-[11px] text-red-400">{item.errorText}</p>
                )}

                {/* Expanded SEO / Tags / Lyrics Drawer */}
                {expanded && (
                  <div className="mt-4 pt-4 border-t border-white/10 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] text-[#A1A1AA] mb-1">
                          عنوان سئو گوگل (SEO Title)
                        </label>
                        <input
                          type="text"
                          disabled={isSaved}
                          maxLength={BLUEPRINT_LIMITS.seoTitle}
                          value={item.seoTitle}
                          onChange={(e) => updateItem(item.id, { seoTitle: e.target.value })}
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#A1A1AA] mb-1">
                          لینک مستقیم کاور دائمی (اختیاری)
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          disabled={isSaved}
                          maxLength={BLUEPRINT_LIMITS.url}
                          value={item.coverUrl}
                          onChange={(e) => updateItem(item.id, { coverUrl: e.target.value })}
                          placeholder="https://..."
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#D4D4D8] font-mono outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] text-[#A1A1AA] mb-1">
                          توضیحات متا گوگل (Meta Description)
                        </label>
                        <textarea
                          rows={2}
                          disabled={isSaved}
                          maxLength={BLUEPRINT_LIMITS.seoDescription}
                          value={item.seoDescription}
                          onChange={(e) => updateItem(item.id, { seoDescription: e.target.value })}
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none resize-none leading-5"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#A1A1AA] mb-1">
                          توضیحات کوتاه اثر
                        </label>
                        <textarea
                          rows={2}
                          disabled={isSaved}
                          maxLength={BLUEPRINT_LIMITS.description}
                          value={item.description}
                          onChange={(e) => updateItem(item.id, { description: e.target.value })}
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none resize-none leading-5"
                        />
                      </div>
                    </div>

                    {/* Bilingual Tags */}
                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                        <Tag className="w-3.5 h-3.5 text-[#E5A93C]" />
                        تگ‌های سئو فارسی و انگلیسی ({formatPersianNumber(item.tags.length)} / {formatPersianNumber(BLUEPRINT_LIMITS.maxTags)})
                      </label>
                      {!isSaved && (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={BLUEPRINT_LIMITS.tagLen}
                            value={tagDrafts[item.id] || ''}
                            onChange={(e) =>
                              setTagDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddTag(item.id);
                              }
                            }}
                            placeholder="افزودن تگ فارسی یا انگلیسی..."
                            className="flex-1 bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddTag(item.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-xs text-[#F4F4F5] cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="w-3 h-3" />
                            افزودن
                          </button>
                        </div>
                      )}
                      {item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {item.tags.map((t) => (
                            <span
                              key={t}
                              className="inline-flex items-center gap-1 bg-[#111114] border border-white/15 rounded-md px-2 py-0.5 text-[11px] text-[#E4E4E7]"
                            >
                              {t}
                              {!isSaved && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTag(item.id, t)}
                                  aria-label={`حذف تگ ${t}`}
                                  className="text-[#71717A] hover:text-red-400 cursor-pointer"
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Credits */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-[#A1A1AA] mb-1">ترانه‌سرا</label>
                        <input
                          type="text"
                          disabled={isSaved}
                          maxLength={BLUEPRINT_LIMITS.credit}
                          value={item.lyricist}
                          onChange={(e) => updateItem(item.id, { lyricist: e.target.value })}
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#A1A1AA] mb-1">آهنگساز</label>
                        <input
                          type="text"
                          disabled={isSaved}
                          maxLength={BLUEPRINT_LIMITS.credit}
                          value={item.composer}
                          onChange={(e) => updateItem(item.id, { composer: e.target.value })}
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#A1A1AA] mb-1">تنظیم‌کننده</label>
                        <input
                          type="text"
                          disabled={isSaved}
                          maxLength={BLUEPRINT_LIMITS.credit}
                          value={item.arranger}
                          onChange={(e) => updateItem(item.id, { arranger: e.target.value })}
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-1.5 text-xs text-[#F4F4F5] outline-none"
                        />
                      </div>
                    </div>

                    {/* Lyrics + AI Transcribe */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[10px] text-[#A1A1AA]">متن ترانه</label>
                        {!isSaved && (
                          <button
                            type="button"
                            disabled={transcribingId === item.id}
                            onClick={() => void handleTranscribeRow(item)}
                            className="inline-flex items-center gap-1 text-[11px] text-[#E5A93C] hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            {transcribingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Mic className="w-3 h-3" />
                            )}
                            استخراج متن ترانه از صدا
                          </button>
                        )}
                      </div>
                      <textarea
                        rows={4}
                        disabled={isSaved}
                        maxLength={BLUEPRINT_LIMITS.lyrics}
                        value={item.lyrics}
                        onChange={(e) => updateItem(item.id, { lyrics: e.target.value })}
                        placeholder="متن ترانه فارسی یا فایل .lrc / .txt..."
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-md px-2.5 py-2 text-xs text-[#F4F4F5] outline-none resize-y leading-6"
                      />
                    </div>

                    {/* Publish toggle */}
                    <div className="flex items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs text-[#E4E4E7] cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={isSaved}
                          checked={item.published}
                          onChange={(e) => updateItem(item.id, { published: e.target.checked })}
                          className="accent-[#E5A93C] w-3.5 h-3.5"
                        />
                        منتشر شده (قابل مشاهده برای همه و گوگل)
                      </label>
                      {item.coverMatchSource === 'ai' && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#E5A93C]">
                          <Check className="w-3 h-3" />
                          کاور توسط هوش مصنوعی هماهنگ شده
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {items.length === 0 && (
        <div className="rounded-xl border border-white/10 bg-[#09090B]/60 p-6 text-xs text-[#A1A1AA] leading-7 space-y-2">
          <p className="font-semibold text-[#F4F4F5]">نکات حرفه‌ای برای آپلود گروهی هوشمند:</p>
          <ul className="list-disc list-inside space-y-1">
            <li>می‌توانید چند فایل <span dir="ltr" className="font-mono text-[#E4E4E7]">.mp3</span> و کاورها را همزمان انتخاب کنید یا همه را داخل یک فایل <span dir="ltr" className="font-mono text-[#E4E4E7]">.zip</span> بفرستید.</li>
            <li>حتی اگر نام آهنگ فارسی و نام کاور فینگلیش یا انگلیسی باشد (مثلاً «شب باران» و <span dir="ltr" className="font-mono text-[#E4E4E7]">shab_baran.jpg</span>)، هوش مصنوعی آن‌ها را به‌درستی به هم وصل می‌کند.</li>
            <li>برای هر آهنگ به‌صورت خودکار نام فارسی و انگلیسی، تگ‌های سئو گوگل، توضیحات متا و سال انتشار تکمیل می‌شود.</li>
          </ul>
        </div>
      )}
    </div>
  );
}
