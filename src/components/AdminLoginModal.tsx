import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, UserCheck, X } from 'lucide-react';

interface AdminLoginModalProps {
  onClose: () => void;
  onAuthenticated: (token: string, username: string) => void;
  onGoogleAdminSignIn: () => void;
}

export function AdminLoginModal({
  onClose,
  onAuthenticated,
  onGoogleAdminSignIn,
}: AdminLoginModalProps) {
  const [mode, setMode] = useState<'loading' | 'login' | 'setup'>('loading');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/admin/status')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setMode(data?.configured ? 'login' : 'setup');
      })
      .catch(() => {
        if (active) setMode('login');
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setError('لطفاً نام کاربری و رمز عبور را وارد کنید.');
      return;
    }

    if (mode === 'setup') {
      if (password.length < 6) {
        setError('رمز عبور باید حداقل ۶ کاراکتر باشد.');
        return;
      }
      if (password !== confirmPassword) {
        setError('رمز عبور و تکرار آن یکسان نیستند.');
        return;
      }
    }

    setBusy(true);
    try {
      const endpoint = mode === 'setup' ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'ورود انجام نشد.');
        return;
      }
      if (data?.token) {
        onAuthenticated(data.token, data.username || cleanUser);
      }
    } catch {
      setError('ارتباط با سرور برقرار نشد. لطفاً دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ورود به پنل مدیریت"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-enter bg-[#111114] border border-white/10 rounded-xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            {mode === 'setup' ? (
              <KeyRound className="w-5 h-5 text-[#E5A93C]" />
            ) : (
              <Lock className="w-5 h-5 text-[#E5A93C]" />
            )}
            <h2 className="font-display text-2xl font-bold text-[#F4F4F5]">
              {mode === 'setup' ? 'تنظیم اولیه مدیر' : 'ورود به پنل مدیریت'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="text-[#A1A1AA] hover:text-[#F4F4F5] p-1.5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {mode === 'loading' ? (
            <p className="text-sm text-[#A1A1AA] text-center py-6">در حال بررسی وضعیت...</p>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'setup' && (
                <p className="text-xs text-[#E5A93C]/95 bg-[#E5A93C]/10 border border-[#E5A93C]/25 rounded-lg p-3 leading-6">
                  اطلاعات ورود مدیر هنوز در تنظیمات سرور (Settings &gt; Secrets) ثبت نشده است. می‌توانید همین‌جا برای این اجرا نام کاربری و رمز عبور خود را تنظیم کنید.
                </p>
              )}

              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1.5">نام کاربری</label>
                <input
                  type="text"
                  dir="ltr"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="نام کاربری مدیر"
                  className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] font-mono outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1.5">رمز عبور</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#F4F4F5] font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'مخفی کردن رمز' : 'نمایش رمز'}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'setup' && (
                <div>
                  <label className="block text-xs text-[#A1A1AA] mb-1.5">تکرار رمز عبور</label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-[#09090B] border border-white/10 focus:border-[#E5A93C] rounded-lg px-3.5 py-2.5 text-sm text-[#F4F4F5] font-mono outline-none"
                  />
                </div>
              )}

              {error && <p className="text-xs text-red-400 leading-6">{error}</p>}

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] disabled:opacity-50 transition-colors px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                {busy
                  ? 'در حال بررسی...'
                  : mode === 'setup'
                    ? 'ذخیره و ورود به پنل'
                    : 'ورود به پنل مدیریت'}
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <button
              type="button"
              onClick={onGoogleAdminSignIn}
              className="w-full inline-flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/15 text-[#F4F4F5] transition-colors px-4 py-2.5 rounded-lg text-xs font-medium cursor-pointer"
            >
              ورود مستقیم با حساب گوگل مدیر
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
