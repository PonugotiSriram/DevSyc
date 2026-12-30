import mongoose from "mongoose";

const answerEntrySchema = new mongoose.Schema(
  {
    questionIndex: { type: Number, required: true },
    selectedAnswer: { type: Number, default: null },
    correctAnswer: { type: Number, default: null },
    isCorrect: { type: Boolean, default: false },
    topic: { type: String, default: "" },
    type: { type: String, default: "mcq" },
    timeSpentSeconds: { type: Number, default: 0 },
  },
  { _id: false }
);

const resultSchema = new mongoose.Schema(
  {
    userId: { type: String, default: "" },
    userName: { type: String, default: "" },
    roomCode: { type: String, default: "" },
    score: { type: Number, default: 0 },
    totalQuestions: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    accuracy: { type: Number, default: 0 },
    timeTakenSeconds: { type: Number, default: 0 },
    answers: {
      type: [answerEntrySchema],
      default: [],
    },
    aiReport: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true }
);

const Result = mongoose.model("Result", resultSchema);
export default Result;
