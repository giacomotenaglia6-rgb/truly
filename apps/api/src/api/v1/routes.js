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
    name: user.name,
    surname: user.surname || "",
    birthDate: user.birthDate || null,
    username: buildUsername(user),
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
  return {
    id: post._id,
    content: post.content,
    topic: post.topic,
    sourceUrl: post.sourceUrl,
    sources: post.sources,
    attachment: post.attachment,
    poll: post.poll,
    status: post.status,
    factCheckResult: post.factCheckResult,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt
  };
}

function shouldSkipFactCheck(topic) {
  return String(topic || "").trim().toLowerCase() === "personal opinion";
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

    const existingUser = await User.findOne({ email }).lean();
    if (existingUser) {
      return res.status(409).json({ error: "User already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const fullName = `${String(name).trim()} ${String(surname).trim()}`.trim();
    const user = await User.create({
      email,
      name: fullName,
      surname: String(surname).trim(),
      birthDate: normalizedBirthDate,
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

    const user = await User.findOne({ email }).select("+passwordHash");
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

router.post("/auth/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ error: "'email' is required" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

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

router.get("/users/:userId", async (req, res) => {
  try {
    const { userId } = req.params;

    const user = await User.findById(userId).lean();
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const posts = await Post.find({ userId })
      .populate("userId", "name email")
      .sort({ createdAt: -1 })
      .lean();

    return res.json({
      user: serializeUser(user),
      stats: {
        postCount: posts.length
      },
      posts
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to fetch user profile" });
  }
});

router.post("/users", async (req, res) => {
  try {
    const { email, name, password } = req.body;
    if (!email || !name) {
      return res.status(400).json({ error: "'email' and 'name' are required" });
    }

    const passwordHash = await bcrypt.hash(password || "changeme123", 10);
    const user = await User.create({ email, name, passwordHash });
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

router.get("/posts", async (_req, res) => {
  try {
    const posts = await Post.find()
      .populate("userId", "name email")
      .sort({ createdAt: -1 })
      .lean();
    return res.json(posts);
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
