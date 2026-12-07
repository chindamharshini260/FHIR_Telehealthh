const rawBaseUrl = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const isSinglePortPreview =
  typeof window !== "undefined" &&
  (window.location.port === "3000" ||
    (!["localhost", "127.0.0.1"].includes(window.location.hostname) &&
      rawBaseUrl.includes("localhost")));

export const API_BASE_URL = isSinglePortPreview ? "" : rawBaseUrl;

let tokenGetter: () => string | null = () => null;

export function registerTokenGetter(getter: () => string | null) {
  tokenGetter = getter;
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export async function apiFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  const headers = new Headers(init?.headers || {});
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }
  const token = tokenGetter();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return fetch(apiUrl(path), {
    ...init,
    headers,
    credentials: "include",
  });
}
