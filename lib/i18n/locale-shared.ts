// Constants safe to import from both client and server components.
// Keep this file dependency-free (no next/headers etc).

import { DEFAULT_LOCALE, LOCALES, type Locale } from "./dict";

export const LOCALE_COOKIE = "docgen_locale";

// Routes with an English page under app/en/. The five functional entry pages
// reuse the existing forms; contract body text remains Traditional Chinese.
const LOCALIZED_BASE_PATHS = ["/", "/check", "/disclaimer", "/templates"] as const;
const LOCALIZED_EXACT_PATHS = ["/contracts/new", "/contracts", "/cases", "/checkout", "/settings"] as const;

function basePath(path: string): string {
  return path.replace(/^\/(en|zh-Hant)(?=\/|$)/, "") || "/";
}

// True when `path` points at a route that actually has a page for `locale`.
// The default locale serves every route; non-default locales serve only pages
// that exist under app/en/.
export function hasLocalizedRoute(locale: Locale, path: string): boolean {
  if (locale === DEFAULT_LOCALE) return true;
  const clean = basePath(path);
  const pathname = clean.split(/[?#]/, 1)[0];
  return /^\/contracts\/(?!new(?:\/|$))[^/]+(?:\/(?:versions|sign))?$/.test(pathname) ||
    LOCALIZED_EXACT_PATHS.some((p) => p === pathname) ||
    LOCALIZED_BASE_PATHS.some((b) => b === "/" ? pathname === "/" : pathname === b || pathname.startsWith(b + "/"));
}

export function pathForLocale(locale: Locale, path: string): string {
  const stripped = path.replace(/^\/(en|zh-Hant)(?=\/|$)/, "");
  const clean = stripped.startsWith("/") ? stripped : "/" + stripped;
  // Fall back to the default-locale (unprefixed) path when the target locale
  // has no page for this route, so language switches never land on a 404.
  if (locale === DEFAULT_LOCALE || !hasLocalizedRoute(locale, clean)) {
    return clean === "" ? "/" : clean;
  }
  return `/${locale}${clean === "/" ? "" : clean}`;
}

export { LOCALES };
