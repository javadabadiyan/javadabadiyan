import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  ChevronDown,
  ChevronUp,
  FileAudio,
  FileArchive,
  HelpCircle,
  Loader2,
  Mic,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createTrack,
  deleteTrack,
  saveArtistProfile,
  seedSampleTracksForAdmin,
  updateTrack,
  type TrackInput,
} from '../services/musicService';
import {
  BLUEPRINT_LIMITS,
  CATEGORY_LABELS,
  GENERATED_ASSETS,
  PRESET_COVERS,
  type ArtistProfile,
  type Track,
  type TrackCategory,
} from '../types';
import {
  formatPersianNumber,
  isValidDuration,
  isValidSafeUrl,
  normalizeAudioUrl,
} from '../utils/media';
import {
  cleanFileTitle,
  extractSmartFiles,
  fileToBase64,
  type ExtractedBundle,
} from '../utils/smartAudio';
import { BulkUploadTab } from './BulkUploadTab';
import { CoverArt } from './CoverArt';

interface AdminPanelProps {
  user: User | null;
  isGoogleAdmin: boolean;
  tracks: Track[];
  profile: ArtistProfile;
  onClose: () => void;
  onProfileSaved: (next: ArtistProfile) => void;
  onSignInGoogle: () => void;
  onLogoutAdmin?: () => void;
}

const EMPTY_FORM: TrackInput = {
  title: '',
  titleEn: '',
  artist: 'جواد آبادیان',
  category: 'single',
  genre: 'پاپ احساسی',
  releaseYear: 1405,
  duration: '03:45',
  audioUrl: '',
  coverUrl: GENERATED_ASSETS.coverShab,
  lyrics: '',
  lyricist: 'جواد آبادیان',
  composer: 'جواد آبادیان',
  arranger: '',
  description: '',
  tags: [],
  seoTitle: '',
  seoDescription: '',
  published: true,
};

export function AdminPanel({
  user,
  isGoogleAdmin,
  tracks,
  profile,
  onClose,
  onProfileSaved,
  onSignInGoogle,
  onLogoutAdmin,
}: AdminPanelProps) {
  const [tab, setTab] = useState<'tracks' | 'bulk' | 'profile'>('tracks');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(tracks.length === 0);
  const [form, setForm] = useState<TrackInput>(EMPTY_FORM);
  const [tagDraft, setTagDraft] = useState('');
  const [showHostingHelp, setShowHostingHelp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Smart upload & AI analysis state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [smartBusy, setSmartBusy] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [bundle, setBundle] = useState<ExtractedBundle | null>(null);
  const [smartStatus, setSmartStatus] = useState<string>('');

  const [profileForm, setProfileForm] = useState({
    artistName: profile.artistName,
    tagline: profile.tagline,
    bio: profile.bio,
    contactEmail: profile.contactEmail,
    instagram: profile.instagram,
    telegram: profile.telegram,
    youtube: profile.youtube,
    portraitUrl: profile.portraitUrl,
    studioUrl: profile.studioUrl,
  });

  const resetSmartState = () => {
    setBundle(null);
    setSmartStatus('');
    setTagDraft('');
  };

  const handleStartNew = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    resetSmartState();
    setShowForm(true);
    setFeedback(null);
  };

  const handleStartEdit = (track: Track) => {
    setEditingId(track.id);
    resetSmartState();
    setForm({
      title: track.title,
      titleEn: track.titleEn || '',
      artist: track.artist,
      category: track.category,
      genre: track.genre,
      releaseYear: track.releaseYear,
      duration: track.duration,
      audioUrl: track.audioUrl,
      coverUrl: track.coverUrl,
      lyrics: track.lyrics,
      lyricist: track.lyricist,
      composer: track.composer,
      arranger: track.arranger,
      description: track.description,
      tags: Array.isArray(track.tags) ? track.tags : [],
      seoTitle: track.seoTitle || '',
      seoDescription: track.seoDescription || '',
      published: track.published,
    });
    setShowForm(true);
    setFeedback(null);
  };

  const runSmartAnalyze = async (extracted: ExtractedBundle) => {
    setSmartBusy(true);
    setSmartStatus('در حال تحلیل هوشمند اطلاعات آهنگ، کاور و تولید تگ‌های سئو گوگل...');
    setFeedback(null);

    // Pre-fill immediate local ID3 tags right away so user sees instant feedback
    const localTitle = extracted.id3.title || cleanFileTitle(extracted.audioFileName);
    setForm((prev) => ({
      ...prev,
      title: localTitle || prev.title,
      artist: extracted.id3.artist || prev.artist || 'جواد آبادیان',
      genre: extracted.id3.genre || prev.genre,
      duration: extracted.duration || prev.duration,
      lyrics: extracted.lyricsFileText || extracted.id3.lyrics || prev.lyrics,
    }));

    try {
      const response = await fetch('/api/smart-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: extracted.audioFileName,
          artistDefault: profile.artistName || 'جواد آبادیان',
          id3Title: extracted.id3.title,
          id3Artist: extracted.id3.artist,
          id3Album: extracted.id3.album,
          id3Genre: extracted.id3.genre,
          id3Year: extracted.id3.year,
          id3Lyrics: extracted.id3.lyrics,
          duration: extracted.duration,
          lyricsFileText: extracted.lyricsFileText,
          zipFileNames: extracted.zipFileNames,
          coverBase64: extracted.coverBase64,
          coverMimeType: extracted.coverMimeType,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setSmartStatus('');
        setFeedback({
          type: 'err',
          text: data?.error || 'اطلاعات اولیه فایل خوانده شد، اما تحلیل هوشمند کامل نشد.',
        });
        return;
      }

      setForm((prev) => ({
        ...prev,
        title: data.title || prev.title,
        titleEn: data.titleEn || prev.titleEn || '',
        artist: data.artist || prev.artist || 'جواد آبادیان',
        category: data.category || prev.category,
        genre: data.genre || prev.genre,
        releaseYear: data.releaseYear || prev.releaseYear,
        description: data.description || prev.description,
        seoTitle: data.seoTitle || prev.seoTitle,
        seoDescription: data.seoDescription || prev.seoDescription,
        tags: Array.isArray(data.tags) ? data.tags.slice(0, BLUEPRINT_LIMITS.maxTags) : prev.tags,
        lyrics: data.lyrics || prev.lyrics,
        lyricist: data.lyricist || prev.lyricist,
        composer: data.composer || prev.composer,
        arranger: data.arranger || prev.arranger,
      }));

      setSmartStatus('تحلیل هوشمند کامل شد! نام آهنگ، تگ‌ها، توضیحات و متای سئو گوگل تنظیم شدند.');
      setFeedback({
        type: 'ok',
        text: 'اطلاعات آهنگ به‌صورت هوشمند پر شد. اگر متن ترانه خالی است می‌توانید با دکمه «استخراج متن از صدا» آن را بسازید.',
      });
    } catch {
      setSmartStatus('');
      setFeedback({
        type: 'err',
        text: 'ارتباط با سرویس هوشمند برقرار نشد، اما اطلاعات فایل (عنوان/زمان/کاور) خوانده شد.',
      });
    } finally {
      setSmartBusy(false);
    }
  };

  const handleSmartFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setSmartBusy(true);
    setSmartStatus('در حال استخراج فایل (زیپ / آهنگ / کاور)...');
    setFeedback(null);

    try {
      const extracted = await extractSmartFiles(files);
      setBundle(extracted);
      await runSmartAnalyze(extracted);
    } catch {
      setSmartBusy(false);
      setSmartStatus('');
      setFeedback({
        type: 'err',
        text: 'خواندن فایل انتخاب‌شده ممکن نشد. مطمئن شوید فایل سالم و یکی از فرمت‌های ZIP، MP3، WAV، JPG یا PNG باشد.',
      });
    }
  };

  const handleTranscribeAudio = async () => {
    if (!bundle?.audioFile) {
      setFeedback({ type: 'err', text: 'ابتدا فایل صوتی یا زیپ حاوی آهنگ را بارگذاری کنید.' });
      return;
    }
    if (bundle.audioFile.size > 10 * 1024 * 1024) {
      setFeedback({
        type: 'err',
        text: 'حجم فایل صوتی برای پیاده‌سازی خودکار نباید بیش از ۱۰ مگابایت باشد.',
      });
      return;
    }

    setTranscribing(true);
    setFeedback(null);
    setSmartStatus('در حال گوش دادن به فایل صوتی و نوشتن متن ترانه فارسی...');

    try {
      const audioBase64 = await fileToBase64(bundle.audioFile);
      const response = await fetch('/api/transcribe-lyrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: bundle.audioMimeType || 'audio/mp3',
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ type: 'err', text: data?.error || 'استخراج متن ترانه انجام نشد.' });
        setSmartStatus('');
        return;
      }

      setForm((prev) => ({ ...prev, lyrics: data.lyrics || prev.lyrics }));
      setSmartStatus('متن ترانه از روی فایل صوتی استخراج شد! لطفاً قبل از انتشار مرور کنید.');
      setFeedback({ type: 'ok', text: 'متن ترانه فارسی با موفقیت از فایل صوتی استخراج شد.' });
    } catch {
      setFeedback({ type: 'err', text: 'خطا در ارتباط با سرویس پیاده‌سازی صدا.' });
      setSmartStatus('');
    } finally {
      setTranscribing(false);
    }
  };

  const handleAddTag = () => {
    const clean = tagDraft.trim().slice(0, BLUEPRINT_LIMITS.tagLen);
    if (!clean) return;
    const current = form.tags ?? [];
    if (current.includes(clean) || current.length >= BLUEPRINT_LIMITS.maxTags) {
      setTagDraft('');
      return;
    }
    setForm({ ...form, tags: [...current, clean] });
    setTagDraft('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setForm({ ...form, tags: (form.tags ?? []).filter((t) => t !== tagToRemove) });
  };

  const handleSaveTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!form.title.trim()) {
      setFeedback({ type: 'err', text: 'لطفاً نام آهنگ را وارد کنید.' });
      return;
    }
    if (form.duration.trim() && !isValidDuration(form.duration)) {
      setFeedback({ type: 'err', text: 'مدت زمان باید مانند 03:45 باشد.' });
      return;
    }
    const normalizedAudio = normalizeAudioUrl(form.audioUrl);
    if (normalizedAudio && !isValidSafeUrl(normalizedAudio, false)) {
      setFeedback({ type: 'err', text: 'لینک فایل صوتی باید با https:// یا http:// شروع شود.' });
      return;
    }
    if (form.coverUrl && !isValidSafeUrl(form.coverUrl, true)) {
      setFeedback({ type: 'err', text: 'لینک کاور معتبر نیست.' });
      return;
    }

    setSaving(true);
    try {
      const cleanTitle = form.title.trim();
      const cleanTitleEn = (form.titleEn || '').trim();
      const cleanArtist = form.artist.trim() || 'جواد آبادیان';
      const payload = {
        ...form,
        titleEn: cleanTitleEn,
        audioUrl: normalizedAudio,
        seoTitle:
          form.seoTitle?.trim() ||
          `دانلود آهنگ ${cleanTitle}${cleanTitleEn ? ` (${cleanTitleEn})` : ''} از ${cleanArtist}`,
        seoDescription:
          form.seoDescription?.trim() ||
          form.description.trim() ||
          `شنیدن آنلاین و دانلود مستقیم آهنگ ${cleanTitle}${cleanTitleEn ? ` (${cleanTitleEn})` : ''} با صدای ${cleanArtist} به همراه متن ترانه.`,
      };
      if (!user || !isGoogleAdmin) {
        setFeedback({
          type: 'err',
          text: 'برای ذخیره در دیتابیس ابری Firebase، ابتدا دکمه «اتصال حساب گوگل مدیر» را در بالای پنل بزنید.',
        });
        setSaving(false);
        return;
      }
      if (editingId) {
        await updateTrack(editingId, payload);
        setFeedback({ type: 'ok', text: 'تغییرات آهنگ و اطلاعات سئو ذخیره شد.' });
      } else {
        await createTrack(user, payload);
        setFeedback({ type: 'ok', text: 'آهنگ جدید با تگ‌های سئو با موفقیت در دیتابیس ثبت شد.' });
      }
      setEditingId(null);
      setForm(EMPTY_FORM);
      resetSmartState();
      setShowForm(false);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error && err.message.includes('Quota exceeded')
            ? 'سهمیه روزانه دیتابیس پر شده است.'
            : 'ذخیره اطلاعات انجام نشد. دسترسی مدیر یا اتصال اینترنت را بررسی کنید.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!user || !isGoogleAdmin) {
      setFeedback({
        type: 'err',
        text: 'برای حذف از دیتابیس ابری Firebase، ابتدا دکمه «اتصال حساب گوگل مدیر» را بزنید.',
      });
      return;
    }
    setFeedback(null);
    try {
      await deleteTrack(id);
      setConfirmDeleteId(null);
      if (editingId === id) {
        setEditingId(null);
        setShowForm(false);
      }
      setFeedback({ type: 'ok', text: 'آهنگ با موفقیت حذف شد.' });
    } catch {
      setFeedback({ type: 'err', text: 'حذف آهنگ انجام نشد.' });
    }
  };

  const handleSeedSamples = async () => {
    if (!user || !isGoogleAdmin) {
      setFeedback({
        type: 'err',
        text: 'برای ثبت در دیتابیس ابری Firebase، ابتدا حساب گوگل مدیر را متصل کنید.',
      });
      return;
    }
    setSeeding(true);
    setFeedback(null);
    try {
      const count = await seedSampleTracksForAdmin(user);
      setFeedback({
        type: 'ok',
        text:
          count > 0
            ? `${formatPersianNumber(count)} اثر نمونه با تگ‌های سئو اضافه شد.`
            : 'آثاری از قبل در دیتابیس وجود دارند.',
      });
    } catch {
      setFeedback({ type: 'err', text: 'افزودن آثار نمونه با خطا مواجه شد.' });
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isGoogleAdmin) {
      setFeedback({
        type: 'err',
        text: 'برای ذخیره پروفایل در دیتابیس ابری Firebase، ابتدا دکمه «اتصال حساب گوگل مدیر» را بزنید.',
      });
      return;
    }
    setFeedback(null);
    setSaving(true);
    try {
      await saveArtistProfile(profileForm);
      onProfileSaved({ ...profileForm, updatedAt: profile.updatedAt });
      setFeedback({ type: 'ok', text: 'اطلاعات پروفایل و راه‌های ارتباطی ذخیره شد.' });
    } catch {
      setFeedback({ type: 'err', text: 'ذخیره پروفایل انجام نشد.' });
    } finally {
      setSaving(false);
    }
  };

  const currentTags = form.tags ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="پنل هوشمند مدیریت آثار"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-enter bg-[#111114] border border-white/10 rounded-xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F4F5] whitespace-nowrap">
              پنل هوشمند آثار
            </h2>
            <div className="flex items-center gap-1 p-1 bg-[#09090B] border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setTab('tracks');
                  setFeedback(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'tracks' ? 'bg-[#1F1F23] text-[#F4F4F5]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                آهنگ‌ها ({formatPersianNumber(tracks.length)})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('bulk');
                  setFeedback(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'bulk' ? 'bg-[#1F1F23] text-[#E5A93C]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                آپلود گروهی
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('profile');
                  setFeedback(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'profile' ? 'bg-[#1F1F23] text-[#F4F4F5]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                پروفایل و سئو
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onLogoutAdmin && (
              <button
                type="button"
                onClick={onLogoutAdmin}
                className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5] px-2.5 py-1.5 cursor-pointer whitespace-nowrap"
              >
                خروج از پنل
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن پنل مدیریت"
              className="text-[#A1A1AA] hover:text-[#F4F4F5] p-2 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 p-4 sm:p-6 space-y-6">
          {!isGoogleAdmin && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#E5A93C]/10 border border-[#E5A93C]/30 text-xs text-[#F4F4F5]">
              <span className="leading-6">
                پنل با رمز عبور باز است. برای ذخیره و حذف آهنگ‌ها در دیتابیس ابری Firebase، اتصال حساب گوگل مدیر را تأیید کنید.
              </span>
              <button
                type="button"
                onClick={onSignInGoogle}
                className="bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] px-3.5 py-2 rounded-lg font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                اتصال حساب گوگل مدیر
              </button>
            </div>
          )}
          {feedback && (
            <div
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg text-xs sm:text-sm border ${
                feedback.type === 'ok'
                  ? 'bg-[#E5A93C]/10 border-[#E5A93C]/30 text-[#F4F4F5]'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-xs opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                بستن
              </button>
            </div>
          )}

          {tab === 'tracks' ? (
            <>
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleStartNew}
                    className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    آپلود و ثبت آهنگ هوشمند
                  </button>

                  {tracks.length === 0 && (
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={handleSeedSamples}
                      className="inline-flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/15 text-[#F4F4F5] disabled:opacity-50 transition-colors px-4 py-2.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#E5A93C]" />
                      {seeding ? 'در حال افزودن...' : 'افزودن ۳ اثر نمونه'}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowHostingHelp((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#E5A93C] hover:underline whitespace-nowrap cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4" />
                  راهنمای میزبانی رایگان MP3
                  {showHostingHelp ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>

              {showHostingHelp && (
                <div className="bg-[#09090B] border border-white/10 rounded-xl p-4 sm:p-5 text-xs text-[#D4D4D8] leading-7 space-y-2">
                  <p className="font-semibold text-[#F4F4F5]">چطور فایل MP3 آهنگ را رایگان در اینترنت بگذارید؟</p>
                  <p>
                    فایل‌های صوتی/کاور/زیپ را در بخش هوشمند پایین رها کنید تا هوش مصنوعی خودکار نام، تگ‌های سئو، توضیحات و متن ترانه را آماده کند. برای پخش و دانلود دائمی توسط همه مردم، فایل MP3 نهایی را روی یکی از این سرویس‌های رایگان بگذارید و لینک آن را در فیلد «لینک فایل صوتی» قرار دهید:
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-[#A1A1AA]">
                    <li><strong className="text-[#E4E4E7]">Archive.org:</strong> رایگان، نامحدود و مستقیم با لینک <span dir="ltr">.mp3</span>.</li>
                    <li><strong className="text-[#E4E4E7]">Google Drive:</strong> دسترسی را روی «Anyone with the link» بگذارید؛ سیستم خودکار به لینک پخش تبدیل می‌کند.</li>
                    <li><strong className="text-[#E4E4E7]">Dropbox:</strong> لینک اشتراک‌گذاری را بچسبانید؛ خودکار مستقیم می‌شود.</li>
                  </ul>
                </div>
              )}

              {/* Smart Form */}
              {showForm && (
                <form
                  onSubmit={handleSaveTrack}
                  className="bg-[#09090B] border border-white/10 rounded-xl p-4 sm:p-6 space-y-6"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-white/10">
                    <h3 className="text-base font-semibold text-[#F4F4F5]">
                      {editingId ? 'ویرایش آهنگ و سئو' : 'ثبت هوشمند آهنگ جدید'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setShowForm(false);
                        setEditingId(null);
                        resetSmartState();
                      }}
                      className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                    >
                      انصراف
                    </button>
                  </div>

                  {/* Smart Drag & Drop Analyzer Box */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      void handleSmartFiles(e.dataTransfer.files);
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 sm:p-6 text-center transition-colors ${
                      dragActive
                        ? 'border-[#E5A93C] bg-[#E5A93C]/10'
                        : 'border-white/15 hover:border-[#E5A93C]/60 bg-[#111114]/70'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".mp3,.wav,.m4a,.ogg,.flac,.zip,.jpg,.jpeg,.png,.webp,.txt,.lrc"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) void handleSmartFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />

                    <div className="flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-[#E5A93C]/15 text-[#E5A93C] flex items-center justify-center">
                        {smartBusy ? (
                          <Loader2 className="w-6 h-6 animate-spin" />
                        ) : (
                          <Upload className="w-6 h-6" />
                        )}
                      </div>

                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[#F4F4F5]">
                          فایل آهنگ (MP3)، تصویر کاور یا فایل زیپ (ZIP) را اینجا رها کنید
                        </p>
                        <p className="text-xs text-[#A1A1AA] leading-6 max-w-xl mx-auto">
                          سیستم هوشمند فایل زیپ را باز می‌کند، تگ‌های ID3، کاور و مدت زمان را می‌خواند و با هوش مصنوعی نام آهنگ، توضیحات، کلمات کلیدی سئو گوگل و متن ترانه را تکمیل می‌کند.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={smartBusy || transcribing}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] disabled:opacity-50 transition-colors px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          انتخاب فایل آهنگ / کاور / ZIP
                        </button>

                        {bundle?.audioFile && (
                          <button
                            type="button"
                            disabled={transcribing || smartBusy}
                            onClick={handleTranscribeAudio}
                            className="inline-flex items-center gap-2 bg-white/10 hover:bg-white/15 border border-white/15 text-[#F4F4F5] disabled:opacity-50 transition-colors px-4 py-2 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            {transcribing ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E5A93C]" />
                            ) : (
                              <Mic className="w-3.5 h-3.5 text-[#E5A93C]" />
                            )}
                            استخراج متن ترانه از صدا
                          </button>
                        )}
                      </div>

                      {smartStatus && (
                        <p className="text-xs text-[#E5A93C] mt-1">{smartStatus}</p>
                      )}

                      {bundle && (
                        <div className="w-full max-w-xl mt-2 pt-3 border-t border-white/10 flex flex-col sm:flex-row items-center gap-4 text-right">
                          {bundle.coverPreviewUrl && (
                            <img
                              src={bundle.coverPreviewUrl}
                              alt="پیش‌نمایش کاور استخراج‌شده"
                              className="w-16 h-16 rounded-lg object-cover border border-white/15 shrink-0"
                            />
                          )}
                          <div className="flex-1 min-w-0 space-y-1 text-xs text-[#A1A1AA]">
                            {bundle.audioFileName && (
                              <p className="flex items-center gap-1.5 text-[#F4F4F5] truncate">
                                <FileAudio className="w-3.5 h-3.5 text-[#E5A93C] shrink-0" />
                                <span className="truncate">{bundle.audioFileName}</span>
                              </p>
                            )}
                            {bundle.zipFileNames.length > 0 && (
                              <p className="flex items-center gap-1.5 truncate">
                                <FileArchive className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">
                                  استخراج‌شده از زیپ: {formatPersianNumber(bundle.zipFileNames.length)} فایل
                                </span>
                              </p>
                            )}
                            {bundle.audioPreviewUrl && (
                              <audio
                                controls
                                src={bundle.audioPreviewUrl}
                                className="w-full h-8 mt-1.5"
                              />
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Metadata Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">نام آهنگ (فارسی) *</label>
                      <input
                        type="text"
                        required
                        maxLength={BLUEPRINT_LIMITS.trackTitle}
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                        placeholder="مثلاً: شب باران"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">نام انگلیسی آهنگ (English Title)</label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={BLUEPRINT_LIMITS.trackTitleEn}
                        value={form.titleEn || ''}
                        onChange={(e) => setForm({ ...form, titleEn: e.target.value })}
                        placeholder="e.g. Shab-e Baran"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] font-mono outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">نام خواننده</label>
                      <input
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.artist}
                        value={form.artist}
                        onChange={(e) => setForm({ ...form, artist: e.target.value })}
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">دسته‌بندی</label>
                      <select
                        value={form.category}
                        onChange={(e) => setForm({ ...form, category: e.target.value as TrackCategory })}
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none"
                      >
                        <option value="single">{CATEGORY_LABELS.single}</option>
                        <option value="album">{CATEGORY_LABELS.album}</option>
                        <option value="live">{CATEGORY_LABELS.live}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">سبک موسیقی</label>
                      <input
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.genre}
                        value={form.genre}
                        onChange={(e) => setForm({ ...form, genre: e.target.value })}
                        placeholder="پاپ، سنتی، آکوستیک..."
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">سال انتشار</label>
                      <input
                        type="number"
                        min={1300}
                        max={2100}
                        value={form.releaseYear}
                        onChange={(e) => setForm({ ...form, releaseYear: Number(e.target.value) })}
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">مدت زمان (MM:SS)</label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={BLUEPRINT_LIMITS.duration}
                        value={form.duration}
                        onChange={(e) => setForm({ ...form, duration: e.target.value })}
                        placeholder="03:45"
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] font-mono outline-none"
                      />
                    </div>
                  </div>

                  {/* Audio URL */}
                  <div>
                    <label className="block text-xs text-[#A1A1AA] mb-1.5">
                      لینک عمومی فایل صوتی MP3 برای پخش و دانلود همه کاربران
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      maxLength={BLUEPRINT_LIMITS.url}
                      value={form.audioUrl}
                      onChange={(e) => setForm({ ...form, audioUrl: e.target.value })}
                      placeholder="https://archive.org/.../song.mp3 یا لینک Google Drive / Dropbox"
                      className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] font-mono outline-none"
                    />
                    <p className="text-[11px] text-[#71717A] mt-1">
                      فایل انتخاب‌شده در بالا فقط برای تحلیل هوشمند و پیش‌نمایش است؛ برای پخش و دانلود دائمی توسط بازدیدکنندگان، لینک مستقیم فایل را اینجا وارد کنید.
                    </p>
                  </div>

                  {/* Cover Selection */}
                  <div className="space-y-2.5">
                    <label className="block text-xs text-[#A1A1AA]">
                      تصویر کاور آهنگ (انتخاب از کاورهای استودیویی آماده یا لینک مستقیم تصویر)
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {PRESET_COVERS.map((preset) => {
                        const selected = form.coverUrl === preset.url;
                        return (
                          <button
                            key={preset.url}
                            type="button"
                            onClick={() => setForm({ ...form, coverUrl: preset.url })}
                            className={`relative w-14 h-14 rounded-lg overflow-hidden border transition-all cursor-pointer ${
                              selected
                                ? 'border-[#E5A93C] ring-2 ring-[#E5A93C]/40'
                                : 'border-white/10 opacity-75 hover:opacity-100'
                            }`}
                            title={preset.label}
                          >
                            <img
                              src={preset.url}
                              alt={preset.label}
                              className="w-full h-full object-cover"
                            />
                            {selected && (
                              <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                                <Check className="w-4 h-4 text-[#E5A93C]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={BLUEPRINT_LIMITS.url}
                      value={form.coverUrl}
                      onChange={(e) => setForm({ ...form, coverUrl: e.target.value })}
                      placeholder="https://..."
                      className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-xs text-[#D4D4D8] font-mono outline-none"
                    />
                  </div>

                  {/* SEO Section */}
                  <div className="border-t border-white/10 pt-5 space-y-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F4F5]">
                      <Tag className="w-4 h-4 text-[#E5A93C]" />
                      تنظیمات هوشمند سئو گوگل و تگ‌ها
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-[#A1A1AA] mb-1.5">عنوان سئو (Title گوگل)</label>
                        <input
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.seoTitle}
                          value={form.seoTitle || ''}
                          onChange={(e) => setForm({ ...form, seoTitle: e.target.value })}
                          placeholder="دانلود آهنگ ... از جواد آبادیان | پخش آنلاین"
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-xs text-[#F4F4F5] outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-[#A1A1AA] mb-1.5">توضیحات متا گوگل (Meta Description)</label>
                        <input
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.seoDescription}
                          value={form.seoDescription || ''}
                          onChange={(e) => setForm({ ...form, seoDescription: e.target.value })}
                          placeholder="شنیدن آنلاین و دانلود مستقیم آهنگ ... به همراه متن ترانه"
                          className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-xs text-[#F4F4F5] outline-none"
                        />
                      </div>
                    </div>

                    {/* Tags editor */}
                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">
                        تگ‌ها و کلمات کلیدی (حداکثر ۱۲ تگ برای رتبه بهتر در گوگل)
                      </label>
                      <div className="flex gap-2 mb-2.5">
                        <input
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.tagLen}
                          value={tagDraft}
                          onChange={(e) => setTagDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddTag();
                            }
                          }}
                          placeholder="مثلاً: دانلود آهنگ جدید جواد آبادیان"
                          className="flex-1 bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-xs text-[#F4F4F5] outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleAddTag}
                          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-[#F4F4F5] cursor-pointer whitespace-nowrap"
                        >
                          افزودن تگ
                        </button>
                      </div>
                      {currentTags.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {currentTags.map((t) => (
                            <span
                              key={t}
                              className="inline-flex items-center gap-1.5 bg-[#111114] border border-white/15 rounded-md px-2.5 py-1 text-xs text-[#E4E4E7]"
                            >
                              {t}
                              <button
                                type="button"
                                onClick={() => handleRemoveTag(t)}
                                aria-label={`حذف تگ ${t}`}
                                className="text-[#71717A] hover:text-red-400 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Credits */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">ترانه‌سرا</label>
                      <input
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.credit}
                        value={form.lyricist}
                        onChange={(e) => setForm({ ...form, lyricist: e.target.value })}
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">آهنگساز</label>
                      <input
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.credit}
                        value={form.composer}
                        onChange={(e) => setForm({ ...form, composer: e.target.value })}
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A1AA] mb-1.5">تنظیم‌کننده</label>
                      <input
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.credit}
                        value={form.arranger}
                        onChange={(e) => setForm({ ...form, arranger: e.target.value })}
                        className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-[#A1A1AA] mb-1.5">توضیحات درباره اثر</label>
                    <textarea
                      rows={2}
                      maxLength={BLUEPRINT_LIMITS.description}
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] outline-none resize-none leading-6"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-[#A1A1AA] mb-1.5">متن ترانه</label>
                    <textarea
                      rows={6}
                      maxLength={BLUEPRINT_LIMITS.lyrics}
                      value={form.lyrics}
                      onChange={(e) => setForm({ ...form, lyrics: e.target.value })}
                      placeholder="شعر یا متن کامل آهنگ را اینجا بنویسید یا از دکمه استخراج متن از صدا استفاده کنید..."
                      className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none resize-y leading-7"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/10">
                    <label className="inline-flex items-center gap-2.5 text-sm text-[#E4E4E7] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.published}
                        onChange={(e) => setForm({ ...form, published: e.target.checked })}
                        className="accent-[#E5A93C] w-4 h-4"
                      />
                      منتشر شده (برای همه کاربران و گوگل قابل مشاهده باشد)
                    </label>

                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] disabled:opacity-50 transition-colors px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'در حال ذخیره...' : editingId ? 'ذخیره تغییرات' : 'ثبت و انتشار آهنگ'}
                    </button>
                  </div>
                </form>
              )}

              {/* Tracks List */}
              <div className="divide-y divide-white/10 border-t border-white/10">
                {tracks.length === 0 ? (
                  <p className="text-sm text-[#71717A] py-8 text-center">
                    هنوز هیچ آهنگی ثبت نکرده‌اید. فایل آهنگ یا زیپ را در باکس هوشمند بالا رها کنید تا خودکار اطلاعات پر شود.
                  </p>
                ) : (
                  tracks.map((trk) => (
                    <div
                      key={trk.id}
                      className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <CoverArt
                          src={trk.coverUrl}
                          alt={trk.title}
                          className="w-12 h-12 rounded-md shrink-0 border border-white/10"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <p className="text-sm font-semibold text-[#F4F4F5] truncate">
                              {trk.title}
                            </p>
                            {trk.titleEn && (
                              <span className="text-xs text-[#71717A] font-mono truncate" dir="ltr">
                                {trk.titleEn}
                              </span>
                            )}
                            {!trk.published && (
                              <span className="text-[11px] text-[#E5A93C]">· پیش‌نویس</span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#A1A1AA] mt-0.5">
                            <span>{CATEGORY_LABELS[trk.category]}</span>
                            <span aria-hidden="true">·</span>
                            <span>{trk.genre}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatPersianNumber(trk.downloadsCount)} دانلود
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatPersianNumber(trk.likesCount)} پسند
                            </span>
                            {trk.tags && trk.tags.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatPersianNumber(trk.tags.length)} تگ سئو</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(trk)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-[#F4F4F5] cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          ویرایش
                        </button>

                        {confirmDeleteId === trk.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDelete(trk.id)}
                              className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs text-white font-medium cursor-pointer whitespace-nowrap"
                            >
                              تأیید حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-2 rounded-lg text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                            >
                              لغو
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(trk.id)}
                            aria-label={`حذف ${trk.title}`}
                            className="p-2 rounded-lg text-[#71717A] hover:text-red-400 hover:bg-white/5 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : tab === 'bulk' ? (
            <BulkUploadTab
              user={user}
              isGoogleAdmin={isGoogleAdmin}
              artistDefault={profile.artistName || 'جواد آبادیان'}
              onSignInGoogle={onSignInGoogle}
              onNotify={(msg) => setFeedback(msg)}
            />
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-5 max-w-2xl">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">نام هنری</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={profileForm.artistName}
                    onChange={(e) => setProfileForm({ ...profileForm, artistName: e.target.value })}
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">ایمیل تماس و همکاری</label>
                  <input
                    type="email"
                    dir="ltr"
                    maxLength={BLUEPRINT_LIMITS.email}
                    value={profileForm.contactEmail}
                    onChange={(e) => setProfileForm({ ...profileForm, contactEmail: e.target.value })}
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] font-mono outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1.5">شعار یا معرفی کوتاه صفحه اصلی</label>
                <input
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.tagline}
                  value={profileForm.tagline}
                  onChange={(e) => setProfileForm({ ...profileForm, tagline: e.target.value })}
                  className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1.5">بیوگرافی کامل (در گوگل نیز نمایه می‌شود)</label>
                <textarea
                  rows={5}
                  maxLength={BLUEPRINT_LIMITS.bio}
                  value={profileForm.bio}
                  onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                  className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] outline-none resize-y leading-7"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">اینستاگرام</label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={BLUEPRINT_LIMITS.social}
                    value={profileForm.instagram}
                    onChange={(e) => setProfileForm({ ...profileForm, instagram: e.target.value })}
                    placeholder="@javadabadian"
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">تلگرام</label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={BLUEPRINT_LIMITS.social}
                    value={profileForm.telegram}
                    onChange={(e) => setProfileForm({ ...profileForm, telegram: e.target.value })}
                    placeholder="@javadabadian"
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">یوتیوب</label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={BLUEPRINT_LIMITS.social}
                    value={profileForm.youtube}
                    onChange={(e) => setProfileForm({ ...profileForm, youtube: e.target.value })}
                    placeholder="https://youtube.com/..."
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] font-mono outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">لینک عکس پرتره صفحه اصلی</label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={BLUEPRINT_LIMITS.url}
                    value={profileForm.portraitUrl}
                    onChange={(e) => setProfileForm({ ...profileForm, portraitUrl: e.target.value })}
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-xs text-[#D4D4D8] font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">لینک عکس بخش درباره من</label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={BLUEPRINT_LIMITS.url}
                    value={profileForm.studioUrl}
                    onChange={(e) => setProfileForm({ ...profileForm, studioUrl: e.target.value })}
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-xs text-[#D4D4D8] font-mono outline-none"
                  />
                </div>
              </div>

              <div className="bg-[#09090B] border border-white/10 rounded-xl p-4 text-xs text-[#A1A1AA] leading-7 space-y-1.5">
                <p className="font-semibold text-[#F4F4F5]">وضعیت سئو فنی سایت</p>
                <p>فایل‌های <span dir="ltr" className="font-mono text-[#E4E4E7]">robots.txt</span> و <span dir="ltr" className="font-mono text-[#E4E4E7]">sitemap.xml</span> و داده‌های ساختاریافته Schema.org (<span dir="ltr" className="font-mono text-[#E4E4E7]">MusicGroup / MusicRecording</span>) به‌صورت خودکار فعال هستند. برای ثبت در گوگل، کافی است آدرس سایت منتشرشده را در Google Search Console اضافه کنید.</p>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] disabled:opacity-50 transition-colors px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'در حال ذخیره...' : 'ذخیره پروفایل'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
