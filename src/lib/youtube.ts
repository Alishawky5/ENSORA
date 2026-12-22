export interface ParsedYouTubeVideo {
  videoId: string;
  canonicalWatchUrl: string;
  embedUrl: string;
  thumbnailUrl: string;
}

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/**
 * Strictly parses a YouTube URL and extracts a validated 11-character video ID.
 * Rejects non-YouTube hosts, unsupported schemes, and malformed IDs so untrusted
 * URLs never reach an in-app <iframe>.
 */
export function parseYouTubeUrl(rawUrl?: string | null): ParsedYouTubeVideo | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let candidate = rawUrl.trim();
  if (!candidate) return null;

  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  let videoId = '';

  if (host === 'youtu.be') {
    videoId = segments[0] || '';
  } else if (segments[0] === 'watch' || parsed.pathname === '/watch') {
    videoId = parsed.searchParams.get('v') || '';
  } else if (
    segments[0] === 'shorts' ||
    segments[0] === 'embed' ||
    segments[0] === 'live' ||
    segments[0] === 'v'
  ) {
    videoId = segments[1] || '';
  } else if (parsed.searchParams.has('v')) {
    videoId = parsed.searchParams.get('v') || '';
  }

  videoId = videoId.trim();
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) {
    return null;
  }

  return {
    videoId,
    canonicalWatchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

export function isValidYouTubeUrl(rawUrl?: string | null): boolean {
  return parseYouTubeUrl(rawUrl) !== null;
}

export function getYouTubeEmbedUrl(
  rawUrl?: string | null,
  options?: { autoplay?: boolean; mute?: boolean }
): string {
  const parsed = parseYouTubeUrl(rawUrl);
  if (!parsed) return '';
  const url = new URL(`https://www.youtube-nocookie.com/embed/${parsed.videoId}`);
  url.searchParams.set('rel', '0');
  url.searchParams.set('modestbranding', '1');
  url.searchParams.set('playsinline', '1');
  if (options?.autoplay) {
    url.searchParams.set('autoplay', '1');
  }
  if (options?.mute) {
    url.searchParams.set('mute', '1');
  }
  return url.toString();
}
