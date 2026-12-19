import mongoose from "mongoose";

const resultSchema = new mongoose.Schema(
  {
    userId: String,
    roomCode: String,
    score: Number,
    totalQuestions: Number,
    answers: Array, // Store selected answers and correctness
  },
  { timestamps: true }
);

const Result = mongoose.model("Result", resultSchema);
export default Result;
