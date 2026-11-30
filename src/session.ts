const fragment = new URLSearchParams(location.hash.slice(1));
if (fragment.has("token")) {
  sessionStorage.setItem("pi-token", fragment.get("token")!);
  history.replaceState(null, "", location.pathname + location.search);
}
export const sessionToken = sessionStorage.getItem("pi-token") || "";
export function apiFetch(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + sessionToken);
  return fetch(path, { ...options, headers, redirect: "error" });
}
