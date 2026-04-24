const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1";

async function send(path, { method = "GET", payload } = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

export function getAdminUsers() {
  return send("/admin/users");
}

export function verifyAdminUser(userId) {
  return send(`/admin/users/${encodeURIComponent(userId)}/verify`, { method: "PUT" });
}

export function getAdminSession() {
  return send("/admin/auth/me");
}

export function adminLogin(payload) {
  return send("/admin/auth/login", { method: "POST", payload });
}

export function adminLogout() {
  return send("/admin/auth/logout", { method: "POST" });
}
