const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1";

async function request(path, payload) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

async function get(path) {
  const response = await fetch(`${API_BASE_URL}${path}`);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

export function signUp({ email, name, password }) {
  return request("/auth/signup", { email, name, password });
}

export function login({ email, password }) {
  return request("/auth/login", { email, password });
}

export function createPost({ userId, content, sourceUrl }) {
  return request("/posts", { userId, content, sourceUrl });
}

export function getPosts() {
  return get("/posts");
}
