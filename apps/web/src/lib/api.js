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

export function quickResetPasswordDev({ email, password }) {
  return request("/auth/dev/quick-reset-password", { email, password });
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

export function togglePostLike({ postId, userId }) {
  return request(`/posts/${encodeURIComponent(postId)}/likes`, { userId });
}

export function addPostComment({ postId, userId, content }) {
  return request(`/posts/${encodeURIComponent(postId)}/comments`, { userId, content });
}

export function sharePost({ postId, userId }) {
  return request(`/posts/${encodeURIComponent(postId)}/shares`, { userId });
}

export function updateUserProfile({ userId, requesterUserId, email, name, surname, jobTitle, birthDate, password, profilePhoto, removeProfilePhoto }) {
  return send(`/users/${encodeURIComponent(userId)}`, {
    method: "PUT",
    payload: { requesterUserId, email, name, surname, jobTitle, birthDate, password, profilePhoto, removeProfilePhoto }
  });
}

export function requestAccountVerification({ userId, requesterUserId }) {
  return request(`/users/${encodeURIComponent(userId)}/verify-request`, { requesterUserId });
}

export function getPosts(topic) {
  if (topic) {
    return get(`/posts?topic=${encodeURIComponent(topic)}`);
  }

  return get("/posts");
}

export function getSearchResults(query) {
  return get(`/search?q=${encodeURIComponent(query)}`);
}

export function getPost(postId) {
  return get(`/posts/${encodeURIComponent(postId)}`);
}

export function getPostAttachment(postId) {
  return get(`/posts/${encodeURIComponent(postId)}/attachment`);
}

export function getUserProfile(userId) {
  return get(`/users/${encodeURIComponent(userId)}`);
}

export function getUserProfileForViewer(userId, viewerUserId) {
  if (!viewerUserId) {
    return getUserProfile(userId);
  }

  return get(`/users/${encodeURIComponent(userId)}?viewerUserId=${encodeURIComponent(viewerUserId)}`);
}

export function toggleProfileFollow({ userId, followerUserId }) {
  return request(`/users/${encodeURIComponent(userId)}/followers`, { followerUserId });
}

export function getUsers() {
  return get("/users");
}
