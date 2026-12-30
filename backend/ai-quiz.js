import axios from "axios";
import * as dotenv from "dotenv";
import { jsonrepair } from "jsonrepair";
dotenv.config();

const ALLOWED_TYPES = new Set(["mcq", "true_false", "code_output", "find_bug"]);
const ALLOWED_DIFFICULTIES = new Set(["easy", "medium", "hard", "mixed"]);
const ALLOWED_COUNTS = [5, 10, 15, 20];

const TYPE_DESCRIPTIONS = {
  mcq: 'type "mcq": standard multiple-choice question with 4 options and codeSnippet ""',
  true_false:
    'type "true_false": True/False statement with options strictly ["True", "False"], correctAnswer 0 (True) or 1 (False), and codeSnippet ""',
  code_output:
    'type "code_output": ask what the given codeSnippet prints/returns, include a short multi-line codeSnippet (plain code, no markdown fences), and 4 options',
  find_bug:
    'type "find_bug": ask what the bug/issue is in the given codeSnippet, include a short multi-line codeSnippet containing a realistic bug (plain code, no markdown fences), and 4 options',
};

const normalizeCount = (value) => {
  const num = Number(value);
  if (ALLOWED_COUNTS.includes(num)) return num;
  if (Number.isFinite(num) && num > 0) {
    return ALLOWED_COUNTS.reduce((best, curr) =>
      Math.abs(curr - num) < Math.abs(best - num) ? curr : best
    );
  }
  return 5;
};

const normalizeDifficulty = (value) => {
  const clean = String(value || "").trim().toLowerCase();
  return ALLOWED_DIFFICULTIES.has(clean) ? clean : "medium";
};

const normalizeTypes = (value) => {
  const list = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : [];
  const filtered = Array.from(
    new Set(
      list
        .map((t) => String(t || "").trim().toLowerCase())
        .filter((t) => ALLOWED_TYPES.has(t))
    )
  );
  return filtered.length > 0 ? filtered : ["mcq"];
};

const sanitizeGeneratedQuestions = (rawQuestions, fallbackTopic, allowedTypes) => {
  if (!Array.isArray(rawQuestions)) return [];
  const allowedSet = new Set(allowedTypes);

  return rawQuestions
    .map((q) => {
      if (!q || typeof q !== "object") return null;

      let type = String(q.type || "").trim().toLowerCase();
      if (!ALLOWED_TYPES.has(type)) {
        type = allowedTypes[0] || "mcq";
      } else if (!allowedSet.has(type)) {
        type = allowedTypes[0] || type;
      }

      const question = typeof q.question === "string" ? q.question.trim() : "";
      if (!question) return null;

      const rawCode =
        typeof q.codeSnippet === "string"
          ? q.codeSnippet
              .replace(/^```[\w-]*\s*/i, "")
              .replace(/\s*```$/i, "")
              .trim()
          : "";

      let options = Array.isArray(q.options)
        ? q.options.map((opt) => String(opt ?? "").trim()).filter(Boolean)
        : [];

      if (type === "true_false") {
        options = ["True", "False"];
      }
      if (options.length < 2) return null;

      let correctAnswer = -1;
      const rawCorrect =
        q.correctAnswer !== undefined ? q.correctAnswer : q.correctOption;

      if (
        typeof rawCorrect === "number" &&
        Number.isInteger(rawCorrect) &&
        rawCorrect >= 0 &&
        rawCorrect < options.length
      ) {
        correctAnswer = rawCorrect;
      } else if (typeof rawCorrect === "boolean" && type === "true_false") {
        correctAnswer = rawCorrect ? 0 : 1;
      } else if (rawCorrect !== undefined && rawCorrect !== null) {
        const target = String(rawCorrect).trim();
        if (/^\d+$/.test(target)) {
          const parsedIdx = Number(target);
          if (parsedIdx >= 0 && parsedIdx < options.length) {
            correctAnswer = parsedIdx;
          }
        }
        if (correctAnswer < 0) {
          correctAnswer = options.findIndex(
            (opt) => opt.toLowerCase() === target.toLowerCase()
          );
        }
      }

      if (correctAnswer < 0 || correctAnswer >= options.length) {
        correctAnswer = 0;
      }

      const topic =
        (typeof q.topic === "string" && q.topic.trim()) ||
        fallbackTopic ||
        "General";
      const explanation =
        typeof q.explanation === "string" ? q.explanation.trim() : "";

      return {
        type,
        topic,
        question,
        codeSnippet:
          type === "code_output" || type === "find_bug" ? rawCode : rawCode,
        options,
        correctAnswer,
        explanation,
      };
    })
    .filter(Boolean);
};

export async function generateQuiz(subjectsOrOptions, difficultyArg, extraOptions = {}) {
  const apiKey = (process.env.GROQ_API_KEY || process.env.ApiKey || "").trim();
  const groqModel = (
    process.env.GROQ_MODEL || "llama-3.3-70b-versatile"
  ).trim();

  if (!apiKey) {
    throw new Error(
      "Missing Groq API key (set GROQ_API_KEY or ApiKey in backend/.env)"
    );
  }

  let rawTopic;
  let difficulty;
  let count;
  let questionTypes;

  if (
    subjectsOrOptions &&
    typeof subjectsOrOptions === "object" &&
    !Array.isArray(subjectsOrOptions)
  ) {
    rawTopic = subjectsOrOptions.topic ?? subjectsOrOptions.subjects ?? "";
    difficulty = normalizeDifficulty(subjectsOrOptions.difficulty);
    count = normalizeCount(subjectsOrOptions.count);
    questionTypes = normalizeTypes(subjectsOrOptions.questionTypes);
  } else {
    rawTopic = subjectsOrOptions;
    difficulty = normalizeDifficulty(difficultyArg);
    count = normalizeCount(extraOptions.count);
    questionTypes = normalizeTypes(extraOptions.questionTypes);
  }

  const normalizedTopic = Array.isArray(rawTopic)
    ? rawTopic.map((s) => String(s).trim()).filter(Boolean).join(", ")
    : String(rawTopic || "").trim();

  const finalTopic = normalizedTopic || "Java OOP";
  const typeInstructions = questionTypes
    .map((t) => `- ${TYPE_DESCRIPTIONS[t]}`)
    .join("\n");

  const difficultyInstruction =
    difficulty === "mixed"
      ? "Mix difficulties evenly across easy, medium, and hard."
      : `Difficulty level: ${difficulty}.`;

  const prompt = `You are a senior technical interviewer. Generate EXACTLY ${count} high-quality technical quiz questions.

Topic / Subjects: ${finalTopic}
${difficultyInstruction}
Allowed question types (distribute questions across these types):
${typeInstructions}

Rules:
- Return ONLY a pure valid JSON array of EXACTLY ${count} objects (no markdown fences, no commentary).
- Each object MUST have these exact keys:
  - "type": one of ${JSON.stringify(questionTypes)}
  - "topic": concise sub-topic label (e.g., "Closures", "Polymorphism", "Time Complexity")
  - "question": clear question text
  - "codeSnippet": plain code string (with \\n newlines) for "code_output" and "find_bug"; empty string "" otherwise
  - "options": array of 4 strings (or strictly ["True", "False"] for "true_false")
  - "correctAnswer": 0-based integer index into "options"
  - "explanation": concise 1-2 sentence explanation of why the answer is correct

Example output shape:
[
  {
    "type": "${questionTypes[0]}",
    "topic": "Example Topic",
    "question": "Question text here?",
    "codeSnippet": "",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctAnswer": 0,
    "explanation": "Concise explanation of why Option A is correct."
  }
]`;

  try {
    const res = await axios.post(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        model: groqModel,
        messages: [
          {
            role: "system",
            content:
              "You output strictly valid JSON arrays of quiz questions with no extra prose or markdown.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.35,
        max_tokens: count >= 15 ? 4096 : 2500,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: count >= 15 ? 45000 : 25000,
      }
    );

    let raw = res.data.choices?.[0]?.message?.content || "";
    raw = raw.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();

    // Extract array bounds defensively in case model wrapped text around JSON
    const firstBracket = raw.indexOf("[");
    const lastBracket = raw.lastIndexOf("]");
    const candidate =
      firstBracket !== -1 && lastBracket > firstBracket
        ? raw.slice(firstBracket, lastBracket + 1)
        : raw;

    const parsed = JSON.parse(jsonrepair(candidate));
    const rawQuestions = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.questions)
        ? parsed.questions
        : [];

    const sanitized = sanitizeGeneratedQuestions(
      rawQuestions,
      finalTopic,
      questionTypes
    );

    if (!sanitized.length) {
      throw new Error("Empty or invalid questions array returned by AI.");
    }
    return sanitized.slice(0, count);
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
