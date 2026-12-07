const rawBaseUrl = (import.meta.env.VITE_API_URL || "").trim().replace(/\/$/, "");

const isLocalDevDefault =
  rawBaseUrl === "http://localhost:5000" || rawBaseUrl === "http://127.0.0.1:5000";

const shouldUseSameOrigin =
  typeof window !== "undefined" &&
  (!rawBaseUrl ||
    window.location.port === "3000" ||
    window.location.port === "5173" ||
    isLocalDevDefault);

export const API_BASE_URL = shouldUseSameOrigin ? "" : rawBaseUrl;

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

export async function parseJsonResponse<T = any>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text || !text.trim()) {
    return {} as T;
  }

  const trimmed = text.trim();
  if (trimmed.startsWith("<")) {
    throw new Error(
      `API returned HTML instead of JSON (HTTP ${res.status}). The backend server may still be starting or the route was not found.`
    );
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`Invalid JSON response from server (HTTP ${res.status}).`);
  }
}
