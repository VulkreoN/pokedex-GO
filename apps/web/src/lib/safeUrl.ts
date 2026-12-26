/** Validates external URLs before placing them in `<a href>` or exports (blocks javascript:, data:, control chars). */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw || /[\r\n\x00-\x1f\x7f]/.test(raw)) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.href;
  } catch {
    return null;
  }
}

/** Validates in-app relative paths (rejects protocol-relative `//evil.com` and control chars). */
export function safeAppPath(raw: string | null | undefined): string | null {
  if (!raw || /[\r\n\x00-\x1f\x7f]/.test(raw)) return null;
  const s = raw.trim();
  return s.startsWith('/') && !s.startsWith('//') ? s : null;
}
