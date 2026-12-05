const rawBaseUrl = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const isSinglePortPreview =
  typeof window !== "undefined" &&
  (window.location.port === "3000" ||
    (!["localhost", "127.0.0.1"].includes(window.location.hostname) &&
      rawBaseUrl.includes("localhost")));

export const API_BASE_URL = isSinglePortPreview ? "" : rawBaseUrl;

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export async function apiFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  return fetch(apiUrl(path), init);
}
