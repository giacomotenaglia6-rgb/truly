import { Router } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { config } from "../../core/config.js";
import { runFactCheck } from "../../services/factCheckService.js";
import { sendPasswordResetEmail } from "../../services/passwordResetMailer.js";
import { User } from "../../models/User.js";
import { Post } from "../../models/Post.js";
import { RagDocument } from "../../models/RagDocument.js";

const router = Router();
const adminLoginAttempts = new Map();

function getAdminSessionTtlMs() {
  return Math.max(1, config.adminSessionTtlHours) * 60 * 60 * 1000;
}

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];

  if (typeof options.maxAge === "number") {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }

  parts.push(`Path=${options.path || "/"}`);

  if (options.httpOnly !== false) {
    parts.push("HttpOnly");
  }

  if (options.sameSite) {
    parts.push(`SameSite=${options.sameSite}`);
  }

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

function parseCookies(headerValue) {
  return String(headerValue || "")
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce((accumulator, entry) => {
      const separatorIndex = entry.indexOf("=");
      if (separatorIndex <= 0) {
        return accumulator;
      }

      const key = entry.slice(0, separatorIndex).trim();
      const value = entry.slice(separatorIndex + 1).trim();
      accumulator[key] = decodeURIComponent(value);
      return accumulator;
    }, {});
}

function getRequestIp(req) {
  const forwarded = req.headers["x-forwarded-for"];

  if (Array.isArray(forwarded) && forwarded[0]) {
    return String(forwarded[0]).trim();
  }

  if (typeof forwarded === "string" && forwarded) {
    return forwarded.split(",")[0].trim();
  }

  return String(req.socket?.remoteAddress || "unknown").trim();
}

function getAdminLoginRateLimitKey(req, email) {
  return `${getRequestIp(req)}:${String(email || "").trim().toLowerCase()}`;
}

function pruneAdminLoginAttempts() {
  const now = Date.now();

  for (const [key, value] of adminLoginAttempts.entries()) {
    if (!value || value.expiresAt <= now) {
      adminLoginAttempts.delete(key);
    }
  }
}

function getAdminLoginLockMessage(entry) {
  const waitMinutes = Math.max(1, Math.ceil((entry.expiresAt - Date.now()) / (60 * 1000)));
  return `Too many failed admin login attempts. Try again in ${waitMinutes} minute${waitMinutes === 1 ? "" : "s"}.`;
}

function recordAdminLoginFailure(key) {
  pruneAdminLoginAttempts();

  const windowMs = Math.max(1, config.adminLoginWindowMinutes) * 60 * 1000;
  const nextEntry = adminLoginAttempts.get(key) || { count: 0, expiresAt: Date.now() + windowMs };

  nextEntry.count += 1;
  nextEntry.expiresAt = Date.now() + windowMs;
  adminLoginAttempts.set(key, nextEntry);

  return nextEntry;
}

function clearAdminLoginFailures(key) {
  adminLoginAttempts.delete(key);
}

function clearAdminSessionCookie(res) {
  res.append(
    "Set-Cookie",
    serializeCookie(config.adminSessionCookieName, "", {
      maxAge: 0,
      path: "/",
      sameSite: "Strict",
      secure: config.nodeEnv === "production"
    })
  );
}

function setAdminSessionCookie(res, token) {
  res.append(
    "Set-Cookie",
    serializeCookie(config.adminSessionCookieName, token, {
      maxAge: Math.floor(getAdminSessionTtlMs() / 1000),
      path: "/",
      sameSite: "Strict",
      secure: config.nodeEnv === "production"
    })
  );
}

function serializeAdminSessionUser(user) {
  return {
    id: user._id,
    email: user.email,
    name: user.name,
    role: user.role || "user",
    lastLoginAt: user.adminLastLoginAt || null
  };
}

async function requireAdminSession(req, res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawSessionToken = cookies[config.adminSessionCookieName];

    if (!rawSessionToken) {
      clearAdminSessionCookie(res);
      return res.status(401).json({ error: "Admin authentication required" });
    }

    const adminUser = await User.findOne({
      role: "admin",
      adminSessionTokenHash: hashSessionToken(rawSessionToken),
      adminSessionExpiresAt: { $gt: new Date() }
    }).select("+adminSessionTokenHash +adminSessionExpiresAt");

    if (!adminUser) {
      clearAdminSessionCookie(res);
      return res.status(401).json({ error: "Admin session expired. Please log in again." });
    }

    req.adminUser = adminUser;
    return next();
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to validate admin session" });
  }
}

function buildUsername(user) {
  return String(user?.email || "")
    .split("@")[0]
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "");
}

function serializeUser(user) {
  return {
    id: user._id,
    email: user.email,
    role: user.role || "user",
    name: user.name,
    surname: user.surname || "",
    jobTitle: user.jobTitle || "",
    birthDate: user.birthDate || null,
    status: user.status || "not verified",
    profilePhoto: user.profilePhoto?.dataUrl
      ? {
          mimeType: user.profilePhoto.mimeType || "",
          name: user.profilePhoto.name || "",
          dataUrl: user.profilePhoto.dataUrl
        }
      : null,
    username: buildUsername(user),
    createdAt: user.createdAt
  };
}

function getFollowerStats(user, viewerUserId) {
  const followers = Array.isArray(user?.followers) ? user.followers.map((entry) => String(entry)) : [];
  const normalizedViewerUserId = viewerUserId ? String(viewerUserId) : "";

  return {
    followerCount: followers.length,
    isFollowedByViewer: normalizedViewerUserId ? followers.includes(normalizedViewerUserId) : false
  };
}

function serializeAdminUser(user) {
  return {
    id: user._id,
    name: user.name,
    username: buildUsername(user),
    email: user.email,
    status: user.status || "not verified",
    createdAt: user.createdAt
  };
}

function hashResetToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function normalizePostPayload({ content, topic, sourceUrl, sources, attachment, poll }) {
  const normalizedSources = Array.isArray(sources)
    ? sources.map((item) => String(item || "").trim()).filter(Boolean)
    : [];

  let normalizedAttachment;
  if (attachment) {
    const kind = attachment.kind === "video" ? "video" : attachment.kind === "image" ? "image" : null;
    const dataUrl = typeof attachment.dataUrl === "string" ? attachment.dataUrl : "";

    if (!kind || !dataUrl) {
      throw new Error("Invalid attachment payload");
    }

    normalizedAttachment = {
      kind,
      mimeType: typeof attachment.mimeType === "string" ? attachment.mimeType : "",
      name: typeof attachment.name === "string" ? attachment.name : "attachment",
      dataUrl
    };
  }

  let normalizedPoll;
  if (poll) {
    const question = typeof poll.question === "string" ? poll.question.trim() : "";
    const options = Array.isArray(poll.options)
      ? poll.options.map((item) => String(item || "").trim()).filter(Boolean)
      : [];

    if (question || options.length > 0) {
      if (options.length < 2) {
        throw new Error("Polls require at least two options");
      }

      normalizedPoll = { question, options };
    }
  }

  return {
    content: String(content || "").trim(),
    topic: typeof topic === "string" ? topic.trim() : "",
    sourceUrl: normalizedSources[0] || String(sourceUrl || "").trim(),
    sources: normalizedSources,
    attachment: normalizedAttachment,
    poll: normalizedPoll
  };
}

function serializePost(post) {
  const serializedComments = Array.isArray(post.comments)
    ? post.comments.map((comment) => ({
        id: comment._id,
        _id: comment._id,
        content: comment.content,
        createdAt: comment.createdAt,
        userId: comment.userId?._id
          ? {
              _id: comment.userId._id,
              id: comment.userId._id,
              name: comment.userId.name,
              email: comment.userId.email,
              profilePhoto: comment.userId.profilePhoto?.dataUrl
                ? {
                    mimeType: comment.userId.profilePhoto.mimeType || "",
                    name: comment.userId.profilePhoto.name || "",
                    dataUrl: comment.userId.profilePhoto.dataUrl
                  }
                : null
            }
          : comment.userId
            ? {
                _id: comment.userId,
                id: comment.userId,
                name: "",
                email: ""
              }
            : null
      }))
    : [];

  return {
    id: post._id,
    _id: post._id,
    userId: post.userId?._id
      ? {
          _id: post.userId._id,
          id: post.userId._id,
          name: post.userId.name,
          email: post.userId.email,
          profilePhoto: post.userId.profilePhoto?.dataUrl
            ? {
                mimeType: post.userId.profilePhoto.mimeType || "",
                name: post.userId.profilePhoto.name || "",
                dataUrl: post.userId.profilePhoto.dataUrl
              }
            : null
        }
      : post.userId,
    content: post.content,
    topic: post.topic,
    sourceUrl: post.sourceUrl,
    sources: post.sources,
    attachment: post.attachment,
    poll: post.poll,
    likes: Array.isArray(post.likes) ? post.likes.map((like) => String(like?._id || like)) : [],
    likeCount: Array.isArray(post.likes) ? post.likes.length : 0,
    comments: serializedComments,
    commentCount: serializedComments.length,
    shareCount: Number(post.shareCount || 0),
    detailsLoaded: true,
    status: post.status,
    factCheckResult: post.factCheckResult,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt
  };
}

function serializePostSummary(post) {
  return {
    id: post._id,
    _id: post._id,
    userId: post.userId?._id
      ? {
          _id: post.userId._id,
          id: post.userId._id,
          name: post.userId.name,
          email: post.userId.email,
          profilePhoto: post.userId.profilePhoto?.dataUrl
            ? {
                mimeType: post.userId.profilePhoto.mimeType || "",
                name: post.userId.profilePhoto.name || "",
                dataUrl: post.userId.profilePhoto.dataUrl
              }
            : null
        }
      : post.userId,
    content: post.content,
    topic: post.topic,
    sourceUrl: post.sourceUrl,
    sources: post.sources,
    attachment: post.attachment?.kind
      ? {
          kind: post.attachment.kind,
          mimeType: post.attachment.mimeType,
          name: post.attachment.name
        }
      : undefined,
    poll: post.poll,
    likes: Array.isArray(post.likes) ? post.likes.map((like) => String(like?._id || like)) : [],
    likeCount: Array.isArray(post.likes) ? post.likes.length : 0,
    commentCount: Array.isArray(post.comments) ? post.comments.length : 0,
    shareCount: Number(post.shareCount || 0),
    detailsLoaded: false,
    status: post.status,
    factCheckResult: post.factCheckResult,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt
  };
}

function applyPostPopulation(query) {
  return query
    .populate("userId", "name email profilePhoto")
    .populate("comments.userId", "name email profilePhoto");
}

function applyPostSummaryPopulation(query) {
  return query.populate("userId", "name email profilePhoto");
}

function shouldSkipFactCheck(topic) {
  return String(topic || "").trim().toLowerCase() === "personal opinion";
}

function normalizeProfilePhoto(profilePhoto) {
  if (!profilePhoto) {
    return null;
  }

  const dataUrl = typeof profilePhoto.dataUrl === "string" ? profilePhoto.dataUrl : "";
  const mimeType = typeof profilePhoto.mimeType === "string" ? profilePhoto.mimeType : "";

  if (!dataUrl) {
    return null;
  }

  if (!mimeType.startsWith("image/")) {
    throw new Error("Profile photo must be an image file");
  }

  return {
    mimeType,
    name: typeof profilePhoto.name === "string" ? profilePhoto.name : "profile-photo",
    dataUrl
  };
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildExactEmailMatcher(email) {
  return new RegExp(`^${escapeRegex(String(email || "").trim().toLowerCase())}$`, "i");
}

function resolveDevQuickResetUser(users, identifier) {
  const normalizedIdentifier = String(identifier || "").trim().toLowerCase();

  if (!normalizedIdentifier) {
    return { user: null, ambiguous: false };
  }

  const exactMatch = users.find((user) => {
    const email = String(user.email || "").trim().toLowerCase();
    const username = buildUsername(user);
    const fullName = String(user.name || "").trim().toLowerCase();

    return (
      email === normalizedIdentifier ||
      username === normalizedIdentifier ||
      fullName === normalizedIdentifier
    );
  });

  if (exactMatch) {
    return { user: exactMatch, ambiguous: false };
  }

  const partialMatches = users.filter((user) => {
    const fullName = String(user.name || "").trim().toLowerCase();
    return fullName.includes(normalizedIdentifier);
  });

  if (partialMatches.length === 1) {
    return { user: partialMatches[0], ambiguous: false };
  }

  return { user: null, ambiguous: partialMatches.length > 1 };
}

async function ensureVerifiedPostingUser(userId) {
  const user = await User.findById(userId).lean();

  if (!user) {
    return { error: { status: 404, message: "User not found" } };
  }

  if (String(user.status || "").trim().toLowerCase() !== "verified") {
    return { error: { status: 403, message: "Only verified profiles can publish posts" } };
  }

  return { user };
}

router.get("/health", (_req, res) => {
  res.json({ ok: true, service: "api", version: "v1" });
});

router.post("/auth/signup", async (req, res) => {
  try {
    const { email, name, surname, birthDate, password } = req.body;

    if (!email || !name || !surname || !birthDate || !password) {
      return res
        .status(400)
        .json({ error: "'email', 'name', 'surname', 'birthDate', and 'password' are required" });
    }

    const normalizedBirthDate = new Date(birthDate);
    if (Number.isNaN(normalizedBirthDate.getTime())) {
      return res.status(400).json({ error: "'birthDate' must be a valid date" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existingUser = await User.findOne({ email: buildExactEmailMatcher(normalizedEmail) }).lean();
    if (existingUser) {
      return res.status(409).json({ error: "User already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const fullName = `${String(name).trim()} ${String(surname).trim()}`.trim();
    const user = await User.create({
      email: normalizedEmail,
      role: normalizedEmail === config.adminEmail ? "admin" : "user",
      name: fullName,
      surname: String(surname).trim(),
      birthDate: normalizedBirthDate,
      status: "not verified",
      passwordHash
    });

    return res.status(201).json({
      message: "User created",
      user: serializeUser(user)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to sign up" });
  }
});

router.post("/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "'email' and 'password' are required" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: buildExactEmailMatcher(normalizedEmail) }).select("+passwordHash");
    if (!user) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    return res.json({
      message: "Login successful",
      user: serializeUser(user)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to log in" });
  }
});

router.post("/admin/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "'email' and 'password' are required" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const rateLimitKey = getAdminLoginRateLimitKey(req, normalizedEmail);
    const currentEntry = adminLoginAttempts.get(rateLimitKey);

    if (currentEntry && currentEntry.count >= Math.max(1, config.adminLoginMaxAttempts) && currentEntry.expiresAt > Date.now()) {
      return res.status(429).json({ error: getAdminLoginLockMessage(currentEntry) });
    }

    const user = await User.findOne({ email: buildExactEmailMatcher(normalizedEmail) }).select(
      "+passwordHash +adminSessionTokenHash +adminSessionExpiresAt"
    );

    const isValidPassword = user ? await bcrypt.compare(String(password), user.passwordHash) : false;
    if (!user || user.role !== "admin" || !isValidPassword) {
      const nextEntry = recordAdminLoginFailure(rateLimitKey);
      if (nextEntry.count >= Math.max(1, config.adminLoginMaxAttempts)) {
        return res.status(429).json({ error: getAdminLoginLockMessage(nextEntry) });
      }

      return res.status(401).json({ error: "Invalid admin credentials" });
    }

    clearAdminLoginFailures(rateLimitKey);

    const rawSessionToken = crypto.randomBytes(48).toString("hex");
    user.adminSessionTokenHash = hashSessionToken(rawSessionToken);
    user.adminSessionExpiresAt = new Date(Date.now() + getAdminSessionTtlMs());
    user.adminLastLoginAt = new Date();
    user.adminLastLoginIp = getRequestIp(req);
    await user.save();

    setAdminSessionCookie(res, rawSessionToken);

    return res.json({
      message: "Admin login successful",
      user: serializeAdminSessionUser(user)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to log in as admin" });
  }
});

router.get("/admin/auth/me", requireAdminSession, async (req, res) => {
  return res.json({ user: serializeAdminSessionUser(req.adminUser) });
});

router.post("/admin/auth/logout", async (req, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawSessionToken = cookies[config.adminSessionCookieName];

    if (rawSessionToken) {
      const user = await User.findOne({
        role: "admin",
        adminSessionTokenHash: hashSessionToken(rawSessionToken)
      }).select("+adminSessionTokenHash +adminSessionExpiresAt");

      if (user) {
        user.adminSessionTokenHash = "";
        user.adminSessionExpiresAt = null;
        await user.save();
      }
    }

    clearAdminSessionCookie(res);
    return res.json({ message: "Admin logout successful" });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to log out admin" });
  }
});

router.post("/auth/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ error: "'email' is required" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: buildExactEmailMatcher(normalizedEmail) });

    if (!user) {
      return res.json({
        message: "If an account with that email exists, a recovery email has been sent."
      });
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    user.resetPasswordTokenHash = hashResetToken(rawToken);
    user.resetPasswordExpiresAt = new Date(Date.now() + config.resetPasswordTtlMinutes * 60 * 1000);
    await user.save();

    const resetUrl = `${config.webBaseUrl}/#/reset-password/${rawToken}`;
    const delivery = await sendPasswordResetEmail({
      email: user.email,
      name: user.name,
      resetUrl
    });

    return res.json({
      message: "If an account with that email exists, a recovery email has been sent.",
      devResetUrl: config.nodeEnv !== "production" ? delivery.preview : undefined
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to start password recovery" });
  }
});

router.post("/auth/dev/quick-reset-password", async (req, res) => {
  try {
    if (config.nodeEnv === "production") {
      return res.status(403).json({ error: "This endpoint is only available in development" });
    }

    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "'email' and 'password' are required" });
    }

    if (String(password).length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters long" });
    }

    const users = await User.find().select(
      "+passwordHash +resetPasswordTokenHash +resetPasswordExpiresAt"
    );

    const lookup = resolveDevQuickResetUser(users, email);

    if (lookup.ambiguous) {
      return res.status(409).json({ error: "Multiple users match that value. Use the full email address." });
    }

    const user = lookup.user;

    if (!user) {
      return res.status(404).json({ error: "No account found for that email, username, or name" });
    }

    user.passwordHash = await bcrypt.hash(String(password), 10);
    user.resetPasswordTokenHash = "";
    user.resetPasswordExpiresAt = null;
    await user.save();

    return res.json({ message: "Password updated successfully for development mode" });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to reset password in development mode" });
  }
});

router.post("/auth/reset-password", async (req, res) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ error: "'token' and 'password' are required" });
    }

    if (String(password).length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters long" });
    }

    const tokenHash = hashResetToken(String(token));
    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() }
    }).select("+passwordHash +resetPasswordTokenHash +resetPasswordExpiresAt");

    if (!user) {
      return res.status(400).json({ error: "Reset link is invalid or has expired" });
    }

    user.passwordHash = await bcrypt.hash(String(password), 10);
    user.resetPasswordTokenHash = "";
    user.resetPasswordExpiresAt = null;
    await user.save();

    return res.json({ message: "Password updated successfully" });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to reset password" });
  }
});

router.get("/users", async (_req, res) => {
  try {
    const users = await User.find().sort({ name: 1 }).lean();
    return res.json(users.map(serializeUser));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch users" });
  }
});

router.get("/search", async (req, res) => {
  try {
    const rawQuery = String(req.query.q || "").trim();

    if (!rawQuery) {
      return res.json({ users: [], topics: [] });
    }

    const normalizedQuery = escapeRegex(rawQuery);
    const queryRegex = new RegExp(normalizedQuery, "i");

    const users = await User.find({
      $or: [{ name: queryRegex }, { email: queryRegex }]
    })
      .sort({ name: 1 })
      .limit(8)
      .lean();

    const topics = await Post.aggregate([
      {
        $project: {
          topic: { $trim: { input: { $ifNull: ["$topic", ""] } } },
          createdAt: 1
        }
      },
      {
        $match: {
          topic: { $ne: "", $regex: queryRegex }
        }
      },
      {
        $group: {
          _id: "$topic",
          postCount: { $sum: 1 },
          lastPostedAt: { $max: "$createdAt" }
        }
      },
      {
        $sort: { postCount: -1, lastPostedAt: -1, _id: 1 }
      },
      {
        $limit: 8
      }
    ]);

    return res.json({
      users: users.map((user) => serializeUser(user)),
      topics: topics.map((topic) => ({
        topic: topic._id,
        postCount: topic.postCount,
        lastPostedAt: topic.lastPostedAt
      }))
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to search" });
  }
});

router.get("/admin/users", requireAdminSession, async (_req, res) => {
  try {
    const users = await User.find().sort({ createdAt: -1 }).lean();
    const serializedUsers = users.map(serializeAdminUser);

    return res.json({
      users: serializedUsers,
      summary: {
        totalUsers: serializedUsers.length,
        pendingUsers: serializedUsers.filter((user) => user.status === "pending").length,
        verifiedUsers: serializedUsers.filter((user) => user.status === "verified").length
      }
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch admin users" });
  }
});

router.get("/users/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const viewerUserId = typeof req.query?.viewerUserId === "string" ? req.query.viewerUserId.trim() : "";

    const user = await User.findById(userId).lean();
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const followerStats = getFollowerStats(user, viewerUserId);

    const posts = await applyPostPopulation(Post.find({ userId }))
      .sort({ createdAt: -1 })
      .lean();

    return res.json({
      user: serializeUser(user),
      stats: {
        postCount: posts.length,
        followerCount: followerStats.followerCount,
        isFollowedByViewer: followerStats.isFollowedByViewer
      },
      posts: posts.map((post) => serializePost(post))
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch user profile" });
  }
});

router.post("/users/:userId/followers", async (req, res) => {
  try {
    const { userId } = req.params;
    const { followerUserId } = req.body;

    if (!followerUserId) {
      return res.status(400).json({ error: "'followerUserId' is required" });
    }

    if (String(followerUserId) === String(userId)) {
      return res.status(400).json({ error: "You cannot follow your own profile" });
    }

    const [user, follower] = await Promise.all([User.findById(userId), User.findById(followerUserId)]);

    if (!user || !follower) {
      return res.status(404).json({ error: "User not found" });
    }

    const followerId = String(follower._id);
    const followerIndex = Array.isArray(user.followers)
      ? user.followers.findIndex((entry) => String(entry) === followerId)
      : -1;

    let isFollowing;
    if (followerIndex >= 0) {
      user.followers.splice(followerIndex, 1);
      isFollowing = false;
    } else {
      user.followers.push(follower._id);
      isFollowing = true;
    }

    await user.save();

    return res.json({
      message: isFollowing ? "Profile followed" : "Profile unfollowed",
      stats: {
        followerCount: Array.isArray(user.followers) ? user.followers.length : 0,
        isFollowedByViewer: isFollowing
      }
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to update follow status" });
  }
});

router.put("/users/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const { requesterUserId, email, name, surname, jobTitle, birthDate, password, profilePhoto, removeProfilePhoto } = req.body;

    if (!requesterUserId || String(requesterUserId) !== String(userId)) {
      return res.status(403).json({ error: "You can only edit your own profile" });
    }

    if (!email || !name || !surname || !birthDate) {
      return res.status(400).json({ error: "'email', 'name', 'surname', and 'birthDate' are required" });
    }

    const normalizedBirthDate = new Date(birthDate);
    if (Number.isNaN(normalizedBirthDate.getTime())) {
      return res.status(400).json({ error: "'birthDate' must be a valid date" });
    }

    const user = await User.findById(userId).select("+passwordHash");
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existingUser = await User.findOne({
      email: buildExactEmailMatcher(normalizedEmail),
      _id: { $ne: userId }
    }).lean();
    if (existingUser) {
      return res.status(409).json({ error: "Another user already uses this email" });
    }

    let normalizedProfilePhoto;
    try {
      normalizedProfilePhoto = normalizeProfilePhoto(profilePhoto);
    } catch (error) {
      return res.status(400).json({ error: error.message || "Invalid profile photo" });
    }

    user.email = normalizedEmail;
    user.name = `${String(name).trim()} ${String(surname).trim()}`.trim();
    user.surname = String(surname).trim();
    user.jobTitle = String(jobTitle || "").trim();
    user.birthDate = normalizedBirthDate;

    if (removeProfilePhoto) {
      user.profilePhoto = { mimeType: "", name: "", dataUrl: "" };
    } else if (normalizedProfilePhoto) {
      user.profilePhoto = normalizedProfilePhoto;
    }

    if (password) {
      if (String(password).length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters long" });
      }

      user.passwordHash = await bcrypt.hash(String(password), 10);
    }

    await user.save();

    return res.json({
      message: "Profile updated",
      user: serializeUser(user)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to update profile" });
  }
});

router.post("/users/:userId/verify-request", async (req, res) => {
  try {
    const { userId } = req.params;
    const { requesterUserId } = req.body;

    if (!requesterUserId || String(requesterUserId) !== String(userId)) {
      return res.status(403).json({ error: "You can only request verification for your own account" });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    user.status = "pending";
    await user.save();

    return res.json({
      message: "The request has been forwarded, in few minutes, the team will check.",
      user: serializeUser(user)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to request verification" });
  }
});

router.put("/admin/users/:userId/verify", requireAdminSession, async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    user.status = "verified";
  user.verifiedAt = new Date();
  user.verifiedBy = req.adminUser._id;
    await user.save();

    return res.json({
      message: "User verified",
      user: serializeAdminUser(user)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to verify user" });
  }
});


router.post("/users", async (req, res) => {
  try {
    const { email, name, password } = req.body;
    if (!email || !name) {
      return res.status(400).json({ error: "'email' and 'name' are required" });
    }

    const passwordHash = await bcrypt.hash(password || "changeme123", 10);
    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.create({
      email: normalizedEmail,
      role: normalizedEmail === config.adminEmail ? "admin" : "user",
      name,
      status: "not verified",
      passwordHash
    });
    return res.status(201).json({ id: user._id, email: user.email, name: user.name });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to create user" });
  }
});

router.post("/posts", async (req, res) => {
  try {
    const { userId, content, topic, sourceUrl, sources, attachment, poll } = req.body;
    if (!userId || !content) {
      return res.status(400).json({ error: "'userId' and 'content' are required" });
    }

    const postingUserResult = await ensureVerifiedPostingUser(userId);
    if (postingUserResult.error) {
      return res.status(postingUserResult.error.status).json({ error: postingUserResult.error.message });
    }

    let normalizedData;
    try {
      normalizedData = normalizePostPayload({ content, topic, sourceUrl, sources, attachment, poll });
    } catch (error) {
      return res.status(400).json({ error: error.message || "Invalid post payload" });
    }

    // Save post to MongoDB with pending status
    const post = await Post.create({
      userId,
      content: normalizedData.content,
      topic: normalizedData.topic,
      sourceUrl: normalizedData.sourceUrl,
      sources: normalizedData.sources,
      attachment: normalizedData.attachment,
      poll: normalizedData.poll,
      status: "pending"
    });

    let factCheckData = null;
    if (!shouldSkipFactCheck(normalizedData.topic)) {
      factCheckData = await runFactCheck(normalizedData.content);
    }

    // Persist the fact-check result back onto the post
    post.factCheckResult = factCheckData?.llmResponse || "";
    post.status = "checked";
    await post.save();

    return res.status(201).json({
      post: serializePost(post),
      factCheck: factCheckData
        ? {
            llmResponse: factCheckData.llmResponse,
            sources: factCheckData.sources
          }
        : null
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to create post" });
  }
});

router.put("/posts/:postId", async (req, res) => {
  try {
    const { postId } = req.params;
    const { userId, content, topic, sourceUrl, sources, attachment, poll } = req.body;

    if (!userId || !content) {
      return res.status(400).json({ error: "'userId' and 'content' are required" });
    }

    const postingUserResult = await ensureVerifiedPostingUser(userId);
    if (postingUserResult.error) {
      return res.status(postingUserResult.error.status).json({ error: postingUserResult.error.message });
    }

    const post = await Post.findById(postId);
    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    if (String(post.userId) !== String(userId)) {
      return res.status(403).json({ error: "You can only edit your own posts" });
    }

    let normalizedData;
    try {
      normalizedData = normalizePostPayload({ content, topic, sourceUrl, sources, attachment, poll });
    } catch (error) {
      return res.status(400).json({ error: error.message || "Invalid post payload" });
    }

    post.content = normalizedData.content;
    post.topic = normalizedData.topic;
    post.sourceUrl = normalizedData.sourceUrl;
    post.sources = normalizedData.sources;
    post.attachment = normalizedData.attachment;
    if (normalizedData.poll) {
      post.poll = {
        question: normalizedData.poll.question,
        options: normalizedData.poll.options,
        votes: []
      };
    } else {
      post.poll = undefined;
    }
    post.status = "pending";
    post.factCheckResult = "";

    let factCheckData = null;
    if (!shouldSkipFactCheck(normalizedData.topic)) {
      factCheckData = await runFactCheck(normalizedData.content);
    }

    post.factCheckResult = factCheckData?.llmResponse || "";
    post.status = "checked";
    await post.save();

    return res.json({
      message: "Post updated",
      post: serializePost(post),
      factCheck: factCheckData
        ? {
            llmResponse: factCheckData.llmResponse,
            sources: factCheckData.sources
          }
        : null
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to update post" });
  }
});

router.delete("/posts/:postId", async (req, res) => {
  try {
    const { postId } = req.params;
    const { userId } = req.body || {};

    if (!userId) {
      return res.status(400).json({ error: "'userId' is required" });
    }

    const post = await Post.findById(postId);
    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    if (String(post.userId) !== String(userId)) {
      return res.status(403).json({ error: "You can only delete your own posts" });
    }

    await Post.findByIdAndDelete(postId);
    return res.json({ message: "Post deleted", id: postId });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to delete post" });
  }
});

router.post("/posts/:postId/poll-votes", async (req, res) => {
  try {
    const { postId } = req.params;
    const { userId, optionIndex } = req.body;

    if (!userId || !Number.isInteger(optionIndex)) {
      return res.status(400).json({ error: "'userId' and integer 'optionIndex' are required" });
    }

    const post = await Post.findById(postId);
    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    if (!post.poll?.options?.length) {
      return res.status(400).json({ error: "This post does not have an active poll" });
    }

    if (String(post.userId) === String(userId)) {
      return res.status(403).json({ error: "You cannot vote on your own poll" });
    }

    if (optionIndex < 0 || optionIndex >= post.poll.options.length) {
      return res.status(400).json({ error: "Selected poll option is invalid" });
    }

    const existingVoteIndex = post.poll.votes.findIndex((vote) => String(vote.userId) === String(userId));
    if (existingVoteIndex >= 0) {
      if (post.poll.votes[existingVoteIndex].optionIndex === optionIndex) {
        post.poll.votes.splice(existingVoteIndex, 1);
      } else {
        post.poll.votes[existingVoteIndex].optionIndex = optionIndex;
      }
    } else {
      post.poll.votes.push({ userId, optionIndex });
    }

    await post.save();

    return res.json({
      message: "Vote recorded",
      post: serializePost(post)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to vote on poll" });
  }
});

router.post("/posts/:postId/likes", async (req, res) => {
  try {
    const { postId } = req.params;
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({ error: "'userId' is required" });
    }

    const post = await Post.findById(postId);
    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    const existingLikeIndex = Array.isArray(post.likes)
      ? post.likes.findIndex((likeUserId) => String(likeUserId) === String(userId))
      : -1;

    if (existingLikeIndex >= 0) {
      post.likes.splice(existingLikeIndex, 1);
    } else {
      post.likes.push(userId);
    }

    await post.save();

    const populatedPost = await applyPostPopulation(Post.findById(postId)).lean();

    return res.json({
      message: existingLikeIndex >= 0 ? "Like removed" : "Post liked",
      post: serializePost(populatedPost)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to update post like" });
  }
});

router.post("/posts/:postId/comments", async (req, res) => {
  try {
    const { postId } = req.params;
    const { userId, content } = req.body;

    if (!userId || !String(content || "").trim()) {
      return res.status(400).json({ error: "'userId' and 'content' are required" });
    }

    const post = await Post.findById(postId);
    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    const user = await User.findById(userId).lean();
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    post.comments.push({
      userId,
      content: String(content).trim()
    });

    await post.save();

    const populatedPost = await applyPostPopulation(Post.findById(postId)).lean();

    return res.status(201).json({
      message: "Comment added",
      post: serializePost(populatedPost)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to add comment" });
  }
});

router.post("/posts/:postId/shares", async (req, res) => {
  try {
    const { postId } = req.params;
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({ error: "'userId' is required" });
    }

    const post = await Post.findById(postId);
    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    const user = await User.findById(userId).lean();
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    post.shareCount = Number(post.shareCount || 0) + 1;
    await post.save();

    const populatedPost = await applyPostPopulation(Post.findById(postId)).lean();

    return res.json({
      message: "Share recorded",
      post: serializePost(populatedPost)
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to record share" });
  }
});

router.post("/rag-documents", async (req, res) => {
  try {
    const { title, sourceUrl, chunkText, metadata } = req.body;
    if (!title || !sourceUrl || !chunkText) {
      return res
        .status(400)
        .json({ error: "'title', 'sourceUrl', and 'chunkText' are required" });
    }

    const doc = await RagDocument.create({
      title,
      sourceUrl,
      chunkText,
      metadata: metadata || {}
    });

    return res.status(201).json(doc);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to create RAG document" });
  }
});

router.get("/posts/:postId", async (req, res) => {
  try {
    const { postId } = req.params;
    const post = await applyPostPopulation(Post.findById(postId)).lean();

    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    return res.json(serializePost(post));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch post" });
  }
});

router.get("/posts/:postId/attachment", async (req, res) => {
  try {
    const { postId } = req.params;
    const post = await Post.findById(postId).select("attachment").lean();

    if (!post) {
      return res.status(404).json({ error: "Post not found" });
    }

    if (!post.attachment?.kind || !post.attachment?.dataUrl) {
      return res.json({ attachment: null });
    }

    return res.json({
      attachment: {
        kind: post.attachment.kind,
        mimeType: post.attachment.mimeType,
        name: post.attachment.name,
        dataUrl: post.attachment.dataUrl
      }
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch post attachment" });
  }
});

router.get("/posts", async (req, res) => {
  try {
    const topic = typeof req.query?.topic === "string" ? req.query.topic.trim() : "";
    const filter = topic ? { topic: new RegExp(`^${topic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } : {};

    const posts = await applyPostSummaryPopulation(Post.find(filter))
      .sort({ createdAt: -1 })
      .lean();
    return res.json(posts.map((post) => serializePostSummary(post)));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch posts" });
  }
});

router.get("/rag-documents", async (_req, res) => {
  try {
    const docs = await RagDocument.find().sort({ createdAt: -1 }).limit(50).lean();
    return res.json(docs);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch RAG documents" });
  }
});

router.post("/fact-check", async (req, res) => {
  try {
    const { query } = req.body;

    if (!query || typeof query !== "string") {
      return res.status(400).json({ error: "'query' is required and must be a string" });
    }

    const result = await runFactCheck(query);
    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
