import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BLUEPRINT_LIMITS,
  DEFAULT_PROFILE,
  GENERATED_ASSETS,
  type ArtistProfile,
  type GuestbookMessage,
  type Track,
  type TrackCategory,
  type TrackComment,
} from '../types';
import { clampText, generateSafeId, isValidDuration, normalizeAudioUrl } from '../utils/media';

export interface TrackInput {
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
}

export async function syncPrivateUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        displayName: clampText(user.displayName || 'شنونده', 100),
        email: clampText(user.email || '', 200),
        photoURL: clampText(user.photoURL || '', BLUEPRINT_LIMITS.photoUrl),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    // Non-blocking error logging; throw formatted info if critical
    console.warn('Could not sync private user profile:', path, error);
  }
}

export async function fetchArtistProfile(): Promise<ArtistProfile> {
  const path = 'profile/artist';
  try {
    const snap = await getDoc(doc(db, 'profile', 'artist'));
    if (!snap.exists()) return DEFAULT_PROFILE;
    const data = snap.data() as Partial<ArtistProfile>;
    return {
      artistName: data.artistName || DEFAULT_PROFILE.artistName,
      tagline: data.tagline ?? DEFAULT_PROFILE.tagline,
      bio: data.bio ?? DEFAULT_PROFILE.bio,
      contactEmail:
        !data.contactEmail || data.contactEmail === 'javadabadiyangoshi@gmail.com'
          ? DEFAULT_PROFILE.contactEmail
          : data.contactEmail,
      instagram: data.instagram ?? '',
      telegram: data.telegram ?? '',
      youtube: data.youtube ?? '',
      portraitUrl:
        !data.portraitUrl || data.portraitUrl.includes('hero_singer_portrait_1798259408914')
          ? DEFAULT_PROFILE.portraitUrl
          : data.portraitUrl,
      studioUrl: data.studioUrl || DEFAULT_PROFILE.studioUrl,
      updatedAt: data.updatedAt ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeArtistProfile(
  onData: (profile: ArtistProfile) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'profile/artist';
  return onSnapshot(
    doc(db, 'profile', 'artist'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PROFILE);
        return;
      }
      const data = snap.data() as Partial<ArtistProfile>;
      onData({
        artistName: data.artistName || DEFAULT_PROFILE.artistName,
        tagline: data.tagline ?? DEFAULT_PROFILE.tagline,
        bio: data.bio ?? DEFAULT_PROFILE.bio,
        contactEmail:
          !data.contactEmail || data.contactEmail === 'javadabadiyangoshi@gmail.com'
            ? DEFAULT_PROFILE.contactEmail
            : data.contactEmail,
        instagram: data.instagram ?? '',
        telegram: data.telegram ?? '',
        youtube: data.youtube ?? '',
        portraitUrl:
          !data.portraitUrl || data.portraitUrl.includes('hero_singer_portrait_1798259408914')
            ? DEFAULT_PROFILE.portraitUrl
            : data.portraitUrl,
        studioUrl: data.studioUrl || DEFAULT_PROFILE.studioUrl,
        updatedAt: data.updatedAt ?? null,
      });
    },
    (error) => {
      if (onError) onError(error);
      console.error('Artist profile listener error:', path, error);
    },
  );
}

export async function saveArtistProfile(profile: Omit<ArtistProfile, 'updatedAt'>): Promise<void> {
  const path = 'profile/artist';
  try {
    await setDoc(doc(db, 'profile', 'artist'), {
      artistName: clampText(profile.artistName || DEFAULT_PROFILE.artistName, 100),
      tagline: clampText(profile.tagline, BLUEPRINT_LIMITS.tagline),
      bio: clampText(profile.bio, BLUEPRINT_LIMITS.bio),
      contactEmail: clampText(profile.contactEmail, BLUEPRINT_LIMITS.email),
      instagram: clampText(profile.instagram, BLUEPRINT_LIMITS.social),
      telegram: clampText(profile.telegram, BLUEPRINT_LIMITS.social),
      youtube: clampText(profile.youtube, BLUEPRINT_LIMITS.social),
      portraitUrl: clampText(profile.portraitUrl || GENERATED_ASSETS.portrait, BLUEPRINT_LIMITS.url),
      studioUrl: clampText(profile.studioUrl || GENERATED_ASSETS.studio, BLUEPRINT_LIMITS.url),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function sortTracksByNewest(items: Track[]): Track[] {
  return [...items].sort((a, b) => {
    const tA = a.createdAt?.toMillis?.() ?? 0;
    const tB = b.createdAt?.toMillis?.() ?? 0;
    if (tB !== tA) return tB - tA;
    return b.releaseYear - a.releaseYear;
  });
}

export function subscribeTracks(
  isAdmin: boolean,
  onData: (tracks: Track[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'tracks';
  const q = isAdmin
    ? query(collection(db, path), limit(50))
    : query(collection(db, path), where('published', '==', true), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const list: Track[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Track, 'id'>),
      }));
      onData(sortTracksByNewest(list));
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        console.error(wrapped);
      }
    },
  );
}

export async function createTrack(user: User, input: TrackInput): Promise<string> {
  const trackId = generateSafeId('trk');
  const path = `tracks/${trackId}`;
  const cleanDuration = isValidDuration(input.duration) ? input.duration.trim() : '';
  const yearNum = Number.isFinite(input.releaseYear)
    ? Math.min(2100, Math.max(1300, Math.floor(input.releaseYear)))
    : 1405;
  const cleanTags = Array.isArray(input.tags)
    ? input.tags
        .map((t) => clampText(t, BLUEPRINT_LIMITS.tagLen))
        .filter(Boolean)
        .slice(0, BLUEPRINT_LIMITS.maxTags)
    : [];

  try {
    await setDoc(doc(db, 'tracks', trackId), {
      title: clampText(input.title, BLUEPRINT_LIMITS.trackTitle),
      titleEn: clampText(input.titleEn || '', BLUEPRINT_LIMITS.trackTitleEn),
      artist: clampText(input.artist || 'جواد آبادیان', BLUEPRINT_LIMITS.artist),
      category: input.category,
      genre: clampText(input.genre || 'پاپ', BLUEPRINT_LIMITS.genre),
      releaseYear: yearNum,
      duration: clampText(cleanDuration, BLUEPRINT_LIMITS.duration),
      audioUrl: clampText(normalizeAudioUrl(input.audioUrl), BLUEPRINT_LIMITS.url),
      coverUrl: clampText(input.coverUrl || GENERATED_ASSETS.coverShab, BLUEPRINT_LIMITS.url),
      lyrics: clampText(input.lyrics, BLUEPRINT_LIMITS.lyrics),
      lyricist: clampText(input.lyricist, BLUEPRINT_LIMITS.credit),
      composer: clampText(input.composer, BLUEPRINT_LIMITS.credit),
      arranger: clampText(input.arranger, BLUEPRINT_LIMITS.credit),
      description: clampText(input.description, BLUEPRINT_LIMITS.description),
      tags: cleanTags,
      seoTitle: clampText(input.seoTitle || '', BLUEPRINT_LIMITS.seoTitle),
      seoDescription: clampText(input.seoDescription || '', BLUEPRINT_LIMITS.seoDescription),
      published: Boolean(input.published),
      likesCount: 0,
      downloadsCount: 0,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return trackId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTrack(trackId: string, input: TrackInput): Promise<void> {
  const path = `tracks/${trackId}`;
  const cleanDuration = isValidDuration(input.duration) ? input.duration.trim() : '';
  const yearNum = Number.isFinite(input.releaseYear)
    ? Math.min(2100, Math.max(1300, Math.floor(input.releaseYear)))
    : 1405;
  const cleanTags = Array.isArray(input.tags)
    ? input.tags
        .map((t) => clampText(t, BLUEPRINT_LIMITS.tagLen))
        .filter(Boolean)
        .slice(0, BLUEPRINT_LIMITS.maxTags)
    : [];

  try {
    await updateDoc(doc(db, 'tracks', trackId), {
      title: clampText(input.title, BLUEPRINT_LIMITS.trackTitle),
      titleEn: clampText(input.titleEn || '', BLUEPRINT_LIMITS.trackTitleEn),
      artist: clampText(input.artist || 'جواد آبادیان', BLUEPRINT_LIMITS.artist),
      category: input.category,
      genre: clampText(input.genre || 'پاپ', BLUEPRINT_LIMITS.genre),
      releaseYear: yearNum,
      duration: clampText(cleanDuration, BLUEPRINT_LIMITS.duration),
      audioUrl: clampText(normalizeAudioUrl(input.audioUrl), BLUEPRINT_LIMITS.url),
      coverUrl: clampText(input.coverUrl || GENERATED_ASSETS.coverShab, BLUEPRINT_LIMITS.url),
      lyrics: clampText(input.lyrics, BLUEPRINT_LIMITS.lyrics),
      lyricist: clampText(input.lyricist, BLUEPRINT_LIMITS.credit),
      composer: clampText(input.composer, BLUEPRINT_LIMITS.credit),
      arranger: clampText(input.arranger, BLUEPRINT_LIMITS.credit),
      description: clampText(input.description, BLUEPRINT_LIMITS.description),
      tags: cleanTags,
      seoTitle: clampText(input.seoTitle || '', BLUEPRINT_LIMITS.seoTitle),
      seoDescription: clampText(input.seoDescription || '', BLUEPRINT_LIMITS.seoDescription),
      published: Boolean(input.published),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTrack(trackId: string): Promise<void> {
  const path = `tracks/${trackId}`;
  try {
    await deleteDoc(doc(db, 'tracks', trackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordTrackDownload(trackId: string, user: User | null): Promise<void> {
  // Only verified signed-in users write the download counter to comply with hardened Firestore rules.
  if (!user || !user.emailVerified) return;
  const path = `tracks/${trackId}`;
  try {
    await updateDoc(doc(db, 'tracks', trackId), {
      downloadsCount: increment(1),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function hasUserLikedTrack(trackId: string, uid: string): Promise<boolean> {
  const path = `tracks/${trackId}/likes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'tracks', trackId, 'likes', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function toggleTrackLike(trackId: string, user: User, currentlyLiked: boolean): Promise<boolean> {
  const likeRef = doc(db, 'tracks', trackId, 'likes', user.uid);
  const trackRef = doc(db, 'tracks', trackId);
  const batch = writeBatch(db);

  try {
    if (currentlyLiked) {
      batch.delete(likeRef);
      batch.update(trackRef, { likesCount: increment(-1) });
      await batch.commit();
      return false;
    }
    batch.set(likeRef, {
      trackId,
      userId: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.update(trackRef, { likesCount: increment(1) });
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tracks/${trackId}/likes/${user.uid}`);
  }
}

export function subscribeTrackComments(
  trackId: string,
  onData: (comments: TrackComment[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `tracks/${trackId}/comments`;
  const q = query(collection(db, 'tracks', trackId, 'comments'), where('trackId', '==', trackId), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const items: TrackComment[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TrackComment, 'id'>),
      }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      console.error('Comments listener error:', path, error);
    },
  );
}

export async function addTrackComment(
  trackId: string,
  user: User,
  text: string,
  rating: number,
  displayNameOverride?: string,
): Promise<void> {
  const commentId = generateSafeId('cmt');
  const path = `tracks/${trackId}/comments/${commentId}`;
  const cleanRating = Math.min(5, Math.max(1, Math.round(rating)));
  try {
    await setDoc(doc(db, 'tracks', trackId, 'comments', commentId), {
      trackId,
      authorId: user.uid,
      authorName: clampText(displayNameOverride || user.displayName || 'شنونده', BLUEPRINT_LIMITS.authorName),
      authorPhoto: clampText(user.photoURL || '', BLUEPRINT_LIMITS.photoUrl),
      text: clampText(text, BLUEPRINT_LIMITS.commentText),
      rating: cleanRating,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTrackComment(trackId: string, commentId: string): Promise<void> {
  const path = `tracks/${trackId}/comments/${commentId}`;
  try {
    await deleteDoc(doc(db, 'tracks', trackId, 'comments', commentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeGuestbook(
  onData: (messages: GuestbookMessage[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'guestbook';
  const q = query(collection(db, path), where('visible', '==', true), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: GuestbookMessage[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<GuestbookMessage, 'id'>),
      }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      console.error('Guestbook listener error:', path, error);
    },
  );
}

export async function addGuestbookMessage(
  user: User,
  text: string,
  displayNameOverride?: string,
): Promise<void> {
  const messageId = generateSafeId('msg');
  const path = `guestbook/${messageId}`;
  try {
    await setDoc(doc(db, 'guestbook', messageId), {
      authorId: user.uid,
      authorName: clampText(displayNameOverride || user.displayName || 'شنونده', BLUEPRINT_LIMITS.authorName),
      authorPhoto: clampText(user.photoURL || '', BLUEPRINT_LIMITS.photoUrl),
      text: clampText(text, BLUEPRINT_LIMITS.guestbookText),
      visible: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteGuestbookMessage(messageId: string): Promise<void> {
  const path = `guestbook/${messageId}`;
  try {
    await deleteDoc(doc(db, 'guestbook', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Explicitly triggered by the admin ONLY to populate 3 sample tracks for preview.
 * Never auto-called on mount.
 */
export async function seedSampleTracksForAdmin(user: User): Promise<number> {
  const existing = await getDocs(query(collection(db, 'tracks'), limit(1)));
  if (!existing.empty) return 0;

  const samples: TrackInput[] = [
    {
      title: 'شب باران',
      titleEn: 'Shab-e Baran',
      artist: 'جواد آبادیان',
      category: 'single',
      genre: 'پاپ احساسی',
      releaseYear: 1405,
      duration: '03:48',
      audioUrl: '',
      coverUrl: GENERATED_ASSETS.coverShab,
      lyricist: 'جواد آبادیان',
      composer: 'جواد آبادیان',
      arranger: 'تنظیم استودیویی',
      description: 'اثر نمونه برای پیش‌نمایش صفحه — از پنل مدیریت می‌توانید لینک مستقیم فایل MP3 این قطعه را وارد کنید.',
      tags: ['دانلود آهنگ شب باران جواد آبادیان', 'جواد آبادیان', 'Javad Abadian', 'Shab-e Baran', 'پاپ احساسی'],
      seoTitle: 'دانلود آهنگ شب باران از جواد آبادیان | Shab-e Baran',
      seoDescription: 'شنیدن آنلاین و دانلود مستقیم آهنگ شب باران با صدای جواد آبادیان در سبک پاپ احساسی به همراه متن کامل ترانه.',
      lyrics: `شب است و باران می‌زند بر شیشه‌ی سرد اتاق\nصدای تو پیچیده باز میان این سکوت داغ\n\nبه یاد آن قرار دور، قدم زدم در این مسیر\nکه هر چراغ خاموش شهر مرا کشاند سوی تیر`,
      published: true,
    },
    {
      title: 'آوای دل',
      titleEn: 'Avay-e Del',
      artist: 'جواد آبادیان',
      category: 'live',
      genre: 'آکوستیک',
      releaseYear: 1404,
      duration: '04:12',
      audioUrl: '',
      coverUrl: GENERATED_ASSETS.coverAvay,
      lyricist: 'جواد آبادیان',
      composer: 'جواد آبادیان',
      arranger: 'اجرای زنده گیتار',
      description: 'اجرای صمیمی استودیویی با همراهی گیتار آکوستیک. لینک فایل MP3 قابل ویرایش در پنل مدیریت است.',
      tags: ['دانلود آهنگ آوای دل جواد آبادیان', 'Javad Abadian', 'Avay-e Del', 'آکوستیک', 'اجرای زنده'],
      seoTitle: 'دانلود آهنگ آوای دل (اجرای زنده) از جواد آبادیان | Avay-e Del',
      seoDescription: 'دانلود و پخش آنلاین اجرای زنده آوای دل با صدای جواد آبادیان و همراهی گیتار آکوستیک به همراه متن ترانه.',
      lyrics: `بخوان از آن چه در دل است\nکه صوت عشق بی‌کران\nاگر چه شب دراز و سرد\nرسد به صبح جاودان`,
      published: true,
    },
    {
      title: 'جاده کویر',
      titleEn: 'Jaddeh Kavir',
      artist: 'جواد آبادیان',
      category: 'album',
      genre: 'تلفیقی',
      releaseYear: 1404,
      duration: '04:35',
      audioUrl: '',
      coverUrl: GENERATED_ASSETS.coverKavir,
      lyricist: 'جواد آبادیان',
      composer: 'جواد آبادیان',
      arranger: 'استودیو مرکزی',
      description: 'قطعه آغازین آلبوم کویر؛ تلفیق فضای سنتی با صداسازی مدرن. لینک MP3 را در پنل مدیریت جایگزین کنید.',
      tags: ['دانلود آهنگ جاده کویر جواد آبادیان', 'Javad Abadian', 'Jaddeh Kavir', 'موسیقی تلفیقی'],
      seoTitle: 'دانلود آهنگ جاده کویر از جواد آبادیان | Jaddeh Kavir',
      seoDescription: 'پخش آنلاین و دانلود رایگان قطعه جاده کویر از آلبوم کویر جواد آبادیان به همراه متن کامل ترانه.',
      lyrics: `در امتداد باد و خاک، ستاره راه را نشان\nدلم میان نور و سایه، می‌خواند از سرِ زمان`,
      published: true,
    },
  ];

  for (const s of samples) {
    await createTrack(user, s);
  }
  return samples.length;
}
