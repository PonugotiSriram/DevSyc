import { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
import { RoomEntry } from "../components/Room-entry";
import { QuizUpload } from "../components/Quiz-upload";
import { QuizRenderer } from "../components/Quiz-render";
import ActiveMembers from "../components/ActiveMembers";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { BACKEND_URL } from "../config";

// --- SVG Icons for a polished look ---
const UploadIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-5 mr-2"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
    />
  </svg>
);

const AiIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-5 mr-2"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
    />
  </svg>
);

const PlayIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-5 mr-2"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const ExitIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-5 mr-2"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
    />
  </svg>
);

const normalizeRoomCode = (value) =>
  String(value || "").trim().toUpperCase();

export default function Test() {
  const nav = useNavigate();
  const socketRef = useRef(null);
  const [roomCode, setRoomCode] = useState(() =>
    normalizeRoomCode(localStorage.getItem("roomCode"))
  );
  const [quizData, setQuizData] = useState(null);
  const [userId, setUserId] = useState(
    () =>
      (
        localStorage.getItem("userId") ||
        localStorage.getItem("userName") ||
        ""
      ).trim()
  );
  const [hostId, setHostId] = useState(null);
  const [quizEditors, setQuizEditors] = useState([]);
  const [roomMembers, setRoomMembers] = useState([]);
  const [memberNames, setMemberNames] = useState({});
  const [isCreatorClaim, setIsCreatorClaim] = useState(
    () =>
      Boolean(roomCode) &&
      normalizeRoomCode(localStorage.getItem("hostRoomCode")) === roomCode
  );
  const [quizSubject, setQuizSubject] = useState("");
  const [quizDifficulty, setQuizDifficulty] = useState("easy");
  const [isGenerating, setIsGenerating] = useState(false);

  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("default");

  const currentUserName = (
    localStorage.getItem("userName") ||
    userId ||
    (localStorage.getItem("email") || "").split("@")[0] ||
    "User"
  ).trim();

  const isRoomHost = Boolean(userId && hostId && userId === hostId);
  const canCreateQuiz =
    isRoomHost ||
    (Boolean(userId) && quizEditors.includes(userId)) ||
    localStorage.getItem("role") === "admin";

  useEffect(() => {
    setLoading(false);
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }, [roomCode, userId]);

  useEffect(() => {
    const normalizedCode = normalizeRoomCode(roomCode);
    if (!normalizedCode || !userId) return;

    const socket = io(BACKEND_URL, {
      transports: ["websocket", "polling"],
      secure: BACKEND_URL.startsWith("https"),
      reconnection: true,
    });
    socketRef.current = socket;

    const shouldClaimHost =
      isCreatorClaim ||
      normalizeRoomCode(localStorage.getItem("hostRoomCode")) === normalizedCode;

    const join = () => {
      socket.emit("join-room", {
        roomCode: normalizedCode,
        userId,
        userName: currentUserName,
        isCreator: shouldClaimHost,
      });
    };

    const handleMembers = (list) => {
      if (Array.isArray(list)) {
        setRoomMembers(
          Array.from(new Set(list.filter(Boolean).map((m) => String(m).trim())))
        );
      }
    };

    const handleRoomMeta = (meta = {}) => {
      if (meta.roomCode && normalizeRoomCode(meta.roomCode) !== normalizedCode) {
        return;
      }
      if ("hostId" in meta) {
        setHostId(meta.hostId || null);
        if (meta.hostId && meta.hostId === userId) {
          localStorage.setItem("role", "admin");
          localStorage.setItem("hostRoomCode", normalizedCode);
        }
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
      const kickedRoom = normalizeRoomCode(payload.roomCode || normalizedCode);
      localStorage.removeItem("roomCode");
      if (normalizeRoomCode(localStorage.getItem("hostRoomCode")) === kickedRoom) {
        localStorage.removeItem("hostRoomCode");
      }
      socket.disconnect();
      nav("/dashboard");
    };

    socket.on("connect", join);
    socket.on("active-room-members", handleMembers);
    socket.on("room-meta", handleRoomMeta);
    socket.on("room:kicked", handleKicked);

    if (socket.connected) {
      join();
    }

    return () => {
      socket.off("connect", join);
      socket.off("active-room-members", handleMembers);
      socket.off("room-meta", handleRoomMeta);
      socket.off("room:kicked", handleKicked);
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [roomCode, userId, currentUserName, isCreatorClaim, nav]);

  const handleRoomJoin = (code, id, isCreator = false) => {
    const normalizedCode = normalizeRoomCode(code);
    localStorage.setItem("roomCode", normalizedCode);
    localStorage.setItem("userId", id);
    if (isCreator) {
      localStorage.setItem("role", "admin");
      localStorage.setItem("hostRoomCode", normalizedCode);
    }
    setIsCreatorClaim(Boolean(isCreator));
    setHostId(isCreator ? id : null);
    setQuizEditors([]);
    setRoomCode(normalizedCode);
    setUserId(id);
    setView("default");
  };

  const handleQuizUpload = (data) => {
    setQuizData(data);
    setView("quizRender");
  };

  const handleExitRoom = () => {
    const normalizedCode = normalizeRoomCode(roomCode);
    if (socketRef.current && normalizedCode) {
      socketRef.current.emit("leave-room", {
        roomCode: normalizedCode,
        userId,
      });
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    localStorage.removeItem("roomCode");
    if (normalizeRoomCode(localStorage.getItem("hostRoomCode")) === normalizedCode) {
      localStorage.removeItem("hostRoomCode");
    }
    setRoomCode(null);
    setHostId(null);
    setQuizEditors([]);
    setRoomMembers([]);
    setMemberNames({});
    setIsCreatorClaim(false);
    setQuizData(null);
    setView("default");
    nav("/test");
  };

  const handleGrantQuiz = (targetUserId) => {
    socketRef.current?.emit("quiz:grant-permission", {
      roomCode: normalizeRoomCode(roomCode),
      targetUserId,
    });
  };

  const handleRevokeQuiz = (targetUserId) => {
    socketRef.current?.emit("quiz:revoke-permission", {
      roomCode: normalizeRoomCode(roomCode),
      targetUserId,
    });
  };

  const handleKickMember = (targetUserId) => {
    socketRef.current?.emit("room:kick-member", {
      roomCode: normalizeRoomCode(roomCode),
      targetUserId,
    });
  };

  const generateQuiz = async () => {
    if (isGenerating) return;
    const normalizedCode = normalizeRoomCode(roomCode);
    if (!quizSubject.trim()) {
      toast.error("Please enter a subject.");
      return;
    }
    if (!normalizedCode) {
      toast.error("No room code found. Please join a room first.");
      return;
    }

    try {
      setIsGenerating(true);
      const response = await fetch(`${BACKEND_URL}/api/init-quiz`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjects: [quizSubject.trim()],
          difficulty: quizDifficulty,
          roomCode: normalizedCode,
        }),
      });

      const data = await response.json();
      if (response.ok && data.success) {
        if (data.usedFallback) {
          toast.warn(
            data.message || "AI unavailable — loaded fallback quiz questions."
          );
        }
        if (Array.isArray(data.quizData)) {
          setQuizData(data.quizData);
        }
        setView("quizRender");
      } else {
        const msg = data.error || data.message || "Failed to generate quiz.";
        toast.error(msg);
      }
    } catch (err) {
      console.error("Error:", err);
      toast.error(err.message || "An error occurred while generating the quiz.");
    } finally {
      setIsGenerating(false);
    }
  };

  // --- UI Rendering with improved styling ---

  if (loading) {
    return (
      <main className="flex items-center justify-center min-h-screen bg-slate-900 text-white p-4">
        <h1 className="text-3xl font-bold animate-pulse">Loading...</h1>
      </main>
    );
  }

  if (!roomCode || !userId) {
    return (
      <main className="min-h-screen bg-slate-900 text-white p-4 flex flex-col items-center justify-center">
        <div className="w-full max-w-md">
          <h1 className="text-4xl font-bold text-center mb-2 text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-indigo-600">
            Quiz Room
          </h1>
          <p className="text-center text-slate-400 mb-8">
            Join a room to start a quiz session.
          </p>
          <RoomEntry onRoomJoin={handleRoomJoin} />
        </div>
      </main>
    );
  }

  const renderContent = () => {
    switch (view) {
      case "roomEntry":
        return <RoomEntry onRoomJoin={handleRoomJoin} />;
      case "quizUpload":
        return canCreateQuiz ? (
          <QuizUpload onQuizUpload={handleQuizUpload} roomCode={roomCode} />
        ) : (
          <div className="bg-slate-800 border border-slate-700 rounded-lg p-8 text-center shadow-lg">
            <p className="text-amber-400 text-lg font-semibold">
              Waiting for host permission
            </p>
            <p className="text-slate-300 mt-2">
              Only the host or an authorized quiz editor can upload quizzes.
            </p>
            <button
              className="mt-6 px-6 py-2 bg-indigo-600 text-white font-semibold rounded-lg shadow-md hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:ring-opacity-75 transition-transform transform hover:scale-105"
              onClick={() => setView("default")}
            >
              Back to Lobby
            </button>
          </div>
        );
      case "quizRender":
        return (
          <QuizRenderer
            roomCode={roomCode}
            userId={userId}
            onExit={() => setView("default")}
          />
        );
      case "generateAI":
        return canCreateQuiz ? (
          <div className="w-full max-w-md bg-slate-800 p-6 rounded-xl shadow-2xl border border-slate-700">
            <h2 className="text-2xl font-bold mb-4 text-center text-white">
              Generate Quiz with AI
            </h2>
            <div className="space-y-4">
              <input
                type="text"
                placeholder="Subject (e.g., Java, React)"
                value={quizSubject}
                onChange={(e) => setQuizSubject(e.target.value)}
                className="w-full p-3 bg-slate-700 text-white border-2 border-slate-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
              />
              <select
                value={quizDifficulty}
                onChange={(e) => setQuizDifficulty(e.target.value)}
                className="w-full p-3 bg-slate-700 text-white border-2 border-slate-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition appearance-none"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
              <button
                className="w-full flex items-center justify-center bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-bold rounded-lg px-4 py-3 hover:from-purple-700 hover:to-indigo-700 disabled:from-slate-600 disabled:to-slate-700 disabled:cursor-wait disabled:hover:scale-100 transition-transform transform hover:scale-105 shadow-lg"
                onClick={generateQuiz}
                disabled={isGenerating}
              >
                <AiIcon />
                {isGenerating ? "Generating..." : "Generate Quiz"}
              </button>
              <button
                className="w-full bg-slate-600 text-slate-200 px-4 py-3 rounded-lg hover:bg-slate-500 disabled:opacity-50 disabled:cursor-not-allowed transition"
                onClick={() => setView("default")}
                disabled={isGenerating}
              >
                Back
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-slate-800 border border-slate-700 rounded-lg p-8 text-center shadow-lg">
            <p className="text-amber-400 text-lg font-semibold">
              Waiting for host permission
            </p>
            <p className="text-slate-300 mt-2">
              Ask the host to click &quot;Allow Quiz&quot; next to your name.
            </p>
            <button
              className="mt-6 px-6 py-2 bg-indigo-600 text-white font-semibold rounded-lg shadow-md hover:bg-indigo-700 transition"
              onClick={() => setView("default")}
            >
              Back to Lobby
            </button>
          </div>
        );
      default:
        return (
          <div className="flex flex-col lg:flex-row items-start justify-center gap-6 w-full">
            <div className="flex flex-col items-center gap-6 w-full max-w-md mx-auto lg:mx-0">
              <div className="bg-slate-800 border border-slate-700 p-4 rounded-lg w-full text-center shadow-lg">
                <p className="text-slate-400 text-sm">ROOM CODE</p>
                <p className="text-2xl font-mono tracking-widest text-green-400 my-1">
                  {roomCode}
                </p>
                <p className="text-slate-300">
                  You are the{" "}
                  <strong className="font-semibold text-indigo-400">
                    {isRoomHost
                      ? "Host"
                      : quizEditors.includes(userId)
                      ? "Quiz Editor"
                      : canCreateQuiz
                      ? "Quiz Creator"
                      : "Participant"}
                  </strong>
                </p>
              </div>

              {canCreateQuiz ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
                  <button
                    className="flex items-center justify-center p-4 bg-slate-700 text-white rounded-lg hover:bg-green-600 hover:scale-105 transition-all duration-200 shadow-md group"
                    onClick={() => setView("quizUpload")}
                  >
                    <UploadIcon />
                    <span className="font-semibold">Upload Quiz</span>
                  </button>
                  <button
                    className="flex items-center justify-center p-4 bg-slate-700 text-white rounded-lg hover:bg-purple-600 hover:scale-105 transition-all duration-200 shadow-md group"
                    onClick={() => setView("generateAI")}
                  >
                    <AiIcon />
                    <span className="font-semibold">AI Generate</span>
                  </button>
                </div>
              ) : (
                <div className="w-full bg-slate-800/80 border border-amber-500/30 rounded-lg p-3 text-center">
                  <p className="text-amber-300 text-sm font-medium">
                    Waiting for host to start the quiz...
                  </p>
                </div>
              )}

              <div className="w-full flex flex-col gap-4">
                <button
                  className="w-full flex items-center justify-center p-4 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 hover:scale-105 transition-all duration-200 shadow-lg"
                  onClick={() => setView("quizRender")}
                >
                  <PlayIcon />
                  <span className="font-bold text-lg">Take Quiz</span>
                </button>

                <button
                  className="w-full flex items-center justify-center p-4 bg-red-800 text-white rounded-lg hover:bg-red-700 hover:scale-105 transition-all duration-200 shadow-md"
                  onClick={handleExitRoom}
                >
                  <ExitIcon />
                  <span className="font-semibold">Exit Room</span>
                </button>
              </div>
            </div>

            <div className="w-full max-w-md mx-auto lg:mx-0">
              <ActiveMembers
                members={roomMembers.length > 0 ? roomMembers : [userId]}
                currentUser={userId}
                hostId={hostId}
                quizEditors={quizEditors}
                memberNames={{ ...memberNames, [userId]: memberNames[userId] || currentUserName }}
                onGrantQuiz={handleGrantQuiz}
                onRevokeQuiz={handleRevokeQuiz}
                onKickMember={handleKickMember}
              />
            </div>
          </div>
        );
    }
  };

  return (
    <main className="min-h-screen bg-slate-900 text-white p-4 flex flex-col items-center justify-center">
      <div className="w-full max-w-4xl flex flex-col items-center">
        <h1 className="text-4xl font-bold text-center mb-8 text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-indigo-600">
          Quiz Lobby
        </h1>
        {renderContent()}
      </div>
    </main>
  );
}

