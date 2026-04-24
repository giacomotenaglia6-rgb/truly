import React, { useEffect, useState } from "react";
import { adminLogin, adminLogout, getAdminSession, getAdminUsers, verifyAdminUser } from "./lib/api";

function formatDate(value) {
  return new Date(value).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function SummaryCard({ label, value }) {
  return (
    <section className="summary-card">
      <span className="summary-label">{label}</span>
      <strong className="summary-value">{value}</strong>
    </section>
  );
}

function App() {
  const [authStatus, setAuthStatus] = useState("checking");
  const [adminUser, setAdminUser] = useState(null);
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState({ totalUsers: 0, pendingUsers: 0, verifiedUsers: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [verifyingUserId, setVerifyingUserId] = useState("");

  useEffect(() => {
    loadAdminSession();
  }, []);

  useEffect(() => {
    if (authStatus === "authenticated") {
      loadUsers();
    }
  }, [authStatus]);

  async function loadAdminSession() {
    setAuthStatus("checking");
    setLoginError("");

    try {
      const data = await getAdminSession();
      setAdminUser(data.user || null);
      setAuthStatus("authenticated");
    } catch (_error) {
      setAdminUser(null);
      setAuthStatus("unauthenticated");
      setLoading(false);
    }
  }

  async function loadUsers() {
    setLoading(true);
    setError("");

    try {
      const data = await getAdminUsers();
      setUsers(data.users || []);
      setSummary(data.summary || { totalUsers: 0, pendingUsers: 0, verifiedUsers: 0 });
    } catch (requestError) {
      setError(requestError.message || "Failed to load admin users.");
    } finally {
      setLoading(false);
    }
  }

  async function onLoginSubmit(event) {
    event.preventDefault();
    setLoginError("");

    if (!loginForm.email.trim() || !loginForm.password.trim()) {
      setLoginError("Email and password are required.");
      return;
    }

    try {
      setLoginLoading(true);
      const response = await adminLogin({
        email: loginForm.email.trim(),
        password: loginForm.password
      });

      setAdminUser(response.user || null);
      setAuthStatus("authenticated");
      setLoginForm({ email: loginForm.email.trim(), password: "" });
    } catch (requestError) {
      setLoginError(requestError.message || "Failed to log in as admin.");
    } finally {
      setLoginLoading(false);
    }
  }

  async function onLogout() {
    setError("");
    setMessage("");

    try {
      await adminLogout();
    } catch (_error) {
      /* ignore logout transport failures */
    } finally {
      setAdminUser(null);
      setUsers([]);
      setSummary({ totalUsers: 0, pendingUsers: 0, verifiedUsers: 0 });
      setAuthStatus("unauthenticated");
    }
  }

  async function onVerifyUser(userId) {
    setError("");
    setMessage("");

    try {
      setVerifyingUserId(userId);
      const response = await verifyAdminUser(userId);
      setUsers((prev) =>
        prev.map((user) => (user.id === userId ? { ...user, status: response.user.status } : user))
      );
      setSummary((prev) => ({
        ...prev,
        pendingUsers: Math.max(0, prev.pendingUsers - 1),
        verifiedUsers: prev.verifiedUsers + 1
      }));
      setMessage(response.message || "User verified.");
    } catch (requestError) {
      setError(requestError.message || "Failed to verify user.");
    } finally {
      setVerifyingUserId("");
    }
  }

  if (authStatus === "checking") {
    return (
      <main className="admin-auth-shell">
        <section className="admin-auth-card">
          <p className="admin-kicker">Admin Dashboard</p>
          <h1 className="admin-auth-title">Checking session</h1>
          <p className="admin-copy">Validating your admin access before loading the dashboard.</p>
        </section>
      </main>
    );
  }

  if (authStatus !== "authenticated") {
    return (
      <main className="admin-auth-shell">
        <section className="admin-auth-card">
          <p className="admin-kicker">Admin Dashboard</p>
          <h1 className="admin-auth-title">Sign in</h1>
          <p className="admin-copy">Only approved administrators can access account review.</p>
          <form className="admin-auth-form" onSubmit={onLoginSubmit}>
            <label className="admin-auth-field">
              <span>Email</span>
              <input
                type="email"
                value={loginForm.email}
                onChange={(event) => setLoginForm((prev) => ({ ...prev, email: event.target.value }))}
                placeholder="Admin email"
                autoComplete="username"
              />
            </label>
            <label className="admin-auth-field">
              <span>Password</span>
              <input
                type="password"
                value={loginForm.password}
                onChange={(event) => setLoginForm((prev) => ({ ...prev, password: event.target.value }))}
                placeholder="Password"
                autoComplete="current-password"
              />
            </label>
            <button className="refresh-button admin-auth-submit" type="submit" disabled={loginLoading}>
              {loginLoading ? "Signing in..." : "Enter admin panel"}
            </button>
          </form>
          {loginError && <p className="admin-error">{loginError}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="admin-shell">
      <section className="admin-hero">
        <div>
          <p className="admin-kicker">Admin Dashboard</p>
          <h1 className="admin-title">Account Review</h1>
          <p className="admin-copy">
            Review newly registered users, inspect verification status, and approve pending accounts.
          </p>
          <p className="admin-session-copy">
            Signed in as <strong>{adminUser?.email}</strong>
          </p>
        </div>
        <div className="admin-hero-actions">
          <button className="refresh-button" type="button" onClick={loadUsers} disabled={loading}>
            {loading ? "Refreshing..." : "Refresh data"}
          </button>
          <button className="admin-logout-button" type="button" onClick={onLogout}>
            Logout
          </button>
        </div>
      </section>

      <section className="summary-grid">
        <SummaryCard label="Registered users" value={summary.totalUsers} />
        <SummaryCard label="Pending review" value={summary.pendingUsers} />
        <SummaryCard label="Verified accounts" value={summary.verifiedUsers} />
      </section>

      {error && <p className="admin-error">{error}</p>}
      {message && <p className="admin-success">{message}</p>}

      <section className="admin-table-card">
        <div className="admin-table-head">
          <div>
            <h2 className="admin-section-title">Users</h2>
            <p className="admin-section-copy">Separate administration surface for reviewing account verification.</p>
          </div>
        </div>

        {loading ? (
          <p className="admin-muted">Loading users...</p>
        ) : users.length === 0 ? (
          <p className="admin-muted">No users registered yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="users-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Registered</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.name}</td>
                    <td>@{user.username}</td>
                    <td>{user.email}</td>
                    <td>
                      <span className={`status-pill status-${String(user.status).replace(/\s+/g, "-")}`}>
                        {user.status}
                      </span>
                    </td>
                    <td>{formatDate(user.createdAt)}</td>
                    <td>
                      {user.status === "pending" ? (
                        <button
                          className="verify-button"
                          type="button"
                          onClick={() => onVerifyUser(user.id)}
                          disabled={verifyingUserId === user.id}
                        >
                          {verifyingUserId === user.id ? "Verifying..." : "Verify"}
                        </button>
                      ) : (
                        <span className="admin-muted">No action</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

export default App;
