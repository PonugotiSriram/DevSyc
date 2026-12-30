import { Schema, model } from "mongoose";

const quizQuestionSchema = new Schema(
  {
    type: {
      type: String,
      enum: ["mcq", "true_false", "code_output", "find_bug"],
      default: "mcq",
    },
    topic: { type: String, default: "" },
    question: { type: String, required: true },
    codeSnippet: { type: String, default: "" },
    options: {
      type: [String],
      required: true,
      validate: (v) => Array.isArray(v) && v.length >= 2,
    },
    correctAnswer: { type: Number, required: true, min: 0 },
    explanation: { type: String, default: "" },
  },
  { _id: false }
);

const quizSchema = new Schema(
  {
    roomCode: { type: String, required: true, unique: true },
    mode: {
      type: String,
      enum: ["classic", "battle"],
      default: "classic",
    },
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard", "mixed"],
      default: "medium",
    },
    topic: { type: String, default: "" },
    durationMinutes: { type: Number, default: 10, min: 1, max: 180 },
    perQuestionSeconds: { type: Number, default: 30, min: 5, max: 300 },
    quizData: {
      type: [quizQuestionSchema],
      default: [],
    },
  },
  { timestamps: true }
);

export default model("quiz", quizSchema);
