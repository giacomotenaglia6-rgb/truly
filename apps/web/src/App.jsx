import React, { useEffect, useRef, useState } from "react";
import {
  createPost,
  deletePost,
  getPosts,
  getUserProfile,
  getUsers,
  login,
  requestPasswordReset,
  resetPassword,
  signUp,
  updatePost,
  voteOnPoll
} from "./lib/api";
import "./styles.css";

const FEED_HASH = "#/feed";
const NEW_POST_HASH = "#/posts/new";
const MAX_ATTACHMENT_SIZE_BYTES = 8 * 1024 * 1024;
const ATTACHMENT_INPUT_ID = "post-attachment-input";
const DEFAULT_POLL_OPTIONS = ["", ""];
const TOPIC_OPTIONS = [
  "National affair",
  "Foreign affairs",
  "Economic",
  "Society",
  "Personal opinion",
  "Health",
  "Other"
];

function parseRoute(hash) {
  const resetPasswordMatch = hash.match(/^#\/reset-password\/([^/]+)$/);
  if (resetPasswordMatch) {
    return { name: "reset-password", token: resetPasswordMatch[1], userId: null };
  }

  if (hash === NEW_POST_HASH) {
    return { name: "new-post", token: null, userId: null };
  }

  const profileMatch = hash.match(/^#\/users\/([^/]+)$/);

  if (profileMatch) {
    return { name: "profile", token: null, userId: profileMatch[1] };
  }

  return { name: "feed", token: null, userId: null };
}

function formatDate(value, options) {
  return new Date(value).toLocaleString(undefined, options);
}

function formatRelativeTime(value) {
  const timestamp = new Date(value).getTime();

  if (Number.isNaN(timestamp)) {
    return "now";
  }

  const diffMs = Math.max(0, Date.now() - timestamp);
  const diffMinutes = Math.floor(diffMs / (1000 * 60));

  if (diffMinutes < 1) {
    return "now";
  }

  if (diffMinutes < 60) {
    return `${diffMinutes}m`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays}d`;
  }

  const diffWeeks = Math.floor(diffDays / 7);
  return `${diffWeeks}w`;
}

function skipsFactCheck(topic) {
  return String(topic || "").trim().toLowerCase() === "personal opinion";
}

function isValidBirthDate(day, month, year) {
  const normalizedDay = Number(day);
  const normalizedMonth = Number(month);
  const normalizedYear = Number(year);

  if (
    !Number.isInteger(normalizedDay) ||
    !Number.isInteger(normalizedMonth) ||
    !Number.isInteger(normalizedYear) ||
    normalizedDay < 1 ||
    normalizedMonth < 1 ||
    normalizedMonth > 12 ||
    normalizedYear < 1900
  ) {
    return false;
  }

  const birthDate = new Date(Date.UTC(normalizedYear, normalizedMonth - 1, normalizedDay));

  return (
    birthDate.getUTCFullYear() === normalizedYear &&
    birthDate.getUTCMonth() === normalizedMonth - 1 &&
    birthDate.getUTCDate() === normalizedDay
  );
}

function getTopicSuggestion(value) {
  const normalizedValue = value.trim().toLowerCase();

  if (!normalizedValue) {
    return null;
  }

  const match = TOPIC_OPTIONS.find((topic) => topic.toLowerCase().startsWith(normalizedValue));
  if (!match || match.toLowerCase() === normalizedValue) {
    return null;
  }

  return match;
}

function renderComposerContent(content) {
  const segments = content.split(/(@[a-zA-Z0-9._-]+)/g);

  return segments.map((segment, index) => {
    if (!segment.startsWith("@")) {
      return <React.Fragment key={`${segment}-${index}`}>{segment}</React.Fragment>;
    }

    return (
      <span key={`${segment}-${index}`} className="composer-mention-highlight">
        {segment}
      </span>
    );
  });
}

function renderTaggedContent(content, usersByUsername, onMentionClick) {
  const segments = content.split(/(@[a-zA-Z0-9._-]+)/g);

  return segments.map((segment, index) => {
    if (!segment.startsWith("@")) {
      return <React.Fragment key={`${segment}-${index}`}>{segment}</React.Fragment>;
    }

    const username = segment.slice(1).toLowerCase();
    const taggedUser = usersByUsername.get(username);

    if (!taggedUser) {
      return <React.Fragment key={`${segment}-${index}`}>{segment}</React.Fragment>;
    }

    return (
      <button
        key={`${segment}-${index}`}
        className="mention-link"
        type="button"
        onClick={() => onMentionClick(taggedUser.id)}
      >
        {segment}
      </button>
    );
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function normalizeUrl(source) {
  if (/^https?:\/\//i.test(source)) {
    return source;
  }

  return `https://${source}`;
}

function AttachmentPreview({ attachment }) {
  if (!attachment?.dataUrl) {
    return null;
  }

  if (attachment.kind === "video") {
    return <video className="post-attachment" src={attachment.dataUrl} controls preload="metadata" />;
  }

  return <img className="post-attachment" src={attachment.dataUrl} alt={attachment.name || "Post attachment"} />;
}

function ImageIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg">
      <path
        d="M5 6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 17.5v-11Zm1.5-.5a.5.5 0 0 0-.5.5v11a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5v-11a.5.5 0 0 0-.5-.5h-11ZM8.75 10.25a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Zm8.25 6.25H7l2.75-3 1.75 2 3.25-4L17 16.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

function PollIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg">
      <path
        d="M6 6h12v2H6V6Zm0 5h8v2H6v-2Zm0 5h5v2H6v-2Zm10-5h2v7h-2v-7Zm-4 2h2v5h-2v-5Z"
        fill="currentColor"
      />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      <path
        d="M7.05 7.05a.75.75 0 0 1 1.06 0L12 10.94l3.89-3.89a.75.75 0 1 1 1.06 1.06L13.06 12l3.89 3.89a.75.75 0 1 1-1.06 1.06L12 13.06l-3.89 3.89a.75.75 0 0 1-1.06-1.06L10.94 12 7.05 8.11a.75.75 0 0 1 0-1.06Z"
        fill="currentColor"
      />
    </svg>
  );
}

function getPollResults(poll, currentUserId) {
  const votes = Array.isArray(poll?.votes) ? poll.votes : [];
  const options = Array.isArray(poll?.options) ? poll.options : [];
  const counts = options.map((_, index) => votes.filter((vote) => vote.optionIndex === index).length);
  const totalVotes = counts.reduce((sum, count) => sum + count, 0);
  const userVote = votes.find((vote) => String(vote.userId) === String(currentUserId || ""));

  return {
    totalVotes,
    userVoteIndex: typeof userVote?.optionIndex === "number" ? userVote.optionIndex : -1,
    options: options.map((label, index) => ({
      index,
      label,
      votes: counts[index],
      percentage: totalVotes > 0 ? Math.round((counts[index] / totalVotes) * 100) : 0
    }))
  };
}

function PollPreview({ poll, canVote, currentUserId, onVote }) {
  if (!poll?.options?.length) {
    return null;
  }

  const results = getPollResults(poll, currentUserId);

  return (
    <div className="post-poll">
      {poll.question && <p className="post-poll-question">{poll.question}</p>}
      <div className="post-poll-options">
        {results.options.map((option) => (
          <button
            key={`${option.label}-${option.index}`}
            type="button"
            className={`post-poll-option${results.userVoteIndex === option.index ? " is-selected" : ""}`}
            onClick={() => onVote(option.index)}
            disabled={!canVote}
          >
            <span className="post-poll-option-main">
              <span>{option.label}</span>
              <span className="post-poll-option-stats">
                {option.votes} vote{option.votes === 1 ? "" : "s"} · {option.percentage}%
              </span>
            </span>
            <span className="post-poll-bar" aria-hidden="true">
              <span className="post-poll-bar-fill" style={{ width: `${option.percentage}%` }} />
            </span>
          </button>
        ))}
      </div>
      <p className="post-poll-summary">
        {results.totalVotes} total vote{results.totalVotes === 1 ? "" : "s"}
        {results.userVoteIndex >= 0
          ? " · click your highlighted choice again to remove your vote"
          : canVote
            ? " · tap an option to vote"
            : ""}
      </p>
    </div>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      <path
        d="M5.5 12a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Zm5 0a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Zm5 0a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Z"
        fill="currentColor"
      />
    </svg>
  );
}

function PostCard({
  post,
  currentUserId,
  onAuthorClick,
  onDelete,
  onEdit,
  onVote,
  pollVoteLoadingId,
  fallbackAuthorName,
  usersByUsername
}) {
  const authorName = post.userId?.name || fallbackAuthorName || "Unknown";
  const selectedTopic = post.topic?.trim();
  const topicLabel = selectedTopic || "add a topic";
  const canManagePost = post.userId?._id === currentUserId;
  const canVoteOnPoll = Boolean(post.poll?.options?.length) && !canManagePost;
  const postTimestamp = formatDate(post.createdAt, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  const postRelativeTime = formatRelativeTime(post.createdAt);

  return (
    <article className="card post-item">
      <div className="post-meta">
        <div className="post-meta-main">
          <div className="post-meta-primary">
            <button
              className="post-author"
              type="button"
              onClick={() => onAuthorClick(post.userId?._id)}
              disabled={!post.userId?._id}
            >
              {authorName}
            </button>
            <span className="post-topic-separator">&gt;</span>
            <span className={`post-topic-label${selectedTopic ? " is-selected" : ""}`}>{topicLabel}</span>
            <span className="post-date" title={postTimestamp}>
              {postRelativeTime}
            </span>
          </div>
        </div>
        {canManagePost && (
          <details className="post-actions-menu">
            <summary className="post-actions-trigger" aria-label="Post options">
              <MenuIcon />
            </summary>
            <div className="post-actions-dropdown">
              <button className="post-action-button" type="button" onClick={() => onEdit(post)}>
                Edit
              </button>
              <button className="post-action-button is-danger" type="button" onClick={() => onDelete(post)}>
                Delete
              </button>
            </div>
          </details>
        )}
      </div>
      <p className="post-content">{renderTaggedContent(post.content, usersByUsername, onAuthorClick)}</p>
      {Array.isArray(post.sources) && post.sources.length > 0 && (
        <div className="post-sources">
          <span className="post-sources-label">Sources</span>
          <div className="post-sources-list">
            {post.sources.map((source) => (
              <a
                key={source}
                className="post-source-link"
                href={normalizeUrl(source)}
                target="_blank"
                rel="noreferrer"
              >
                {source}
              </a>
            ))}
          </div>
        </div>
      )}
      <AttachmentPreview attachment={post.attachment} />
      <PollPreview
        poll={post.poll}
        canVote={canVoteOnPoll && pollVoteLoadingId !== post._id}
        currentUserId={currentUserId}
        onVote={(optionIndex) => onVote(post, optionIndex)}
      />
      {post.factCheckResult && (
        <details className="fact-check-details">
          <summary>Fact-check result</summary>
          <pre className="llm-response">{post.factCheckResult}</pre>
        </details>
      )}
    </article>
  );
}

function App() {
  const attachmentInputRef = useRef(null);
  const composerTextareaRef = useRef(null);
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const [mode, setMode] = useState("login");
  const [authForm, setAuthForm] = useState({
    email: "",
    name: "",
    surname: "",
    birthDay: "",
    birthMonth: "",
    birthYear: "",
    password: ""
  });
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMessage, setForgotMessage] = useState("");
  const [forgotError, setForgotError] = useState("");
  const [forgotDevResetUrl, setForgotDevResetUrl] = useState("");
  const [resetForm, setResetForm] = useState({ password: "", confirmPassword: "" });
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const [resetError, setResetError] = useState("");
  const [currentUser, setCurrentUser] = useState(null);

  const [postContent, setPostContent] = useState("");
  const [postTopic, setPostTopic] = useState("");
  const [postTopicSelected, setPostTopicSelected] = useState(false);
  const [sourceInput, setSourceInput] = useState("");
  const [postSources, setPostSources] = useState([]);
  const [postAttachment, setPostAttachment] = useState(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(DEFAULT_POLL_OPTIONS);
  const [editingPostId, setEditingPostId] = useState(null);
  const [postSuccessMessage, setPostSuccessMessage] = useState("");
  const [postError, setPostError] = useState("");
  const [postLoading, setPostLoading] = useState(false);
  const [pollVoteLoadingId, setPollVoteLoadingId] = useState("");

  const [posts, setPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [profileData, setProfileData] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [mentionableUsers, setMentionableUsers] = useState([]);
  const [activeMention, setActiveMention] = useState(null);
  const [mentionSuggestions, setMentionSuggestions] = useState([]);

  useEffect(() => {
    const syncRoute = () => {
      setRoute(parseRoute(window.location.hash));
    };

    if (!window.location.hash) {
      window.location.hash = FEED_HASH;
    }

    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);

  useEffect(() => {
    if (currentUser) {
      loadPosts();
      loadUsers();
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setProfileData(null);
      setProfileError("");
      return;
    }

    if (route.name !== "profile" || !route.userId) {
      setProfileData(null);
      setProfileError("");
      return;
    }

    loadProfile(route.userId);
  }, [currentUser, route]);

  useEffect(() => {
    if (!composerTextareaRef.current) {
      return;
    }

    composerTextareaRef.current.style.height = "0px";
    composerTextareaRef.current.style.height = `${composerTextareaRef.current.scrollHeight}px`;
  }, [postContent, route.name]);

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

  async function loadProfile(userId) {
    setProfileLoading(true);
    setProfileError("");

    try {
      const data = await getUserProfile(userId);
      setProfileData(data);
    } catch (err) {
      setProfileData(null);
      setProfileError(err.message || "Failed to load user profile.");
    } finally {
      setProfileLoading(false);
    }
  }

  async function loadUsers() {
    try {
      const data = await getUsers();
      setMentionableUsers(data);
    } catch (_err) {
      setMentionableUsers([]);
    }
  }

  function openProfile(userId) {
    if (!userId) {
      return;
    }

    window.location.hash = `#/users/${userId}`;
  }

  function openFeed() {
    window.location.hash = FEED_HASH;
  }

  function openNewPost() {
    window.location.hash = NEW_POST_HASH;
  }

  function confirmTopicSelection() {
    if (!postTopic.trim()) {
      return;
    }

    setPostTopicSelected(true);
  }

  function applyTopicSuggestion(topic) {
    setPostTopic(topic);
    setPostTopicSelected(true);
  }

  function updateMentionSuggestions(content, caretPosition) {
    const beforeCaret = content.slice(0, caretPosition);
    const match = beforeCaret.match(/(^|\s)@([a-zA-Z0-9._-]*)$/);

    if (!match) {
      setActiveMention(null);
      setMentionSuggestions([]);
      return;
    }

    const query = match[2].toLowerCase();
    const start = caretPosition - query.length - 1;
    const sortedUsers = [...mentionableUsers].sort((left, right) =>
      String(left.name || left.username || "").localeCompare(String(right.name || right.username || ""))
    );
    const suggestions = sortedUsers
      .filter((user) => {
        const username = String(user.username || "").toLowerCase();
        const name = String(user.name || "").toLowerCase();

        return !query || username.startsWith(query) || name.startsWith(query);
      })
      .slice(0, 3);

    setActiveMention({ start, end: caretPosition, query });
    setMentionSuggestions(suggestions);
  }

  function applyMentionSuggestion(user) {
    if (!activeMention) {
      return;
    }

    const username = String(user.username || user.email?.split("@")[0] || "").trim();
    if (!username) {
      return;
    }

    const before = postContent.slice(0, activeMention.start);
    const after = postContent.slice(activeMention.end);
    const nextContent = `${before}@${username} ${after}`;
    const nextCaretPosition = before.length + username.length + 2;

    setPostContent(nextContent);
    setActiveMention(null);
    setMentionSuggestions([]);

    requestAnimationFrame(() => {
      if (!composerTextareaRef.current) {
        return;
      }

      composerTextareaRef.current.focus();
      composerTextareaRef.current.setSelectionRange(nextCaretPosition, nextCaretPosition);
    });
  }

  function handleComposerChange(event) {
    const nextValue = event.target.value;
    setPostContent(nextValue);
    updateMentionSuggestions(nextValue, event.target.selectionStart ?? nextValue.length);
  }

  function handleComposerCursorChange(event) {
    updateMentionSuggestions(event.target.value, event.target.selectionStart ?? event.target.value.length);
  }

  function handleComposerKeyDown(event) {
    if (event.key === "Enter" && mentionSuggestions.length > 0 && !event.shiftKey) {
      event.preventDefault();
      applyMentionSuggestion(mentionSuggestions[0]);
    }
  }

  function addSource() {
    const nextSource = sourceInput.trim();
    if (!nextSource) {
      return;
    }

    setPostSources((prev) => (prev.includes(nextSource) ? prev : [...prev, nextSource]));
    setSourceInput("");
  }

  function removeSource(sourceToRemove) {
    setPostSources((prev) => prev.filter((source) => source !== sourceToRemove));
  }

  function onSourceKeyDown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      addSource();
    }
  }

  function togglePollEditor() {
    setPollOpen((current) => !current);
  }

  function updatePollOption(index, value) {
    setPollOptions((prev) => prev.map((option, currentIndex) => (currentIndex === index ? value : option)));
  }

  function addPollOption() {
    setPollOptions((prev) => [...prev, ""]);
  }

  function removePollOption(index) {
    setPollOptions((prev) => {
      if (prev.length <= 2) {
        return prev;
      }

      return prev.filter((_, currentIndex) => currentIndex !== index);
    });
  }

  async function onAttachmentChange(event) {
    const file = event.target.files?.[0];
    setPostError("");

    if (!file) {
      setPostAttachment(null);
      return;
    }

    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      setPostAttachment(null);
      setPostError("Attachment must be an image or a video file.");
      event.target.value = "";
      return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setPostAttachment(null);
      setPostError("Attachment must be smaller than 8 MB.");
      event.target.value = "";
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPostAttachment({
        kind: file.type.startsWith("video/") ? "video" : "image",
        mimeType: file.type,
        name: file.name,
        dataUrl
      });
    } catch (_err) {
      setPostAttachment(null);
      setPostError("Failed to read the selected attachment.");
      event.target.value = "";
    }
  }

  function updateAuthField(field, value) {
    setAuthForm((prev) => ({ ...prev, [field]: value }));
  }

  function resetPostComposer() {
    setPostContent("");
    setPostTopic("");
    setPostTopicSelected(false);
    setSourceInput("");
    setActiveMention(null);
    setMentionSuggestions([]);
    setPostSources([]);
    setPostAttachment(null);
    setPollOpen(false);
    setPollQuestion("");
    setPollOptions(DEFAULT_POLL_OPTIONS);
    setEditingPostId(null);
    if (attachmentInputRef.current) {
      attachmentInputRef.current.value = "";
    }
  }

  function resetAuthFeedback() {
    setAuthError("");
    setAuthMessage("");
    setForgotError("");
    setForgotMessage("");
    setForgotDevResetUrl("");
    setResetError("");
    setResetMessage("");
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

    if (mode === "signup" && !authForm.surname.trim()) {
      setAuthError("Surname is required for sign up.");
      return;
    }

    if (
      mode === "signup" &&
      (!authForm.birthDay.trim() || !authForm.birthMonth.trim() || !authForm.birthYear.trim())
    ) {
      setAuthError("Birth date is required for sign up.");
      return;
    }

    if (
      mode === "signup" &&
      !isValidBirthDate(authForm.birthDay, authForm.birthMonth, authForm.birthYear)
    ) {
      setAuthError("Please enter a valid birth date.");
      return;
    }

    try {
      setAuthLoading(true);
      const payload =
        mode === "signup"
          ? {
              email: authForm.email.trim(),
              name: authForm.name.trim(),
              surname: authForm.surname.trim(),
              birthDate: `${authForm.birthYear.trim()}-${authForm.birthMonth
                .trim()
                .padStart(2, "0")}-${authForm.birthDay.trim().padStart(2, "0")}`,
              password: authForm.password
            }
          : { email: authForm.email.trim(), password: authForm.password };

      const response = mode === "signup" ? await signUp(payload) : await login(payload);
      setCurrentUser(response.user || null);
      setAuthMessage(response.message || "Success");
      openFeed();
    } catch (err) {
      setAuthError(err.message || "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function onForgotPasswordSubmit(event) {
    event.preventDefault();
    resetAuthFeedback();

    if (!forgotEmail.trim()) {
      setForgotError("Email is required.");
      return;
    }

    try {
      setForgotLoading(true);
      const response = await requestPasswordReset({ email: forgotEmail.trim() });
      setForgotMessage(response.message || "Recovery email sent.");
      setForgotDevResetUrl(response.devResetUrl || "");
    } catch (error) {
      setForgotError(error.message || "Failed to start password recovery.");
    } finally {
      setForgotLoading(false);
    }
  }

  async function onResetPasswordSubmit(event) {
    event.preventDefault();
    setResetError("");
    setResetMessage("");

    if (!route.token) {
      setResetError("Reset token is missing.");
      return;
    }

    if (!resetForm.password.trim()) {
      setResetError("New password is required.");
      return;
    }

    if (resetForm.password !== resetForm.confirmPassword) {
      setResetError("Passwords do not match.");
      return;
    }

    try {
      setResetLoading(true);
      const response = await resetPassword({ token: route.token, password: resetForm.password });
      setResetMessage(response.message || "Password updated successfully.");
      setMode("login");
      window.location.hash = "";
    } catch (error) {
      setResetError(error.message || "Failed to reset password.");
    } finally {
      setResetLoading(false);
    }
  }

  async function onPost(event) {
    event.preventDefault();
    setPostError("");
    setPostSuccessMessage("");

    if (!postContent.trim()) {
      setPostError("Please write something before posting.");
      return;
    }

    try {
      setPostLoading(true);
      const currentAttachment = postAttachment;
      const normalizedPollOptions = pollOptions.map((option) => option.trim()).filter(Boolean);

      if (pollOpen && normalizedPollOptions.length < 2) {
        setPostError("Polls require at least two options.");
        setPostLoading(false);
        return;
      }

      const payload = {
        userId: currentUser.id,
        content: postContent.trim(),
        topic: postTopic,
        sourceUrl: postSources[0] || "",
        sources: postSources,
        attachment: currentAttachment,
        poll: pollOpen
          ? {
              question: pollQuestion.trim(),
              options: normalizedPollOptions
            }
          : null
      };
      const data = editingPostId
        ? await updatePost({ postId: editingPostId, ...payload })
        : await createPost(payload);
      const nextPost = {
        _id: data.post.id,
        content: data.post.content,
        topic: data.post.topic,
        sources: data.post.sources || postSources,
        attachment: data.post.attachment || currentAttachment,
        poll: data.post.poll,
        status: data.post.status,
        createdAt: data.post.createdAt,
        updatedAt: data.post.updatedAt,
        factCheckResult: data.factCheck?.llmResponse || data.post.factCheckResult || "",
        userId: { _id: currentUser.id, name: currentUser.name, email: currentUser.email }
      };

      if (editingPostId) {
        setPosts((prev) => prev.map((post) => (post._id === editingPostId ? nextPost : post)));
        setProfileData((prev) =>
          prev
            ? {
                ...prev,
                posts: prev.posts.map((post) => (post._id === editingPostId ? nextPost : post))
              }
            : prev
        );
        setPostSuccessMessage(
          skipsFactCheck(postTopic) ? "Post updated without verification." : "Post updated and fact-checked."
        );
      } else {
        setPosts((prev) => [nextPost, ...prev]);
        setProfileData((prev) =>
          prev && prev.user.id === currentUser.id
            ? {
                ...prev,
                stats: { ...prev.stats, postCount: prev.stats.postCount + 1 },
                posts: [nextPost, ...prev.posts]
              }
            : prev
        );
        setPostSuccessMessage(
          skipsFactCheck(postTopic) ? "Post published without verification." : "Post published and fact-checked."
        );
      }

      resetPostComposer();
    } catch (err) {
      setPostError(err.message || "Failed to create post.");
    } finally {
      setPostLoading(false);
    }
  }

  function onEditPost(post) {
    setPostError("");
    setPostSuccessMessage("");
    setEditingPostId(post._id);
    setPostContent(post.content || "");
    setPostTopic(post.topic || "");
    setPostTopicSelected(Boolean(post.topic?.trim()));
    setPostSources(Array.isArray(post.sources) ? post.sources : []);
    setSourceInput("");
    setPostAttachment(post.attachment?.dataUrl ? post.attachment : null);
    setPollOpen(Boolean(post.poll?.question || post.poll?.options?.length));
    setPollQuestion(post.poll?.question || "");
    setPollOptions(
      Array.isArray(post.poll?.options) && post.poll.options.length > 0 ? post.poll.options : DEFAULT_POLL_OPTIONS
    );
    setActiveMention(null);
    setMentionSuggestions([]);
    window.location.hash = NEW_POST_HASH;
  }

  async function onDeletePost(post) {
    if (!currentUser?.id) {
      return;
    }

    setPostError("");
    setPostSuccessMessage("");

    try {
      await deletePost({ postId: post._id, userId: currentUser.id });
      setPosts((prev) => prev.filter((item) => item._id !== post._id));
      setProfileData((prev) =>
        prev
          ? {
              ...prev,
              stats: { ...prev.stats, postCount: Math.max(0, prev.stats.postCount - 1) },
              posts: prev.posts.filter((item) => item._id !== post._id)
            }
          : prev
      );

      if (editingPostId === post._id) {
        resetPostComposer();
      }

      setPostSuccessMessage("Post deleted.");
    } catch (error) {
      setPostError(error.message || "Failed to delete post.");
    }
  }

  async function onVotePoll(post, optionIndex) {
    if (!currentUser?.id || !post?._id) {
      return;
    }

    try {
      setPollVoteLoadingId(post._id);
      const response = await voteOnPoll({ postId: post._id, userId: currentUser.id, optionIndex });
      const nextPoll = response.post.poll;

      setPosts((prev) => prev.map((item) => (item._id === post._id ? { ...item, poll: nextPoll } : item)));
      setProfileData((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((item) => (item._id === post._id ? { ...item, poll: nextPoll } : item))
            }
          : prev
      );
    } catch (error) {
      setPostError(error.message || "Failed to record poll vote.");
    } finally {
      setPollVoteLoadingId("");
    }
  }

  function onLogout() {
    setCurrentUser(null);
    setPosts([]);
    setPostContent("");
    setPostTopic("");
    setPostTopicSelected(false);
    setSourceInput("");
    setActiveMention(null);
    setMentionSuggestions([]);
    setPostSources([]);
    setPostAttachment(null);
    setPollOpen(false);
    setPollQuestion("");
    setPollOptions(DEFAULT_POLL_OPTIONS);
    setEditingPostId(null);
    setPostSuccessMessage("");
    setPostError("");
    setAuthMessage("");
    setAuthError("");
    setForgotEmail("");
    setForgotError("");
    setForgotMessage("");
    setForgotDevResetUrl("");
    setResetForm({ password: "", confirmPassword: "" });
    setResetError("");
    setResetMessage("");
    setProfileData(null);
    setProfileError("");
    openFeed();
  }

  const viewingOwnProfile = profileData?.user?.id === currentUser?.id;
  const usersByUsername = new Map(
    mentionableUsers.map((user) => [String(user.username || "").toLowerCase(), user])
  );
  const normalizedPollOptions = pollOptions.map((option) => option.trim()).filter(Boolean);
  const canSubmitPost = postContent.trim().length > 0 && (!pollOpen || normalizedPollOptions.length >= 2);
  const topicSuggestion = postTopicSelected ? null : getTopicSuggestion(postTopic);

  return (
    <>
      <header className="topbar">
        <span className="topbar-title">Truly</span>
        {currentUser && (
          <div className="topbar-actions">
            <button className="plus-trigger" type="button" onClick={openNewPost} aria-label="Create post">
              +
            </button>
            <button
              className="profile-trigger"
              type="button"
              onClick={() => openProfile(currentUser.id)}
              aria-label="Open profile"
            >
              <span className="avatar-btn" aria-hidden="true">
                {currentUser.name.charAt(0).toUpperCase()}
              </span>
            </button>
            <button className="logout-btn" type="button" onClick={onLogout}>
              Logout
            </button>
          </div>
        )}
      </header>

      <main className="container">
        {!currentUser && route.name === "reset-password" && (
          <section className="auth-page">
            <section className="card auth-card">
              <h1 className="auth-title">Choose a new password</h1>
              <p className="subtitle">Enter the new password that will replace your current one.</p>
              <form onSubmit={onResetPasswordSubmit} className="auth-form">
                <input
                  type="password"
                  value={resetForm.password}
                  onChange={(e) => setResetForm((prev) => ({ ...prev, password: e.target.value }))}
                  placeholder="New password"
                />
                <input
                  type="password"
                  value={resetForm.confirmPassword}
                  onChange={(e) => setResetForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                  placeholder="Confirm new password"
                />
                <button className="auth-submit-btn" type="submit" disabled={resetLoading}>
                  {resetLoading ? "Updating..." : "Update password"}
                </button>
                <button
                  className="auth-secondary-btn"
                  type="button"
                  onClick={() => {
                    window.location.hash = "";
                    setMode("login");
                  }}
                >
                  Back to Login
                </button>
              </form>
              {resetError && <p className="error">{resetError}</p>}
              {resetMessage && <p className="success">{resetMessage}</p>}
            </section>
          </section>
        )}

        {!currentUser && route.name !== "reset-password" && (
          <section className="auth-page">
            <section className="card auth-card">
              {mode === "login" && (
                <>
                  <h1 className="auth-title">Log in</h1>
                  <p className="subtitle">Insert your email and password to explore the world.</p>
                  <form onSubmit={onAuthSubmit} className="auth-form">
                    <input
                      type="email"
                      value={authForm.email}
                      onChange={(e) => updateAuthField("email", e.target.value)}
                      placeholder="Email"
                    />
                    <input
                      type="password"
                      value={authForm.password}
                      onChange={(e) => updateAuthField("password", e.target.value)}
                      placeholder="Password"
                    />
                    <button className="auth-submit-btn" type="submit" disabled={authLoading}>
                      {authLoading ? "Sending..." : "Login"}
                    </button>
                    <button
                      className="auth-link-btn"
                      type="button"
                      onClick={() => {
                        resetAuthFeedback();
                        setMode("forgot-password");
                        setForgotEmail(authForm.email);
                      }}
                    >
                      Forgot Password?
                    </button>
                    <button className="auth-secondary-btn" type="button" onClick={() => setMode("signup")}>
                      Sign Up
                    </button>
                  </form>
                </>
              )}

              {mode === "signup" && (
                <>
                  <h1 className="auth-title">Create your account</h1>
                  <p className="subtitle">Join the platform and start understanding the world your way.</p>
                  <form onSubmit={onAuthSubmit} className="auth-form">
                    <div className="auth-field-row auth-name-row">
                      <label className="auth-field">
                        <span className="auth-field-label">Name</span>
                        <input
                          type="text"
                          value={authForm.name}
                          onChange={(e) => updateAuthField("name", e.target.value)}
                          placeholder="Name"
                        />
                      </label>
                      <label className="auth-field">
                        <span className="auth-field-label">Surname</span>
                        <input
                          type="text"
                          value={authForm.surname}
                          onChange={(e) => updateAuthField("surname", e.target.value)}
                          placeholder="Surname"
                        />
                      </label>
                    </div>
                    <label className="auth-field">
                      <span className="auth-field-label">Birth day</span>
                      <div className="auth-birthdate-grid">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={2}
                          value={authForm.birthDay}
                          onChange={(e) => updateAuthField("birthDay", e.target.value.replace(/\D/g, ""))}
                          placeholder="DD"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={2}
                          value={authForm.birthMonth}
                          onChange={(e) => updateAuthField("birthMonth", e.target.value.replace(/\D/g, ""))}
                          placeholder="MM"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={authForm.birthYear}
                          onChange={(e) => updateAuthField("birthYear", e.target.value.replace(/\D/g, ""))}
                          placeholder="YYYY"
                        />
                      </div>
                    </label>
                    <label className="auth-field">
                      <span className="auth-field-label">Email</span>
                      <input
                        type="email"
                        value={authForm.email}
                        onChange={(e) => updateAuthField("email", e.target.value)}
                        placeholder="Email"
                      />
                    </label>
                    <label className="auth-field">
                      <span className="auth-field-label">Password</span>
                      <input
                        type="password"
                        value={authForm.password}
                        onChange={(e) => updateAuthField("password", e.target.value)}
                        placeholder="Password"
                      />
                    </label>
                    <button className="auth-submit-btn" type="submit" disabled={authLoading}>
                      {authLoading ? "Sending..." : "Create account"}
                    </button>
                    <button className="auth-secondary-btn" type="button" onClick={() => setMode("login")}>
                      Back to Login
                    </button>
                  </form>
                </>
              )}

              {mode === "forgot-password" && (
                <>
                  <h1 className="auth-title">Recover your password</h1>
                  <p className="subtitle">Enter your email and we will send you a link to choose a new password.</p>
                  <form onSubmit={onForgotPasswordSubmit} className="auth-form">
                    <input
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="Email"
                    />
                    <button className="auth-submit-btn" type="submit" disabled={forgotLoading}>
                      {forgotLoading ? "Sending..." : "Send recovery email"}
                    </button>
                    <button className="auth-secondary-btn" type="button" onClick={() => setMode("login")}>
                      Back to Login
                    </button>
                  </form>
                  {forgotError && <p className="error">{forgotError}</p>}
                  {forgotMessage && <p className="success">{forgotMessage}</p>}
                  {forgotDevResetUrl && (
                    <a className="auth-dev-link" href={forgotDevResetUrl} target="_blank" rel="noreferrer">
                      Open reset link
                    </a>
                  )}
                </>
              )}

              {authError && <p className="error">{authError}</p>}
              {authMessage && <p className="success">{authMessage}</p>}
            </section>
          </section>
        )}

        {currentUser && route.name === "feed" && (
          <section className="feed">
            {postsLoading && <p className="subtitle">Loading posts…</p>}
            {!postsLoading && posts.length === 0 && (
              <p className="subtitle">No posts yet. Be the first to share.</p>
            )}
            {posts.map((post) => (
              <PostCard
                key={post._id}
                post={post}
                currentUserId={currentUser.id}
                onAuthorClick={openProfile}
                onDelete={onDeletePost}
                onEdit={onEditPost}
                onVote={onVotePoll}
                pollVoteLoadingId={pollVoteLoadingId}
                usersByUsername={usersByUsername}
              />
            ))}
            {postError && <p className="error">{postError}</p>}
          </section>
        )}

        {currentUser && route.name === "new-post" && (
          <section className="create-post-page">
            <div className="page-header-row">
              <button className="back-link" type="button" onClick={openFeed}>
                Back to feed
              </button>
            </div>

            <section className="card post-card">
              <div className="composer-header">
                <span className="composer-avatar" aria-hidden="true">
                  {currentUser.name.charAt(0).toUpperCase()}
                </span>
                <div className="composer-identity">
                  <div className="composer-name-row">
                    <p className="composer-name">{currentUser.name}</p>
                    <span className="post-topic-separator">&gt;</span>
                    <input
                      className={`composer-topic-input${postTopicSelected ? " is-selected" : ""}`}
                      type="text"
                      value={postTopic}
                      onChange={(e) => {
                        setPostTopic(e.target.value);
                        setPostTopicSelected(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          confirmTopicSelection();
                        }
                      }}
                      onBlur={confirmTopicSelection}
                      placeholder="add a topic"
                    />
                    {topicSuggestion && (
                      <button
                        type="button"
                        className="topic-suggestion-inline"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyTopicSuggestion(topicSuggestion);
                        }}
                      >
                        {topicSuggestion}
                      </button>
                    )}
                  </div>
                  <p className="composer-handle">@{currentUser.username || currentUser.email.split("@")[0]}</p>
                </div>
              </div>
              <form onSubmit={onPost}>
                <div className="composer-textarea-shell">
                  <div className="composer-textarea-backdrop" aria-hidden="true">
                    {postContent ? renderComposerContent(postContent) : "\u200b"}
                  </div>
                  <textarea
                    ref={composerTextareaRef}
                    className="composer-textarea"
                    value={postContent}
                    onChange={handleComposerChange}
                    onClick={handleComposerCursorChange}
                    onKeyUp={handleComposerCursorChange}
                    onKeyDown={handleComposerKeyDown}
                    placeholder="Share with your electors"
                    rows={6}
                  />
                </div>
                {mentionSuggestions.length > 0 && (
                  <div className="mention-suggestions" role="listbox" aria-label="Suggested users">
                    {mentionSuggestions.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        className="mention-suggestion-item"
                        onMouseDown={(event) => {
                          event.preventDefault();
                          applyMentionSuggestion(user);
                        }}
                      >
                        <span className="mention-suggestion-name">{user.name}</span>
                        <span className="mention-suggestion-handle">@{user.username}</span>
                      </button>
                    ))}
                  </div>
                )}
                {postSources.length > 0 && (
                  <div className="composer-sources-preview">
                    <div className="post-sources-list">
                      {postSources.map((source) => (
                        <div className="composer-source-item" key={source}>
                          <a
                            className="post-source-link"
                            href={normalizeUrl(source)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {source}
                          </a>
                          <button
                            type="button"
                            className="composer-source-remove"
                            onClick={() => removeSource(source)}
                            aria-label={`Remove source ${source}`}
                          >
                            <CrossIcon />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <label className="field-group">
                  <span className="field-label">Sources</span>
                  <div className="source-input-actions">
                    <input
                      className="single-line-input source-inline-input"
                      type="text"
                      value={sourceInput}
                      onChange={(e) => setSourceInput(e.target.value)}
                      onKeyDown={onSourceKeyDown}
                      placeholder="Paste one source link"
                    />
                    <button type="button" className="secondary-btn" onClick={addSource}>
                      Add source
                    </button>
                  </div>
                </label>
                <div className="field-group">
                  <input
                    id={ATTACHMENT_INPUT_ID}
                    ref={attachmentInputRef}
                    className="file-input-hidden"
                    type="file"
                    accept="image/*,video/*"
                    onChange={onAttachmentChange}
                  />
                  <div className="composer-tool-row">
                    <button
                      type="button"
                      className="composer-icon-button"
                      onClick={() => attachmentInputRef.current?.click()}
                      aria-label="Upload image or video"
                      title="Upload image or video"
                    >
                      <ImageIcon />
                    </button>
                    <button
                      type="button"
                      className={`composer-icon-button${pollOpen ? " is-active" : ""}`}
                      onClick={togglePollEditor}
                      aria-label="Create poll"
                      title="Create poll"
                    >
                      <PollIcon />
                    </button>
                  </div>
                </div>
                {postAttachment && (
                  <div className="attachment-preview-card">
                    <div className="attachment-preview-header">
                      <strong>{postAttachment.name}</strong>
                      <button
                        type="button"
                        className="clear-link"
                        onClick={() => {
                          setPostAttachment(null);
                          if (attachmentInputRef.current) {
                            attachmentInputRef.current.value = "";
                          }
                        }}
                      >
                        Remove
                      </button>
                    </div>
                    <AttachmentPreview attachment={postAttachment} />
                  </div>
                )}
                {pollOpen && (
                  <div className="poll-editor">
                    <label className="field-group">
                      <span className="field-label">Poll question</span>
                      <input
                        className="single-line-input"
                        type="text"
                        value={pollQuestion}
                        onChange={(e) => setPollQuestion(e.target.value)}
                        placeholder="Ask a question for your audience"
                      />
                    </label>
                    <div className="poll-options-grid">
                      {pollOptions.map((option, index) => (
                        <div className="poll-option-row" key={`poll-option-${index}`}>
                          <input
                            className="single-line-input"
                            type="text"
                            value={option}
                            onChange={(e) => updatePollOption(index, e.target.value)}
                            placeholder={`Option ${index + 1}`}
                          />
                          {pollOptions.length > 2 && (
                            <button
                              type="button"
                              className="source-chip-remove"
                              onClick={() => removePollOption(index)}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <button type="button" className="secondary-btn" onClick={addPollOption}>
                      Add poll option
                    </button>
                  </div>
                )}
                <button
                  type="submit"
                  className={`post-submit-btn${canSubmitPost ? " is-ready" : ""}`}
                  disabled={postLoading || !canSubmitPost}
                >
                  {postLoading ? (editingPostId ? "Saving..." : "Posting...") : editingPostId ? "Save changes" : "Post"}
                </button>
                {editingPostId && (
                  <button
                    type="button"
                    className="auth-secondary-btn"
                    onClick={() => {
                      setPostError("");
                      setPostSuccessMessage("");
                      resetPostComposer();
                    }}
                  >
                    Cancel editing
                  </button>
                )}
              </form>

              {postError && <p className="error">{postError}</p>}
              {postSuccessMessage && <p className="success">{postSuccessMessage}</p>}
            </section>
          </section>
        )}

        {currentUser && route.name === "profile" && (
          <section className="profile-page">
            <div className="profile-page-header">
              <button className="back-link" type="button" onClick={openFeed}>
                Back to feed
              </button>
            </div>

            {profileLoading && <p className="subtitle">Loading profile…</p>}
            {profileError && <p className="error">{profileError}</p>}

            {profileData && (
              <>
                <section className="card profile-hero">
                  <div className="profile-hero-main">
                    <div className="profile-badge">
                      {profileData.user.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="profile-kicker">
                        {viewingOwnProfile ? "Your profile" : "User profile"}
                      </p>
                      <h1 className="profile-page-title">{profileData.user.name}</h1>
                      <p className="profile-page-email">{profileData.user.email}</p>
                    </div>
                  </div>
                  <div className="profile-stats">
                    <div className="profile-stat">
                      <span className="profile-stat-label">Posts</span>
                      <strong>{profileData.stats.postCount}</strong>
                    </div>
                    <div className="profile-stat">
                      <span className="profile-stat-label">Member since</span>
                      <strong>
                        {formatDate(profileData.user.createdAt, {
                          year: "numeric",
                          month: "long",
                          day: "numeric"
                        })}
                      </strong>
                    </div>
                  </div>
                </section>

                <section className="feed">
                  <h2 className="section-title">
                    {viewingOwnProfile ? "Your posts" : `Posts by ${profileData.user.name}`}
                  </h2>
                  {profileData.posts.length === 0 && (
                    <p className="subtitle">No posts published yet.</p>
                  )}
                  {profileData.posts.map((post) => (
                    <PostCard
                      key={post._id}
                      post={post}
                      currentUserId={currentUser.id}
                      onAuthorClick={openProfile}
                      onDelete={onDeletePost}
                      onEdit={onEditPost}
                      onVote={onVotePoll}
                      pollVoteLoadingId={pollVoteLoadingId}
                      fallbackAuthorName={profileData.user.name}
                      usersByUsername={usersByUsername}
                    />
                  ))}
                  {postError && <p className="error">{postError}</p>}
                </section>
              </>
            )}
          </section>
        )}
      </main>
    </>
  );
}

export default App;
