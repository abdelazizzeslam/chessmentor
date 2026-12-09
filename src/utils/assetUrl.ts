/**
 * Resolves a public static asset path against Vite's configured `BASE_URL`
 * so the app works cleanly both at root (`/`) and subpath mounts (`/chessmentor/`).
 */
export function assetUrl(relativePath: string): string {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = envBase.endsWith('/') ? envBase : `${envBase}/`;
  const clean = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${clean}`;
}
