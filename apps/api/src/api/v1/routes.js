import { Router } from "express";
import bcrypt from "bcryptjs";
import { runFactCheck } from "../../services/factCheckService.js";
import { User } from "../../models/User.js";
import { Post } from "../../models/Post.js";
import { RagDocument } from "../../models/RagDocument.js";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({ ok: true, service: "api", version: "v1" });
});

router.post("/auth/signup", async (req, res) => {
  try {
    const { email, name, password } = req.body;

    if (!email || !name || !password) {
      return res
        .status(400)
        .json({ error: "'email', 'name', and 'password' are required" });
    }

    const existingUser = await User.findOne({ email }).lean();
    if (existingUser) {
      return res.status(409).json({ error: "User already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ email, name, passwordHash });

    return res.status(201).json({
      message: "User created",
      user: { id: user._id, email: user.email, name: user.name, createdAt: user.createdAt }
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
      user: { id: user._id, email: user.email, name: user.name, createdAt: user.createdAt }
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to log in" });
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
    const { userId, content, sourceUrl } = req.body;
    if (!userId || !content) {
      return res.status(400).json({ error: "'userId' and 'content' are required" });
    }

    // Save post to MongoDB with pending status
    const post = await Post.create({ userId, content, sourceUrl: sourceUrl || "", status: "pending" });

    // Run fact-check pipeline on the post content
    const factCheckData = await runFactCheck(content);

    // Persist the fact-check result back onto the post
    post.factCheckResult = factCheckData.llmResponse || "";
    post.status = "checked";
    await post.save();

    return res.status(201).json({
      post: {
        id: post._id,
        content: post.content,
        sourceUrl: post.sourceUrl,
        status: post.status,
        createdAt: post.createdAt
      },
      factCheck: {
        llmResponse: factCheckData.llmResponse,
        sources: factCheckData.sources
      }
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to create post" });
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
