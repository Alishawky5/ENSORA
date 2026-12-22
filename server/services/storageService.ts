export type MediaVisibility = 'PUBLIC' | 'UNLISTED' | 'PRIVATE';

export const ALLOWED_MEDIA_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/tiff': '.tiff',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
};

const ISO_BMFF_IMAGE_MIMES = new Set(['image/avif', 'image/heic', 'image/heif']);

export function detectMagicMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  const head4 = buffer.subarray(0, 4).toString('ascii');
  if (head4 === 'GIF8') {
    return 'image/gif';
  }
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'image/bmp';
  }
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    return 'image/tiff';
  }
  if (buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00) {
    return 'image/x-icon';
  }
  if (head4 === 'RIFF') {
    const subType = buffer.subarray(8, 12).toString('ascii');
    if (subType === 'WEBP') return 'image/webp';
  }
  const boxType = buffer.subarray(4, 8).toString('ascii');
  if (boxType === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1') return 'image/heic';
    if (brand === 'heif' || brand === 'msf1' || brand === 'hevc') return 'image/heif';
  }
  return null;
}

export function isDetectedMimeCompatible(declaredRaw: string, detected: string | null): boolean {
  if (!detected) return false;
  const declared = declaredRaw.trim().toLowerCase();
  if (declared === detected) return true;
  if (declared === 'image/jpg' && detected === 'image/jpeg') return true;
  if (declared === 'image/vnd.microsoft.icon' && detected === 'image/x-icon') return true;
  if (ISO_BMFF_IMAGE_MIMES.has(declared) && ISO_BMFF_IMAGE_MIMES.has(detected)) return true;
  return false;
}
