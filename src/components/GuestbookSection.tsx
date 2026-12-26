import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { Send, Trash2 } from 'lucide-react';
import { addGuestbookMessage, deleteGuestbookMessage } from '../services/musicService';
import { BLUEPRINT_LIMITS, type GuestbookMessage } from '../types';
import { formatPersianDate, formatPersianNumber } from '../utils/media';

interface GuestbookSectionProps {
  messages: GuestbookMessage[];
  user: User | null;
  isAdmin: boolean;
  onSignIn: () => void;
}

export function GuestbookSection({
  messages,
  user,
  isAdmin,
  onSignIn,
}: GuestbookSectionProps) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onSignIn();
      return;
    }
    const clean = text.trim();
    if (!clean) {
      setError('لطفاً پیام خود را وارد کنید.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await addGuestbookMessage(user, clean, name.trim() || user.displayName || 'شنونده');
      setText('');
    } catch (err) {
      setError(
        err instanceof Error && err.message.includes('Quota exceeded')
          ? 'سهمیه روزانه دیتابیس پر شده است.'
          : 'ثبت پیام با خطا مواجه شد. لطفاً دوباره تلاش کنید.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteGuestbookMessage(id);
    } catch {
      setError('حذف پیام انجام نشد.');
    }
  };

  return (
    <section id="comments" className="max-w-6xl mx-auto px-5 sm:px-8 py-20 border-t border-white/10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
        {/* Form Column */}
        <div className="lg:col-span-5">
          <p className="text-xs text-[#E5A93C] mb-2">دفترچه شنوندگان</p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F4F4F5] mb-3">
            پیام و دیدگاه شما
          </h2>
          <p className="text-sm text-[#A1A1AA] leading-7 mb-6">
            نظر، پیشنهاد یا خاطره خود از آهنگ‌ها را بنویسید. همه پیام‌ها به‌صورت زنده در دیتابیس ذخیره و نمایش داده می‌شوند.
          </p>

          {user ? (
            <form onSubmit={handleSubmit} className="space-y-3">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={BLUEPRINT_LIMITS.authorName}
                placeholder={user.displayName || 'نام شما'}
                className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-4 py-2.5 text-sm text-[#F4F4F5] placeholder:text-[#71717A] outline-none"
              />
              <textarea
                rows={4}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={BLUEPRINT_LIMITS.guestbookText}
                placeholder="پیام خود را برای جواد آبادیان بنویسید..."
                className="w-full bg-[#111114] border border-white/10 focus:border-[#E5A93C] rounded-lg px-4 py-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] outline-none resize-none leading-7"
              />
              {error && <p className="text-xs text-red-400">{error}</p>}
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-[#71717A] tabular-nums">
                  {formatPersianNumber(text.length)} / {formatPersianNumber(BLUEPRINT_LIMITS.guestbookText)}
                </span>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] disabled:opacity-50 transition-colors px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'در حال ثبت...' : 'ثبت پیام'}
                </button>
              </div>
            </form>
          ) : (
            <div className="bg-[#111114] border border-white/10 rounded-xl p-6 space-y-4">
              <p className="text-sm text-[#A1A1AA] leading-7">
                برای جلوگیری از هرزنامه، ثبت پیام نیازمند ورود سریع با حساب گوگل است. خواندن همه پیام‌ها برای عموم آزاد است.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center justify-center bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                ورود با حساب گوگل
              </button>
            </div>
          )}
        </div>

        {/* Messages Column */}
        <div className="lg:col-span-7">
          {messages.length === 0 ? (
            <div className="border border-white/10 rounded-xl p-10 text-center">
              <p className="text-sm text-[#A1A1AA]">
                هنوز پیامی ثبت نشده است. اولین نفری باشید که برای جواد آبادیان یادگاری می‌نویسد.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {messages.map((msg) => {
                const canDelete = user && (msg.authorId === user.uid || isAdmin);
                return (
                  <article key={msg.id} className="py-5 first:pt-0">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                          <span className="font-semibold text-[#F4F4F5]">{msg.authorName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatPersianDate(msg.createdAt)}</span>
                        </div>
                        <p className="text-sm text-[#D4D4D8] leading-7 mt-2 whitespace-pre-wrap break-words">
                          {msg.text}
                        </p>
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(msg.id)}
                          aria-label="حذف پیام"
                          className="text-[#71717A] hover:text-red-400 transition-colors p-1.5 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
