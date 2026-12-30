import ActiveMembers from "../components/ActiveMembers";
import React, { useRef, useState, useEffect, useCallback } from "react";
import { debounce } from "lodash";
import { Editor } from "@monaco-editor/react";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { useNavigate } from "react-router-dom";
import {
  RotateCcw,
  Play,
  ChevronLeft,
  ChevronRight,
  Terminal,
  BookOpen,
  Code,
  Users,
} from "lucide-react";
import { io } from "socket.io-client";
import { executeCode } from "../assets/api";
import { BACKEND_URL } from "../config";
import { PROBLEMS } from "../data/problems";

const DIFFICULTY_STYLES = {
  Easy: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  Medium: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  Hard: "bg-rose-500/15 text-rose-400 border-rose-500/30",
};

const normalizeRoomCode = (value) =>
  String(value || "").trim().toUpperCase();

// --- Main Component ---
const CodeCollab = () => {
  const nav = useNavigate();
  const socketRef = useRef(null);
  const rawRoomCode = localStorage.getItem("roomCode");
  const roomCode = normalizeRoomCode(rawRoomCode);
  const currentUserId = (
    localStorage.getItem("userId") ||
    localStorage.getItem("userName") ||
    (localStorage.getItem("email") || "").split("@")[0] ||
    ""
  ).trim();
  const currentUserName = (
    localStorage.getItem("userName") ||
    currentUserId ||
    (localStorage.getItem("email") || "").split("@")[0] ||
    "User"
  ).trim();
  const client = currentUserId;
  const [roomMembers, setRoomMembers] = useState([]);
  const [hostId, setHostId] = useState(null);
  const [quizEditors, setQuizEditors] = useState([]);
  const [memberNames, setMemberNames] = useState({});
  const [showMembers, setShowMembers] = useState(false);
  const membersPopoverRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        membersPopoverRef.current &&
        !membersPopoverRef.current.contains(event.target)
      ) {
        setShowMembers(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const editorRef = useRef(null);
  const isRemoteUpdateRef = useRef(false);
  const lastRemoteValueRef = useRef(null);
  const [value, setValue] = useState("");
  const [output, setOutput] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [language, setLanguage] = useState("java");
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [leave, setLeave] = useState(false);

  const leaveRoom = () => {
    socketRef.current?.emit("leave-room", {
      roomCode,
      code: roomCode,
      userId: currentUserId,
      client: currentUserId,
    });
    localStorage.removeItem("roomCode");
    if (normalizeRoomCode(localStorage.getItem("hostRoomCode")) === roomCode) {
      localStorage.removeItem("hostRoomCode");
    }
    setLeave(true);
  };

  const handleGrantQuiz = (targetUserId) => {
    socketRef.current?.emit("quiz:grant-permission", {
      roomCode,
      targetUserId,
    });
  };

  const handleRevokeQuiz = (targetUserId) => {
    socketRef.current?.emit("quiz:revoke-permission", {
      roomCode,
      targetUserId,
    });
  };

  const handleKickMember = (targetUserId) => {
    socketRef.current?.emit("room:kick-member", {
      roomCode,
      targetUserId,
    });
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (!roomCode || !client) {
      toast.error("You are not in a collaboration room. Redirecting...");
      const timer = setTimeout(() => nav("/"), 2000);
      return () => clearTimeout(timer);
    }

    const socket = io(BACKEND_URL, {
      transports: ["websocket", "polling"],
      secure: BACKEND_URL.startsWith("https"),
      reconnection: true,
    });
    socketRef.current = socket;

    const isKnownHost =
      normalizeRoomCode(localStorage.getItem("hostRoomCode")) === roomCode;

    const join = () => {
      socket.emit("join-room", {
        roomCode,
        userId: currentUserId,
        userName: currentUserName,
        isCreator: isKnownHost,
      });
    };

    const handleMembers = (list) => {
      if (Array.isArray(list) && list.length > 0) {
        setRoomMembers(
          Array.from(new Set(list.filter(Boolean).map((m) => String(m).trim())))
        );
      } else {
        setRoomMembers([currentUserId]);
      }
    };

    const handleRoomMeta = (meta = {}) => {
      if (meta.roomCode && normalizeRoomCode(meta.roomCode) !== roomCode) {
        return;
      }
      if ("hostId" in meta) {
        setHostId(meta.hostId || null);
      }
      if (Array.isArray(meta.quizEditors)) {
        setQuizEditors(meta.quizEditors);
      }
      if (meta.memberNames && typeof meta.memberNames === "object") {
        setMemberNames(meta.memberNames);
      }
    };

    const handleKicked = (payload = {}) => {
      toast.error("You were removed from the room by the host");
      const kickedRoom = normalizeRoomCode(payload.roomCode || roomCode);
      localStorage.removeItem("roomCode");
      if (
        normalizeRoomCode(localStorage.getItem("hostRoomCode")) === kickedRoom
      ) {
        localStorage.removeItem("hostRoomCode");
      }
      socket.disconnect();
      nav("/dashboard");
    };

    const handleRemoteEditor = (payload) => {
      if (payload && typeof payload === "object" && payload.senderId === socket.id) {
        return;
      }
      const change = typeof payload === "string" ? payload : payload?.change;
      if (typeof change !== "string") return;
      if (editorRef.current?.getValue() === change) return;

      lastRemoteValueRef.current = change;
      isRemoteUpdateRef.current = true;
      setValue((prev) => (prev === change ? prev : change));
      setTimeout(() => {
        isRemoteUpdateRef.current = false;
      }, 0);
    };

    const handleLeaveRoom = ({ code, client: leavingClient }) => {
      toast.info(`${leavingClient} left room ${code}`);
    };

    socket.on("active-room-members", handleMembers);
    socket.on("room-meta", handleRoomMeta);
    socket.on("room:kicked", handleKicked);
    socket.on("editor", handleRemoteEditor);
    socket.on("leave-room", handleLeaveRoom);
    socket.on("connect", join);

    setRoomMembers([currentUserId]);
    if (socket.connected) {
      join();
    }

    return () => {
      socket.off("active-room-members", handleMembers);
      socket.off("room-meta", handleRoomMeta);
      socket.off("room:kicked", handleKicked);
      socket.off("editor", handleRemoteEditor);
      socket.off("leave-room", handleLeaveRoom);
      socket.off("connect", join);
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [roomCode, client, currentUserId, currentUserName, nav]);

  const onMount = (editor) => {
    editorRef.current = editor;
    editor.focus();
  };

  const handleEditor = useCallback(
    debounce((newValue) => {
      if (!roomCode) return;
      socketRef.current?.emit("editor", { change: newValue, code: roomCode });
    }, 500),
    [roomCode]
  );

  useEffect(() => {
    return () => handleEditor.cancel();
  }, [handleEditor]);

  const runCode = async () => {
    const sourceCode = editorRef.current?.getValue().trim();
    if (!sourceCode) {
      toast.warn("Code editor is empty!");
      return;
    }
    setIsLoading(true);
    setOutput("Running code...");
    try {
      const { run: result } = await executeCode(language, sourceCode);
      setOutput(result?.output || "No output returned.");
    } catch (error) {
      console.error("Code execution error:", error);
      setOutput("Execution failed. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const resetCode = () => {
    const resetValue = `// Code reset at ${new Date().toLocaleTimeString()}`;
    handleEditor.cancel();
    setValue(resetValue);
    if (roomCode) {
      socketRef.current?.emit("editor", { change: resetValue, code: roomCode });
    }
  };

  const nextQuestion = () =>
    setCurrentQuestionIndex((prev) => (prev + 1) % PROBLEMS.length);
  const previousQuestion = () =>
    setCurrentQuestionIndex(
      (prev) => (prev - 1 + PROBLEMS.length) % PROBLEMS.length
    );

  const currentQuestion = PROBLEMS[currentQuestionIndex];

  return (
    <div className="bg-slate-900 text-white min-h-screen font-sans">
      <div className="flex flex-col lg:flex-row gap-4 p-4 h-screen">
        {/* Left Panel: Problem Description */}
        <div className="lg:w-[35%] min-h-0 bg-slate-800/50 border border-slate-700 rounded-xl flex flex-col p-6 shadow-lg">
          <div className="flex justify-between items-center mb-3 pb-3 border-b border-slate-700">
            <h2 className="text-xl font-bold text-purple-400 flex items-center gap-2">
              <BookOpen size={20} /> Problem Description
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-slate-400">
                {currentQuestionIndex + 1}/{PROBLEMS.length}
              </span>
              <button
                onClick={previousQuestion}
                className="p-2 rounded-md bg-slate-700 hover:bg-slate-600 transition-colors"
                title="Previous Question"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                onClick={nextQuestion}
                className="p-2 rounded-md bg-slate-700 hover:bg-slate-600 transition-colors"
                title="Next Question"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <div className="mb-4">
            <select
              aria-label="Select problem"
              value={currentQuestionIndex}
              onChange={(e) => setCurrentQuestionIndex(Number(e.target.value))}
              className="w-full bg-slate-900/80 text-slate-100 px-3 py-2 text-sm rounded-lg border border-slate-600 focus:outline-none focus:ring-2 focus:ring-purple-500"
            >
              {PROBLEMS.map((problem, index) => (
                <option key={problem.id} value={index}>
                  {problem.id}. {problem.title} ({problem.difficulty})
                </option>
              ))}
            </select>
          </div>

          {currentQuestion ? (
            <div className="space-y-4 overflow-y-auto flex-grow pr-2 min-h-0">
              <div className="space-y-2">
                <h3 className="text-xl font-semibold text-white">
                  {currentQuestion.id}. {currentQuestion.title}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full border ${
                      DIFFICULTY_STYLES[currentQuestion.difficulty] ||
                      "bg-slate-700 text-slate-300 border-slate-600"
                    }`}
                  >
                    {currentQuestion.difficulty}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full bg-slate-700/70 text-slate-300 border border-slate-600">
                    {currentQuestion.topic}
                  </span>
                </div>
              </div>
              <p className="text-slate-400 text-sm leading-relaxed">
                {currentQuestion.description}
              </p>

              <div className="space-y-3">
                <h4 className="font-semibold text-slate-300">Examples:</h4>
                {currentQuestion.examples.map((ex, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-900/70 rounded-lg p-4 space-y-1.5 text-sm font-mono border border-slate-700"
                  >
                    <p className="text-xs font-sans font-semibold text-slate-400 uppercase tracking-wide">
                      Example {idx + 1}
                    </p>
                    <p className="break-words">
                      <span className="text-cyan-400">Input:</span> {ex.input}
                    </p>
                    <p className="break-words">
                      <span className="text-cyan-400">Output:</span> {ex.output}
                    </p>
                    {ex.explanation && (
                      <p className="text-slate-300">
                        <span className="text-slate-500">Explanation:</span>{" "}
                        {ex.explanation}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {currentQuestion.constraints?.length > 0 && (
                <div>
                  <h4 className="font-semibold text-slate-300 mb-2">
                    Constraints:
                  </h4>
                  <ul className="list-disc list-inside space-y-1 text-xs font-mono text-slate-400 bg-slate-900/50 border border-slate-700/80 rounded-lg p-3">
                    {currentQuestion.constraints.map((constraint, idx) => (
                      <li key={idx}>{constraint}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center h-full text-slate-500 animate-pulse">
              Loading Problem...
            </div>
          )}
        </div>

        {/* Right Panel: Editor and Console */}
        <div className="lg:w-[65%] flex flex-col gap-4">
          <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-3 flex justify-between items-center shadow-lg">
            <div className="flex items-center gap-4">
              <div className="relative">
                <Code
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="bg-slate-700 text-white pl-9 pr-3 py-2 text-sm rounded-md border border-slate-600 focus:outline-none focus:ring-2 focus:ring-purple-500 appearance-none"
                >
                  <option value="java">Java</option>
                  <option value="javascript">JavaScript</option>
                  <option value="python">Python</option>
                  <option value="cpp">C++</option>
                </select>
              </div>
              <button
                onClick={resetCode}
                className="p-2 text-slate-400 hover:text-white transition-colors"
                title="Reset Code"
              >
                <RotateCcw size={16} />
              </button>
            </div>
            <div className="flex items-center gap-3">
              <div className="relative" ref={membersPopoverRef}>
                <button
                  type="button"
                  onClick={() => setShowMembers((prev) => !prev)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-700/80 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-emerald-400 transition-colors"
                  title="View active room members"
                >
                  <Users size={14} />
                  <span>
                    {Array.from(new Set(roomMembers.filter(Boolean))).length || 1}{" "}
                    Online
                  </span>
                </button>
                {showMembers && (
                  <div className="absolute right-0 top-full mt-2 z-50 w-80">
                    <ActiveMembers
                      members={roomMembers}
                      currentUser={currentUserId}
                      hostId={hostId}
                      quizEditors={quizEditors}
                      memberNames={{
                        ...memberNames,
                        [currentUserId]:
                          memberNames[currentUserId] || currentUserName,
                      }}
                      onGrantQuiz={handleGrantQuiz}
                      onRevokeQuiz={handleRevokeQuiz}
                      onKickMember={handleKickMember}
                    />
                  </div>
                )}
              </div>
              <button
                onClick={runCode}
                disabled={isLoading}
                className="px-5 py-2 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-lg hover:from-green-600 hover:to-emerald-700 transition-all flex items-center gap-2 font-semibold text-sm disabled:from-slate-600 disabled:to-slate-700 disabled:cursor-wait transform hover:scale-105"
              >
                <Play size={16} />
                {isLoading ? "Running..." : "Run Code"}
              </button>
            </div>
          </div>

          <div className="flex-grow bg-slate-800 rounded-xl overflow-hidden border border-slate-700 shadow-inner">
            <Editor
              height="100%"
              theme="vs-dark"
              language={language}
              value={value}
              onMount={onMount}
              onChange={(newValue) => {
                const nextValue = newValue ?? "";
                if (isRemoteUpdateRef.current && nextValue === lastRemoteValueRef.current) {
                  isRemoteUpdateRef.current = false;
                  return;
                }
                isRemoteUpdateRef.current = false;
                setValue(nextValue);
                handleEditor(nextValue);
              }}
              options={{
                fontSize: 14,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                automaticLayout: true,
                wordWrap: "on",
                padding: { top: 20, bottom: 20 },
                lineNumbers: "on",
                roundedSelection: false,
              }}
            />
          </div>

          <div className="h-48 bg-slate-800/50 border border-slate-700 rounded-xl p-4 flex flex-col shadow-lg">
            <h3 className="text-md font-semibold mb-2 flex items-center gap-2 text-slate-300 border-b border-slate-700 pb-2">
              <Terminal size={16} /> Console
            </h3>
            <div className="font-mono text-sm text-slate-400 whitespace-pre-wrap overflow-y-auto flex-grow pt-2 pr-2">
              {output ? (
                <span
                  className={
                    output.startsWith("Error")
                      ? "text-red-400"
                      : "text-green-400"
                  }
                >{`> ${output}`}</span>
              ) : (
                <span className="text-slate-600">{`> Output will appear here...`}</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CodeCollab;

