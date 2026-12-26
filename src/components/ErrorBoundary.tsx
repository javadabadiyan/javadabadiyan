import React from 'react';
import { RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'خطای غیرمنتظره‌ای رخ داد.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'در بارگذاری اطلاعات مشکلی پیش آمد. لطفاً صفحه را دوباره بارگذاری کنید.';
      if (this.state.message.includes('Quota exceeded')) {
        friendly = 'سهمیه روزانه رایگان دیتابیس پر شده است. سهمیه فردا به‌صورت خودکار بازنشانی می‌شود.';
      } else if (this.state.message.includes('Missing or insufficient permissions')) {
        friendly = 'دسترسی به این بخش مجاز نیست یا نشست کاربری شما منقضی شده است.';
      }

      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#09090B] text-[#F4F4F5] flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-[#111114] border border-white/10 rounded-xl p-8 text-center">
            <h1 className="font-display text-3xl font-bold text-[#F4F4F5] mb-3">
              خطای موقت سامانه
            </h1>
            <p className="text-sm text-[#A1A1AA] leading-7 mb-6">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              بارگذاری مجدد
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
