import mongoose from "mongoose";

const PostSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    content: { type: String, required: true },
    topic: { type: String, trim: true, default: "" },
    sourceUrl: { type: String, default: "" },
    sources: [{ type: String, trim: true }],
    attachment: {
      kind: {
        type: String,
        enum: ["image", "video"],
        default: undefined
      },
      mimeType: { type: String, default: "" },
      name: { type: String, default: "" },
      dataUrl: { type: String, default: "" }
    },
    poll: {
      question: { type: String, default: "" },
      options: [{ type: String, trim: true }],
      votes: [
        {
          userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
          optionIndex: { type: Number, required: true, min: 0 }
        }
      ]
    },
    likes: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    comments: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        content: { type: String, required: true, trim: true },
        createdAt: { type: Date, default: Date.now }
      }
    ],
    shareCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["pending", "checked", "rejected"],
      default: "pending"
    },
    factCheckResult: { type: String, default: "" }
  },
  { timestamps: true }
);

PostSchema.index({ createdAt: -1 });
PostSchema.index({ userId: 1, createdAt: -1 });

export const Post = mongoose.model("Post", PostSchema);
