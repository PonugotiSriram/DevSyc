import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import { toast } from "react-toastify";
import {
  Swords,
  Crown,
  Trophy,
  Timer,
  Users,
  Play,
  ArrowRight,
  RotateCcw,
  LogOut,
  CheckCircle2,
  XCircle,
  Lock,
  BarChart3,
  Eye,
} from "lucide-react";
import { BACKEND_URL } from "../config";

const normalizeRoomCode = (value) =>
  String(value || "").trim().toUpperCase();

const getAvatarColor = (name) => {
  let hash = 0;
  const str = String(name || "User");
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const palette = [
    "from-emerald-500 to-teal-600",
    "from-blue-500 to-cyan-600",
    "from-purple-600 to-indigo-600",
    "from-amber-500 to-orange-600",
    "from-rose-500 to-pink-600",
  ];
  return palette[Math.abs(hash) % palette.length];
};

const getInitials = (name) => String(name || "U").substring(0, 2).toUpperCase();

export function LiveBattle({ roomCode: roomCodeProp, userId: userIdProp, onExit }) {
  const nav = useNavigate();
  const socketRef = useRef(null);

  const roomCode = normalizeRoomCode(
    roomCodeProp || localStorage.getItem("roomCode")
  );
  const userId = String(
    userIdProp ||
      localStorage.getItem("userId") ||
      localStorage.getItem("userName") ||
      ""
  ).trim();
  const userName = String(
    localStorage.getItem("userName") ||
      localStorage.getItem("username") ||
      localStorage.getItem("name") ||
      ""
  ).trim();

  const [status, setStatus] = useState("connecting"); // connecting | lobby | question | reveal | finished | error
  const [errorMessage, setErrorMessage] = useState("");
  const [hostId, setHostId] = useState(null);
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState("medium");
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [perQuestionSeconds, setPerQuestionSeconds] = useState(30);
  const [participants, setParticipants] = useState([]);

  // Question / Reveal state
  const [questionIndex, setQuestionIndex] = useState(-1);
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [questionEndsAt, setQuestionEndsAt] = useState(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState(null);
  const [isLocked, setIsLocked] = useState(false);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [totalParticipants, setTotalParticipants] = useState(0);

  // Reveal state
  const [correctAnswer, setCorrectAnswer] = useState(null);
  const [explanation, setExplanation] = useState("");
  const [optionCounts, setOptionCounts] = useState([]);
  const [isLastQuestion, setIsLastQuestion] = useState(false);
  const [leaderboard, setLeaderboard] = useState([]);

  const isHost = Boolean(
    (userId && hostId && userId === hostId) ||
      (roomCode &&
        normalizeRoomCode(localStorage.getItem("hostRoomCode")) === roomCode &&
        !hostId)
  );

  // Synchronized countdown timer driven strictly by server questionEndsAt
  useEffect(() => {
    if (status !== "question" || !questionEndsAt) return;

    const tick = () => {
      const left = Math.max(0, questionEndsAt - Date.now());
      setRemainingMs(left);
    };
    tick();
    const interval = setInterval(tick, 100);
    return () => clearInterval(interval);
  }, [status, questionEndsAt]);

  // Socket.IO connection & Battle event listeners
  useEffect(() => {
    if (!roomCode || !userId) {
      setStatus("error");
      setErrorMessage("Room code or user identity is missing.");
      return;
    }

    const socket = io(BACKEND_URL, {
      transports: ["websocket", "polling"],
      secure: BACKEND_URL.startsWith("https"),
      reconnection: true,
    });
    socketRef.current = socket;

    const isCreator =
      normalizeRoomCode(localStorage.getItem("hostRoomCode")) === roomCode;

    const joinLobby = () => {
      socket.emit("join-room", {
        roomCode,
        userId,
        userName,
        isCreator,
      });
      socket.emit("battle:join-lobby", {
        roomCode,
        userId,
        userName,
      });
    };

    const applyLobbyMeta = (data = {}) => {
      if (data.hostId !== undefined) setHostId(data.hostId);
      if (data.topic !== undefined) setTopic(data.topic);
      if (data.difficulty !== undefined) setDifficulty(data.difficulty);
      if (typeof data.totalQuestions === "number")
        setTotalQuestions(data.totalQuestions);
      if (typeof data.perQuestionSeconds === "number")
        setPerQuestionSeconds(data.perQuestionSeconds);
      if (Array.isArray(data.participants)) {
        setParticipants(data.participants);
        setTotalParticipants(data.participants.length);
      }
    };

    const handleState = (data = {}) => {
      applyLobbyMeta(data);
      setErrorMessage("");
      const nextStatus = data.status || "lobby";
      setStatus(nextStatus);

      if (nextStatus === "lobby") {
        setQuestionIndex(-1);
        setCurrentQuestion(null);
        setSelectedAnswer(null);
        setIsLocked(false);
        setCorrectAnswer(null);
        setExplanation("");
        setOptionCounts([]);
        setLeaderboard(data.participants || []);
      } else if (nextStatus === "question" && data.question) {
        setQuestionIndex(data.questionIndex ?? 0);
        setCurrentQuestion(data.question);
        setQuestionEndsAt(data.questionEndsAt || null);
        setSelectedAnswer(
          data.lockedAnswer !== undefined ? data.lockedAnswer : null
        );
        setIsLocked(data.lockedAnswer !== null && data.lockedAnswer !== undefined);
        setAnsweredCount(data.answeredCount || 0);
        setCorrectAnswer(null);
        setExplanation("");
      } else if (nextStatus === "reveal" && data.question) {
        setQuestionIndex(data.questionIndex ?? 0);
        setCurrentQuestion(data.question);
        setCorrectAnswer(data.correctAnswer ?? null);
        setExplanation(data.explanation || "");
        setOptionCounts(Array.isArray(data.optionCounts) ? data.optionCounts : []);
        setIsLastQuestion(Boolean(data.isLastQuestion));
        setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : []);
      } else if (nextStatus === "finished") {
        setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : []);
      }
    };

    const handleLobbyUpdate = (data = {}) => {
      applyLobbyMeta(data);
      setStatus((prev) => (prev === "connecting" ? data.status || "lobby" : prev));
    };

    const handleQuestion = (data = {}) => {
      if (data.hostId !== undefined) setHostId(data.hostId);
      setStatus("question");
      setQuestionIndex(data.questionIndex ?? 0);
      setTotalQuestions(data.totalQuestions || 0);
      if (typeof data.perQuestionSeconds === "number") {
        setPerQuestionSeconds(data.perQuestionSeconds);
      }
      setQuestionEndsAt(data.questionEndsAt || null);
      setCurrentQuestion(data.question || null);
      setSelectedAnswer(null);
      setIsLocked(false);
      setAnsweredCount(0);
      setTotalParticipants(data.totalParticipants || participants.length);
      setCorrectAnswer(null);
      setExplanation("");
      setOptionCounts([]);
    };

    const handleAnswerAck = ({ selectedAnswer: choice } = {}) => {
      setSelectedAnswer(choice);
      setIsLocked(true);
    };

    const handleProgress = (data = {}) => {
      if (typeof data.answeredCount === "number") {
        setAnsweredCount(data.answeredCount);
      }
      if (typeof data.totalParticipants === "number") {
        setTotalParticipants(data.totalParticipants);
      }
    };

    const handleReveal = (data = {}) => {
      if (data.hostId !== undefined) setHostId(data.hostId);
      setStatus("reveal");
      setCorrectAnswer(data.correctAnswer ?? null);
      setExplanation(data.explanation || "");
      setOptionCounts(Array.isArray(data.optionCounts) ? data.optionCounts : []);
      setIsLastQuestion(Boolean(data.isLastQuestion));
      setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : []);
      setRemainingMs(0);
    };

    const handleFinished = (data = {}) => {
      if (data.hostId !== undefined) setHostId(data.hostId);
      setStatus("finished");
      setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : []);
      if (typeof data.totalQuestions === "number") {
        setTotalQuestions(data.totalQuestions);
      }
      toast.success("Battle finished! Final rankings are in.");
    };

    const handleError = ({ message } = {}) => {
      const msg = message || "Live Battle error.";
      toast.error(msg);
      setErrorMessage(msg);
      setStatus((prev) => (prev === "connecting" ? "error" : prev));
    };

    const handleRoomMeta = (meta = {}) => {
      if (meta.roomCode && normalizeRoomCode(meta.roomCode) !== roomCode) return;
      if ("hostId" in meta) setHostId(meta.hostId || null);
    };

    socket.on("connect", joinLobby);
    socket.on("room-meta", handleRoomMeta);
    socket.on("battle:state", handleState);
    socket.on("battle:lobby-update", handleLobbyUpdate);
    socket.on("battle:question", handleQuestion);
    socket.on("battle:answer-ack", handleAnswerAck);
    socket.on("battle:progress", handleProgress);
    socket.on("battle:reveal", handleReveal);
    socket.on("battle:finished", handleFinished);
    socket.on("battle:error", handleError);

    if (socket.connected) {
      joinLobby();
    }

    return () => {
      socket.off("connect", joinLobby);
      socket.off("room-meta", handleRoomMeta);
      socket.off("battle:state", handleState);
      socket.off("battle:lobby-update", handleLobbyUpdate);
      socket.off("battle:question", handleQuestion);
      socket.off("battle:answer-ack", handleAnswerAck);
      socket.off("battle:progress", handleProgress);
      socket.off("battle:reveal", handleReveal);
      socket.off("battle:finished", handleFinished);
      socket.off("battle:error", handleError);
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [roomCode, userId, userName]);

  const handleStartBattle = () => {
    socketRef.current?.emit("battle:start", { roomCode });
  };

  const handleSelectOption = (optionIndex) => {
    if (status !== "question" || isLocked || remainingMs <= 0) return;
    setSelectedAnswer(optionIndex);
    setIsLocked(true);
    socketRef.current?.emit("battle:submit-answer", {
      roomCode,
      questionIndex,
      selectedAnswer: optionIndex,
    });
  };

  const handleManualReveal = () => {
    socketRef.current?.emit("battle:reveal", { roomCode });
  };

  const handleNextQuestion = () => {
    socketRef.current?.emit("battle:next", { roomCode });
  };

  const handleResetBattle = () => {
    socketRef.current?.emit("battle:reset", { roomCode });
  };

  const handleExit = () => {
    if (typeof onExit === "function") onExit();
    else nav("/test");
  };

  const totalMs = Math.max(1000, perQuestionSeconds * 1000);
  const timerPct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
  const timerSeconds = Math.ceil(remainingMs / 1000);

  // -- Connecting / Error states --
  if (status === "connecting") {
    return (
      <div className="w-full max-w-2xl mx-auto bg-slate-800 border border-slate-700 rounded-xl p-10 text-center shadow-2xl">
        <Swords className="mx-auto text-amber-400 animate-pulse mb-3" size={40} />
        <p className="text-lg font-semibold text-white">Joining Live Battle Lobby...</p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="w-full max-w-md mx-auto bg-slate-800 border border-red-500/40 rounded-xl p-8 text-center shadow-2xl space-y-4">
        <p className="text-red-400 text-lg font-semibold">Cannot Join Battle</p>
        <p className="text-slate-300 text-sm">{errorMessage || "No active quiz found."}</p>
        <button
          onClick={handleExit}
          className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg transition-all"
        >
          Back to Lobby
        </button>
      </div>
    );
  }

  // -- Waiting Lobby --
  if (status === "lobby") {
    return (
      <div className="w-full max-w-3xl mx-auto bg-slate-800 border border-slate-700 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-700 pb-4">
          <div>
            <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider mb-1">
              <Swords size={15} /> Live Quiz Battle
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Room <span className="font-mono text-emerald-400">{roomCode}</span>
            </h2>
            {topic && (
              <p className="text-slate-400 text-sm mt-1">Topic: {topic}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold">
              {totalQuestions} Questions
            </span>
            <span className="px-3 py-1 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 font-semibold capitalize">
              {difficulty}
            </span>
            <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold inline-flex items-center gap-1">
              <Timer size={12} /> {perQuestionSeconds}s / Q
            </span>
          </div>
        </div>

        {/* Joined Participants */}
        <div>
          <h3 className="text-sm font-semibold text-slate-300 flex items-center gap-2 mb-3">
            <Users size={16} className="text-emerald-400" />
            Joined Players ({participants.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {participants.map((p) => {
              const isMe = p.userId === userId;
              const isPlayerHost = p.userId === hostId;
              return (
                <div
                  key={p.userId}
                  className="flex items-center gap-3 p-3 rounded-xl bg-slate-900/70 border border-slate-700"
                >
                  <div
                    className={`w-9 h-9 rounded-full bg-gradient-to-tr ${getAvatarColor(
                      p.userName
                    )} flex items-center justify-center text-white text-xs font-bold shrink-0`}
                  >
                    {getInitials(p.userName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate flex items-center gap-1">
                      <span className="truncate">{p.userName}</span>
                      {isMe && (
                        <span className="text-[10px] text-purple-400 font-semibold">
                          (You)
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-400 flex items-center gap-1">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          p.connected ? "bg-emerald-400" : "bg-slate-500"
                        }`}
                      />
                      {isPlayerHost ? (
                        <span className="text-amber-300 inline-flex items-center gap-0.5 font-medium">
                          <Crown size={10} /> Host
                        </span>
                      ) : (
                        "Ready"
                      )}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          {isHost ? (
            <button
              type="button"
              onClick={handleStartBattle}
              disabled={participants.length === 0}
              className="flex-1 py-3.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 disabled:from-slate-600 disabled:to-slate-700 text-white font-bold rounded-xl shadow-lg inline-flex items-center justify-center gap-2 transition-all"
            >
              <Play size={18} /> Start Battle
            </button>
          ) : (
            <div className="flex-1 py-3 px-4 rounded-xl bg-slate-900/70 border border-amber-500/30 text-center text-amber-300 text-sm font-medium">
              Waiting for host to start the battle...
            </div>
          )}
          <button
            type="button"
            onClick={handleExit}
            className="px-6 py-3.5 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut size={16} /> Back
          </button>
        </div>
      </div>
    );
  }

  // -- Active Question & Round Reveal --
  if ((status === "question" || status === "reveal") && currentQuestion) {
    const isReveal = status === "reveal";
    const totalPicks = optionCounts.reduce((acc, c) => acc + c, 0);

    return (
      <div className="w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Main Question Card */}
        <div className="lg:col-span-2 bg-slate-800 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-5">
          {/* Header + Synchronized Countdown Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Question {questionIndex + 1} / {totalQuestions}
                </span>
                {currentQuestion.type && (
                  <span className="px-2 py-0.5 rounded bg-slate-700 text-slate-300 uppercase">
                    {currentQuestion.type.replace("_", " ")}
                  </span>
                )}
                {currentQuestion.topic && (
                  <span className="px-2 py-0.5 rounded bg-slate-700/70 text-cyan-300">
                    {currentQuestion.topic}
                  </span>
                )}
              </div>

              {status === "question" ? (
                <span
                  className={`inline-flex items-center gap-1 font-mono text-sm font-bold ${
                    timerSeconds <= 5 ? "text-rose-400 animate-pulse" : "text-amber-300"
                  }`}
                >
                  <Timer size={14} /> {timerSeconds}s
                </span>
              ) : (
                <span className="text-emerald-400 font-bold uppercase tracking-wider">
                  Round Reveal
                </span>
              )}
            </div>

            <div className="w-full h-2.5 bg-slate-900 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-100 ${
                  isReveal
                    ? "bg-emerald-500"
                    : timerSeconds <= 5
                    ? "bg-rose-500"
                    : "bg-gradient-to-r from-amber-400 to-indigo-500"
                }`}
                style={{ width: isReveal ? "100%" : `${timerPct}%` }}
              />
            </div>
          </div>

          {/* Question Text & Optional Code Snippet */}
          <h2 className="text-xl sm:text-2xl font-bold text-white leading-snug">
            {currentQuestion.question}
          </h2>

          {currentQuestion.codeSnippet && (
            <pre className="p-4 rounded-xl bg-slate-950 border border-slate-700 text-cyan-200 font-mono text-xs sm:text-sm overflow-x-auto leading-relaxed">
              <code>{currentQuestion.codeSnippet}</code>
            </pre>
          )}

          {/* Options */}
          <div className="space-y-3">
            {(currentQuestion.options || []).map((opt, idx) => {
              const isSelected = selectedAnswer === idx;
              const isCorrectOpt = isReveal && idx === correctAnswer;
              const isWrongSelected = isReveal && isSelected && idx !== correctAnswer;
              const picks = optionCounts[idx] || 0;
              const pct = totalPicks > 0 ? Math.round((picks / totalPicks) * 100) : 0;

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectOption(idx)}
                  disabled={isReveal || isLocked || remainingMs <= 0}
                  className={`relative w-full text-left p-4 rounded-xl border-2 transition-all overflow-hidden ${
                    isCorrectOpt
                      ? "bg-emerald-500/20 border-emerald-500 text-white"
                      : isWrongSelected
                      ? "bg-rose-500/20 border-rose-500 text-white"
                      : isSelected && !isReveal
                      ? "bg-indigo-500/25 border-indigo-400 text-white"
                      : "bg-slate-900/70 border-slate-700 hover:border-slate-500 text-slate-100"
                  } ${isReveal || isLocked ? "cursor-default" : "cursor-pointer"}`}
                >
                  {isReveal && (
                    <div
                      className={`absolute inset-y-0 left-0 opacity-20 ${
                        isCorrectOpt ? "bg-emerald-400" : "bg-slate-500"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  )}
                  <div className="relative flex items-center justify-between gap-3">
                    <span className="font-medium">{opt}</span>
                    <div className="flex items-center gap-2 shrink-0 text-xs font-semibold">
                      {isReveal && (
                        <span className="text-slate-300 font-mono">{pct}%</span>
                      )}
                      {isCorrectOpt && <CheckCircle2 size={18} className="text-emerald-400" />}
                      {isWrongSelected && <XCircle size={18} className="text-rose-400" />}
                      {!isReveal && isSelected && isLocked && (
                        <span className="inline-flex items-center gap-1 text-indigo-300">
                          <Lock size={13} /> Locked
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Lock / Progress / Reveal Controls */}
          {status === "question" && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-slate-700">
              <p className="text-xs text-slate-400">
                {isLocked
                  ? "Answer locked! Waiting for round reveal..."
                  : "Pick an answer fast for bonus speed points!"}{" "}
                <span className="text-emerald-400 font-semibold font-mono ml-1">
                  ({answeredCount}/{totalParticipants || participants.length} answered)
                </span>
              </p>
              {isHost && (
                <button
                  type="button"
                  onClick={handleManualReveal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-semibold text-white"
                >
                  <Eye size={13} /> Reveal Now
                </button>
              )}
            </div>
          )}

          {isReveal && (
            <div className="space-y-4 pt-2 border-t border-slate-700">
              {explanation && (
                <div className="p-4 rounded-xl bg-slate-900/80 border border-indigo-500/40">
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-1">
                    Explanation
                  </p>
                  <p className="text-sm text-slate-200 leading-relaxed">{explanation}</p>
                </div>
              )}

              {isHost ? (
                <button
                  type="button"
                  onClick={handleNextQuestion}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold inline-flex items-center justify-center gap-2 shadow-lg transition-all"
                >
                  {isLastQuestion ? (
                    <>
                      <Trophy size={18} /> Show Final Podium
                    </>
                  ) : (
                    <>
                      Next Question <ArrowRight size={18} />
                    </>
                  )}
                </button>
              ) : (
                <p className="text-center text-sm text-amber-300 font-medium">
                  Waiting for host to start the next question...
                </p>
              )}
            </div>
          )}
        </div>

        {/* Live Leaderboard Sidebar */}
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-2xl flex flex-col">
          <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2 mb-3 pb-2 border-b border-slate-700">
            <Trophy size={16} className="text-amber-400" />
            Live Leaderboard
          </h3>
          <div className="space-y-2 overflow-y-auto max-h-96 pr-1">
            {(leaderboard.length > 0 ? leaderboard : participants).map((row, idx) => (
              <div
                key={row.userId}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border ${
                  row.userId === userId
                    ? "bg-indigo-600/20 border-indigo-500/50"
                    : "bg-slate-900/70 border-slate-700/60"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                      idx === 0
                        ? "bg-amber-400 text-slate-950"
                        : idx === 1
                        ? "bg-slate-300 text-slate-950"
                        : idx === 2
                        ? "bg-orange-600 text-white"
                        : "bg-slate-700 text-slate-300"
                    }`}
                  >
                    {row.rank || idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {row.userName}
                      {row.userId === userId && (
                        <span className="text-[10px] text-purple-300 ml-1">(You)</span>
                      )}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {row.correctCount}/{totalQuestions} correct
                    </p>
                  </div>
                </div>
                <span className="font-mono text-sm font-bold text-emerald-400 shrink-0">
                  {row.score}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // -- Final Podium & Rankings --
  const topThree = leaderboard.slice(0, 3);
  const podiumOrder = [topThree[1], topThree[0], topThree[2]].filter(Boolean);

  return (
    <div className="w-full max-w-4xl mx-auto bg-slate-800 border border-slate-700 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
      <div className="text-center space-y-2">
        <Trophy className="mx-auto text-amber-400" size={44} />
        <h2 className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-purple-400 to-indigo-400">
          Battle Complete!
        </h2>
        <p className="text-slate-400 text-sm">
          Room <span className="font-mono text-emerald-400">{roomCode}</span> •{" "}
          {totalQuestions} Questions
        </p>
      </div>

      {/* Top 3 Podium */}
      {podiumOrder.length > 0 && (
        <div className="flex items-end justify-center gap-3 sm:gap-5 pt-4 pb-2">
          {podiumOrder.map((player) => {
            const isFirst = player.rank === 1;
            const isSecond = player.rank === 2;
            const barHeight = isFirst ? "h-32" : isSecond ? "h-24" : "h-20";
            const barColor = isFirst
              ? "from-amber-400 to-yellow-600"
              : isSecond
              ? "from-slate-300 to-slate-500"
              : "from-orange-500 to-amber-700";

            return (
              <div
                key={player.userId}
                className="flex flex-col items-center w-28 sm:w-36"
              >
                <div
                  className={`w-12 h-12 rounded-full bg-gradient-to-tr ${getAvatarColor(
                    player.userName
                  )} flex items-center justify-center text-white font-bold text-sm mb-2 shadow-lg ring-2 ${
                    isFirst ? "ring-amber-300" : "ring-slate-600"
                  }`}
                >
                  {getInitials(player.userName)}
                </div>
                <p className="text-xs sm:text-sm font-bold text-white truncate max-w-full">
                  {player.userName}
                </p>
                <p className="text-[11px] font-mono text-emerald-400 font-semibold mb-2">
                  {player.score} pts
                </p>
                <div
                  className={`w-full ${barHeight} rounded-t-xl bg-gradient-to-b ${barColor} flex items-center justify-center text-slate-950 text-2xl font-black shadow-lg`}
                >
                  #{player.rank}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Rankings Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-700">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-900/90 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-4 py-3">Rank</th>
              <th className="px-4 py-3">Player</th>
              <th className="px-4 py-3 text-right">Correct</th>
              <th className="px-4 py-3 text-right">Time</th>
              <th className="px-4 py-3 text-right">Points</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/70">
            {leaderboard.map((row) => (
              <tr
                key={row.userId}
                className={row.userId === userId ? "bg-indigo-600/15" : "bg-slate-800/60"}
              >
                <td className="px-4 py-3 font-mono font-bold text-amber-300">
                  #{row.rank}
                </td>
                <td className="px-4 py-3 font-semibold text-white">
                  {row.userName}
                  {row.userId === userId && (
                    <span className="text-[10px] text-purple-300 ml-1.5">(You)</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right text-slate-200 font-mono">
                  {row.correctCount}/{totalQuestions}
                </td>
                <td className="px-4 py-3 text-right text-slate-400 font-mono">
                  {row.totalTimeSeconds}s
                </td>
                <td className="px-4 py-3 text-right font-mono font-bold text-emerald-400">
                  {row.score}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={() => nav("/testDashboard")}
          className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl inline-flex items-center gap-2 transition-colors"
        >
          <BarChart3 size={16} /> View Analytics Dashboard
        </button>
        {isHost && (
          <button
            type="button"
            onClick={handleResetBattle}
            className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl inline-flex items-center gap-2 transition-colors"
          >
            <RotateCcw size={16} /> Rematch
          </button>
        )}
        <button
          type="button"
          onClick={handleExit}
          className="px-6 py-2.5 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold rounded-xl transition-colors"
        >
          Back to Lobby
        </button>
      </div>
    </div>
  );
}
