import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Download,
  Heart,
  Link2,
  Pause,
  Play,
  Send,
  Star,
  Trash2,
  X,
  Check,
} from 'lucide-react';
import {
  addTrackComment,
  deleteTrackComment,
  subscribeTrackComments,
} from '../services/musicService';
import { BLUEPRINT_LIMITS, CATEGORY_LABELS, type Track, type TrackComment } from '../types';
import { formatPersianDate, formatPersianNumber } from '../utils/media';
import { CoverArt } from './CoverArt';

interface TrackModalProps {
  track: Track | null;
  user: User | null;
  isAdmin: boolean;
  isCurrentTrack: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onClose: () => void;
  onPlayToggle: (track: Track) => void;
  onDownload: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onSignIn: () => void;
}

export function TrackModal({
  track,
  user,
  isAdmin,
  isCurrentTrack,
  isPlaying,
  isLiked,
  onClose,
  onPlayToggle,
  onDownload,
  onToggleLike,
  onSignIn,
}: TrackModalProps) {
  const [comments, setComments] = useState<TrackComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [rating, setRating] = useState(5);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'comments' | 'lyrics'>('comments');

  useEffect(() => {
    if (!track) return;
    setAuthorName(user?.displayName || '');
    setErrorMsg('');
    setLoadingComments(true);

    const unsubscribe = subscribeTrackComments(
      track.id,
      (list) => {
        setComments(list);
        setLoadingComments(false);
      },
      () => {
        setLoadingComments(false);
      },
    );

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      unsubscribe();
      window.removeEventListener('keydown', handleKey);
    };
  }, [track, user?.displayName, onClose]);

  if (!track) return null;

  const handleCopyLink = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#track-${track.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onSignIn();
      return;
    }
    const cleanText = commentText.trim();
    if (!cleanText) {
      setErrorMsg('لطفاً متن نظر خود را بنویسید.');
      return;
    }
    setErrorMsg('');
    setSubmitting(true);
    try {
      await addTrackComment(
        track.id,
        user,
        cleanText,
        rating,
        authorName.trim() || user.displayName || 'شنونده',
      );
      setCommentText('');
      setRating(5);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message.includes('Quota exceeded')
          ? 'سهمیه روزانه دیتابیس پر شده است. فردا دوباره تلاش کنید.'
          : 'ثبت نظر انجام نشد. لطفاً دوباره امتحان کنید.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deleteTrackComment(track.id, commentId);
    } catch {
      setErrorMsg('حذف نظر با خطا مواجه شد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={track.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-enter bg-[#111114] border border-white/10 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2 text-xs text-[#A1A1AA] min-w-0">
            <span>{CATEGORY_LABELS[track.category]}</span>
            <span aria-hidden="true">·</span>
            <span>{track.genre}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatPersianNumber(track.releaseYear)}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="text-[#A1A1AA] hover:text-[#F4F4F5] p-1.5 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto flex-1 p-5 sm:p-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8">
            {/* Cover + Primary Actions */}
            <div className="md:col-span-5 flex flex-col gap-5">
              <div className="aspect-square w-full rounded-lg overflow-hidden border border-white/10">
                <CoverArt src={track.coverUrl} alt={track.title} className="w-full h-full" />
              </div>

              <div>
                <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F4F5] leading-tight">
                  {track.title}
                </h2>
                {track.titleEn && (
                  <p className="text-xs font-mono text-[#71717A] mt-1 tracking-wide" dir="ltr">
                    {track.titleEn}
                  </p>
                )}
                <p className="text-sm text-[#A1A1AA] mt-1">{track.artist}</p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onPlayToggle(track)}
                  className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-4 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
                >
                  {isCurrentTrack && isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" />
                      توقف پخش
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      پخش آنلاین
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onDownload(track)}
                  className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/15 text-[#F4F4F5] transition-colors px-4 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  دانلود MP3
                </button>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/10 text-xs text-[#A1A1AA]">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onToggleLike(track)}
                    className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isLiked ? 'text-[#E5A93C]' : 'hover:text-[#F4F4F5]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                    <span className="tabular-nums">{formatPersianNumber(track.likesCount)}</span>
                  </button>

                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Download className="w-3.5 h-3.5" />
                    {formatPersianNumber(track.downloadsCount)} دانلود
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1.5 hover:text-[#F4F4F5] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#E5A93C]" />
                      کپی شد
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      کپی لینک
                    </>
                  )}
                </button>
              </div>

              {/* Credits */}
              {(track.lyricist || track.composer || track.arranger || track.description) && (
                <div className="pt-4 border-t border-white/10 space-y-2 text-xs text-[#A1A1AA] leading-6">
                  {track.lyricist && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#71717A]">ترانه‌سرا</span>
                      <span className="text-[#E4E4E7]">{track.lyricist}</span>
                    </div>
                  )}
                  {track.composer && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#71717A]">آهنگساز</span>
                      <span className="text-[#E4E4E7]">{track.composer}</span>
                    </div>
                  )}
                  {track.arranger && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#71717A]">تنظیم‌کننده</span>
                      <span className="text-[#E4E4E7]">{track.arranger}</span>
                    </div>
                  )}
                  {track.description && (
                    <p className="pt-2 text-[#A1A1AA] leading-6">{track.description}</p>
                  )}
                  {track.tags && track.tags.length > 0 && (
                    <p className="pt-2 text-[11px] text-[#71717A] leading-6">
                      {track.tags.join(' · ')}
                    </p>
                  )}
                </div>
              )}

              {!track.audioUrl && (
                <p className="text-xs text-[#E5A93C]/90 bg-[#E5A93C]/10 border border-[#E5A93C]/20 rounded-lg px-3 py-2.5 leading-6">
                  لینک فایل صوتی MP3 برای این اثر هنوز ثبت نشده است.
                  {isAdmin ? ' از پنل مدیریت لینک مستقیم فایل را اضافه کنید.' : ''}
                </p>
              )}
            </div>

            {/* Tabs: Comments & Lyrics */}
            <div className="md:col-span-7 flex flex-col">
              <div className="flex items-center gap-1 p-1 bg-[#09090B] border border-white/10 rounded-lg mb-6 w-fit">
                <button
                  type="button"
                  onClick={() => setActiveTab('comments')}
                  className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'comments'
                      ? 'bg-[#1F1F23] text-[#F4F4F5]'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  نظرات ({formatPersianNumber(comments.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('lyrics')}
                  className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'lyrics'
                      ? 'bg-[#1F1F23] text-[#F4F4F5]'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  متن ترانه
                </button>
              </div>

              {activeTab === 'lyrics' ? (
                <div className="py-2">
                  {track.lyrics ? (
                    <pre className="font-poetic text-xl sm:text-2xl text-[#E4E4E7] leading-[2.2] whitespace-pre-wrap">
                      {track.lyrics}
                    </pre>
                  ) : (
                    <p className="text-sm text-[#71717A] py-8">متن ترانه برای این اثر ثبت نشده است.</p>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-6">
                  {/* Add Comment Form */}
                  <form onSubmit={handleSubmitComment} className="space-y-3 pb-6 border-b border-white/10">
                    {user ? (
                      <>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <input
                            type="text"
                            value={authorName}
                            onChange={(e) => setAuthorName(e.target.value)}
                            maxLength={BLUEPRINT_LIMITS.authorName}
                            placeholder="نام نمایشی شما"
                            className="bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2 text-sm text-[#F4F4F5] placeholder:text-[#71717A] outline-none sm:w-56"
                          />

                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-[#A1A1AA] ml-1">امتیاز:</span>
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => setRating(star)}
                                aria-label={`امتیاز ${star} از ۵`}
                                className="p-0.5 cursor-pointer"
                              >
                                <Star
                                  className={`w-4 h-4 transition-colors ${
                                    star <= rating
                                      ? 'text-[#E5A93C] fill-[#E5A93C]'
                                      : 'text-[#52525B]'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                        </div>

                        <textarea
                          rows={3}
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          maxLength={BLUEPRINT_LIMITS.commentText}
                          placeholder="نظرتان را درباره این آهنگ بنویسید..."
                          className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] placeholder:text-[#71717A] outline-none resize-none leading-6"
                        />

                        {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-[#71717A] tabular-nums">
                            {formatPersianNumber(commentText.length)} / {formatPersianNumber(BLUEPRINT_LIMITS.commentText)}
                          </span>
                          <button
                            type="submit"
                            disabled={submitting}
                            className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] disabled:opacity-50 transition-colors px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {submitting ? 'در حال ثبت...' : 'ارسال نظر'}
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#09090B] border border-white/10 rounded-lg p-4">
                        <p className="text-sm text-[#A1A1AA] leading-6">
                          برای ثبت نظر و امتیاز دادن به این آهنگ، با حساب گوگل خود وارد شوید.
                        </p>
                        <button
                          type="button"
                          onClick={onSignIn}
                          className="inline-flex items-center justify-center bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          ورود با گوگل
                        </button>
                      </div>
                    )}
                  </form>

                  {/* Comments List */}
                  <div className="space-y-4">
                    {loadingComments ? (
                      <p className="text-sm text-[#71717A] py-4">در حال بارگذاری نظرات...</p>
                    ) : comments.length === 0 ? (
                      <p className="text-sm text-[#71717A] py-6">
                        هنوز نظری برای این اثر ثبت نشده است. اولین نفری باشید که دیدگاه خود را می‌نویسید.
                      </p>
                    ) : (
                      comments.map((cmt) => {
                        const canDelete = user && (cmt.authorId === user.uid || isAdmin);
                        return (
                          <div
                            key={cmt.id}
                            className="pb-4 border-b border-white/5 last:border-b-0"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="font-semibold text-[#F4F4F5]">
                                    {cmt.authorName}
                                  </span>
                                  <span aria-hidden="true" className="text-[#52525B]">·</span>
                                  <span className="text-[#71717A]">
                                    {formatPersianDate(cmt.createdAt)}
                                  </span>
                                  <span aria-hidden="true" className="text-[#52525B]">·</span>
                                  <span className="text-[#E5A93C] tabular-nums">
                                    {formatPersianNumber(cmt.rating)}/۵
                                  </span>
                                </div>
                                <p className="text-sm text-[#D4D4D8] leading-7 mt-1.5 whitespace-pre-wrap break-words">
                                  {cmt.text}
                                </p>
                              </div>

                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(cmt.id)}
                                  aria-label="حذف نظر"
                                  className="text-[#71717A] hover:text-red-400 transition-colors p-1 shrink-0 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
