import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "react-toastify";
import {
  BarChart3,
  Trophy,
  Download,
  Users,
  Clock,
  CheckCircle2,
  XCircle,
  History,
  Crown,
  Target,
  Swords,
  Wrench,
  Play,
} from "lucide-react";
import { BACKEND_URL } from "../config";

const normalizeRoomCode = (value) =>
  String(value || "").trim().toUpperCase();

const formatDuration = (seconds) => {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, "0")}s`;
};

const formatDate = (iso) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
};

const csvEscape = (value) => {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const StatCard = ({ label, value, sublabel, color = "text-indigo-400" }) => (
  <div className="bg-slate-800 border border-slate-700 rounded-xl p-5 flex flex-col items-center justify-center shadow-lg text-center">
    <p className={`text-3xl font-extrabold ${color}`}>{value}</p>
    <p className="text-slate-300 text-xs font-medium mt-1">{label}</p>
    {sublabel && <p className="text-slate-500 text-[11px] mt-0.5">{sublabel}</p>}
  </div>
);

export default function TestDashboard() {
  const nav = useNavigate();
  const userId = String(localStorage.getItem("userId") || "").trim();
  const roomCode = normalizeRoomCode(localStorage.getItem("roomCode"));
  const hostRoomCode = normalizeRoomCode(localStorage.getItem("hostRoomCode"));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("auto"); // "host" | "personal"
  const [personalHistory, setPersonalHistory] = useState([]);
  const [roomQuiz, setRoomQuiz] = useState([]);
  const [analytics, setAnalytics] = useState(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });

    async function loadDashboard() {
      if (!userId && !roomCode) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError("");

      try {
        const requests = [];
        if (userId) {
          requests.push(
            axios
              .get(`${BACKEND_URL}/results?userId=${encodeURIComponent(userId)}`)
              .then((r) => (Array.isArray(r.data) ? r.data : []))
              .catch(() => [])
          );
        } else {
          requests.push(Promise.resolve([]));
        }

        if (roomCode) {
          requests.push(
            axios
              .get(
                `${BACKEND_URL}/api/room-analytics?roomCode=${encodeURIComponent(
                  roomCode
                )}`
              )
              .then((r) => (r.data?.success ? r.data : null))
              .catch(() => null)
          );
          requests.push(
            axios
              .post(`${BACKEND_URL}/api/get-quiz`, { roomCode })
              .then((r) =>
                Array.isArray(r.data?.quizData) ? r.data.quizData : []
              )
              .catch(() => [])
          );
        } else {
          requests.push(Promise.resolve(null), Promise.resolve([]));
        }

        const [historyData, analyticsData, quizData] = await Promise.all(requests);
        setPersonalHistory(historyData);
        setAnalytics(analyticsData);
        setRoomQuiz(quizData);

        const isHostDetected = Boolean(
          (roomCode && hostRoomCode === roomCode) ||
            (userId && analyticsData?.hostId && analyticsData.hostId === userId) ||
            localStorage.getItem("role") === "admin"
        );
        setActiveTab(isHostDetected && analyticsData ? "host" : "personal");

        if (!historyData.length && !(analyticsData?.participantCount > 0)) {
          setError("No results found yet. Take a quiz or Live Battle first.");
        }
      } catch (err) {
        console.error("Error loading dashboard:", err);
        setError("Could not load analytics. Please try again.");
      } finally {
        setLoading(false);
      }
    }

    loadDashboard();
  }, [userId, roomCode, hostRoomCode]);

  const isHost = Boolean(
    (roomCode && hostRoomCode === roomCode) ||
      (userId && analytics?.hostId && analytics.hostId === userId) ||
      localStorage.getItem("role") === "admin"
  );

  // Latest attempt for the active room (or overall latest)
  const latestAttempt = useMemo(() => {
    if (!personalHistory.length) return null;
    if (roomCode) {
      const inRoom = personalHistory.find(
        (r) => normalizeRoomCode(r.roomCode) === roomCode
      );
      if (inRoom) return inRoom;
    }
    return personalHistory[0];
  }, [personalHistory, roomCode]);

  const latestTotal = Number(
    latestAttempt?.total ?? latestAttempt?.totalQuestions ?? 0
  );
  const latestScore = Number(latestAttempt?.score ?? 0);
  const latestWrong = Math.max(0, latestTotal - latestScore);
  const latestAccuracy =
    latestAttempt?.accuracy !== undefined &&
    Number.isFinite(Number(latestAttempt.accuracy))
      ? Number(latestAttempt.accuracy)
      : latestTotal > 0
        ? Math.round((latestScore / latestTotal) * 100)
        : 0;
  const latestTime = Number(latestAttempt?.timeTakenSeconds || 0);
  const latestMatchesRoomQuiz = Boolean(
    latestAttempt &&
      roomCode &&
      normalizeRoomCode(latestAttempt.roomCode) === roomCode &&
      roomQuiz.length > 0
  );

  const handleExportCsv = () => {
    const rows = analytics?.leaderboard || [];
    if (!rows.length) {
      toast.info("No participant results to export yet.");
      return;
    }

    const header = [
      "Rank",
      "Participant",
      "User ID",
      "Score",
      "Total Questions",
      "Accuracy (%)",
      "Time Taken (s)",
      "Battle Points",
      "Mode",
      "Status",
      "Completed At",
    ];

    const lines = [
      header.map(csvEscape).join(","),
      ...rows.map((r) =>
        [
          r.rank,
          r.userName,
          r.userId,
          r.score,
          r.totalQuestions,
          r.accuracy,
          r.timeTakenSeconds,
          r.battlePoints ?? "",
          r.mode,
          r.status,
          r.completedAt || "",
        ]
          .map(csvEscape)
          .join(",")
      ),
    ];

    const blob = new Blob([lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      `devsync-room-${roomCode || "analytics"}-results.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("CSV exported!");
  };

  return (
    <main className="min-h-screen bg-slate-900 text-white p-6 flex flex-col items-center">
      {/* Header */}
      <div className="w-full max-w-5xl mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <BarChart3 className="text-indigo-400" size={32} />
            <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-indigo-500">
              Test Dashboard
            </h1>
          </div>
          <p className="text-slate-400 text-sm ml-11">
            {isHost
              ? `Room analytics & participant performance${roomCode ? ` for ${roomCode}` : ""}.`
              : "Your quiz score, answer explanations, and attempt history."}
          </p>
        </div>

        {/* Role View Switcher (Host can switch between Host Analytics & Personal View) */}
        {isHost && (
          <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 p-1 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setActiveTab("host")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
                activeTab === "host"
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Crown size={14} /> Host Analytics
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("personal")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
                activeTab === "personal"
                  ? "bg-indigo-600/30 text-indigo-200 border border-indigo-500/40"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Target size={14} /> My View
            </button>
          </div>
        )}
      </div>

      <div className="w-full max-w-5xl space-y-6">
        {loading && (
          <div className="flex items-center justify-center py-24">
            <p className="text-slate-400 text-lg animate-pulse">
              Loading analytics...
            </p>
          </div>
        )}

        {!loading && !userId && !roomCode && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-10 text-center shadow-lg space-y-4">
            <h2 className="text-xl font-semibold text-slate-200">
              No Active Session
            </h2>
            <p className="text-slate-400 text-sm">
              Join or create a quiz room to view results and analytics.
            </p>
            <button
              onClick={() => nav("/test")}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg transition-all"
            >
              Go to Quiz
            </button>
          </div>
        )}

        {!loading && (userId || roomCode) && error && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-10 text-center shadow-lg space-y-4">
            <p className="text-amber-400 text-lg font-semibold">
              No Results Yet
            </p>
            <p className="text-slate-400 text-sm">{error}</p>
            <div className="flex gap-3 justify-center flex-wrap">
              <button
                onClick={() => nav("/test")}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg transition-all"
              >
                <Play size={16} /> Take a Quiz
              </button>
              <button
                onClick={() => nav("/testSetup")}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold rounded-lg transition-all"
              >
                <Wrench size={16} /> Set Up a Test
              </button>
            </div>
          </div>
        )}

        {/* ==================== HOST ANALYTICS VIEW ==================== */}
        {!loading && !error && activeTab === "host" && isHost && analytics && (
          <div className="space-y-6">
            {/* KPI Row */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <StatCard
                label="Participants Completed"
                value={analytics.participantCount}
                sublabel={`Room ${analytics.roomCode}`}
                color="text-emerald-400"
              />
              <StatCard
                label="Room Avg Score"
                value={`${analytics.roomAverageScore} / ${analytics.totalQuestions}`}
                sublabel={analytics.quizMode === "battle" ? "Live Battle" : "Classic Quiz"}
                color="text-indigo-400"
              />
              <StatCard
                label="Room Avg Accuracy"
                value={`${analytics.roomAverageAccuracy}%`}
                color={
                  analytics.roomAverageAccuracy >= 70
                    ? "text-emerald-400"
                    : analytics.roomAverageAccuracy >= 40
                    ? "text-amber-400"
                    : "text-rose-400"
                }
              />
              <StatCard
                label="Avg Time Taken"
                value={formatDuration(analytics.roomAverageTimeSeconds)}
                sublabel={analytics.topic || "General"}
                color="text-purple-400"
              />
            </div>

            {/* Leaderboard + Export CSV */}
            <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-lg space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Trophy size={19} className="text-amber-400" />
                  Participant Leaderboard &amp; Completion Status
                </h2>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow transition-colors w-fit"
                >
                  <Download size={14} /> Export CSV
                </button>
              </div>

              {analytics.leaderboard?.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-slate-700">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-900 text-xs uppercase text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Rank</th>
                        <th className="px-4 py-3">Participant</th>
                        <th className="px-4 py-3 text-right">Score</th>
                        <th className="px-4 py-3 text-right">Accuracy</th>
                        <th className="px-4 py-3 text-right">Time</th>
                        <th className="px-4 py-3 text-right">Battle Pts</th>
                        <th className="px-4 py-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700/60">
                      {analytics.leaderboard.map((row) => (
                        <tr
                          key={row._id || row.userId}
                          className="bg-slate-800/60 hover:bg-slate-700/40 transition-colors"
                        >
                          <td className="px-4 py-3 font-mono font-bold text-amber-300">
                            #{row.rank}
                          </td>
                          <td className="px-4 py-3 font-semibold text-white">
                            {row.userName}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-200">
                            {row.score} / {row.totalQuestions}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono font-semibold ${
                              row.accuracy >= 70
                                ? "text-emerald-400"
                                : row.accuracy >= 40
                                ? "text-amber-400"
                                : "text-rose-400"
                            }`}
                          >
                            {row.accuracy}%
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-400">
                            {formatDuration(row.timeTakenSeconds)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-purple-300">
                            {row.battlePoints !== null ? row.battlePoints : "—"}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              <CheckCircle2 size={11} /> {row.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-slate-400 text-sm">
                  No participants have completed this quiz yet.
                </p>
              )}
            </div>

            {/* Question-wise Accuracy */}
            <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-lg space-y-4">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Users size={18} className="text-cyan-400" />
                Question-wise Accuracy
              </h2>
              {analytics.questionStats?.length > 0 ? (
                <div className="space-y-3">
                  {analytics.questionStats.map((qs) => (
                    <div
                      key={qs.questionIndex}
                      className="bg-slate-900/70 border border-slate-700/80 rounded-lg p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="text-[11px] font-bold text-indigo-300">
                              Q{qs.questionIndex + 1}
                            </span>
                            {qs.topic && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 border border-slate-700">
                                {qs.topic}
                              </span>
                            )}
                            <span className="text-[10px] uppercase text-slate-400">
                              {String(qs.type || "mcq").replace("_", " ")}
                            </span>
                          </div>
                          <p className="text-sm text-slate-100 leading-snug">
                            {qs.question}
                          </p>
                        </div>
                        <span
                          className={`text-sm font-mono font-bold shrink-0 ${
                            qs.accuracy >= 70
                              ? "text-emerald-400"
                              : qs.accuracy >= 40
                              ? "text-amber-400"
                              : "text-rose-400"
                          }`}
                        >
                          {qs.accuracy}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            qs.accuracy >= 70
                              ? "bg-emerald-500"
                              : qs.accuracy >= 40
                              ? "bg-amber-500"
                              : "bg-rose-500"
                          }`}
                          style={{ width: `${qs.accuracy}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {qs.correctCount} / {qs.attempts} answered correctly
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-400 text-sm">
                  No question statistics available yet.
                </p>
              )}
            </div>
          </div>
        )}

        {/* ==================== PARTICIPANT / PERSONAL VIEW ==================== */}
        {!loading && !error && (activeTab === "personal" || !isHost) && (
          <div className="space-y-6">
            {latestAttempt ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <StatCard
                    label="Score"
                    value={`${latestScore} / ${latestTotal}`}
                    sublabel={`Room ${latestAttempt.roomCode || roomCode}`}
                    color="text-emerald-400"
                  />
                  <StatCard
                    label="Accuracy"
                    value={`${latestAccuracy}%`}
                    color={
                      latestAccuracy >= 70
                        ? "text-emerald-400"
                        : latestAccuracy >= 40
                        ? "text-amber-400"
                        : "text-rose-400"
                    }
                  />
                  <StatCard
                    label="Correct / Incorrect"
                    value={`${latestScore} / ${latestWrong}`}
                    color="text-indigo-400"
                  />
                  <StatCard
                    label="Time Taken"
                    value={formatDuration(latestTime)}
                    sublabel={
                      latestAttempt.aiReport?.battlePoints !== undefined
                        ? `${latestAttempt.aiReport.battlePoints} battle pts`
                        : "Completed"
                    }
                    color="text-purple-400"
                  />
                </div>

                {/* Detailed Answer Explanations */}
                <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-lg space-y-4">
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <Trophy size={18} className="text-amber-400" />
                    Answer Review &amp; Explanations
                  </h2>
                  {Array.isArray(latestAttempt.answers) &&
                  latestAttempt.answers.length > 0 ? (
                    <div className="space-y-3">
                      {latestAttempt.answers.map((ans, idx) => {
                        const qIdx =
                          ans.questionIndex !== undefined
                            ? ans.questionIndex
                            : idx;
                        const qObj = latestMatchesRoomQuiz
                          ? roomQuiz[qIdx]
                          : null;
                        const selectedLabel =
                          qObj?.options?.[ans.selectedAnswer] ??
                          (ans.selectedAnswer !== null &&
                          ans.selectedAnswer !== undefined
                            ? `Option ${ans.selectedAnswer + 1}`
                            : "No answer");
                        const correctIdx =
                          ans.correctAnswer ?? qObj?.correctAnswer;
                        const correctLabel =
                          qObj?.options?.[correctIdx] ??
                          (correctIdx !== null && correctIdx !== undefined
                            ? `Option ${correctIdx + 1}`
                            : null);

                        return (
                          <div
                            key={idx}
                            className={`p-4 rounded-xl border ${
                              ans.isCorrect
                                ? "bg-emerald-500/5 border-emerald-500/30"
                                : "bg-rose-500/5 border-rose-500/30"
                            } space-y-2`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-bold text-slate-300">
                                    Question {qIdx + 1}
                                  </span>
                                  {(ans.topic || qObj?.topic) && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-cyan-300">
                                      {ans.topic || qObj.topic}
                                    </span>
                                  )}
                                </div>
                                {qObj?.question && (
                                  <p className="text-sm font-medium text-white">
                                    {qObj.question}
                                  </p>
                                )}
                              </div>
                              {ans.isCorrect ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 shrink-0">
                                  <CheckCircle2 size={15} /> Correct
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-400 shrink-0">
                                  <XCircle size={15} /> Incorrect
                                </span>
                              )}
                            </div>

                            <div className="text-xs text-slate-300 flex flex-wrap gap-x-5 gap-y-1">
                              <span>
                                Your answer:{" "}
                                <strong
                                  className={
                                    ans.isCorrect
                                      ? "text-emerald-300"
                                      : "text-rose-300"
                                  }
                                >
                                  {selectedLabel}
                                </strong>
                              </span>
                              {!ans.isCorrect && correctLabel && (
                                <span>
                                  Correct answer:{" "}
                                  <strong className="text-emerald-300">
                                    {correctLabel}
                                  </strong>
                                </span>
                              )}
                              {ans.timeSpentSeconds > 0 && (
                                <span className="inline-flex items-center gap-1 text-slate-400">
                                  <Clock size={11} /> {ans.timeSpentSeconds}s
                                </span>
                              )}
                            </div>

                            {qObj?.explanation && (
                              <p className="text-xs text-slate-300 bg-slate-900/70 border border-slate-700/70 rounded-lg px-3 py-2 leading-relaxed">
                                <strong className="text-indigo-400">
                                  Explanation:
                                </strong>{" "}
                                {qObj.explanation}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-slate-400 text-sm">
                      No per-question breakdown recorded for this attempt.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="bg-slate-800 border border-slate-700 rounded-xl p-8 text-center text-slate-400 text-sm">
                You haven&apos;t completed a quiz attempt yet.
              </div>
            )}

            {/* Personal Quiz History */}
            {personalHistory.length > 0 && (
              <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-lg space-y-4">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <History size={18} className="text-purple-400" />
                  Personal Quiz History
                </h2>
                <div className="overflow-x-auto rounded-lg border border-slate-700">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-900 text-xs uppercase text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Room</th>
                        <th className="px-4 py-3">Mode</th>
                        <th className="px-4 py-3 text-right">Score</th>
                        <th className="px-4 py-3 text-right">Accuracy</th>
                        <th className="px-4 py-3 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700/60">
                      {personalHistory.map((item) => {
                        const tot = Number(
                          item.total ?? item.totalQuestions ?? 0
                        );
                        const sc = Number(item.score ?? 0);
                        const acc =
                          item.accuracy !== undefined &&
                          Number.isFinite(Number(item.accuracy))
                            ? Number(item.accuracy)
                            : tot > 0
                              ? Math.round((sc / tot) * 100)
                              : 0;
                        const mode =
                          item.aiReport?.mode === "battle"
                            ? "Live Battle"
                            : "Classic";

                        return (
                          <tr
                            key={item._id}
                            className="bg-slate-800/60 hover:bg-slate-700/40"
                          >
                            <td className="px-4 py-3 text-slate-300 text-xs">
                              {formatDate(item.createdAt)}
                            </td>
                            <td className="px-4 py-3 font-mono text-emerald-400 text-xs">
                              {item.roomCode || "—"}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-300">
                              {mode}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-white">
                              {sc} / {tot}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-mono font-semibold ${
                                acc >= 70
                                  ? "text-emerald-400"
                                  : acc >= 40
                                  ? "text-amber-400"
                                  : "text-rose-400"
                              }`}
                            >
                              {acc}%
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-slate-400">
                              {formatDuration(item.timeTakenSeconds)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        {!loading && (userId || roomCode) && (
          <div className="flex gap-3 flex-wrap pt-2">
            <button
              onClick={() => nav("/test")}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg transition-all text-sm"
            >
              <Swords size={15} /> Go to Quiz Lobby
            </button>
            <button
              onClick={() => nav("/testSetup")}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold rounded-lg transition-all text-sm"
            >
              <Wrench size={15} /> Set Up New Test
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

