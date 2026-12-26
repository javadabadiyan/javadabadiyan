import type { ArtistProfile, Track } from '../types';

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let el = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  el.href = href;
}

function parseIsoDuration(durationStr: string): string | undefined {
  const match = durationStr?.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return undefined;
  return `PT${Number(match[1])}M${Number(match[2])}S`;
}

function toAbsoluteUrl(rawUrl: string): string {
  const origin = window.location.origin;
  if (!rawUrl) return `${origin}/assets/aistudio/seedream-5.0-lite_a_Ultra-realistic_clos_07b8b6e4.jpg`;
  if (/^https?:\/\//.test(rawUrl)) return rawUrl;
  return `${origin}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
}

export function applyCatalogSeo(profile: ArtistProfile, tracks: Track[]): void {
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const title = `${profile.artistName} | دانلود آهنگ‌های جدید، پخش آنلاین و متن ترانه`;
  const published = tracks.filter((t) => t.published);
  const trackNames = published
    .slice(0, 5)
    .map((t) => t.title)
    .join('، ');

  const description = trackNames
    ? `وب‌سایت رسمی ${profile.artistName}؛ دانلود مستقیم و پخش آنلاین آهنگ‌های ${trackNames} به همراه متن کامل ترانه‌ها و ثبت نظرات شنوندگان.`
    : `وب‌سایت رسمی ${profile.artistName}؛ پخش آنلاین و دانلود مستقیم جدیدترین آهنگ‌ها، آلبوم‌ها و اجراهای زنده با متن کامل ترانه‌ها.`;

  const keywordsSet = new Set<string>([
    profile.artistName,
    `دانلود آهنگ ${profile.artistName}`,
    `آهنگ جدید ${profile.artistName}`,
    `متن ترانه ${profile.artistName}`,
    'دانلود آهنگ فارسی',
    'پخش آنلاین موسیقی',
  ]);

  published.slice(0, 10).forEach((t) => {
    keywordsSet.add(`دانلود آهنگ ${t.title} ${profile.artistName}`);
    keywordsSet.add(t.title);
    if (t.titleEn) {
      keywordsSet.add(t.titleEn);
      keywordsSet.add(`Javad Abadian ${t.titleEn}`);
    }
    if (Array.isArray(t.tags)) {
      t.tags.forEach((tag) => keywordsSet.add(tag));
    }
  });

  document.title = title;
  upsertCanonical(baseUrl);
  upsertMeta('name', 'description', description.slice(0, 160));
  upsertMeta('name', 'keywords', Array.from(keywordsSet).slice(0, 25).join(', '));
  upsertMeta('property', 'og:type', 'website');
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description.slice(0, 160));
  upsertMeta('property', 'og:url', baseUrl);
  upsertMeta('property', 'og:image', toAbsoluteUrl(profile.portraitUrl));
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description.slice(0, 160));
  upsertMeta('name', 'twitter:image', toAbsoluteUrl(profile.portraitUrl));

  // Inject dynamic MusicGroup + WebSite + MusicRecording ItemList JSON-LD
  const sameAs = [profile.instagram, profile.telegram, profile.youtube]
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//.test(s));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'MusicGroup',
        name: profile.artistName,
        alternateName: 'Javad Abadian',
        url: baseUrl,
        image: toAbsoluteUrl(profile.portraitUrl),
        description: profile.bio || profile.tagline,
        inLanguage: 'fa',
        ...(sameAs.length > 0 ? { sameAs } : {}),
        track: published.slice(0, 20).map((t) => ({
          '@type': 'MusicRecording',
          name: t.title,
          ...(t.titleEn ? { alternateName: t.titleEn } : {}),
          url: `${baseUrl}#track-${t.id}`,
          genre: t.genre,
          image: toAbsoluteUrl(t.coverUrl),
          ...(parseIsoDuration(t.duration) ? { duration: parseIsoDuration(t.duration) } : {}),
          byArtist: {
            '@type': 'MusicGroup',
            name: t.artist || profile.artistName,
          },
          ...(t.audioUrl
            ? {
                audio: {
                  '@type': 'AudioObject',
                  contentUrl: t.audioUrl,
                  encodingFormat: 'audio/mpeg',
                },
              }
            : {}),
        })),
      },
      {
        '@type': 'WebSite',
        name: `وب‌سایت رسمی ${profile.artistName}`,
        url: baseUrl,
        inLanguage: 'fa-IR',
        description: description.slice(0, 160),
        potentialAction: {
          '@type': 'SearchAction',
          target: `${baseUrl}?q={search_term_string}#tracks`,
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };

  let scriptEl = document.head.querySelector('#dynamic-seo-jsonld') as HTMLScriptElement | null;
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = 'dynamic-seo-jsonld';
    scriptEl.type = 'application/ld+json';
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = JSON.stringify(jsonLd);
}

export function applyTrackSeo(track: Track, profile: ArtistProfile): void {
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const trackUrl = `${baseUrl}#track-${track.id}`;
  const enSuffix = track.titleEn?.trim() ? ` (${track.titleEn.trim()})` : '';
  const title =
    track.seoTitle?.trim() ||
    `دانلود آهنگ ${track.title}${enSuffix} از ${track.artist || profile.artistName} | پخش آنلاین`;
  const description =
    track.seoDescription?.trim() ||
    track.description?.trim() ||
    `شنیدن آنلاین و دانلود رایگان آهنگ «${track.title}»${enSuffix} با صدای ${track.artist || profile.artistName} در سبک ${track.genre} به همراه متن کامل ترانه.`;
  const keywords = [
    ...(track.tags ?? []),
    `دانلود آهنگ ${track.title}`,
    `دانلود آهنگ ${track.title} ${track.artist}`,
    track.titleEn ? `Javad Abadian ${track.titleEn}` : '',
    track.titleEn || '',
    `متن ترانه ${track.title}`,
    track.artist || profile.artistName,
    track.genre,
  ]
    .filter(Boolean)
    .slice(0, 22)
    .join(', ');

  document.title = title;
  upsertCanonical(trackUrl);
  upsertMeta('name', 'description', description.slice(0, 160));
  upsertMeta('name', 'keywords', keywords);
  upsertMeta('property', 'og:type', 'music.song');
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description.slice(0, 160));
  upsertMeta('property', 'og:url', trackUrl);
  upsertMeta('property', 'og:image', toAbsoluteUrl(track.coverUrl));
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description.slice(0, 160));
  upsertMeta('name', 'twitter:image', toAbsoluteUrl(track.coverUrl));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MusicRecording',
    name: track.title,
    ...(track.titleEn ? { alternateName: track.titleEn } : {}),
    url: trackUrl,
    image: toAbsoluteUrl(track.coverUrl),
    genre: track.genre,
    description: description.slice(0, 220),
    inLanguage: 'fa',
    ...(parseIsoDuration(track.duration) ? { duration: parseIsoDuration(track.duration) } : {}),
    byArtist: {
      '@type': 'MusicGroup',
      name: track.artist || profile.artistName,
    },
    ...(track.lyrics
      ? {
          recordingOf: {
            '@type': 'MusicComposition',
            name: track.title,
            lyrics: {
              '@type': 'CreativeWork',
              text: track.lyrics.slice(0, 2000),
            },
          },
        }
      : {}),
    ...(track.audioUrl
      ? {
          audio: {
            '@type': 'AudioObject',
            contentUrl: track.audioUrl,
            encodingFormat: 'audio/mpeg',
          },
        }
      : {}),
  };

  let scriptEl = document.head.querySelector('#dynamic-seo-jsonld') as HTMLScriptElement | null;
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = 'dynamic-seo-jsonld';
    scriptEl.type = 'application/ld+json';
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = JSON.stringify(jsonLd);
}
