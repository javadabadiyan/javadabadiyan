import type { Timestamp } from 'firebase/firestore';

export type TrackCategory = 'single' | 'album' | 'live';

export interface Track {
  id: string;
  title: string;
  titleEn?: string;
  artist: string;
  category: TrackCategory;
  genre: string;
  releaseYear: number;
  duration: string;
  audioUrl: string;
  coverUrl: string;
  lyrics: string;
  lyricist: string;
  composer: string;
  arranger: string;
  description: string;
  tags?: string[];
  seoTitle?: string;
  seoDescription?: string;
  published: boolean;
  likesCount: number;
  downloadsCount: number;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TrackComment {
  id: string;
  trackId: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  rating: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GuestbookMessage {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  visible: boolean;
  createdAt: Timestamp | null;
}

export interface ArtistProfile {
  artistName: string;
  tagline: string;
  bio: string;
  contactEmail: string;
  instagram: string;
  telegram: string;
  youtube: string;
  portraitUrl: string;
  studioUrl: string;
  updatedAt: Timestamp | null;
}

export const GENERATED_ASSETS = {
  portrait: '/assets/aistudio/seedream-5.0-lite_a_Ultra-realistic_clos_07b8b6e4.jpg',
  studio: '/src/assets/images/about_studio_session_1798259410935.jpg',
  coverShab: '/src/assets/images/cover_shab_e_baran_1798259409256.jpg',
  coverAvay: '/src/assets/images/cover_avaye_del_1798259409846.jpg',
  coverKavir: '/src/assets/images/cover_jaddeh_kavir_1798259410358.jpg',
} as const;

export const PRESET_COVERS = [
  { label: 'شب باران', url: GENERATED_ASSETS.coverShab },
  { label: 'آوای دل', url: GENERATED_ASSETS.coverAvay },
  { label: 'جاده کویر', url: GENERATED_ASSETS.coverKavir },
  { label: 'استودیو', url: GENERATED_ASSETS.studio },
  { label: 'پرتره خواننده', url: GENERATED_ASSETS.portrait },
];

export const DEFAULT_PROFILE: ArtistProfile = {
  artistName: 'جواد آبادیان',
  tagline: 'روایت احساس در قالب ملودی‌های ماندگار و شعر معاصر فارسی.',
  bio: 'جواد آبادیان خواننده و ترانه‌سرا است که آثار خود را با تمرکز بر فضای صمیمی استودیویی، ملودی‌های شنیدنی و پیوند موسیقی مدرن با حس‌وحال ایرانی تولید می‌کند. این وب‌سایت مرجع رسمی انتشار آثار، دانلود مستقیم آهنگ‌ها و ارتباط بی‌واسطه با شنوندگان است.',
  contactEmail: 'abadiyanjavad@gmail.com',
  instagram: '',
  telegram: '',
  youtube: '',
  portraitUrl: GENERATED_ASSETS.portrait,
  studioUrl: GENERATED_ASSETS.studio,
  updatedAt: null,
};

export const CATEGORY_LABELS: Record<TrackCategory, string> = {
  single: 'تک‌آهنگ',
  album: 'آلبوم',
  live: 'اجرای زنده',
};

export const BLUEPRINT_LIMITS = {
  trackTitle: 120,
  trackTitleEn: 120,
  artist: 100,
  genre: 40,
  duration: 12,
  url: 1000,
  photoUrl: 500,
  lyrics: 8000,
  credit: 100,
  description: 1000,
  seoTitle: 120,
  seoDescription: 220,
  maxTags: 12,
  tagLen: 40,
  authorName: 80,
  commentText: 1000,
  guestbookText: 800,
  tagline: 200,
  bio: 3000,
  email: 150,
  social: 200,
} as const;
