import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "react-toastify";
import {
  Sparkles,
  Upload,
  PenSquare,
  Plus,
  Trash2,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Swords,
  BookOpen,
  Clock,
  Timer,
  Code2,
  Copy,
  Eye,
} from "lucide-react";
import { BACKEND_URL } from "../config";

const QUESTION_COUNTS = [5, 10, 15, 20];
const DIFFICULTIES = [
  { key: "easy", label: "Easy" },
  { key: "medium", label: "Medium" },
  { key: "hard", label: "Hard" },
  { key: "mixed", label: "Mixed" },
];
const QUESTION_TYPES = [
  { key: "mcq", label: "MCQ" },
  { key: "true_false", label: "True / False" },
  { key: "code_output", label: "Code Output" },
  { key: "find_bug", label: "Find the Bug" },
];

const createEmptyQuestion = (type = "mcq", defaultTopic = "") => ({
  type,
  topic: defaultTopic,
  question: "",
  codeSnippet: "",
  options: type === "true_false" ? ["True", "False"] : ["", "", "", ""],
  correctAnswer: 0,
  explanation: "",
});

const normalizeQuestionForEditor = (q, defaultTopic = "") => {
  const rawType = String(q?.type || "mcq").trim().toLowerCase();
  const type = QUESTION_TYPES.some((t) => t.key === rawType) ? rawType : "mcq";
  let options = Array.isArray(q?.options)
    ? q.options.map((opt) => String(opt ?? ""))
    : [];
  if (type === "true_false") {
    options = ["True", "False"];
  } else if (options.length < 2) {
    options = ["", "", "", ""];
  }
  const rawCorrect =
    typeof q?.correctAnswer === "number"
      ? q.correctAnswer
      : typeof q?.correctOption === "number"
        ? q.correctOption
        : 0;
  const correctAnswer =
    rawCorrect >= 0 && rawCorrect < options.length ? rawCorrect : 0;

  return {
    type,
    topic: String(q?.topic || defaultTopic || ""),
    question: String(q?.question || ""),
    codeSnippet: String(q?.codeSnippet || ""),
    options,
    correctAnswer,
    explanation: String(q?.explanation || ""),
  };
};

// -- Validate quiz questions before publishing / uploading ---------------------
function validateQuizData(data) {
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error("Quiz must contain at least one question.");
  }
  data.forEach((q, idx) => {
    const label = `Question ${idx + 1}`;
    if (!q || typeof q.question !== "string" || !q.question.trim()) {
      throw new Error(`${label}: Question text is required.`);
    }
    if (!Array.isArray(q.options) || q.options.length < 2) {
      throw new Error(`${label}: Provide at least 2 options.`);
    }
    if (q.options.some((opt) => typeof opt !== "string" || !opt.trim())) {
      throw new Error(`${label}: All options must be non-empty.`);
    }
    if (
      typeof q.correctAnswer !== "number" ||
      q.correctAnswer < 0 ||
      q.correctAnswer >= q.options.length
    ) {
      throw new Error(`${label}: Select a valid correct answer.`);
    }
  });
}

// -- Reusable Card Editor (used in Visual Builder & Preview/Edit) --------------
function QuestionEditorCard({
  question,
  index,
  total,
  onChange,
  onDelete,
  onDuplicate,
  onMoveUp,
  onMoveDown,
}) {
  const [showCodeField, setShowCodeField] = useState(
    Boolean(
      question.codeSnippet ||
        question.type === "code_output" ||
        question.type === "find_bug"
    )
  );

  const needsCode =
    showCodeField ||
    question.type === "code_output" ||
    question.type === "find_bug";

  const handleTypeChange = (nextType) => {
    let nextOptions = [...question.options];
    let nextCorrect = question.correctAnswer;

    if (nextType === "true_false") {
      nextOptions = ["True", "False"];
      nextCorrect = nextCorrect > 1 ? 0 : nextCorrect;
    } else if (question.type === "true_false") {
      nextOptions = ["", "", "", ""];
      nextCorrect = 0;
    }

    if (nextType === "code_output" || nextType === "find_bug") {
      setShowCodeField(true);
    }

    onChange({
      ...question,
      type: nextType,
      options: nextOptions,
      correctAnswer: nextCorrect,
    });
  };

  const handleOptionChange = (optIdx, value) => {
    const nextOptions = [...question.options];
    nextOptions[optIdx] = value;
    onChange({ ...question, options: nextOptions });
  };

  const handleAddOption = () => {
    if (question.options.length >= 6) return;
    onChange({ ...question, options: [...question.options, ""] });
  };

  const handleRemoveOption = (optIdx) => {
    if (question.options.length <= 2) return;
    const nextOptions = question.options.filter((_, i) => i !== optIdx);
    let nextCorrect = question.correctAnswer;
    if (optIdx === nextCorrect) nextCorrect = 0;
    else if (optIdx < nextCorrect) nextCorrect -= 1;
    onChange({
      ...question,
      options: nextOptions,
      correctAnswer: nextCorrect,
    });
  };

  return (
    <div className="bg-slate-900/80 border border-slate-700 rounded-xl p-4 space-y-3">
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold px-2 py-0.5 rounded bg-indigo-600/30 text-indigo-300 border border-indigo-500/30">
            Q{index + 1}
          </span>
          <select
            value={question.type}
            onChange={(e) => handleTypeChange(e.target.value)}
            className="bg-slate-800 border border-slate-600 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            {QUESTION_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Topic tag (e.g. Arrays)"
            value={question.topic}
            onChange={(e) => onChange({ ...question, topic: e.target.value })}
            className="bg-slate-800 border border-slate-600 rounded-md px-2.5 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-40"
          />
        </div>

        <div className="flex items-center gap-1">
          {onMoveUp && (
            <button
              type="button"
              onClick={onMoveUp}
              disabled={index === 0}
              title="Move Up"
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ArrowUp size={13} />
            </button>
          )}
          {onMoveDown && (
            <button
              type="button"
              onClick={onMoveDown}
              disabled={index === total - 1}
              title="Move Down"
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ArrowDown size={13} />
            </button>
          )}
          {onDuplicate && (
            <button
              type="button"
              onClick={onDuplicate}
              title="Duplicate Question"
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              <Copy size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            disabled={total <= 1}
            title="Delete Question"
            className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* Question Text */}
      <div>
        <label className="block text-[11px] font-medium text-slate-400 mb-1">
          Question
        </label>
        <textarea
          rows={2}
          placeholder="Enter your question prompt..."
          value={question.question}
          onChange={(e) => onChange({ ...question, question: e.target.value })}
          className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {/* Optional Code Snippet */}
      {needsCode ? (
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="flex items-center gap-1 text-[11px] font-medium text-cyan-400">
              <Code2 size={12} /> Code Snippet
            </label>
            {question.type !== "code_output" && question.type !== "find_bug" && (
              <button
                type="button"
                onClick={() => {
                  setShowCodeField(false);
                  onChange({ ...question, codeSnippet: "" });
                }}
                className="text-[11px] text-slate-400 hover:text-rose-400"
              >
                Remove snippet
              </button>
            )}
          </div>
          <textarea
            rows={4}
            placeholder={"function demo() {\n  return 42;\n}"}
            value={question.codeSnippet}
            onChange={(e) =>
              onChange({ ...question, codeSnippet: e.target.value })
            }
            className="w-full px-3 py-2 font-mono text-xs bg-slate-950 border border-slate-700 rounded-lg text-cyan-200 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowCodeField(true)}
          className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
        >
          <Code2 size={13} /> + Add Code Snippet
        </button>
      )}

      {/* Options */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-medium text-slate-400">
            Options (click circle to mark the correct answer)
          </label>
          {question.type !== "true_false" && question.options.length < 6 && (
            <button
              type="button"
              onClick={handleAddOption}
              className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium"
            >
              + Add Option
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {question.options.map((opt, optIdx) => {
            const isCorrect = question.correctAnswer === optIdx;
            return (
              <div
                key={optIdx}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${
                  isCorrect
                    ? "bg-emerald-500/10 border-emerald-500/60"
                    : "bg-slate-800/80 border-slate-700"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onChange({ ...question, correctAnswer: optIdx })}
                  title="Mark as correct answer"
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                    isCorrect
                      ? "bg-emerald-500 border-emerald-400 text-slate-950"
                      : "border-slate-500 hover:border-emerald-400"
                  }`}
                >
                  {isCorrect && <CheckCircle2 size={13} />}
                </button>
                <input
                  type="text"
                  value={opt}
                  disabled={question.type === "true_false"}
                  onChange={(e) => handleOptionChange(optIdx, e.target.value)}
                  placeholder={`Option ${optIdx + 1}`}
                  className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none disabled:opacity-80"
                />
                {question.type !== "true_false" && question.options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveOption(optIdx)}
                    className="text-slate-500 hover:text-rose-400 shrink-0"
                    title="Remove option"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Explanation */}
      <div>
        <label className="block text-[11px] font-medium text-slate-400 mb-1">
          Explanation (optional)
        </label>
        <input
          type="text"
          placeholder="Concise reason why the correct option is right..."
          value={question.explanation}
          onChange={(e) =>
            onChange({ ...question, explanation: e.target.value })
          }
          className="w-full px-3 py-1.5 bg-slate-800 border border-slate-600 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>
    </div>
  );
}

// -- Main component -------------------------------------------------------------
export function QuizUpload({ onQuizUpload, roomCode: roomCodeProp }) {
  const nav = useNavigate();
  const roomCode = String(roomCodeProp || "").trim().toUpperCase();

  // mode: "configure" | "preview"
  const [viewMode, setViewMode] = useState("configure");
  // tabs: "ai" | "builder" | "upload"
  const [tab, setTab] = useState("ai");

  // Shared quiz settings
  const [quizMode, setQuizMode] = useState("classic"); // "classic" | "battle"
  const [difficulty, setDifficulty] = useState("medium"); // "easy" | "medium" | "hard" | "mixed"
  const [durationMinutes, setDurationMinutes] = useState(10);
  const [perQuestionSeconds, setPerQuestionSeconds] = useState(30);

  // AI generation state
  const [subjects, setSubjects] = useState("");
  const [questionCount, setQuestionCount] = useState(5);
  const [questionTypes, setQuestionTypes] = useState(["mcq"]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState("");
  const [genStatus, setGenStatus] = useState("");

  // Visual builder draft state
  const [builderQuestions, setBuilderQuestions] = useState([
    createEmptyQuestion("mcq", ""),
  ]);
  const [builderError, setBuilderError] = useState("");

  // Manual JSON upload state
  const [jsonData, setJsonData] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  // Preview & Edit state
  const [draftQuestions, setDraftQuestions] = useState([]);
  const [publishError, setPublishError] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);

  const toggleQuestionType = (typeKey) => {
    setQuestionTypes((prev) => {
      if (prev.includes(typeKey)) {
        if (prev.length === 1) {
          toast.info("Keep at least one question type selected.");
          return prev;
        }
        return prev.filter((k) => k !== typeKey);
      }
      return [...prev, typeKey];
    });
  };

  const publishQuizToBackend = async (questionsToSave, topicOverride = "") => {
    const cleaned = questionsToSave.map((q) => ({
      type: q.type || "mcq",
      topic: String(q.topic || topicOverride || "").trim(),
      question: String(q.question || "").trim(),
      codeSnippet: String(q.codeSnippet || "").trim(),
      options: q.options.map((opt) => String(opt ?? "").trim()),
      correctAnswer: Number(q.correctAnswer),
      explanation: String(q.explanation || "").trim(),
    }));
    validateQuizData(cleaned);

    const res = await fetch(`${BACKEND_URL}/api/save-quiz`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomCode,
        quizData: cleaned,
        mode: quizMode,
        difficulty,
        durationMinutes: Number(durationMinutes) || 10,
        perQuestionSeconds: Number(perQuestionSeconds) || 30,
        topic: String(topicOverride || subjects || "").trim(),
      }),
    });
    const result = await res.json();
    if (!res.ok || !result.success) {
      throw new Error(result.message || "Error saving quiz");
    }

    localStorage.setItem("roomCode", roomCode);
    toast.success("Quiz published successfully!");
    if (typeof onQuizUpload === "function") {
      onQuizUpload(result.quizData || cleaned);
    } else {
      nav("/test", { state: { roomCode } });
    }
  };

  // -- AI generation -> opens Preview & Edit step ------------------------------
  const handleGenerate = async () => {
    if (isGenerating) return;
    if (!subjects.trim()) {
      setGenError("Please enter at least one topic / subject.");
      return;
    }
    if (!roomCode) {
      setGenError("No room code found. Please go back and join a room first.");
      return;
    }

    try {
      setIsGenerating(true);
      setGenError("");
      setGenStatus(
        `Generating ${questionCount} ${difficulty} questions with AI...`
      );

      const res = await axios.post(`${BACKEND_URL}/api/init-quiz`, {
        topic: subjects.trim(),
        subjects: subjects.trim(),
        count: questionCount,
        difficulty,
        questionTypes,
        mode: quizMode,
        durationMinutes: Number(durationMinutes) || 10,
        perQuestionSeconds: Number(perQuestionSeconds) || 30,
        roomCode,
        save: false, // Preview & Edit before publishing!
      });

      if (res.data?.success && Array.isArray(res.data.quizData)) {
        if (res.data.usedFallback) {
          toast.warn(
            res.data.message ||
              "AI unavailable — loaded fallback quiz questions for preview."
          );
        } else {
          toast.success(
            `Generated ${res.data.quizData.length} questions — review before publishing.`
          );
        }
        setDraftQuestions(
          res.data.quizData.map((q) =>
            normalizeQuestionForEditor(q, subjects.trim())
          )
        );
        setPublishError("");
        setGenStatus("");
        setViewMode("preview");
      } else {
        const msg =
          res.data?.error ||
          res.data?.message ||
          "Generation failed. Please try again.";
        setGenError(msg);
        setGenStatus("");
        toast.error(msg);
      }
    } catch (err) {
      const msg =
        err.response?.data?.error ||
        err.response?.data?.message ||
        err.message ||
        "Unknown error";
      setGenError("Error: " + msg);
      setGenStatus("");
      toast.error(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  // -- Visual Builder handlers -------------------------------------------------
  const updateListItem = (setter, list, idx, nextItem) => {
    const next = [...list];
    next[idx] = nextItem;
    setter(next);
  };

  const duplicateListItem = (setter, list, idx) => {
    const clone = {
      ...list[idx],
      options: [...list[idx].options],
    };
    const next = [...list];
    next.splice(idx + 1, 0, clone);
    setter(next);
  };

  const moveListItem = (setter, list, idx, delta) => {
    const target = idx + delta;
    if (target < 0 || target >= list.length) return;
    const next = [...list];
    [next[idx], next[target]] = [next[target], next[idx]];
    setter(next);
  };

  const handleBuilderToPreview = () => {
    try {
      validateQuizData(builderQuestions);
      setBuilderError("");
      setDraftQuestions(
        builderQuestions.map((q) => normalizeQuestionForEditor(q, subjects.trim()))
      );
      setPublishError("");
      setViewMode("preview");
    } catch (err) {
      setBuilderError(err.message);
    }
  };

  const handleBuilderPublishDirect = async () => {
    try {
      setIsPublishing(true);
      setBuilderError("");
      await publishQuizToBackend(builderQuestions, subjects.trim());
    } catch (err) {
      setBuilderError(err.message || "Failed to publish quiz.");
    } finally {
      setIsPublishing(false);
    }
  };

  // -- Manual JSON upload handlers (unchanged behavior + optional Preview) -----
  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        validateQuizData(data);
        setJsonData(JSON.stringify(data, null, 2));
        setUploadError("");
      } catch (err) {
        setUploadError(err.message || "Invalid JSON file. Please check the format.");
      }
    };
    reader.readAsText(file);
  };

  const handleJsonToPreview = () => {
    try {
      const data = JSON.parse(jsonData);
      validateQuizData(data);
      setUploadError("");
      setDraftQuestions(
        data.map((q) => normalizeQuestionForEditor(q, subjects.trim()))
      );
      setPublishError("");
      setViewMode("preview");
    } catch (err) {
      setUploadError("Invalid JSON: " + (err.message || "Check the format."));
    }
  };

  const handleManualSubmit = async () => {
    try {
      setIsUploading(true);
      setUploadError("");
      const data = JSON.parse(jsonData);
      await publishQuizToBackend(data, subjects.trim());
    } catch (err) {
      setUploadError("Failed: " + (err.message || "Invalid JSON data."));
    } finally {
      setIsUploading(false);
    }
  };

  // -- Preview & Edit publish --------------------------------------------------
  const handlePublishPreview = async () => {
    try {
      setIsPublishing(true);
      setPublishError("");
      await publishQuizToBackend(draftQuestions, subjects.trim());
    } catch (err) {
      setPublishError(err.message || "Failed to publish quiz.");
      toast.error(err.message || "Failed to publish quiz.");
    } finally {
      setIsPublishing(false);
    }
  };

  // -- Preview & Edit Step -----------------------------------------------------
  if (viewMode === "preview") {
    return (
      <div className="w-full max-w-4xl mx-auto bg-slate-800 border border-slate-700 rounded-xl shadow-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-700 pb-4">
          <div>
            <h2 className="text-2xl font-bold text-white flex items-center gap-2">
              <Eye size={22} className="text-indigo-400" />
              Preview &amp; Edit Quiz
            </h2>
            <p className="text-slate-400 text-xs mt-1">
              Tweak wording, options, code snippets, correct answers, or explanations before publishing.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold">
              {draftQuestions.length} Questions
            </span>
            <span className="px-2.5 py-1 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 font-semibold capitalize">
              {quizMode === "battle" ? "Live Battle" : "Classic Quiz"}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-slate-700 text-slate-200 font-medium capitalize">
              {difficulty}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-slate-700 text-slate-200 font-medium">
              {quizMode === "battle"
                ? `${perQuestionSeconds}s / Q`
                : `${durationMinutes} min`}
            </span>
          </div>
        </div>

        <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
          {draftQuestions.map((q, idx) => (
            <QuestionEditorCard
              key={idx}
              question={q}
              index={idx}
              total={draftQuestions.length}
              onChange={(nextQ) =>
                updateListItem(setDraftQuestions, draftQuestions, idx, nextQ)
              }
              onDelete={() =>
                setDraftQuestions((prev) => prev.filter((_, i) => i !== idx))
              }
              onDuplicate={() =>
                duplicateListItem(setDraftQuestions, draftQuestions, idx)
              }
              onMoveUp={() =>
                moveListItem(setDraftQuestions, draftQuestions, idx, -1)
              }
              onMoveDown={() =>
                moveListItem(setDraftQuestions, draftQuestions, idx, 1)
              }
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            setDraftQuestions((prev) => [
              ...prev,
              createEmptyQuestion("mcq", subjects.trim()),
            ])
          }
          className="w-full py-2.5 border border-dashed border-slate-600 hover:border-indigo-500 rounded-lg text-sm font-medium text-slate-300 hover:text-indigo-300 flex items-center justify-center gap-1.5 transition-colors"
        >
          <Plus size={16} /> Add Question
        </button>

        {publishError && (
          <p className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            {publishError}
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-slate-700">
          <button
            type="button"
            onClick={() => setViewMode("configure")}
            disabled={isPublishing}
            className="px-5 py-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <ArrowLeft size={16} /> Back to Setup
          </button>
          <button
            type="button"
            onClick={handlePublishPreview}
            disabled={isPublishing || draftQuestions.length === 0}
            className="flex-1 py-3 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:from-slate-600 disabled:to-slate-700 disabled:cursor-not-allowed text-white font-bold inline-flex items-center justify-center gap-2 shadow-lg transition-all"
          >
            <CheckCircle2 size={18} />
            {isPublishing
              ? "Publishing..."
              : `Publish Quiz (${draftQuestions.length} Questions)`}
          </button>
        </div>
      </div>
    );
  }

  // -- Configure Step ----------------------------------------------------------
  return (
    <div className="w-full max-w-3xl mx-auto bg-slate-800 border border-slate-700 rounded-xl shadow-2xl p-6 space-y-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold text-white">Configure Quiz</h2>
        <p className="text-slate-400 mt-1 text-sm">
          Choose quiz mode, generate with AI, build visually, or upload JSON.
        </p>
      </div>

      {/* Shared Quiz Mode & Timer Controls */}
      <div className="bg-slate-900/60 border border-slate-700/80 rounded-xl p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Quiz Mode */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Quiz Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { key: "classic", label: "Classic Quiz", Icon: BookOpen },
                { key: "battle", label: "Live Battle", Icon: Swords },
              ].map(({ key, label, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQuizMode(key)}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold border transition-all ${
                    quizMode === key
                      ? key === "battle"
                        ? "bg-amber-500/20 border-amber-500 text-amber-300"
                        : "bg-indigo-600/25 border-indigo-500 text-indigo-200"
                      : "bg-slate-800 border-slate-700 text-slate-400 hover:text-white hover:border-slate-500"
                  }`}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Timers */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                <Clock size={12} /> Duration (min)
              </label>
              <input
                type="number"
                min={1}
                max={180}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                <Timer size={12} /> Per-Q Timer (s)
              </label>
              <input
                type="number"
                min={5}
                max={300}
                value={perQuestionSeconds}
                onChange={(e) => setPerQuestionSeconds(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-lg text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-2">
        {[
          { key: "ai", label: "AI Generate", Icon: Sparkles },
          { key: "builder", label: "Visual Builder", Icon: PenSquare },
          { key: "upload", label: "JSON Upload", Icon: Upload },
        ].map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-sm font-semibold transition-all ${
              tab === key
                ? "bg-indigo-600 text-white shadow-md"
                : "bg-slate-700 text-slate-300 hover:bg-slate-600"
            }`}
          >
            <Icon size={16} />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* -- AI Generate Tab -- */}
      {tab === "ai" && (
        <div className="space-y-4">
          <div>
            <label className="block text-slate-300 text-sm font-medium mb-1">
              Topic / Subjects
            </label>
            <input
              type="text"
              placeholder="e.g. JavaScript Closures, React Hooks, DSA"
              value={subjects}
              onChange={(e) => {
                setSubjects(e.target.value);
                setGenError("");
              }}
              className="w-full px-4 py-2.5 bg-slate-900 border border-slate-600 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Question Count */}
            <div>
              <label className="block text-slate-300 text-sm font-medium mb-1.5">
                Question Count
              </label>
              <div className="grid grid-cols-4 gap-2">
                {QUESTION_COUNTS.map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setQuestionCount(cnt)}
                    className={`py-2 rounded-lg text-sm font-semibold border transition-all ${
                      questionCount === cnt
                        ? "bg-indigo-600 border-indigo-500 text-white"
                        : "bg-slate-900 border-slate-700 text-slate-400 hover:text-white hover:border-slate-500"
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>

            {/* Difficulty */}
            <div>
              <label className="block text-slate-300 text-sm font-medium mb-1.5">
                Difficulty
              </label>
              <div className="grid grid-cols-4 gap-2">
                {DIFFICULTIES.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setDifficulty(d.key)}
                    className={`py-2 rounded-lg text-xs font-semibold border transition-all ${
                      difficulty === d.key
                        ? "bg-purple-600 border-purple-500 text-white"
                        : "bg-slate-900 border-slate-700 text-slate-400 hover:text-white hover:border-slate-500"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Question Types (multi-select) */}
          <div>
            <label className="block text-slate-300 text-sm font-medium mb-1.5">
              Question Types <span className="text-slate-500 text-xs">(multi-select)</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {QUESTION_TYPES.map((t) => {
                const active = questionTypes.includes(t.key);
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => toggleQuestionType(t.key)}
                    className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition-all flex items-center justify-center gap-1.5 ${
                      active
                        ? "bg-emerald-600/20 border-emerald-500 text-emerald-300"
                        : "bg-slate-900 border-slate-700 text-slate-400 hover:text-white hover:border-slate-500"
                    }`}
                  >
                    {active && <CheckCircle2 size={13} />}
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {genError && <p className="text-red-400 text-sm">{genError}</p>}
          {genStatus && !genError && (
            <p className="text-indigo-300 text-sm animate-pulse">{genStatus}</p>
          )}

          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating}
            className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 disabled:from-slate-600 disabled:to-slate-700 disabled:cursor-wait text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2 shadow-lg"
          >
            <Sparkles size={18} />
            {isGenerating ? "Generating..." : "Generate & Preview Quiz"}
          </button>
        </div>
      )}

      {/* -- Visual Builder Tab -- */}
      {tab === "builder" && (
        <div className="space-y-4">
          <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-1">
            {builderQuestions.map((q, idx) => (
              <QuestionEditorCard
                key={idx}
                question={q}
                index={idx}
                total={builderQuestions.length}
                onChange={(nextQ) =>
                  updateListItem(
                    setBuilderQuestions,
                    builderQuestions,
                    idx,
                    nextQ
                  )
                }
                onDelete={() =>
                  setBuilderQuestions((prev) =>
                    prev.filter((_, i) => i !== idx)
                  )
                }
                onDuplicate={() =>
                  duplicateListItem(setBuilderQuestions, builderQuestions, idx)
                }
                onMoveUp={() =>
                  moveListItem(setBuilderQuestions, builderQuestions, idx, -1)
                }
                onMoveDown={() =>
                  moveListItem(setBuilderQuestions, builderQuestions, idx, 1)
                }
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setBuilderQuestions((prev) => [
                ...prev,
                createEmptyQuestion("mcq", subjects.trim()),
              ])
            }
            className="w-full py-2.5 border border-dashed border-slate-600 hover:border-indigo-500 rounded-lg text-sm font-medium text-slate-300 hover:text-indigo-300 flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus size={16} /> Add Another Question
          </button>

          {builderError && (
            <p className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {builderError}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleBuilderToPreview}
              className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 text-white font-semibold rounded-lg transition-all flex items-center justify-center gap-2"
            >
              <Eye size={16} /> Preview &amp; Edit
            </button>
            <button
              type="button"
              onClick={handleBuilderPublishDirect}
              disabled={isPublishing}
              className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-600 disabled:cursor-not-allowed text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2"
            >
              <CheckCircle2 size={16} />
              {isPublishing ? "Publishing..." : "Publish Quiz"}
            </button>
          </div>
        </div>
      )}

      {/* -- Manual JSON Upload Tab (existing flow preserved) -- */}
      {tab === "upload" && (
        <div className="space-y-4">
          <label
            htmlFor="quiz-file-upload"
            className="w-full flex items-center justify-center gap-2 p-4 bg-slate-700 text-white rounded-lg hover:bg-green-600 transition-all duration-200 shadow-md cursor-pointer"
          >
            <Upload size={18} />
            <span className="font-semibold">Upload from File (.json)</span>
          </label>
          <input
            id="quiz-file-upload"
            type="file"
            accept=".json"
            onChange={handleFileUpload}
            className="hidden"
          />

          <textarea
            placeholder="Or paste your quiz JSON here..."
            rows={9}
            value={jsonData}
            onChange={(e) => {
              setJsonData(e.target.value);
              setUploadError("");
            }}
            className="w-full p-3 font-mono text-sm bg-slate-900 text-slate-200 border-2 border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
          />

          {uploadError && <p className="text-red-400 text-sm">{uploadError}</p>}

          <div>
            <p className="text-slate-300 mb-2 text-sm">
              Expected JSON format (optional fields: <code>type</code>, <code>topic</code>, <code>codeSnippet</code>, <code>explanation</code>):
            </p>
            <pre className="bg-slate-900/70 p-4 rounded-lg text-xs text-slate-400 overflow-x-auto">{`[
  {
    "question": "What is 2+2?",
    "options": ["3", "4", "5", "6"],
    "correctAnswer": 1,
    "type": "mcq",
    "topic": "Math",
    "explanation": "2 + 2 equals 4."
  }
]`}</pre>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleJsonToPreview}
              disabled={!jsonData.trim()}
              className="flex-1 py-3 bg-slate-700 hover:bg-slate-600 disabled:bg-slate-700/50 disabled:cursor-not-allowed text-white font-semibold rounded-lg transition-all flex items-center justify-center gap-2"
            >
              <Eye size={16} /> Preview &amp; Edit
            </button>
            <button
              type="button"
              onClick={handleManualSubmit}
              disabled={!jsonData.trim() || isUploading}
              className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-600 disabled:cursor-not-allowed text-white font-bold rounded-lg transition-all"
            >
              {isUploading ? "Uploading..." : "Start Quiz with this Data"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

