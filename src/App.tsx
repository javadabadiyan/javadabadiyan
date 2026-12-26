/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Disc3,
  Download,
  Heart,
  LogOut,
  Mail,
  Menu,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AdminLoginModal } from './components/AdminLoginModal';
import { AdminPanel } from './components/AdminPanel';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { CoverArt } from './components/CoverArt';
import { GuestbookSection } from './components/GuestbookSection';
import { TrackModal } from './components/TrackModal';
import {
  isAdminEmail,
  auth,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './firebase';
import {
  hasUserLikedTrack,
  recordTrackDownload,
  subscribeArtistProfile,
  subscribeGuestbook,
  subscribeTracks,
  syncPrivateUserProfile,
  toggleTrackLike,
} from './services/musicService';
import {
  CATEGORY_LABELS,
  DEFAULT_PROFILE,
  type ArtistProfile,
  type GuestbookMessage,
  type Track,
  type TrackCategory,
} from './types';
import {
  formatPersianNumber,
  getSocialHref,
  normalizeAudioUrl,
  triggerTrackDownload,
} from './utils/media';
import { applyCatalogSeo, applyTrackSeo } from './utils/seo';

type FilterCategory = 'all' | TrackCategory;
type SortMode = 'newest' | 'downloads' | 'likes';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [profile, setProfile] = useState<ArtistProfile>(DEFAULT_PROFILE);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [tracksLoading, setTracksLoading] = useState(true);
  const [guestbook, setGuestbook] = useState<GuestbookMessage[]>([]);

  const [filterCategory, setFilterCategory] = useState<FilterCategory>('all');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const isGoogleAdmin = Boolean(
    user && user.emailVerified && isAdminEmail(user.email),
  );
  const isAdmin = isGoogleAdmin || Boolean(adminToken);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Test Firestore connectivity once on startup
  useEffect(() => {
    void testConnection();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void syncPrivateUserProfile(nextUser);
      } else {
        setLikedIds({});
      }
    });
    return unsub;
  }, []);

  // Live artist profile listener so updates sync across all devices
  useEffect(() => {
    const unsub = subscribeArtistProfile(
      (data) => setProfile(data),
      () => {
        // Keep current/default profile on transient network errors
      },
    );
    return unsub;
  }, []);

  // Live tracks listener (Google admin sees drafts too)
  useEffect(() => {
    if (!authReady) return;
    setTracksLoading(true);
    const unsub = subscribeTracks(
      isGoogleAdmin,
      (list) => {
        setTracks(list);
        setTracksLoading(false);
      },
      () => {
        setTracksLoading(false);
      },
    );
    return unsub;
  }, [authReady, isGoogleAdmin]);

  // Live guestbook listener
  useEffect(() => {
    const unsub = subscribeGuestbook((list) => setGuestbook(list));
    return unsub;
  }, []);

  // Deep link support (#track-xxx)
  useEffect(() => {
    if (tracks.length === 0) return;
    const hash = window.location.hash;
    if (hash.startsWith('#track-')) {
      const targetId = hash.replace('#track-', '');
      if (tracks.some((t) => t.id === targetId)) {
        setSelectedTrackId(targetId);
      }
    }
  }, [tracks]);

  // Fetch user's like status when opening a track detail modal
  useEffect(() => {
    if (!selectedTrackId || !user) return;
    let active = true;
    hasUserLikedTrack(selectedTrackId, user.uid).then((liked) => {
      if (active) {
        setLikedIds((prev) => ({ ...prev, [selectedTrackId]: liked }));
      }
    });
    return () => {
      active = false;
    };
  }, [selectedTrackId, user]);

  // Audio volume sync
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  const publishedTracks = useMemo(
    () => tracks.filter((t) => t.published || isAdmin),
    [tracks, isAdmin],
  );

  const visibleTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = publishedTracks.filter((t) => {
      if (filterCategory !== 'all' && t.category !== filterCategory) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.titleEn ? t.titleEn.toLowerCase().includes(q) : false) ||
        t.genre.toLowerCase().includes(q) ||
        t.lyrics.toLowerCase().includes(q) ||
        t.lyricist.toLowerCase().includes(q)
      );
    });

    if (sortMode === 'downloads') {
      return [...filtered].sort((a, b) => b.downloadsCount - a.downloadsCount);
    }
    if (sortMode === 'likes') {
      return [...filtered].sort((a, b) => b.likesCount - a.likesCount);
    }
    return filtered;
  }, [publishedTracks, filterCategory, searchQuery, sortMode]);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId],
  );

  const selectedTrack = useMemo(
    () => tracks.find((t) => t.id === selectedTrackId) ?? null,
    [tracks, selectedTrackId],
  );

  // Sync dynamic Google SEO metadata & Schema.org JSON-LD
  useEffect(() => {
    if (selectedTrack) {
      applyTrackSeo(selectedTrack, profile);
    } else {
      applyCatalogSeo(profile, tracks);
    }
  }, [selectedTrack, profile, tracks]);

  const totalDownloads = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.downloadsCount || 0), 0),
    [tracks],
  );
  const totalLikes = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.likesCount || 0), 0),
    [tracks],
  );

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      showToast('خوش آمدید! ورود با موفقیت انجام شد.');
    } catch {
      showToast('ورود با گوگل انجام نشد. لطفاً دوباره امتحان کنید.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      setShowAdmin(false);
      showToast('از حساب کاربری خارج شدید.');
    } catch {
      showToast('خروج انجام نشد.');
    }
  };

  const handleLogoutAdmin = async () => {
    if (adminToken) {
      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      } catch {
        // Ignore network error on logout
      }
      setAdminToken(null);
    }
    setShowAdmin(false);
    showToast('از پنل مدیریت خارج شدید.');
  };

  const playTrack = useCallback(
    (track: Track) => {
      const audio = audioRef.current;
      if (!audio) return;

      if (currentTrackId === track.id) {
        if (!track.audioUrl) {
          setSelectedTrackId(track.id);
          showToast('لینک فایل MP3 برای این اثر هنوز ثبت نشده است.');
          return;
        }
        if (isPlaying) {
          audio.pause();
          setIsPlaying(false);
        } else {
          setAudioError(null);
          audio.play().then(() => setIsPlaying(true)).catch(() => {
            setAudioError('پخش این لینک ممکن نیست.');
            setIsPlaying(false);
          });
        }
        return;
      }

      setCurrentTrackId(track.id);
      setCurrentTime(0);
      setDuration(0);
      setAudioError(null);

      const url = normalizeAudioUrl(track.audioUrl);
      if (!url) {
        audio.pause();
        audio.removeAttribute('src');
        setIsPlaying(false);
        setAudioError('لینک MP3 ثبت نشده است.');
        showToast('فایل MP3 این آهنگ هنوز ثبت نشده است.');
        return;
      }

      audio.src = url;
      audio.load();
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          setAudioError('پخش این لینک ممکن نیست.');
          setIsPlaying(false);
        });
    },
    [currentTrackId, isPlaying, showToast],
  );

  const handleSeek = (value: number) => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = value;
    setCurrentTime(value);
  };

  const handleNextPrev = (direction: 1 | -1) => {
    if (visibleTracks.length === 0) return;
    const idx = visibleTracks.findIndex((t) => t.id === currentTrackId);
    const nextIdx =
      idx === -1
        ? 0
        : (idx + direction + visibleTracks.length) % visibleTracks.length;
    playTrack(visibleTracks[nextIdx]);
  };

  const handleDownload = async (track: Track) => {
    if (!track.audioUrl) {
      setSelectedTrackId(track.id);
      showToast('لینک دانلود MP3 برای این اثر هنوز ثبت نشده است.');
      return;
    }
    const ok = triggerTrackDownload(track.audioUrl, track.title, track.artist);
    if (ok) {
      showToast(`دانلود «${track.title}» آغاز شد.`);
      try {
        await recordTrackDownload(track.id, user);
      } catch {
        // Download still succeeded even if counter increment was skipped
      }
    }
  };

  const handleToggleLike = async (track: Track) => {
    if (!user) {
      showToast('برای پسندیدن آثار لطفاً وارد حساب گوگل شوید.');
      await handleSignIn();
      return;
    }
    try {
      const current = Boolean(likedIds[track.id]);
      const freshState = await hasUserLikedTrack(track.id, user.uid);
      const next = await toggleTrackLike(track.id, user, freshState || current);
      setLikedIds((prev) => ({ ...prev, [track.id]: next }));
    } catch {
      showToast('ثبت پسند انجام نشد.');
    }
  };

  const latestTrack = publishedTracks.find((t) => t.published) ?? publishedTracks[0] ?? null;

  return (
    <div dir="rtl" className="min-h-screen bg-[#09090B] text-[#F4F4F5] flex flex-col">
      {/* Hidden HTML5 Audio Element */}
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={() => {
          if (audioRef.current) setCurrentTime(audioRef.current.currentTime);
        }}
        onLoadedMetadata={() => {
          if (audioRef.current) setDuration(audioRef.current.duration || 0);
        }}
        onEnded={() => handleNextPrev(1)}
        onError={() => {
          setIsPlaying(false);
          setAudioError('خطا در بارگذاری فایل صوتی');
        }}
      />

      {/* Top Bar — Strict 3-zone Contract */}
      <header className="sticky top-0 z-30 bg-[#09090B]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            className="font-display text-2xl font-bold text-[#F4F4F5] tracking-tight whitespace-nowrap shrink-0"
          >
            {profile.artistName}
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm text-[#A1A1AA]">
            <a
              href="#tracks"
              className="nav-link-fx hover:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
            >
              آهنگ‌ها
            </a>
            <a
              href="#tracks"
              onClick={() => setFilterCategory('album')}
              className="nav-link-fx hover:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
            >
              آلبوم‌ها
            </a>
            <a
              href="#about"
              className="nav-link-fx hover:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
            >
              درباره من
            </a>
            <a
              href="#comments"
              className="nav-link-fx hover:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
            >
              نظرات
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action + Mobile Drawer Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setShowAdmin(true)}
                className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                پنل هوشمند
              </button>
            ) : user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/15 text-[#F4F4F5] transition-colors px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                خروج
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex items-center justify-center bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                ورود با گوگل
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'بستن منو' : 'باز کردن منو'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#D4D4D8] hover:text-[#F4F4F5] hover:bg-white/10 transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Responsive Mobile & Small-Tablet Menu Drawer */}
        {mobileMenuOpen && (
          <div className="drawer-enter md:hidden border-t border-white/10 bg-[#0D0D10]/98 backdrop-blur-lg">
            <nav className="max-w-6xl mx-auto px-5 py-4 flex flex-col divide-y divide-white/5 text-sm">
              <a
                href="#tracks"
                onClick={() => setMobileMenuOpen(false)}
                className="py-3 text-[#E4E4E7] hover:text-[#E5A93C] transition-colors"
              >
                آهنگ‌ها
              </a>
              <a
                href="#tracks"
                onClick={() => {
                  setFilterCategory('album');
                  setMobileMenuOpen(false);
                }}
                className="py-3 text-[#E4E4E7] hover:text-[#E5A93C] transition-colors"
              >
                آلبوم‌ها
              </a>
              <a
                href="#about"
                onClick={() => setMobileMenuOpen(false)}
                className="py-3 text-[#E4E4E7] hover:text-[#E5A93C] transition-colors"
              >
                درباره من
              </a>
              <a
                href="#comments"
                onClick={() => setMobileMenuOpen(false)}
                className="py-3 text-[#E4E4E7] hover:text-[#E5A93C] transition-colors"
              >
                نظرات شنوندگان
              </a>
            </nav>
          </div>
        )}
      </header>

      <main id="top" className={`flex-1 relative overflow-x-clip ${currentTrack ? 'pb-24' : 'pb-10'}`}>
        {/* Subtle Ambient Stage Glow */}
        <div
          aria-hidden="true"
          className="ambient-glow pointer-events-none absolute -top-24 left-1/4 w-[480px] h-[480px] rounded-full bg-[#E5A93C]/12 blur-[120px] -z-0"
        />

        {/* Split-Screen Editorial Hero */}
        <section className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 pt-10 sm:pt-14 pb-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Editorial Text Column */}
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-xs text-[#E5A93C] mb-4">وب‌سایت رسمی آثار و پخش آنلاین</p>
              <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-bold text-[#F4F4F5] leading-[1.15] text-balance">
                {profile.artistName}
              </h1>
              <p className="text-base sm:text-lg text-[#A1A1AA] leading-8 mt-6 max-w-xl">
                {profile.tagline}
              </p>

              <div className="flex flex-wrap items-center gap-4 mt-8">
                {latestTrack ? (
                  <button
                    type="button"
                    onClick={() => playTrack(latestTrack)}
                    className="inline-flex items-center gap-2.5 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-6 py-3 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
                  >
                    {currentTrackId === latestTrack.id && isPlaying ? (
                      <>
                        <Pause className="w-4 h-4 fill-current" />
                        توقف آخرین اثر
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        پخش «{latestTrack.title}»
                      </>
                    )}
                  </button>
                ) : isAdmin ? (
                  <button
                    type="button"
                    onClick={() => setShowAdmin(true)}
                    className="inline-flex items-center gap-2.5 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-6 py-3 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    ثبت اولین آهنگ
                  </button>
                ) : (
                  <a
                    href="#comments"
                    className="inline-flex items-center gap-2.5 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-6 py-3 rounded-lg text-sm font-semibold whitespace-nowrap"
                  >
                    <MessageSquareText className="w-4 h-4" />
                    ارسال پیام به خواننده
                  </a>
                )}

                <a
                  href="#tracks"
                  className="text-sm text-[#D4D4D8] hover:text-[#F4F4F5] underline underline-offset-8 decoration-white/20 hover:decoration-[#E5A93C] transition-colors whitespace-nowrap"
                >
                  مرور همه آثار
                </a>
              </div>
            </div>

            {/* Portrait Column */}
            <div className="lg:col-span-5 flex items-center">
              <div className="relative aspect-square w-full max-h-[500px] rounded-xl overflow-hidden border border-white/10">
                <CoverArt
                  src={profile.portraitUrl}
                  alt={profile.artistName}
                  className="w-full h-full object-center"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#09090B]/75 via-[#09090B]/20 to-transparent"
                />
              </div>
            </div>
          </div>

          {/* Full-width Live Database Stats Row */}
          <div className="mt-12 pt-8 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-8">
            <div>
              <p className="text-2xl sm:text-3xl font-bold text-[#F4F4F5] tabular-nums">
                {formatPersianNumber(tracks.filter((t) => t.published).length)}
              </p>
              <p className="text-xs text-[#A1A1AA] mt-1">اثر منتشرشده</p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-bold text-[#F4F4F5] tabular-nums">
                {formatPersianNumber(totalDownloads)}
              </p>
              <p className="text-xs text-[#A1A1AA] mt-1">دانلود ثبت‌شده</p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-bold text-[#F4F4F5] tabular-nums">
                {formatPersianNumber(totalLikes)}
              </p>
              <p className="text-xs text-[#A1A1AA] mt-1">پسند شنوندگان</p>
            </div>
            <div>
              <p className="text-2xl sm:text-3xl font-bold text-[#F4F4F5] tabular-nums">
                {formatPersianNumber(guestbook.length)}
              </p>
              <p className="text-xs text-[#A1A1AA] mt-1">پیام در دفترچه یادگاری</p>
            </div>
          </div>
        </section>

        {/* Discography / Tracks Section */}
        <section id="tracks" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 border-t border-white/10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div>
              <p className="text-xs text-[#E5A93C] mb-2">آرشیو موسیقی</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F4F5]">
                آثار منتشرشده
              </h2>
            </div>

            {/* Interactive Controls */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Filter Tabs */}
              <div className="flex items-center gap-1 p-1 bg-[#111114] border border-white/10 rounded-lg">
                {(
                  [
                    ['all', 'همه'],
                    ['single', 'تک‌آهنگ'],
                    ['album', 'آلبوم'],
                    ['live', 'اجرای زنده'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilterCategory(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filterCategory === key
                        ? 'bg-[#27272A] text-[#F4F4F5]'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#71717A] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو..."
                  className="bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg pr-9 pl-3 py-1.5 text-xs text-[#F4F4F5] placeholder:text-[#71717A] outline-none w-40 sm:w-48"
                />
              </div>

              {/* Sort */}
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="مرتب‌سازی آثار"
                className="bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3 py-1.5 text-xs text-[#F4F4F5] outline-none"
              >
                <option value="newest">جدیدترین</option>
                <option value="downloads">بیشترین دانلود</option>
                <option value="likes">محبوب‌ترین</option>
              </select>
            </div>
          </div>

          {tracksLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <div key={i} className="space-y-3 animate-pulse">
                  <div className="aspect-square rounded-xl bg-[#111114]" />
                  <div className="h-4 bg-[#111114] rounded w-2/3" />
                  <div className="h-3 bg-[#111114] rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : visibleTracks.length === 0 ? (
            <div className="border border-white/10 rounded-xl p-12 text-center space-y-4">
              <Disc3 className="w-10 h-10 text-[#E5A93C]/60 mx-auto" strokeWidth={1.5} />
              {tracks.length === 0 ? (
                <>
                  <h3 className="text-lg font-semibold text-[#F4F4F5]">
                    هنوز آهنگی منتشر نشده است
                  </h3>
                  <p className="text-sm text-[#A1A1AA] max-w-md mx-auto leading-7">
                    {isAdmin
                      ? 'دیتابیس آماده است! روی دکمه زیر بزنید تا اولین آهنگ خود را اضافه کنید یا با یک کلیک ۳ اثر نمونه بسازید.'
                      : 'به‌زودی جدیدترین آهنگ‌های جواد آبادیان در این صفحه برای پخش آنلاین و دانلود رایگان قرار می‌گیرد.'}
                  </p>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setShowAdmin(true)}
                      className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      افزودن اولین آهنگ
                    </button>
                  )}
                </>
              ) : (
                <p className="text-sm text-[#A1A1AA]">
                  اثری مطابق جستجو یا فیلتر انتخاب‌شده یافت نشد.
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-7 gap-y-10">
              {visibleTracks.map((track) => {
                const active = currentTrackId === track.id;
                const playing = active && isPlaying;
                const liked = Boolean(likedIds[track.id]);

                return (
                  <article key={track.id} className="track-card-fx group flex flex-col">
                    {/* Cover */}
                    <div
                      className="relative aspect-square w-full rounded-xl overflow-hidden border border-white/10 group-hover:border-[#E5A93C]/35 transition-colors bg-[#111114] cursor-pointer"
                      onClick={() => setSelectedTrackId(track.id)}
                    >
                      <CoverArt
                        src={track.coverUrl}
                        alt={`کاور آهنگ ${track.title} از ${track.artist}`}
                        className="w-full h-full transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
                      />

                      {playing && (
                        <div
                          className="absolute top-3.5 right-3.5 inline-flex items-end gap-[3px] h-4 bg-black/55 backdrop-blur-sm px-2 py-1 rounded-md"
                          aria-hidden="true"
                        >
                          <span className="eq-bar w-[2.5px] h-full bg-[#E5A93C] rounded-full" />
                          <span className="eq-bar w-[2.5px] h-full bg-[#E5A93C] rounded-full" />
                          <span className="eq-bar w-[2.5px] h-full bg-[#E5A93C] rounded-full" />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playTrack(track);
                        }}
                        aria-label={playing ? `توقف ${track.title}` : `پخش ${track.title}`}
                        className="absolute bottom-3.5 left-3.5 w-11 h-11 rounded-full bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] hover:scale-105 transition-all flex items-center justify-center shadow-lg cursor-pointer"
                      >
                        {playing ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current -mr-0.5" />
                        )}
                      </button>
                    </div>

                    {/* Title & Clean Unboxed Metadata */}
                    <div className="mt-4 flex-1 flex flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedTrackId(track.id)}
                            className="text-right font-display text-2xl font-bold text-[#F4F4F5] hover:text-[#E5A93C] transition-colors leading-snug cursor-pointer"
                          >
                            {track.title}
                          </button>
                          {track.titleEn && (
                            <p className="text-[11px] font-mono text-[#71717A] truncate mt-0.5" dir="ltr">
                              {track.titleEn}
                            </p>
                          )}
                        </div>
                        {!track.published && (
                          <span className="text-[11px] text-[#E5A93C] shrink-0 mt-1.5">پیش‌نویس</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#A1A1AA] mt-1">
                        <span>{CATEGORY_LABELS[track.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{track.genre}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatPersianNumber(track.releaseYear)}</span>
                        {track.duration && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums" dir="ltr">
                              {track.duration}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Card Action Row */}
                      <div className="mt-4 pt-3.5 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => handleDownload(track)}
                          className="inline-flex items-center gap-1.5 text-[#E4E4E7] hover:text-[#E5A93C] transition-colors font-medium whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          دانلود MP3
                        </button>

                        <div className="flex items-center gap-3.5 text-[#A1A1AA]">
                          <button
                            type="button"
                            onClick={() => handleToggleLike(track)}
                            className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                              liked ? 'text-[#E5A93C]' : 'hover:text-[#F4F4F5]'
                            }`}
                            aria-label={`پسندیدن ${track.title}`}
                          >
                            <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                            <span className="tabular-nums">
                              {formatPersianNumber(track.likesCount)}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedTrackId(track.id)}
                            className="inline-flex items-center gap-1 hover:text-[#F4F4F5] transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <MessageSquareText className="w-3.5 h-3.5" />
                            نظرات
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* About & Studio Section */}
        <section id="about" className="max-w-6xl mx-auto px-5 sm:px-8 py-20 border-t border-white/10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-6">
              <div className="aspect-[4/3] w-full rounded-xl overflow-hidden border border-white/10">
                <CoverArt
                  src={profile.studioUrl}
                  alt="استودیو ضبط آثار جواد آبادیان"
                  className="w-full h-full"
                />
              </div>
            </div>

            <div className="lg:col-span-6 space-y-5">
              <p className="text-xs text-[#E5A93C]">معرفی هنرمند</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F4F5]">
                درباره {profile.artistName}
              </h2>
              <p className="text-sm sm:text-base text-[#D4D4D8] leading-8 whitespace-pre-wrap">
                {profile.bio}
              </p>

              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center gap-6 text-sm text-[#A1A1AA]">
                {profile.contactEmail && (
                  <a
                    href={`mailto:${profile.contactEmail}`}
                    className="inline-flex items-center gap-2 hover:text-[#E5A93C] transition-colors"
                    dir="ltr"
                  >
                    <Mail className="w-4 h-4" />
                    <span>{profile.contactEmail}</span>
                  </a>
                )}

                {profile.instagram && (
                  <a
                    href={getSocialHref(profile.instagram, 'instagram')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#E5A93C] transition-colors"
                  >
                    اینستاگرام
                  </a>
                )}

                {profile.telegram && (
                  <a
                    href={getSocialHref(profile.telegram, 'telegram')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-[#E5A93C] transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    تلگرام
                  </a>
                )}

                {profile.youtube && (
                  <a
                    href={getSocialHref(profile.youtube, 'youtube')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#E5A93C] transition-colors"
                  >
                    یوتیوب
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Public Guestbook / Listener Comments */}
        <GuestbookSection
          messages={guestbook}
          user={user}
          isAdmin={isAdmin}
          onSignIn={handleSignIn}
        />
      </main>

      {/* Quiet Footer */}
      <footer className={`border-t border-white/10 ${currentTrack ? 'mb-[72px]' : ''}`}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#71717A]">
          <p>
            © {formatPersianNumber(new Date().getFullYear())} {profile.artistName} · تمامی حقوق آثار محفوظ است.
          </p>
          <div className="flex items-center gap-5">
            <a href="#tracks" className="hover:text-[#D4D4D8] transition-colors">
              آهنگ‌ها
            </a>
            <a href="#about" className="hover:text-[#D4D4D8] transition-colors">
              درباره من
            </a>
            <a href="#comments" className="hover:text-[#D4D4D8] transition-colors">
              نظرات
            </a>
            <button
              type="button"
              onClick={() => (isAdmin ? setShowAdmin(true) : setShowAdminLogin(true))}
              className="hover:text-[#E5A93C] transition-colors cursor-pointer whitespace-nowrap"
            >
              ورود ادمین
            </button>
            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="hover:text-[#D4D4D8] transition-colors cursor-pointer"
              >
                خروج از حساب
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Persistent Audio Player */}
      <AudioPlayerBar
        track={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        muted={muted}
        audioError={audioError}
        onTogglePlay={() => currentTrack && playTrack(currentTrack)}
        onSeek={handleSeek}
        onVolumeChange={(val) => {
          setVolume(val);
          if (val > 0 && muted) setMuted(false);
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onPrev={() => handleNextPrev(-1)}
        onNext={() => handleNextPrev(1)}
        onDownload={handleDownload}
        onOpenDetails={(trk) => setSelectedTrackId(trk.id)}
        onClose={() => {
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.removeAttribute('src');
          }
          setIsPlaying(false);
          setCurrentTrackId(null);
        }}
      />

      {/* Track Detail & Real-Time Comments Modal */}
      <TrackModal
        track={selectedTrack}
        user={user}
        isAdmin={isAdmin}
        isCurrentTrack={Boolean(selectedTrack && currentTrackId === selectedTrack.id)}
        isPlaying={isPlaying}
        isLiked={Boolean(selectedTrack && likedIds[selectedTrack.id])}
        onClose={() => {
          setSelectedTrackId(null);
          if (window.location.hash.startsWith('#track-')) {
            history.replaceState(null, '', window.location.pathname);
          }
        }}
        onPlayToggle={playTrack}
        onDownload={handleDownload}
        onToggleLike={handleToggleLike}
        onSignIn={handleSignIn}
      />

      {/* Admin Panel */}
      {showAdmin && isAdmin && (
        <AdminPanel
          user={user}
          isGoogleAdmin={isGoogleAdmin}
          tracks={tracks}
          profile={profile}
          onClose={() => setShowAdmin(false)}
          onProfileSaved={(next) => setProfile(next)}
          onSignInGoogle={handleSignIn}
          onLogoutAdmin={handleLogoutAdmin}
        />
      )}

      {/* Admin Username / Password Login Modal */}
      {showAdminLogin && (
        <AdminLoginModal
          onClose={() => setShowAdminLogin(false)}
          onAuthenticated={(token) => {
            setAdminToken(token);
            setShowAdminLogin(false);
            setShowAdmin(true);
            showToast('ورود به پنل مدیریت با موفقیت انجام شد.');
          }}
          onGoogleAdminSignIn={async () => {
            setShowAdminLogin(false);
            await handleSignIn();
          }}
        />
      )}

      {/* Subtle Action Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-5 z-50 bg-[#18181B] border border-[#E5A93C]/35 text-[#F4F4F5] text-xs px-4 py-3 rounded-lg shadow-xl max-w-xs leading-6 ${
            currentTrack ? 'bottom-24' : 'bottom-6'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
