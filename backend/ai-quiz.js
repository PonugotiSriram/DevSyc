import axios from "axios";
import * as dotenv from "dotenv";
import { jsonrepair } from "jsonrepair";
dotenv.config();

export async function generateQuiz(subjects, difficulty) {
  const apiKey = (process.env.GROQ_API_KEY || process.env.ApiKey || "").trim();
  const groqModel = (
    process.env.GROQ_MODEL || "llama-3.3-70b-versatile"
  ).trim();

  if (!apiKey) {
    throw new Error("Missing Groq API key (set GROQ_API_KEY or ApiKey in backend/.env)");
  }

  const normalizedSubjects = Array.isArray(subjects)
    ? subjects.map((s) => String(s).trim()).filter(Boolean).join(", ")
    : String(subjects || "").trim();

  const prompt = `You are a technical interviewer. Generate 5 multiple-choice questions for:
Subject: ${normalizedSubjects || "Java OOP"}
Difficulty: ${difficulty || "Medium"}

Return ONLY a pure JSON array of 5 objects with no extra text or markdown:
[
  {
    "question": "question text",
    "options": ["opt1", "opt2", "opt3", "opt4"],
    "correctOption": 0,
    "explanation": "why this is correct"
  }
]`;

  try {
    const res = await axios.post(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        model: groqModel,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.3,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 15000,
      }
    );

    let raw = res.data.choices[0]?.message?.content || "";
    raw = raw.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
    const parsed = JSON.parse(jsonrepair(raw));
    const questions = Array.isArray(parsed) ? parsed : (parsed.questions || []);

    if (!questions.length) throw new Error("Empty questions array returned");
    return questions;
  } catch (err) {
    const apiError = err.response?.data || err.message;
    console.error("Groq API Error:", {
      model: groqModel,
      status: err.response?.status,
      error: apiError,
    });
    const detail =
      typeof apiError === "string"
        ? apiError
        : apiError?.error?.message || err.message || "Unknown Groq API error";
    throw new Error(detail);
  }
}
