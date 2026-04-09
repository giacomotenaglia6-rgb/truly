import mongoose from "mongoose";

const PostSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    content: { type: String, required: true },
    sourceUrl: { type: String, default: "" },
    status: {
      type: String,
      enum: ["pending", "checked", "rejected"],
      default: "pending"
    },
    factCheckResult: { type: String, default: "" }
  },
  { timestamps: true }
);

export const Post = mongoose.model("Post", PostSchema);
