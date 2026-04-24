import React, { useEffect, useRef, useState } from "react";
import {
  addPostComment,
  createPost,
  deletePost,
  getPost,
  getPostAttachment,
  getPosts,
  getSearchResults,
  getUserProfileForViewer,
  getUsers,
  login,
  quickResetPasswordDev,
  requestPasswordReset,
  resetPassword,
  sharePost,
  signUp,
  toggleProfileFollow,
  togglePostLike,
  requestAccountVerification,
  updatePost,
  updateUserProfile,
  voteOnPoll
} from "./lib/api";
import "./styles.css";

const FEED_HASH = "#/feed";
const SEARCH_HASH = "#/search";
const NEW_POST_HASH = "#/posts/new";
const VERIFY_ACCOUNT_HASH = "#/verify-account";
const MAX_ATTACHMENT_SIZE_BYTES = 8 * 1024 * 1024;
const ATTACHMENT_INPUT_ID = "post-attachment-input";
const PROFILE_PHOTO_INPUT_ID = "profile-photo-input";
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
    return { name: "reset-password", token: resetPasswordMatch[1], userId: null, postId: null };
  }

  if (hash === NEW_POST_HASH) {
    return { name: "new-post", token: null, userId: null, postId: null };
  }

  if (hash === SEARCH_HASH) {
    return { name: "search", token: null, userId: null, postId: null };
  }

  if (hash === VERIFY_ACCOUNT_HASH) {
    return { name: "verify-account", token: null, userId: null, postId: null, topic: null };
  }

  const topicMatch = hash.match(/^#\/topics\/([^/]+)$/);
  if (topicMatch) {
    return { name: "topic", token: null, userId: null, postId: null, topic: decodeURIComponent(topicMatch[1]) };
  }

  const postMatch = hash.match(/^#\/posts\/([^/]+)$/);
  if (postMatch) {
    return { name: "post", token: null, userId: null, postId: postMatch[1], topic: null };
  }

  const profileMatch = hash.match(/^#\/users\/([^/]+)$/);

  if (profileMatch) {
    return { name: "profile", token: null, userId: profileMatch[1], postId: null, topic: null };
  }

  return { name: "feed", token: null, userId: null, postId: null, topic: null };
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

function isVerifiedUser(user) {
  return String(user?.status || "").trim().toLowerCase() === "verified";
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

function getPostId(post) {
  return post?._id || post?.id || "";
}

function normalizeUserReference(user, fallbackUser = null) {
  if (user && typeof user === "object") {
    const userId = user._id || user.id || fallbackUser?._id || fallbackUser?.id || "";

    return {
      ...fallbackUser,
      ...user,
      _id: userId,
      id: user.id || user._id || userId
    };
  }

  if (user) {
    const userId = String(user);
    return {
      ...fallbackUser,
      _id: userId,
      id: userId
    };
  }

  if (fallbackUser) {
    const fallbackId = fallbackUser._id || fallbackUser.id || "";
    return {
      ...fallbackUser,
      _id: fallbackId,
      id: fallbackUser.id || fallbackUser._id || fallbackId
    };
  }

  return null;
}

function normalizeCommentRecord(comment) {
  const commentId = comment?._id || comment?.id || "";

  return {
    ...comment,
    _id: commentId,
    id: comment?.id || commentId,
    userId: normalizeUserReference(comment?.userId)
  };
}

function normalizePostRecord(post, fallbackUser = null) {
  const postId = getPostId(post);
  const likes = Array.isArray(post?.likes)
    ? post.likes.map((like) => String(like?._id || like?.id || like)).filter(Boolean)
    : [];
  const comments = Array.isArray(post?.comments) ? post.comments.map((comment) => normalizeCommentRecord(comment)) : [];
  const detailsLoaded = typeof post?.detailsLoaded === "boolean" ? post.detailsLoaded : Array.isArray(post?.comments);

  return {
    ...post,
    _id: postId,
    id: post?.id || postId,
    userId: normalizeUserReference(post?.userId, fallbackUser),
    likes,
    likeCount: typeof post?.likeCount === "number" ? post.likeCount : likes.length,
    comments,
    commentCount: typeof post?.commentCount === "number" ? post.commentCount : comments.length,
    shareCount: Number(post?.shareCount || 0),
    detailsLoaded
  };
}

function getShareUrl(postId) {
  return `${window.location.origin}${window.location.pathname}#/posts/${encodeURIComponent(postId)}`;
}

function shouldIgnorePostOpen(target) {
  return Boolean(target?.closest("button, a, input, textarea, summary, details, form, label"));
}

function buildShareText(post) {
  const authorName = String(post?.userId?.name || "Someone").trim();
  const excerpt = String(post?.content || "").trim().replace(/\s+/g, " ").slice(0, 140);

  return excerpt ? `${authorName}: ${excerpt}` : `${authorName} shared a post on Truly.`;
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  throw new Error("Clipboard is not available in this browser.");
}

const attachmentPreviewCache = new Map();

function AttachmentPreview({ postId, attachment }) {
  const [resolvedAttachment, setResolvedAttachment] = useState(() => {
    if (attachment?.dataUrl) {
      return attachment;
    }

    return attachmentPreviewCache.get(postId) || attachment || null;
  });

  useEffect(() => {
    if (attachment?.dataUrl) {
      attachmentPreviewCache.set(postId, attachment);
      setResolvedAttachment(attachment);
      return;
    }

    const cachedAttachment = attachmentPreviewCache.get(postId);
    if (cachedAttachment) {
      setResolvedAttachment(cachedAttachment);
      return;
    }

    if (!postId || !attachment?.kind) {
      setResolvedAttachment(attachment || null);
      return;
    }

    let cancelled = false;

    getPostAttachment(postId)
      .then((response) => {
        if (cancelled) {
          return;
        }

        if (response?.attachment?.dataUrl) {
          attachmentPreviewCache.set(postId, response.attachment);
          setResolvedAttachment(response.attachment);
          return;
        }

        setResolvedAttachment(attachment || null);
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedAttachment(attachment || null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [attachment, postId]);

  if (!resolvedAttachment?.dataUrl) {
    return null;
  }

  if (resolvedAttachment.kind === "video") {
    return <video className="post-attachment" src={resolvedAttachment.dataUrl} controls preload="metadata" />;
  }

  return (
    <img
      className="post-attachment"
      src={resolvedAttachment.dataUrl}
      alt={resolvedAttachment.name || "Post attachment"}
    />
  );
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

function formatBirthDateInputs(value) {
  if (!value) {
    return { birthDay: "", birthMonth: "", birthYear: "" };
  }

  const birthDate = new Date(value);
  if (Number.isNaN(birthDate.getTime())) {
    return { birthDay: "", birthMonth: "", birthYear: "" };
  }

  return {
    birthDay: String(birthDate.getUTCDate()).padStart(2, "0"),
    birthMonth: String(birthDate.getUTCMonth() + 1).padStart(2, "0"),
    birthYear: String(birthDate.getUTCFullYear())
  };
}

function Avatar({ user, className, fallbackClassName }) {
  if (user?.profilePhoto?.dataUrl) {
    return <img className={className} src={user.profilePhoto.dataUrl} alt={user.name || "Profile photo"} />;
  }

  return <span className={fallbackClassName} aria-hidden="true">{String(user?.name || "?").charAt(0).toUpperCase()}</span>;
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

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      <circle cx="10.75" cy="10.75" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="m15.55 15.55 4.2 4.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      <path
        d="M4.75 10.25 12 4.5l7.25 5.75v8a1.25 1.25 0 0 1-1.25 1.25h-3.5v-6h-5v6H6a1.25 1.25 0 0 1-1.25-1.25v-8Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      <path
        d="M5 8.5h14M5 15.5h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LikeIcon({ filled = false }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      {filled ? (
        <path
          d="M12 20.25 10.55 18.93C5.4 14.27 2 11.19 2 7.41 2 4.33 4.42 2 7.5 2c1.74 0 3.41.81 4.5 2.09A5.96 5.96 0 0 1 16.5 2C19.58 2 22 4.33 22 7.41c0 3.78-3.4 6.86-8.55 11.53L12 20.25Z"
          fill="currentColor"
        />
      ) : (
        <path
          d="M12 20.25 10.55 18.93C5.4 14.27 2 11.19 2 7.41 2 4.33 4.42 2 7.5 2c1.74 0 3.41.81 4.5 2.09A5.96 5.96 0 0 1 16.5 2C19.58 2 22 4.33 22 7.41c0 3.78-3.4 6.86-8.55 11.53L12 20.25Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function CommentIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      <path
        d="M5.75 5.5h12.5c1.24 0 2.25 1.01 2.25 2.25v6.5c0 1.24-1.01 2.25-2.25 2.25H10.5l-4.28 3.55c-.49.4-1.22.06-1.22-.57V16.5h-.25A2.25 2.25 0 0 1 2.5 14.25v-6.5C2.5 6.51 3.51 5.5 4.75 5.5h1ZM7 10h10M7 13h6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="composer-icon-svg composer-icon-svg-small">
      <path
        d="M14 4.5h5.5V10M19.25 4.75 10.5 13.5M19 13.25v4a2.25 2.25 0 0 1-2.25 2.25h-10.5A2.25 2.25 0 0 1 4 17.25V6.75A2.25 2.25 0 0 1 6.25 4.5h4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CommentModal({
  post,
  authorName,
  topicLabel,
  selectedTopic,
  postTimestamp,
  postRelativeTime,
  onAuthorClick,
  onTopicClick,
  usersByUsername,
  canVoteOnPoll,
  pollVoteLoadingId,
  currentUserId,
  onVote,
  commentDraft,
  onCommentDraftChange,
  onCommentSubmit,
  commentLoading,
  detailsLoading,
  commentError,
  onClose
}) {
  const postId = getPostId(post);
  const commentFormId = `comment-form-${postId}`;

  return (
    <div className="post-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="post-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Post comments"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="post-modal-header">
          <button className="post-modal-cancel" type="button" onClick={onClose}>
            Cancel
          </button>
          <h3 className="post-modal-title">Reply</h3>
          <span className="post-modal-header-spacer" aria-hidden="true" />
        </div>
        <div className="post-modal-body">
          <article className="post-modal-post">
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
                  {selectedTopic ? (
                    <button className="post-topic-button" type="button" onClick={() => onTopicClick(selectedTopic)}>
                      <span className="post-topic-label is-selected">{topicLabel}</span>
                    </button>
                  ) : (
                    <span className="post-topic-label">{topicLabel}</span>
                  )}
                  <span className="post-date" title={postTimestamp}>
                    {postRelativeTime}
                  </span>
                </div>
              </div>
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
            <AttachmentPreview postId={postId} attachment={post.attachment} />
            <PollPreview
              poll={post.poll}
              canVote={canVoteOnPoll && pollVoteLoadingId !== postId}
              currentUserId={currentUserId}
              onVote={(optionIndex) => onVote(post, optionIndex)}
            />
          </article>
          <section className="post-comments-section is-modal">
            <form id={commentFormId} className="post-comment-form" onSubmit={onCommentSubmit}>
              <textarea
                className="post-comment-input"
                rows={2}
                value={commentDraft}
                onChange={onCommentDraftChange}
                placeholder="Write a comment"
              />
            </form>
            {commentError && <p className="error">{commentError}</p>}
            {detailsLoading && <p className="subtitle">Loading post…</p>}
          </section>
        </div>
        <div className="post-modal-footer">
          <button
            className="secondary-btn post-modal-submit"
            type="submit"
            form={commentFormId}
            disabled={commentLoading || !currentUserId}
          >
            {commentLoading ? "Posting..." : "Post comment"}
          </button>
        </div>
      </section>
    </div>
  );
}

function ComposerModal({ title, ariaLabel, headerContent, onClose, children, footer }) {
  return (
    <div className="post-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="post-modal composer-modal"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="post-modal-header">
          <button className="post-modal-cancel" type="button" onClick={onClose}>
            Cancel
          </button>
          <div className="post-modal-title">{headerContent || title}</div>
          <span className="post-modal-header-spacer" aria-hidden="true" />
        </div>
        <div className="post-modal-body">{children}</div>
        {footer ? <div className="post-modal-footer">{footer}</div> : null}
      </section>
    </div>
  );
}

function PostCard({
  post,
  currentUserId,
  onAuthorClick,
  onTopicClick,
  onDelete,
  onEdit,
  onLike,
  onComment,
  onOpenComments,
  onOpenPost,
  onVote,
  onShare,
  pollVoteLoadingId,
  fallbackAuthorName,
  usersByUsername
}) {
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentError, setCommentError] = useState("");
  const [commentLoading, setCommentLoading] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [likeLoading, setLikeLoading] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const authorName = post.userId?.name || fallbackAuthorName || "Unknown";
  const selectedTopic = post.topic?.trim();
  const topicLabel = selectedTopic || "add a topic";
  const canManagePost = post.userId?._id === currentUserId;
  const canVoteOnPoll = Boolean(post.poll?.options?.length) && !canManagePost;
  const postId = getPostId(post);
  const likes = Array.isArray(post.likes) ? post.likes : [];
  const comments = Array.isArray(post.comments) ? post.comments : [];
  const likedByCurrentUser = likes.includes(String(currentUserId || ""));
  const likeCount = typeof post.likeCount === "number" ? post.likeCount : likes.length;
  const commentCount = typeof post.commentCount === "number" ? post.commentCount : comments.length;
  const shareCount = Number(post.shareCount || 0);
  const postTimestamp = formatDate(post.createdAt, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  const postRelativeTime = formatRelativeTime(post.createdAt);

  useEffect(() => {
    if (!commentsOpen) {
      return undefined;
    }

    const scrollY = window.scrollY;
    const previousBodyOverflow = document.body.style.overflow;
    const previousBodyPosition = document.body.style.position;
    const previousBodyTop = document.body.style.top;
    const previousBodyWidth = document.body.style.width;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.classList.add("comment-modal-open");
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.classList.remove("comment-modal-open");
      document.body.style.overflow = previousBodyOverflow;
      document.body.style.position = previousBodyPosition;
      document.body.style.top = previousBodyTop;
      document.body.style.width = previousBodyWidth;
      document.documentElement.style.overflow = previousHtmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [commentsOpen]);

  async function handleCommentSubmit(event) {
    event.preventDefault();
    setCommentError("");

    if (!commentDraft.trim()) {
      setCommentError("Write a comment before posting.");
      return;
    }

    try {
      setCommentLoading(true);
      await onComment(post, commentDraft.trim());
      setCommentDraft("");
      setCommentsOpen(true);
    } catch (error) {
      setCommentError(error.message || "Failed to add comment.");
    } finally {
      setCommentLoading(false);
    }
  }

  async function handleLikeClick() {
    try {
      setLikeLoading(true);
      await onLike(post);
    } finally {
      setLikeLoading(false);
    }
  }

  async function handleShareClick() {
    setShareFeedback("");

    try {
      setShareLoading(true);
      const message = await onShare(post);
      setShareFeedback(message || "");
    } catch (error) {
      setShareFeedback(error.message || "Failed to share post.");
    } finally {
      setShareLoading(false);
    }
  }

  async function handleOpenComments() {
    setCommentsOpen(true);
    setShareFeedback("");
    setCommentError("");

    if (post.detailsLoaded) {
      return;
    }

    try {
      setDetailsLoading(true);
      await onOpenComments(post);
    } catch (error) {
      setCommentError(error.message || "Failed to load comments.");
    } finally {
      setDetailsLoading(false);
    }
  }

  function handleOpenPost(event) {
    if (!onOpenPost || shouldIgnorePostOpen(event.target)) {
      return;
    }

    onOpenPost(postId);
  }

  return (
    <article
      className={`card post-item${onOpenPost ? " is-clickable" : ""}`}
      onClick={handleOpenPost}
      role={onOpenPost ? "button" : undefined}
      tabIndex={onOpenPost ? 0 : undefined}
      onKeyDown={
        onOpenPost
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (!shouldIgnorePostOpen(event.target)) {
                  onOpenPost(postId);
                }
              }
            }
          : undefined
      }
    >
      <div className="post-meta">
        <div className="post-meta-main">
          <div className="post-meta-primary">
            <button
              className="post-author-avatar-button"
              type="button"
              onClick={() => onAuthorClick(post.userId?._id)}
              disabled={!post.userId?._id}
              aria-label={`Open ${authorName} profile`}
            >
              <Avatar
                user={post.userId}
                className="avatar-photo avatar-photo-small"
                fallbackClassName="avatar-btn post-author-avatar-fallback"
              />
            </button>
            <button
              className="post-author"
              type="button"
              onClick={() => onAuthorClick(post.userId?._id)}
              disabled={!post.userId?._id}
            >
              {authorName}
            </button>
            <span className="post-topic-separator">&gt;</span>
            {selectedTopic ? (
              <button className="post-topic-button" type="button" onClick={() => onTopicClick(selectedTopic)}>
                <span className="post-topic-label is-selected">{topicLabel}</span>
              </button>
            ) : (
              <span className="post-topic-label">{topicLabel}</span>
            )}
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
      <AttachmentPreview postId={postId} attachment={post.attachment} />
      <PollPreview
        poll={post.poll}
        canVote={canVoteOnPoll && pollVoteLoadingId !== postId}
        currentUserId={currentUserId}
        onVote={(optionIndex) => onVote(post, optionIndex)}
      />
      <div className="post-engagement-bar">
        <button
          className={`post-engagement-button${likedByCurrentUser ? " is-active" : ""}`}
          type="button"
          onClick={handleLikeClick}
          disabled={!currentUserId || likeLoading}
          aria-label={likedByCurrentUser ? "Unlike post" : "Like post"}
        >
          <LikeIcon filled={likedByCurrentUser} />
          <span className="post-engagement-count">{likeCount}</span>
        </button>
        <button
          className={`post-engagement-button${commentsOpen ? " is-active" : ""}`}
          type="button"
          onClick={handleOpenComments}
          aria-label="Open comments"
        >
          <CommentIcon />
          <span className="post-engagement-count">{commentCount}</span>
        </button>
        <button
          className="post-engagement-button"
          type="button"
          onClick={handleShareClick}
          disabled={!currentUserId || shareLoading}
          aria-label="Share post"
        >
          <ShareIcon />
          <span className="post-engagement-count">{shareCount}</span>
        </button>
      </div>
      {shareFeedback && <p className="success post-share-feedback">{shareFeedback}</p>}
      {post.factCheckResult && (
        <details className="fact-check-details">
          <summary>Explore context</summary>
          <pre className="llm-response">{post.factCheckResult}</pre>
        </details>
      )}
      {commentsOpen && (
        <CommentModal
          post={post}
          authorName={authorName}
          topicLabel={topicLabel}
          selectedTopic={selectedTopic}
          postTimestamp={postTimestamp}
          postRelativeTime={postRelativeTime}
          onAuthorClick={onAuthorClick}
          onTopicClick={onTopicClick}
          usersByUsername={usersByUsername}
          canVoteOnPoll={canVoteOnPoll}
          pollVoteLoadingId={pollVoteLoadingId}
          currentUserId={currentUserId}
          onVote={onVote}
          commentDraft={commentDraft}
          onCommentDraftChange={(event) => setCommentDraft(event.target.value)}
          onCommentSubmit={handleCommentSubmit}
          commentLoading={commentLoading}
          detailsLoading={detailsLoading}
          commentError={commentError}
          onClose={() => {
            setCommentsOpen(false);
            setCommentError("");
          }}
        />
      )}
    </article>
  );
}

function PostDetailPage({
  post,
  currentUserId,
  onAuthorClick,
  onTopicClick,
  onLike,
  onComment,
  onOpenComments,
  onShare,
  onVote,
  pollVoteLoadingId,
  usersByUsername
}) {
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentError, setCommentError] = useState("");
  const [commentLoading, setCommentLoading] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [likeLoading, setLikeLoading] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const authorName = post.userId?.name || "Unknown";
  const selectedTopic = post.topic?.trim();
  const topicLabel = selectedTopic || "add a topic";
  const canManagePost = post.userId?._id === currentUserId;
  const canVoteOnPoll = Boolean(post.poll?.options?.length) && !canManagePost;
  const likes = Array.isArray(post.likes) ? post.likes : [];
  const comments = Array.isArray(post.comments) ? post.comments : [];
  const likedByCurrentUser = likes.includes(String(currentUserId || ""));
  const likeCount = typeof post.likeCount === "number" ? post.likeCount : likes.length;
  const commentCount = typeof post.commentCount === "number" ? post.commentCount : comments.length;
  const shareCount = Number(post.shareCount || 0);
  const postTimestamp = formatDate(post.createdAt, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  const postRelativeTime = formatRelativeTime(post.createdAt);

  useEffect(() => {
    if (!commentsOpen) {
      return undefined;
    }

    const scrollY = window.scrollY;
    const previousBodyOverflow = document.body.style.overflow;
    const previousBodyPosition = document.body.style.position;
    const previousBodyTop = document.body.style.top;
    const previousBodyWidth = document.body.style.width;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.classList.add("comment-modal-open");
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.classList.remove("comment-modal-open");
      document.body.style.overflow = previousBodyOverflow;
      document.body.style.position = previousBodyPosition;
      document.body.style.top = previousBodyTop;
      document.body.style.width = previousBodyWidth;
      document.documentElement.style.overflow = previousHtmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [commentsOpen]);

  async function handleCommentSubmit(event) {
    event.preventDefault();
    setCommentError("");

    if (!commentDraft.trim()) {
      setCommentError("Write a comment before posting.");
      return;
    }

    try {
      setCommentLoading(true);
      await onComment(post, commentDraft.trim());
      setCommentDraft("");
      setCommentsOpen(true);
    } catch (error) {
      setCommentError(error.message || "Failed to add comment.");
    } finally {
      setCommentLoading(false);
    }
  }

  async function handleOpenComments() {
    setCommentsOpen(true);
    setShareFeedback("");
    setCommentError("");

    if (post.detailsLoaded || !onOpenComments) {
      return;
    }

    try {
      setDetailsLoading(true);
      await onOpenComments(post);
    } catch (error) {
      setCommentError(error.message || "Failed to load comments.");
    } finally {
      setDetailsLoading(false);
    }
  }

  async function handleLikeClick() {
    try {
      setLikeLoading(true);
      await onLike(post);
    } finally {
      setLikeLoading(false);
    }
  }

  async function handleShareClick() {
    setShareFeedback("");

    try {
      setShareLoading(true);
      const message = await onShare(post);
      setShareFeedback(message || "");
    } catch (error) {
      setShareFeedback(error.message || "Failed to share post.");
    } finally {
      setShareLoading(false);
    }
  }

  return (
    <section className="post-detail-page">
      <article className="card post-item post-detail-card">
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
              {selectedTopic ? (
                <button className="post-topic-button" type="button" onClick={() => onTopicClick(selectedTopic)}>
                  <span className="post-topic-label is-selected">{topicLabel}</span>
                </button>
              ) : (
                <span className="post-topic-label">{topicLabel}</span>
              )}
              <span className="post-date" title={postTimestamp}>
                {postRelativeTime}
              </span>
            </div>
          </div>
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
        <AttachmentPreview postId={getPostId(post)} attachment={post.attachment} />
        <PollPreview
          poll={post.poll}
          canVote={canVoteOnPoll && pollVoteLoadingId !== getPostId(post)}
          currentUserId={currentUserId}
          onVote={(optionIndex) => onVote(post, optionIndex)}
        />
        <div className="post-engagement-bar">
          <button
            className={`post-engagement-button${likedByCurrentUser ? " is-active" : ""}`}
            type="button"
            onClick={handleLikeClick}
            disabled={!currentUserId || likeLoading}
            aria-label={likedByCurrentUser ? "Unlike post" : "Like post"}
          >
            <LikeIcon filled={likedByCurrentUser} />
            <span className="post-engagement-count">{likeCount}</span>
          </button>
          <button
            className={`post-engagement-button${commentsOpen ? " is-active" : ""}`}
            type="button"
            onClick={handleOpenComments}
            aria-label="Open comments"
          >
            <CommentIcon />
            <span className="post-engagement-count">{commentCount}</span>
          </button>
          <button
            className="post-engagement-button"
            type="button"
            onClick={handleShareClick}
            disabled={!currentUserId || shareLoading}
            aria-label="Share post"
          >
            <ShareIcon />
            <span className="post-engagement-count">{shareCount}</span>
          </button>
        </div>
        {shareFeedback && <p className="success post-share-feedback">{shareFeedback}</p>}
        {post.factCheckResult && (
          <details className="fact-check-details">
            <summary>Explore context</summary>
            <pre className="llm-response">{post.factCheckResult}</pre>
          </details>
        )}
        {commentsOpen && (
          <CommentModal
            post={post}
            authorName={authorName}
            topicLabel={topicLabel}
            selectedTopic={selectedTopic}
            postTimestamp={postTimestamp}
            postRelativeTime={postRelativeTime}
            onAuthorClick={onAuthorClick}
            onTopicClick={onTopicClick}
            usersByUsername={usersByUsername}
            canVoteOnPoll={canVoteOnPoll}
            pollVoteLoadingId={pollVoteLoadingId}
            currentUserId={currentUserId}
            onVote={onVote}
            commentDraft={commentDraft}
            onCommentDraftChange={(event) => setCommentDraft(event.target.value)}
            onCommentSubmit={handleCommentSubmit}
            commentLoading={commentLoading}
            detailsLoading={detailsLoading}
            commentError={commentError}
            onClose={() => {
              setCommentsOpen(false);
              setCommentError("");
            }}
          />
        )}
      </article>

      <section className="card post-detail-comments-card">
        <div className="post-detail-comments-header">
          <h2 className="section-title post-detail-comments-title">Comments</h2>
          <span className="post-detail-comments-count">
            {commentCount} comment{commentCount === 1 ? "" : "s"}
          </span>
        </div>

        <div className="post-comments-section post-comments-section-inline">
          {comments.length === 0 ? (
            <p className="post-comments-empty">No comments yet. Start the conversation.</p>
          ) : (
            <div className="post-comments-list">
              {comments.map((comment) => {
                const commentAuthorName = comment.userId?.name || "Unknown";
                const commentTimestamp = formatDate(comment.createdAt, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit"
                });

                return (
                  <article key={comment._id || comment.id} className="post-comment-item">
                    <div className="post-comment-meta">
                      <button
                        className="post-author"
                        type="button"
                        onClick={() => onAuthorClick(comment.userId?._id)}
                        disabled={!comment.userId?._id}
                      >
                        {commentAuthorName}
                      </button>
                      <span className="post-date" title={commentTimestamp}>
                        {formatRelativeTime(comment.createdAt)}
                      </span>
                    </div>
                    <p className="post-content">{renderTaggedContent(comment.content, usersByUsername, onAuthorClick)}</p>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </section>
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
  const [quickResetEmail, setQuickResetEmail] = useState("");
  const [resetForm, setResetForm] = useState({ password: "", confirmPassword: "" });
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const [resetError, setResetError] = useState("");
  const [currentUser, setCurrentUser] = useState(null);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [profileEditMode, setProfileEditMode] = useState("personal");
  const [profileForm, setProfileForm] = useState({
    name: "",
    surname: "",
    jobTitle: "",
    email: "",
    birthDay: "",
    birthMonth: "",
    birthYear: "",
    password: "",
    confirmPassword: ""
  });
  const [profilePhotoDraft, setProfilePhotoDraft] = useState(null);
  const [removeProfilePhoto, setRemoveProfilePhoto] = useState(false);
  const [profileSaveLoading, setProfileSaveLoading] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState("");
  const [profileSaveMessage, setProfileSaveMessage] = useState("");
  const [verificationLoading, setVerificationLoading] = useState(false);
  const [verificationError, setVerificationError] = useState("");
  const [verificationMessage, setVerificationMessage] = useState("");
  const [profileFollowLoading, setProfileFollowLoading] = useState(false);
  const [profileFollowError, setProfileFollowError] = useState("");

  const [postContent, setPostContent] = useState("");
  const [postTopic, setPostTopic] = useState("");
  const [postTopicSelected, setPostTopicSelected] = useState(false);
  const [sourceInput, setSourceInput] = useState("");
  const [postSources, setPostSources] = useState([]);
  const [postAttachment, setPostAttachment] = useState(null);
  const [composerMode, setComposerMode] = useState("what");
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(DEFAULT_POLL_OPTIONS);
  const [editingPostId, setEditingPostId] = useState(null);
  const [postSuccessMessage, setPostSuccessMessage] = useState("");
  const [postError, setPostError] = useState("");
  const [postLoading, setPostLoading] = useState(false);
  const [pollVoteLoadingId, setPollVoteLoadingId] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);

  const [posts, setPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [profileData, setProfileData] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [mentionableUsers, setMentionableUsers] = useState([]);
  const [activeMention, setActiveMention] = useState(null);
  const [mentionSuggestions, setMentionSuggestions] = useState([]);
  const [searchInput, setSearchInput] = useState("");
  const [searchResults, setSearchResults] = useState({ users: [], topics: [] });
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchHasRun, setSearchHasRun] = useState(false);
  const [topicPosts, setTopicPosts] = useState([]);
  const [topicPostsLoading, setTopicPostsLoading] = useState(false);
  const [topicPostsError, setTopicPostsError] = useState("");
  const [postDetail, setPostDetail] = useState(null);
  const [postDetailLoading, setPostDetailLoading] = useState(false);
  const [postDetailError, setPostDetailError] = useState("");
  const currentUserPostAuthor = currentUser
    ? {
        _id: currentUser.id,
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        profilePhoto: currentUser.profilePhoto || null
      }
    : null;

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
    if (!currentUser) {
      return;
    }

    loadUsers();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setPosts([]);
      setTopicPosts([]);
      return;
    }

    if (route.name !== "feed") {
      return;
    }

    loadPosts();
  }, [currentUser, route.name]);

  useEffect(() => {
    if (!currentUser) {
      setTopicPosts([]);
      setTopicPostsError("");
      return;
    }

    if (route.name !== "topic" || !route.topic) {
      setTopicPosts([]);
      setTopicPostsError("");
      return;
    }

    loadTopicPosts(route.topic);
  }, [currentUser, route.name, route.topic]);

  useEffect(() => {
    if (!currentUser) {
      setProfileData(null);
      setProfileError("");
      setPostDetail(null);
      setPostDetailError("");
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
    if (!currentUser) {
      return;
    }

    if (route.name !== "post" || !route.postId) {
      setPostDetail(null);
      setPostDetailError("");
      return;
    }

    loadPostDetail(route.postId);
  }, [currentUser, route]);

  useEffect(() => {
    if (!composerTextareaRef.current) {
      return;
    }

    composerTextareaRef.current.style.height = "0px";
    composerTextareaRef.current.style.height = `${composerTextareaRef.current.scrollHeight}px`;
  }, [postContent, route.name, composerOpen]);

  const isComposerModalOpen = Boolean(currentUser && (composerOpen || route.name === "new-post"));

  useEffect(() => {
    if (!isComposerModalOpen) {
      return undefined;
    }

    const scrollY = window.scrollY;
    const previousBodyOverflow = document.body.style.overflow;
    const previousBodyPosition = document.body.style.position;
    const previousBodyTop = document.body.style.top;
    const previousBodyWidth = document.body.style.width;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.classList.add("comment-modal-open");
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.classList.remove("comment-modal-open");
      document.body.style.overflow = previousBodyOverflow;
      document.body.style.position = previousBodyPosition;
      document.body.style.top = previousBodyTop;
      document.body.style.width = previousBodyWidth;
      document.documentElement.style.overflow = previousHtmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [isComposerModalOpen]);

  async function loadPosts() {
    setPostsLoading(true);
    try {
      const data = await getPosts();
      setPosts(Array.isArray(data) ? data.map((post) => normalizePostRecord(post)) : []);
    } catch (_err) {
      /* silently ignore */
    } finally {
      setPostsLoading(false);
    }
  }

  async function loadTopicPosts(topic) {
    setTopicPostsLoading(true);
    setTopicPostsError("");

    try {
      const data = await getPosts(topic);
      setTopicPosts(Array.isArray(data) ? data.map((post) => normalizePostRecord(post)) : []);
    } catch (error) {
      setTopicPosts([]);
      setTopicPostsError(error.message || "Failed to load posts for this topic.");
    } finally {
      setTopicPostsLoading(false);
    }
  }

  async function loadProfile(userId) {
    setProfileLoading(true);
    setProfileError("");
    setProfileFollowError("");

    try {
      const data = await getUserProfileForViewer(userId, currentUser?.id);
      setProfileData({
        ...data,
        posts: Array.isArray(data.posts)
          ? data.posts.map((post) =>
              normalizePostRecord(post, {
                _id: data.user?.id,
                id: data.user?.id,
                name: data.user?.name,
                email: data.user?.email,
                profilePhoto: data.user?.profilePhoto || null
              })
            )
          : []
      });
    } catch (err) {
      setProfileData(null);
      setProfileError(err.message || "Failed to load user profile.");
    } finally {
      setProfileLoading(false);
    }
  }

  async function onToggleProfileFollow() {
    if (!profileData?.user?.id || !currentUser?.id || profileData.user.id === currentUser.id) {
      return;
    }

    setProfileFollowLoading(true);
    setProfileFollowError("");

    try {
      const response = await toggleProfileFollow({ userId: profileData.user.id, followerUserId: currentUser.id });
      setProfileData((prev) =>
        prev
          ? {
              ...prev,
              stats: {
                ...prev.stats,
                followerCount: response.stats?.followerCount ?? prev.stats?.followerCount ?? 0,
                isFollowedByViewer: response.stats?.isFollowedByViewer ?? prev.stats?.isFollowedByViewer ?? false
              }
            }
          : prev
      );
    } catch (error) {
      setProfileFollowError(error.message || "Failed to update follow status.");
    } finally {
      setProfileFollowLoading(false);
    }
  }

  function replacePostInViews(nextPost, fallbackUser = null) {
    const normalizedPost = normalizePostRecord(nextPost, fallbackUser);
    const nextPostId = getPostId(normalizedPost);

    setPosts((prev) => prev.map((item) => (getPostId(item) === nextPostId ? normalizedPost : item)));
    setProfileData((prev) =>
      prev
        ? {
            ...prev,
            posts: prev.posts.map((item) => (getPostId(item) === nextPostId ? normalizedPost : item))
          }
        : prev
    );
      setTopicPosts((prev) => prev.map((item) => (getPostId(item) === nextPostId ? normalizedPost : item)));
    setPostDetail((prev) => (getPostId(prev) === nextPostId ? normalizedPost : prev));

    return normalizedPost;
  }

  async function loadPostDetail(postId) {
    if (!postId) {
      return;
    }

    const cachedPost =
      posts.find((item) => getPostId(item) === postId) ||
      profileData?.posts?.find((item) => getPostId(item) === postId) ||
      null;

    if (cachedPost) {
      setPostDetail(cachedPost);
    }

    if (cachedPost?.detailsLoaded) {
      setPostDetailError("");
      setPostDetailLoading(false);
      return;
    }

    setPostDetailLoading(true);
    setPostDetailError("");

    try {
      const response = await getPost(postId);
      setPostDetail(normalizePostRecord(response));
    } catch (error) {
      if (!cachedPost) {
        setPostDetail(null);
        setPostDetailError(error.message || "Failed to load post.");
      }
    } finally {
      setPostDetailLoading(false);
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

  function openSearch() {
    window.location.hash = SEARCH_HASH;
  }

  function openTopic(topic) {
    if (!topic) {
      return;
    }

    window.location.hash = `#/topics/${encodeURIComponent(topic)}`;
  }

  function openPost(postId) {
    if (!postId) {
      return;
    }

    window.location.hash = `#/posts/${encodeURIComponent(postId)}`;
  }

  function renderBackToFeedButton() {
    return (
      <button className="back-link post-detail-back-link" type="button" onClick={openFeed}>
        <span className="post-detail-back-arrow" aria-hidden="true">
          ←
        </span>
        <span>Back to feed</span>
      </button>
    );
  }

  function openNewPost() {
    if (!isVerifiedUser(currentUser)) {
      return;
    }

    setPostError("");
    setPostSuccessMessage("");
    setComposerOpen(true);
  }

  function closeComposerModal() {
    resetPostComposer();
    setPostError("");
    setPostSuccessMessage("");
    setComposerOpen(false);

    if (route.name === "new-post") {
      openFeed();
    }
  }

  function openVerifyAccount() {
    window.location.hash = VERIFY_ACCOUNT_HASH;
  }

  async function onSearchSubmit(event) {
    event.preventDefault();
    const query = searchInput.trim();

    setSearchError("");
    setSearchHasRun(true);

    if (!query) {
      setSearchResults({ users: [], topics: [] });
      return;
    }

    try {
      setSearchLoading(true);
      const data = await getSearchResults(query);
      setSearchResults({
        users: Array.isArray(data.users) ? data.users : [],
        topics: Array.isArray(data.topics) ? data.topics : []
      });
    } catch (error) {
      setSearchResults({ users: [], topics: [] });
      setSearchError(error.message || "Failed to search.");
    } finally {
      setSearchLoading(false);
    }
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

  function changeComposerMode(nextMode) {
    setComposerMode(nextMode);
    setPostError("");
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

  async function onProfilePhotoChange(event) {
    const file = event.target.files?.[0];
    setProfileSaveError("");

    if (!file) {
      setProfilePhotoDraft(null);
      return;
    }

    if (!file.type.startsWith("image/")) {
      setProfileSaveError("Profile photo must be an image file.");
      event.target.value = "";
      return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setProfileSaveError("Profile photo must be smaller than 8 MB.");
      event.target.value = "";
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setProfilePhotoDraft({ mimeType: file.type, name: file.name, dataUrl });
      setRemoveProfilePhoto(false);
    } catch (_error) {
      setProfileSaveError("Failed to read the selected profile photo.");
      event.target.value = "";
    }
  }

  function updateAuthField(field, value) {
    setAuthForm((prev) => ({ ...prev, [field]: value }));
  }

  function resetPostComposer() {
    setComposerMode("what");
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

  function openProfileEdit() {
    if (!profileData?.user) {
      return;
    }

    const birthInputs = formatBirthDateInputs(profileData.user.birthDate);
    const nameParts = String(profileData.user.name || "").trim().split(/\s+/);
    const fallbackName = nameParts[0] || "";
    const fallbackSurname = profileData.user.surname || nameParts.slice(1).join(" ");

    setProfileForm({
      name: fallbackName,
      surname: fallbackSurname,
      jobTitle: profileData.user.jobTitle || "",
      email: profileData.user.email || "",
      birthDay: birthInputs.birthDay,
      birthMonth: birthInputs.birthMonth,
      birthYear: birthInputs.birthYear,
      password: "",
      confirmPassword: ""
    });
    setProfilePhotoDraft(profileData.user.profilePhoto || null);
    setRemoveProfilePhoto(false);
    setProfileEditMode("personal");
    setProfileSaveError("");
    setProfileSaveMessage("");
    setProfileEditOpen(true);
  }

  function closeProfileEdit() {
    setProfileEditOpen(false);
    setProfileEditMode("personal");
    setProfileSaveError("");
    setProfileSaveMessage("");
    setProfilePhotoDraft(null);
    setRemoveProfilePhoto(false);
  }

  function changeProfileEditMode(nextMode) {
    setProfileEditMode(nextMode);
    setProfileSaveError("");
    setProfileSaveMessage("");
  }

  function applyProfileUpdate(response, successMessage) {
    const updatedUser = response.user;
    const birthInputs = formatBirthDateInputs(updatedUser.birthDate);
    const nameParts = String(updatedUser.name || "").trim().split(/\s+/);
    const fallbackName = nameParts[0] || "";
    const fallbackSurname = updatedUser.surname || nameParts.slice(1).join(" ");

    setCurrentUser(updatedUser);
    setProfileData((prev) =>
      prev
        ? {
            ...prev,
            user: updatedUser
          }
        : prev
    );
    setPosts((prev) =>
      prev.map((post) =>
        post.userId?._id === updatedUser.id
          ? { ...post, userId: { ...post.userId, name: updatedUser.name, email: updatedUser.email } }
          : post
      )
    );
    setProfileForm((prev) => ({
      ...prev,
      name: fallbackName,
      surname: fallbackSurname,
      jobTitle: updatedUser.jobTitle || "",
      email: updatedUser.email || "",
      birthDay: birthInputs.birthDay,
      birthMonth: birthInputs.birthMonth,
      birthYear: birthInputs.birthYear,
      password: "",
      confirmPassword: ""
    }));
    setProfilePhotoDraft(updatedUser.profilePhoto || null);
    setRemoveProfilePhoto(false);
    setProfileSaveMessage(successMessage || response.message || "Profile updated.");
  }

  async function onProfileInfoSave(event) {
    event.preventDefault();
    setProfileSaveError("");
    setProfileSaveMessage("");

    if (!profileData?.user || !currentUser?.id) {
      setProfileSaveError("Profile data is not available.");
      return;
    }

    const currentEmail = String(profileData.user.email || currentUser.email || "").trim();
    if (!profileForm.name.trim() || !profileForm.surname.trim()) {
      setProfileSaveError("Name and surname are required.");
      return;
    }

    if (!currentEmail) {
      setProfileSaveError("Email is required.");
      return;
    }

    if (!profileForm.birthDay.trim() || !profileForm.birthMonth.trim() || !profileForm.birthYear.trim()) {
      setProfileSaveError("Birth date is required.");
      return;
    }

    if (!isValidBirthDate(profileForm.birthDay, profileForm.birthMonth, profileForm.birthYear)) {
      setProfileSaveError("Please enter a valid birth date.");
      return;
    }

    try {
      setProfileSaveLoading(true);
      const response = await updateUserProfile({
        userId: currentUser.id,
        requesterUserId: currentUser.id,
        email: currentEmail,
        name: profileForm.name.trim(),
        surname: profileForm.surname.trim(),
        jobTitle: profileForm.jobTitle.trim(),
        birthDate: `${profileForm.birthYear.trim()}-${profileForm.birthMonth.trim().padStart(2, "0")}-${profileForm.birthDay
          .trim()
          .padStart(2, "0")}`,
        profilePhoto: removeProfilePhoto ? null : profilePhotoDraft,
        removeProfilePhoto
      });

      applyProfileUpdate(response, "Personal information updated.");
    } catch (error) {
      setProfileSaveError(error.message || "Failed to update profile.");
    } finally {
      setProfileSaveLoading(false);
    }
  }

  async function onProfileSecuritySave(event) {
    event.preventDefault();
    setProfileSaveError("");
    setProfileSaveMessage("");

    if (!profileData?.user || !currentUser?.id) {
      setProfileSaveError("Profile data is not available.");
      return;
    }

    if (!profileForm.email.trim()) {
      setProfileSaveError("Email is required.");
      return;
    }

    if (profileForm.password && profileForm.password !== profileForm.confirmPassword) {
      setProfileSaveError("Passwords do not match.");
      return;
    }

    const savedBirthInputs = formatBirthDateInputs(profileData.user.birthDate);
    const savedNameParts = String(profileData.user.name || "").trim().split(/\s+/);
    const savedName = savedNameParts[0] || "";
    const savedSurname = profileData.user.surname || savedNameParts.slice(1).join(" ");

    if (!savedName || !savedSurname || !savedBirthInputs.birthDay || !savedBirthInputs.birthMonth || !savedBirthInputs.birthYear) {
      setProfileSaveError("Saved personal information is incomplete. Update personal info first.");
      return;
    }

    try {
      setProfileSaveLoading(true);
      const response = await updateUserProfile({
        userId: currentUser.id,
        requesterUserId: currentUser.id,
        email: profileForm.email.trim(),
        name: savedName,
        surname: savedSurname,
        jobTitle: String(profileData.user.jobTitle || "").trim(),
        birthDate: `${savedBirthInputs.birthYear.trim()}-${savedBirthInputs.birthMonth.trim().padStart(2, "0")}-${savedBirthInputs.birthDay
          .trim()
          .padStart(2, "0")}`,
        password: profileForm.password,
        profilePhoto: profileData.user.profilePhoto || null,
        removeProfilePhoto: false
      });

      applyProfileUpdate(response, "Security settings updated.");
    } catch (error) {
      setProfileSaveError(error.message || "Failed to update security settings.");
    } finally {
      setProfileSaveLoading(false);
    }
  }

  async function onRequestVerification() {
    if (!currentUser?.id) {
      return;
    }

    setVerificationError("");
    setVerificationMessage("");

    try {
      setVerificationLoading(true);
      const response = await requestAccountVerification({
        userId: currentUser.id,
        requesterUserId: currentUser.id
      });

      setCurrentUser(response.user);
      setProfileData((prev) =>
        prev
          ? {
              ...prev,
              user: response.user
            }
          : prev
      );
      setVerificationMessage(
        response.message || "The request has been forwarded, in few minutes, the team will check."
      );
    } catch (error) {
      setVerificationError(error.message || "Failed to request verification.");
    } finally {
      setVerificationLoading(false);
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

  async function onQuickResetSubmit(event) {
    event.preventDefault();
    setResetError("");
    setResetMessage("");

    if (!quickResetEmail.trim()) {
      setResetError("Email is required for the development quick reset.");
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
      const response = await quickResetPasswordDev({
        email: quickResetEmail.trim(),
        password: resetForm.password
      });
      setResetMessage(response.message || "Password updated successfully.");
      setForgotEmail(quickResetEmail.trim());
      setResetForm({ password: "", confirmPassword: "" });
      setMode("login");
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

    if (!isVerifiedUser(currentUser)) {
      setPostError("Only verified profiles can publish posts. Request verification first.");
      return;
    }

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
      const nextPost = normalizePostRecord(
        {
          ...data.post,
          factCheckResult: data.factCheck?.llmResponse || data.post.factCheckResult || ""
        },
        currentUserPostAuthor
      );

      if (editingPostId) {
        replacePostInViews(nextPost, currentUserPostAuthor);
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
      setComposerOpen(false);
    } catch (err) {
      setPostError(err.message || "Failed to create post.");
    } finally {
      setPostLoading(false);
    }
  }

  function onEditPost(post) {
    if (!isVerifiedUser(currentUser)) {
      setPostError("Only verified profiles can publish posts. Request verification first.");
      return;
    }

    setPostError("");
    setPostSuccessMessage("");
    setEditingPostId(post._id);
    setComposerMode("what");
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
    setComposerOpen(true);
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
      replacePostInViews(response.post, post.userId || currentUserPostAuthor);
    } catch (error) {
      setPostError(error.message || "Failed to record poll vote.");
    } finally {
      setPollVoteLoadingId("");
    }
  }

  async function onLikePost(post) {
    if (!currentUser?.id) {
      throw new Error("Please log in to like posts.");
    }

    const response = await togglePostLike({ postId: getPostId(post), userId: currentUser.id });
    replacePostInViews(response.post, post.userId || currentUserPostAuthor);
  }

  async function onCommentPost(post, content) {
    if (!currentUser?.id) {
      throw new Error("Please log in to comment.");
    }

    const response = await addPostComment({ postId: getPostId(post), userId: currentUser.id, content });
    replacePostInViews(response.post, post.userId || currentUserPostAuthor);
  }

  async function onOpenPostComments(post) {
    const postId = getPostId(post);

    if (!postId || post.detailsLoaded) {
      return;
    }

    const response = await getPost(postId);
    replacePostInViews(response, post.userId || currentUserPostAuthor);
  }

  async function onSharePost(post) {
    if (!currentUser?.id) {
      throw new Error("Please log in to share posts.");
    }

    const postId = getPostId(post);
    const shareUrl = getShareUrl(postId);
    const sharePayload = {
      title: "Truly post",
      text: buildShareText(post),
      url: shareUrl
    };

    try {
      if (navigator.share) {
        await navigator.share(sharePayload);
      } else {
        await copyText(shareUrl);
      }
    } catch (error) {
      if (error?.name === "AbortError") {
        return "";
      }

      throw error;
    }

    const response = await sharePost({ postId, userId: currentUser.id });
    replacePostInViews(response.post, post.userId || currentUserPostAuthor);

    return navigator.share ? "Share sheet opened." : "Post link copied.";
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
    setPostDetail(null);
    setPostDetailError("");
    openFeed();
  }

  const viewingOwnProfile = profileData?.user?.id === currentUser?.id;
  const usersByUsername = new Map(
    mentionableUsers.map((user) => [String(user.username || "").toLowerCase(), user])
  );
  const normalizedPollOptions = pollOptions.map((option) => option.trim()).filter(Boolean);
  const canCurrentUserPost = isVerifiedUser(currentUser);
  const canSubmitPost =
    canCurrentUserPost && postContent.trim().length > 0 && (!pollOpen || normalizedPollOptions.length >= 2);
  const topicSuggestion = postTopicSelected ? null : getTopicSuggestion(postTopic);
  const verificationAlreadyRequested = currentUser?.status === "pending";
  const composerTitle = editingPostId ? "Edit post" : "New post";
  const composerFormId = "post-composer-form";

  return (
    <>
      <header className="topbar">
        {currentUser ? (
          <button className="topbar-title" type="button" onClick={openFeed}>
            truly
          </button>
        ) : (
          <span className="topbar-title is-static">truly</span>
        )}
        <span className="topbar-center-label">{currentUser ? "posts" : ""}</span>
        <span className="topbar-spacer" aria-hidden="true" />
      </header>

      <main className={`container${currentUser ? " is-authenticated" : " is-guest"}`}>
        {currentUser && (
          <aside className="sidebar-actions" aria-label="Primary actions">
            <button className="sidebar-action-button" type="button" onClick={openFeed} aria-label="Open feed">
              <span className="sidebar-action-icon sidebar-action-icon-feed" aria-hidden="true">
                <HomeIcon />
              </span>
              <span className="sidebar-action-label">Feed</span>
            </button>
            <button className="sidebar-action-button" type="button" onClick={openSearch} aria-label="Open search">
              <span className="sidebar-action-icon profile-trigger" aria-hidden="true">
                <SearchIcon />
              </span>
              <span className="sidebar-action-label">Search</span>
            </button>
            <button
              className="sidebar-action-button"
              type="button"
              onClick={openNewPost}
              aria-label="Create post"
              disabled={!canCurrentUserPost}
              title={canCurrentUserPost ? "Create post" : "Only verified profiles can publish posts"}
            >
              <span className="sidebar-action-icon plus-trigger" aria-hidden="true">
                +
              </span>
              <span className="sidebar-action-label">New post</span>
            </button>
            <button
              className="sidebar-action-button"
              type="button"
              onClick={() => openProfile(currentUser.id)}
              aria-label="Open profile"
            >
              <span className="sidebar-action-icon profile-trigger" aria-hidden="true">
                <Avatar user={currentUser} className="avatar-photo avatar-photo-small" fallbackClassName="avatar-btn" />
              </span>
              <span className="sidebar-action-label">Profile</span>
            </button>
            <details className="sidebar-settings-menu">
              <summary className="sidebar-action-button sidebar-settings-trigger" aria-label="Open settings">
                <span className="sidebar-action-icon" aria-hidden="true">
                  <SettingsIcon />
                </span>
                <span className="sidebar-action-label">Settings</span>
              </summary>
              <div className="sidebar-settings-dropdown">
                <button className="sidebar-settings-option" type="button" onClick={onLogout}>
                  Logout
                </button>
              </div>
            </details>
          </aside>
        )}

        <div className={`main-content${currentUser ? " is-authenticated" : ""}`}>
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
                        setQuickResetEmail(authForm.email);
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
                  <p className="subtitle">In development you can reset it immediately here, or request a reset email below.</p>
                  <form onSubmit={onQuickResetSubmit} className="auth-form auth-quick-reset-form">
                    <label className="auth-field">
                      <span className="auth-field-label">Email, username, or name</span>
                      <input
                        type="text"
                        value={quickResetEmail}
                        onChange={(e) => setQuickResetEmail(e.target.value)}
                        placeholder="Email, username, or name"
                      />
                    </label>
                    <label className="auth-field">
                      <span className="auth-field-label">New password</span>
                      <input
                        type="password"
                        value={resetForm.password}
                        onChange={(e) => setResetForm((prev) => ({ ...prev, password: e.target.value }))}
                        placeholder="New password"
                      />
                    </label>
                    <label className="auth-field">
                      <span className="auth-field-label">Confirm new password</span>
                      <input
                        type="password"
                        value={resetForm.confirmPassword}
                        onChange={(e) => setResetForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                        placeholder="Confirm new password"
                      />
                    </label>
                    <button className="auth-submit-btn" type="submit" disabled={resetLoading}>
                      {resetLoading ? "Updating..." : "Quick reset now"}
                    </button>
                  </form>
                  {resetError && <p className="error">{resetError}</p>}
                  {resetMessage && <p className="success">{resetMessage}</p>}

                  <div className="auth-divider" aria-hidden="true">
                    <span>or request a reset email</span>
                  </div>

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
                    <div className="auth-dev-actions">
                      <a className="auth-dev-link" href={forgotDevResetUrl} target="_blank" rel="noreferrer">
                        Open reset link
                      </a>
                    </div>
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
            {!canCurrentUserPost && (
              <section className="card posting-locked-card">
                <h2 className="section-title posting-locked-title">Posting is locked</h2>
                <p className="subtitle posting-locked-copy">
                  Only verified profiles can publish posts. Request verification from your profile before using the composer.
                </p>
                <button className="auth-secondary-btn posting-locked-btn" type="button" onClick={openVerifyAccount}>
                  Request verification
                </button>
              </section>
            )}
            <section className="card feed-section">
              <div className="feed-posts-section">
                {postsLoading && <p className="subtitle">Loading posts…</p>}
                {!postsLoading && posts.length === 0 && <p className="subtitle">No posts yet. Be the first to share.</p>}
                {!postsLoading && posts.length > 0 && (
                  <div className="feed-posts-list">
                    {posts.map((post) => (
                      <PostCard
                        key={post._id}
                        post={post}
                        currentUserId={currentUser.id}
                        onAuthorClick={openProfile}
                        onTopicClick={openTopic}
                        onDelete={onDeletePost}
                        onEdit={onEditPost}
                        onLike={onLikePost}
                        onComment={onCommentPost}
                        onOpenComments={onOpenPostComments}
                        onOpenPost={openPost}
                        onVote={onVotePoll}
                        onShare={onSharePost}
                        pollVoteLoadingId={pollVoteLoadingId}
                        usersByUsername={usersByUsername}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
            {postError && <p className="error">{postError}</p>}
          </section>
        )}

        {currentUser && route.name === "search" && (
          <section className="search-page">
            <section className="card search-card">
              <h1 className="section-title search-title">Search</h1>
              <p className="subtitle search-copy">Find people and topics across Truly.</p>
              <form className="search-form" onSubmit={onSearchSubmit}>
                <input
                  className="single-line-input search-input"
                  type="text"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search people or topics"
                />
                <button className="secondary-btn" type="submit" disabled={searchLoading}>
                  {searchLoading ? "Searching..." : "Search"}
                </button>
              </form>
            </section>

            {searchError && <p className="error">{searchError}</p>}

            {!searchHasRun && <p className="subtitle">Start typing a person name, username, email, or topic.</p>}

            {searchHasRun && !searchLoading && !searchError && (
              <section className="card search-results-card">
                <div className="search-results-block">
                  <h2 className="section-title search-results-title">People</h2>
                  {searchResults.users.length === 0 ? (
                    <p className="subtitle">No people found.</p>
                  ) : (
                    <div className="search-results-list">
                      {searchResults.users.map((user) => (
                        <button
                          key={user.id}
                          className="search-result-row"
                          type="button"
                          onClick={() => openProfile(user.id)}
                        >
                          <div className="search-result-main">
                            <span className="search-result-title search-result-user-name">{user.name}</span>
                            <span className="search-result-subtitle search-result-user-handle">@{user.username}</span>
                          </div>
                          <span className="search-result-meta">{user.status}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="search-results-block">
                  <h2 className="section-title search-results-title">Topics</h2>
                  {searchResults.topics.length === 0 ? (
                    <p className="subtitle">No topics found.</p>
                  ) : (
                    <div className="search-results-list">
                      {searchResults.topics.map((topic) => (
                        <button key={topic.topic} className="search-result-row" type="button" onClick={() => openTopic(topic.topic)}>
                          <div className="search-result-main">
                            <span className="search-result-title">{topic.topic}</span>
                            <span className="search-result-subtitle">
                              Last activity {formatDate(topic.lastPostedAt, { month: "short", day: "numeric", year: "numeric" })}
                            </span>
                          </div>
                          <span className="search-result-meta">
                            {topic.postCount} post{topic.postCount === 1 ? "" : "s"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}
          </section>
        )}

        {currentUser && route.name === "topic" && (
          <section className="feed">
            <section className="card feed-section">
              <div className="feed-posts-section">
                <h1 className="section-title">{route.topic}</h1>
                {topicPostsLoading && <p className="subtitle">Loading posts…</p>}
                {topicPostsError && <p className="error">{topicPostsError}</p>}
                {!topicPostsLoading && !topicPostsError && topicPosts.length === 0 && (
                  <p className="subtitle">No posts found for this topic.</p>
                )}
                {!topicPostsLoading && !topicPostsError && topicPosts.length > 0 && (
                  <div className="feed-posts-list">
                    {topicPosts.map((post) => (
                      <PostCard
                        key={post._id}
                        post={post}
                        currentUserId={currentUser.id}
                        onAuthorClick={openProfile}
                        onTopicClick={openTopic}
                        onDelete={onDeletePost}
                        onEdit={onEditPost}
                        onLike={onLikePost}
                        onComment={onCommentPost}
                        onOpenComments={onOpenPostComments}
                        onOpenPost={openPost}
                        onVote={onVotePoll}
                        onShare={onSharePost}
                        pollVoteLoadingId={pollVoteLoadingId}
                        usersByUsername={usersByUsername}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
          </section>
        )}

        {currentUser && route.name === "post" && (
          <section className="post-detail-route">
            <div className="page-header-row post-detail-header-row">{renderBackToFeedButton()}</div>
            {postDetailLoading && !postDetail && <p className="subtitle">Loading post…</p>}
            {postDetailError && <p className="error">{postDetailError}</p>}
            {postDetail && (
              <>
                {postDetailLoading && <p className="subtitle">Refreshing post…</p>}
              <PostDetailPage
                post={postDetail}
                currentUserId={currentUser.id}
                onAuthorClick={openProfile}
                onTopicClick={openTopic}
                onLike={onLikePost}
                onComment={onCommentPost}
                onOpenComments={onOpenPostComments}
                onShare={onSharePost}
                onVote={onVotePoll}
                pollVoteLoadingId={pollVoteLoadingId}
                usersByUsername={usersByUsername}
              />
              </>
            )}
          </section>
        )}

        {currentUser && route.name === "verify-account" && (
          <section className="auth-page verify-account-page">
            <section className="card auth-card verify-account-card">
              <div className="page-header-row">
                <button className="back-link" type="button" onClick={() => openProfile(currentUser.id)}>
                  Back to profile
                </button>
              </div>
              <h1 className="auth-title">Verify account</h1>
              <p className="subtitle">Are you a politician or aspire to be? Verify your account</p>
              <button
                className="auth-submit-btn"
                type="button"
                onClick={onRequestVerification}
                disabled={verificationLoading || verificationAlreadyRequested}
              >
                {verificationLoading
                  ? "Sending request..."
                  : verificationAlreadyRequested
                    ? "Verification requested"
                    : "Ask verification"}
              </button>
              {verificationError && <p className="error">{verificationError}</p>}
              {verificationMessage && <p className="success">{verificationMessage}</p>}
            </section>
          </section>
        )}

        {currentUser && route.name === "profile" && (
          <section className="profile-page">
            {profileLoading && <p className="subtitle">Loading profile…</p>}
            {profileError && <p className="error">{profileError}</p>}

            {profileData && (
              <>
                <section className="card profile-section">
                  <div className="profile-hero">
                  <div className="profile-hero-main">
                    <Avatar user={profileData.user} className="profile-photo" fallbackClassName="profile-badge" />
                    <div>
                      <h1 className="profile-page-title">{profileData.user.name}</h1>
                    </div>
                  </div>
                  <div className="profile-stats-text">
                    <p className="profile-stat-text">
                      <strong>Posts:</strong> {profileData.stats.postCount}
                    </p>
                    <p className="profile-stat-text">
                      <strong>Followers:</strong> {profileData.stats.followerCount || 0}
                    </p>
                    <p className="profile-stat-text">
                      <strong>Member since:</strong>{" "}
                      {formatDate(profileData.user.createdAt, {
                        year: "numeric",
                        month: "long",
                        day: "numeric"
                      })}
                    </p>
                  </div>
                  </div>

                  {viewingOwnProfile && (
                    <div className="profile-inline-actions">
                      <button className="auth-secondary-btn profile-inline-action-button" type="button" onClick={openProfileEdit}>
                        Edit Profile
                      </button>
                      <button className="auth-submit-btn profile-inline-action-button" type="button" onClick={openVerifyAccount}>
                        Get Verified
                      </button>
                    </div>
                  )}

                  {!viewingOwnProfile && (
                    <div className="profile-inline-actions">
                      <button
                        className={`auth-submit-btn profile-inline-action-button${profileData.stats?.isFollowedByViewer ? " is-secondary" : ""}`}
                        type="button"
                        onClick={onToggleProfileFollow}
                        disabled={profileFollowLoading}
                      >
                        {profileFollowLoading
                          ? "Updating..."
                          : profileData.stats?.isFollowedByViewer
                            ? "Unfollow"
                            : "Follow"}
                      </button>
                    </div>
                  )}

                  {profileFollowError && <p className="error">{profileFollowError}</p>}

                  <div className="profile-posts-section">
                    <h2 className="section-title profile-posts-title">
                      {viewingOwnProfile ? "Your posts" : `Posts by ${profileData.user.name}`}
                    </h2>
                    {profileData.posts.length === 0 && (
                      <p className="subtitle">No posts published yet.</p>
                    )}
                    <div className="profile-posts-list">
                      {profileData.posts.map((post) => (
                        <PostCard
                          key={post._id}
                          post={post}
                          currentUserId={currentUser.id}
                          onAuthorClick={openProfile}
                          onTopicClick={openTopic}
                          onDelete={onDeletePost}
                          onEdit={onEditPost}
                          onLike={onLikePost}
                          onComment={onCommentPost}
                          onOpenComments={onOpenPostComments}
                          onOpenPost={openPost}
                          onVote={onVotePoll}
                          onShare={onSharePost}
                          pollVoteLoadingId={pollVoteLoadingId}
                          fallbackAuthorName={profileData.user.name}
                          usersByUsername={usersByUsername}
                        />
                      ))}
                    </div>
                  </div>
                </section>

                {profileSaveMessage && <p className="success">{profileSaveMessage}</p>}

                {postError && <p className="error">{postError}</p>}
              </>
            )}
          </section>
        )}

        </div>

        {currentUser && isComposerModalOpen && (
          <ComposerModal
            title={composerTitle}
            ariaLabel={composerTitle}
            headerContent={
              <div className="composer-mode-switch" role="tablist" aria-label="Create content type">
                <button
                  className={`composer-mode-button${composerMode === "what" ? " is-active" : ""}`}
                  type="button"
                  onClick={() => changeComposerMode("what")}
                  aria-pressed={composerMode === "what"}
                >
                  What
                </button>
                <button
                  className={`composer-mode-button${composerMode === "why" ? " is-active" : ""}`}
                  type="button"
                  onClick={() => changeComposerMode("why")}
                  aria-pressed={composerMode === "why"}
                >
                  Why
                </button>
                <button
                  className={`composer-mode-button${composerMode === "how" ? " is-active" : ""}`}
                  type="button"
                  onClick={() => changeComposerMode("how")}
                  aria-pressed={composerMode === "how"}
                >
                  How
                </button>
              </div>
            }
            onClose={closeComposerModal}
            footer={
              canCurrentUserPost ? (
                <button
                  type="submit"
                  form={composerFormId}
                  className={`post-submit-btn${canSubmitPost ? " is-ready" : ""} post-modal-submit`}
                  disabled={postLoading || !canSubmitPost}
                >
                  {postLoading ? (editingPostId ? "Saving..." : "Posting...") : editingPostId ? "Save changes" : "Post"}
                </button>
              ) : null
            }
          >
            {!canCurrentUserPost ? (
              <section className="post-card posting-locked-card posting-locked-page-card composer-modal-card">
                <h1 className="auth-title posting-locked-title">Verification required</h1>
                <p className="subtitle posting-locked-copy">
                  Only verified profiles can publish posts. Request verification first, then come back here when your account is approved.
                </p>
                <button className="auth-submit-btn posting-locked-btn" type="button" onClick={openVerifyAccount}>
                  Request verification
                </button>
              </section>
            ) : (
              <section className="post-card composer-modal-card">
                <div className="composer-header">
                  <Avatar user={currentUser} className="avatar-photo avatar-photo-medium" fallbackClassName="composer-avatar" />
                  <div className="composer-identity">
                    <div className="composer-name-row">
                      <p className="composer-name">{currentUser.name}</p>
                      <span className="post-topic-separator">&gt;</span>
                      <div className={`composer-topic-shell${postTopicSelected ? " is-selected" : ""}`}>
                        <div className="composer-topic-ghost">
                          {postTopic ? (
                            <>
                              <span className="composer-topic-current" aria-hidden="true">{postTopic}</span>
                              {topicSuggestion && (
                                <button
                                  type="button"
                                  className="topic-suggestion-inline"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    applyTopicSuggestion(topicSuggestion);
                                  }}
                                >
                                  {topicSuggestion.slice(postTopic.length)}
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="composer-topic-placeholder" aria-hidden="true">add a topic</span>
                          )}
                        </div>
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
                      </div>
                    </div>
                    <p className="composer-handle">@{currentUser.username || currentUser.email.split("@")[0]}</p>
                  </div>
                </div>
                <form id={composerFormId} onSubmit={onPost}>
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
                        className="composer-icon-button composer-media-button"
                        onClick={() => attachmentInputRef.current?.click()}
                        aria-label="Upload media"
                        title="Upload media"
                      >
                        <ImageIcon />
                        <span className="composer-media-label">Media</span>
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
                </form>

                {postError && <p className="error">{postError}</p>}
                {postSuccessMessage && <p className="success">{postSuccessMessage}</p>}
              </section>
            )}
          </ComposerModal>
        )}

        {currentUser && viewingOwnProfile && profileEditOpen && profileData && (
          <ComposerModal
            title="Edit profile"
            ariaLabel="Edit profile"
            headerContent={
              <div className="composer-mode-switch" role="tablist" aria-label="Edit profile section">
                <button
                  className={`composer-mode-button${profileEditMode === "personal" ? " is-active" : ""}`}
                  type="button"
                  onClick={() => changeProfileEditMode("personal")}
                  aria-pressed={profileEditMode === "personal"}
                >
                  Personal info
                </button>
                <button
                  className={`composer-mode-button${profileEditMode === "security" ? " is-active" : ""}`}
                  type="button"
                  onClick={() => changeProfileEditMode("security")}
                  aria-pressed={profileEditMode === "security"}
                >
                  Security
                </button>
              </div>
            }
            onClose={closeProfileEdit}
          >
            <section className="profile-edit-card profile-edit-modal-card">
              {profileEditMode === "personal" ? (
                <form onSubmit={onProfileInfoSave} className="auth-form">
                  <div className="auth-field profile-photo-field">
                    <span className="auth-field-label">Profile photo</span>
                    <input
                      id={PROFILE_PHOTO_INPUT_ID}
                      className="file-input-hidden"
                      type="file"
                      accept="image/*"
                      onChange={onProfilePhotoChange}
                    />
                    <div className="profile-photo-editor profile-photo-editor-centered">
                      <Avatar
                        user={{
                          name: profileForm.name || currentUser.name,
                          profilePhoto: removeProfilePhoto ? null : profilePhotoDraft
                        }}
                        className="profile-photo profile-photo-preview"
                        fallbackClassName="profile-badge profile-badge-preview"
                      />
                      <div className="profile-photo-actions profile-photo-actions-centered">
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => document.getElementById(PROFILE_PHOTO_INPUT_ID)?.click()}
                        >
                          Upload photo
                        </button>
                        {(profilePhotoDraft || profileData.user.profilePhoto) && !removeProfilePhoto && (
                          <button
                            type="button"
                            className="auth-link-btn profile-remove-photo-btn"
                            onClick={() => {
                              setProfilePhotoDraft(null);
                              setRemoveProfilePhoto(true);
                            }}
                          >
                            Remove photo
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="auth-field-row auth-name-row">
                    <label className="auth-field">
                      <span className="auth-field-label">Name</span>
                      <input
                        type="text"
                        value={profileForm.name}
                        onChange={(e) => setProfileForm((prev) => ({ ...prev, name: e.target.value }))}
                        placeholder="Name"
                      />
                    </label>
                    <label className="auth-field">
                      <span className="auth-field-label">Surname</span>
                      <input
                        type="text"
                        value={profileForm.surname}
                        onChange={(e) => setProfileForm((prev) => ({ ...prev, surname: e.target.value }))}
                        placeholder="Surname"
                      />
                    </label>
                  </div>
                  <label className="auth-field">
                    <span className="auth-field-label">Job Title</span>
                    <input
                      type="text"
                      value={profileForm.jobTitle}
                      onChange={(e) => setProfileForm((prev) => ({ ...prev, jobTitle: e.target.value }))}
                      placeholder="Job Title"
                    />
                  </label>
                  <label className="auth-field">
                    <span className="auth-field-label">Birth day</span>
                    <div className="auth-birthdate-grid">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        value={profileForm.birthDay}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, birthDay: e.target.value.replace(/\D/g, "") }))
                        }
                        placeholder="DD"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        value={profileForm.birthMonth}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, birthMonth: e.target.value.replace(/\D/g, "") }))
                        }
                        placeholder="MM"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={profileForm.birthYear}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, birthYear: e.target.value.replace(/\D/g, "") }))
                        }
                        placeholder="YYYY"
                      />
                    </div>
                  </label>
                  <div className="profile-edit-actions">
                    <button
                      className="auth-submit-btn profile-inline-action-button"
                      type="submit"
                      disabled={profileSaveLoading}
                    >
                      {profileSaveLoading ? "Saving..." : "Save personal info"}
                    </button>
                    <button
                      className="auth-secondary-btn profile-inline-action-button"
                      type="button"
                      onClick={closeProfileEdit}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={onProfileSecuritySave} className="auth-form">
                  <label className="auth-field">
                    <span className="auth-field-label">Email</span>
                    <input
                      type="email"
                      value={profileForm.email}
                      onChange={(e) => setProfileForm((prev) => ({ ...prev, email: e.target.value }))}
                      placeholder="Email"
                    />
                  </label>
                  <label className="auth-field">
                    <span className="auth-field-label">New password</span>
                    <input
                      type="password"
                      value={profileForm.password}
                      onChange={(e) => setProfileForm((prev) => ({ ...prev, password: e.target.value }))}
                      placeholder="Leave blank to keep current password"
                    />
                  </label>
                  <label className="auth-field">
                    <span className="auth-field-label">Confirm new password</span>
                    <input
                      type="password"
                      value={profileForm.confirmPassword}
                      onChange={(e) => setProfileForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                      placeholder="Confirm new password"
                    />
                  </label>
                  <div className="profile-edit-actions">
                    <button
                      className="auth-submit-btn profile-inline-action-button"
                      type="submit"
                      disabled={profileSaveLoading}
                    >
                      {profileSaveLoading ? "Saving..." : "Save security"}
                    </button>
                    <button
                      className="auth-secondary-btn profile-inline-action-button"
                      type="button"
                      onClick={closeProfileEdit}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              {profileSaveMessage && <p className="success">{profileSaveMessage}</p>}
              {profileSaveError && <p className="error">{profileSaveError}</p>}
            </section>
          </ComposerModal>
        )}
      </main>
    </>
  );
}

export default App;
