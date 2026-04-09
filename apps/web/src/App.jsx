import React, { useState, useEffect } from "react";
import { login, signUp, createPost, getPosts } from "./lib/api";
import "./styles.css";

function App() {
  const [mode, setMode] = useState("login");
  const [authForm, setAuthForm] = useState({ email: "", name: "", password: "" });
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [currentUser, setCurrentUser] = useState(null);

  const [postContent, setPostContent] = useState("");
  const [postResult, setPostResult] = useState(null);
  const [postError, setPostError] = useState("");
  const [postLoading, setPostLoading] = useState(false);

  const [posts, setPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);

  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    if (currentUser) {
      loadPosts();
    }
  }, [currentUser]);

  async function loadPosts() {
    setPostsLoading(true);
    try {
      const data = await getPosts();
      setPosts(data);
    } catch (_err) {
      /* silently ignore */
    } finally {
      setPostsLoading(false);
    }
  }

  function updateAuthField(field, value) {
    setAuthForm((prev) => ({ ...prev, [field]: value }));
  }

  async function onAuthSubmit(event) {
    event.preventDefault();
    setAuthError("");
    setAuthMessage("");

    if (!authForm.email.trim() || !authForm.password.trim()) {
      setAuthError("Email and password are required.");
      return;
    }
    if (mode === "signup" && !authForm.name.trim()) {
      setAuthError("Name is required for sign up.");
      return;
    }

    try {
      setAuthLoading(true);
      const payload =
        mode === "signup"
          ? { email: authForm.email.trim(), name: authForm.name.trim(), password: authForm.password }
          : { email: authForm.email.trim(), password: authForm.password };

      const response = mode === "signup" ? await signUp(payload) : await login(payload);
      setCurrentUser(response.user || null);
      setAuthMessage(response.message || "Success");
    } catch (err) {
      setAuthError(err.message || "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function onPost(event) {
    event.preventDefault();
    setPostError("");
    setPostResult(null);

    if (!postContent.trim()) {
      setPostError("Please write something before posting.");
      return;
    }

    try {
      setPostLoading(true);
      const data = await createPost({
        userId: currentUser.id,
        content: postContent.trim(),
        sourceUrl: ""
      });
      setPostResult(data);
      setPostContent("");
      // Prepend new post to feed immediately without a round-trip
      setPosts((prev) => [
        {
          _id: data.post.id,
          content: data.post.content,
          status: data.post.status,
          createdAt: data.post.createdAt,
          factCheckResult: data.factCheck?.llmResponse || "",
          userId: { name: currentUser.name, email: currentUser.email }
        },
        ...prev
      ]);
    } catch (err) {
      setPostError(err.message || "Failed to create post.");
    } finally {
      setPostLoading(false);
    }
  }

  function onLogout() {
    setCurrentUser(null);
    setPosts([]);
    setPostContent("");
    setPostResult(null);
    setPostError("");
    setAuthMessage("");
    setAuthError("");
    setProfileOpen(false);
  }

  return (
    <>
      <header className="topbar">
        <span className="topbar-title">Truly</span>
        {currentUser && (
          <div className="topbar-actions">
            <div className="profile-wrap">
              <button
                className="avatar-btn"
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                aria-label="Profile"
              >
                {currentUser.name.charAt(0).toUpperCase()}
              </button>
              {profileOpen && (
                <div className="profile-dropdown">
                  <p className="profile-label">Signed in as</p>
                  <p className="profile-name">{currentUser.name}</p>
                  <p className="profile-email">{currentUser.email}</p>
                  {currentUser.createdAt && (
                    <p className="profile-since">
                      Member since{" "}
                      {new Date(currentUser.createdAt).toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "long",
                        day: "numeric"
                      })}
                    </p>
                  )}
                </div>
              )}
            </div>
            <button className="logout-btn" type="button" onClick={onLogout}>
              Logout
            </button>
          </div>
        )}
      </header>

      <main className="container">
        {!currentUser && (
          <>
            <h1>Truly — News Fact Checker</h1>
            <p className="subtitle">Login or sign up to continue.</p>
            <section className="card">
              <div className="switcher">
                <button
                  type="button"
                  className={mode === "login" ? "active" : ""}
                  onClick={() => setMode("login")}
                >
                  Login
                </button>
                <button
                  type="button"
                  className={mode === "signup" ? "active" : ""}
                  onClick={() => setMode("signup")}
                >
                  Sign Up
                </button>
              </div>

              <form onSubmit={onAuthSubmit} className="auth-form">
                <input
                  type="email"
                  value={authForm.email}
                  onChange={(e) => updateAuthField("email", e.target.value)}
                  placeholder="Email"
                />
                {mode === "signup" && (
                  <input
                    type="text"
                    value={authForm.name}
                    onChange={(e) => updateAuthField("name", e.target.value)}
                    placeholder="Name"
                  />
                )}
                <input
                  type="password"
                  value={authForm.password}
                  onChange={(e) => updateAuthField("password", e.target.value)}
                  placeholder="Password"
                />
                <button type="submit" disabled={authLoading}>
                  {authLoading ? "Sending..." : mode === "signup" ? "Create account" : "Login"}
                </button>
              </form>

              {authError && <p className="error">{authError}</p>}
              {authMessage && <p className="success">{authMessage}</p>}
            </section>
          </>
        )}

        {currentUser && (
          <>
            {/* Compose */}
            <section className="card post-card">
              <h2 className="section-title">Create new post</h2>
              <form onSubmit={onPost}>
                <textarea
                  value={postContent}
                  onChange={(e) => setPostContent(e.target.value)}
                  placeholder="Share with your electors"
                  rows={4}
                />
                <button type="submit" disabled={postLoading}>
                  {postLoading ? "Posting..." : "Post"}
                </button>
              </form>

              {postError && <p className="error">{postError}</p>}

              {postResult && (
                <div className="result">
                  <p className="success">Post published and fact-checked.</p>
                  <h3>Fact-check result</h3>
                  <pre className="llm-response">{postResult.factCheck?.llmResponse}</pre>
                </div>
              )}
            </section>

            {/* Feed */}
            <section className="feed">
              <h2 className="section-title">Latest posts</h2>
              {postsLoading && <p className="subtitle">Loading posts…</p>}
              {!postsLoading && posts.length === 0 && (
                <p className="subtitle">No posts yet. Be the first to share.</p>
              )}
              {posts.map((post) => (
                <article className="card post-item" key={post._id}>
                  <div className="post-meta">
                    <strong className="post-author">{post.userId?.name || "Unknown"}</strong>
                    <span className="post-date">
                      {new Date(post.createdAt).toLocaleString(undefined, {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit"
                      })}
                    </span>
                  </div>
                  <p className="post-content">{post.content}</p>
                  {post.factCheckResult && (
                    <details className="fact-check-details">
                      <summary>Fact-check result</summary>
                      <pre className="llm-response">{post.factCheckResult}</pre>
                    </details>
                  )}
                </article>
              ))}
            </section>
          </>
        )}
      </main>
    </>
  );
}

export default App;
