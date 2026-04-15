const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1";

async function request(path, payload) {
  return send(path, { method: "POST", payload });
}

async function send(path, { method = "GET", payload } = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

async function get(path) {
  return send(path);
}

export function signUp({ email, name, surname, birthDate, password }) {
  return request("/auth/signup", { email, name, surname, birthDate, password });
}

export function login({ email, password }) {
  return request("/auth/login", { email, password });
}

export function requestPasswordReset({ email }) {
  return request("/auth/forgot-password", { email });
}

export function resetPassword({ token, password }) {
  return request("/auth/reset-password", { token, password });
}

export function createPost({ userId, content, topic, sourceUrl, sources, attachment, poll }) {
  return request("/posts", { userId, content, topic, sourceUrl, sources, attachment, poll });
}

export function updatePost({ postId, userId, content, topic, sourceUrl, sources, attachment, poll }) {
  return send(`/posts/${encodeURIComponent(postId)}`, {
    method: "PUT",
    payload: { userId, content, topic, sourceUrl, sources, attachment, poll }
  });
}

export function deletePost({ postId, userId }) {
  return send(`/posts/${encodeURIComponent(postId)}`, {
    method: "DELETE",
    payload: { userId }
  });
}

export function voteOnPoll({ postId, userId, optionIndex }) {
  return request(`/posts/${encodeURIComponent(postId)}/poll-votes`, { userId, optionIndex });
}

export function getPosts() {
  return get("/posts");
}

export function getUserProfile(userId) {
  return get(`/users/${encodeURIComponent(userId)}`);
}

export function getUsers() {
  return get("/users");
}
