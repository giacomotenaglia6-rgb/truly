import React, { useState } from "react";
import { factCheck, login, signUp } from "./lib/api";
import "./styles.css";

function App() {
  const [mode, setMode] = useState("login");
  const [authForm, setAuthForm] = useState({ email: "", name: "", password: "" });
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [currentUser, setCurrentUser] = useState(null);

  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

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
          ? {
              email: authForm.email.trim(),
              name: authForm.name.trim(),
              password: authForm.password
            }
          : {
              email: authForm.email.trim(),
              password: authForm.password
            };

      const response = mode === "signup" ? await signUp(payload) : await login(payload);
      setCurrentUser(response.user || null);
      setAuthMessage(response.message || "Success");
    } catch (err) {
      setAuthError(err.message || "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setResult(null);

    if (!query.trim()) {
      setError("Please enter a claim or question.");
      return;
    }

    try {
      setLoading(true);
      const data = await factCheck(query.trim());
      setResult(data);
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function onLogout() {
    setCurrentUser(null);
    setAuthMessage("");
    setAuthError("");
    setError("");
    setResult(null);
    setQuery("");
  }

  return (
    <main className="container">
      <h1>Truly - News Fact Checker</h1>
      {!currentUser && <p className="subtitle">Login or sign up to enter the fact-checker.</p>}
      {currentUser && (
        <p className="subtitle">
          Welcome, <strong>{currentUser.name}</strong>. You are in the main fact-checker page.
        </p>
      )}

      {!currentUser && (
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
      )}

      {currentUser && (
        <section className="card">
          <div className="main-header">
            <h2>Fact-check test</h2>
            <button type="button" onClick={onLogout}>
              Logout
            </button>
          </div>

          <form onSubmit={onSubmit}>
            <textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Paste a claim or news statement to fact-check"
              rows={6}
            />
            <button type="submit" disabled={loading}>
              {loading ? "Checking..." : "Run Fact-Check"}
            </button>
          </form>

          {error && <p className="error">{error}</p>}

          {result && (
            <section className="result">
              <h2>Result</h2>
              <p>{result.answer}</p>

              <h3>LLM response</h3>
              <pre className="llm-response">{result.llmResponse || result.answer}</pre>

              <h3>Sources used</h3>
              <ul>
                {(result.sources || []).map((source) => (
                  <li key={source.id}>
                    <a href={source.sourceUrl} target="_blank" rel="noreferrer">
                      {source.title}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
      )}
    </main>
  );
}

export default App;
