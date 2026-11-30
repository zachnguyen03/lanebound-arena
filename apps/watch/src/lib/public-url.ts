/** Prefix a root-absolute public path with Vite `base` (e.g. `/watch/`). */
export function publicUrl(path: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const cleaned = path.startsWith("/") ? path.slice(1) : path;
  return `${base.endsWith("/") ? base : `${base}/`}${cleaned}`;
}
