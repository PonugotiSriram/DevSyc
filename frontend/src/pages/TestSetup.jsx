import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "react-toastify";
import BuildRoundedIcon from "@mui/icons-material/BuildRounded";
import { QuizUpload } from "../components/Quiz-upload";
import { RoomEntry } from "../components/Room-entry";
import { BACKEND_URL } from "../config";

const normalizeRoomCode = (value) =>
  String(value || "").trim().toUpperCase();

export default function TestSetup() {
  const nav = useNavigate();

  const initialRoomCode = normalizeRoomCode(localStorage.getItem("roomCode"));
  const initialIsHost = localStorage.getItem("role") === "admin";

  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [isHost, setIsHost] = useState(initialIsHost);
  const [checkingQuiz, setCheckingQuiz] = useState(false);
  const [waitingError, setWaitingError] = useState("");

  // "room" | "setup" | "waiting" | "done"
  const [step, setStep] = useState(() => {
    if (!initialRoomCode) return "room";
    return initialIsHost ? "setup" : "waiting";
  });

  const handleRoomJoin = (code, id) => {
    const normalizedCode = normalizeRoomCode(code);
    const host = localStorage.getItem("role") === "admin";
    localStorage.setItem("roomCode", normalizedCode);
    localStorage.setItem("userId", id);
    setRoomCode(normalizedCode);
    setIsHost(host);
    setWaitingError("");
    setStep(host ? "setup" : "waiting");
  };

  const handleQuizUpload = () => {
    setStep("done");
  };

  const handleTakeQuiz = async () => {
    if (checkingQuiz) return;
    const normalizedCode = normalizeRoomCode(roomCode);
    if (!normalizedCode) {
      setStep("room");
      return;
    }

    try {
      setCheckingQuiz(true);
      setWaitingError("");
      const res = await axios.post(`${BACKEND_URL}/api/get-quiz`, {
        roomCode: normalizedCode,
      });
      if (res.data?.success && Array.isArray(res.data.quizData) && res.data.quizData.length > 0) {
        nav("/test", { state: { roomCode: normalizedCode } });
      } else {
        const msg = "The host hasn't started the quiz yet. Please wait and try again.";
        setWaitingError(msg);
        toast.info(msg);
      }
    } catch (err) {
      const msg =
        err.response?.status === 404
          ? "The host hasn't uploaded or generated a quiz yet. Please wait and try again."
          : err.response?.data?.message || "Could not check quiz status. Please try again.";
      setWaitingError(msg);
      toast.info(msg);
    } finally {
      setCheckingQuiz(false);
    }
  };

  const steps = isHost ? ["Room", "Upload Quiz", "Ready"] : ["Room", "Waiting"];
  const stepIndex = isHost
    ? ["room", "setup", "done"].indexOf(step === "waiting" ? "room" : step)
    : ["room", "waiting"].indexOf(step === "setup" || step === "done" ? "waiting" : step);

  return (
    <main className="min-h-screen bg-slate-900 text-white p-6 flex flex-col items-center">
      {/* Header */}
      <div className="w-full max-w-3xl mb-8">
        <div className="flex items-center gap-3 mb-1">
          <BuildRoundedIcon className="text-indigo-400" fontSize="large" />
          <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-indigo-500">
            Test Setup
          </h1>
        </div>
        <p className="text-slate-400 text-sm ml-10">
          Create or join a room, then upload or generate a quiz for your participants.
        </p>
      </div>

      {/* Step indicator */}
      <div className="w-full max-w-3xl mb-6">
        <div className="flex items-center gap-2 text-sm">
          {steps.map((label, idx) => {
            const active = idx === stepIndex;
            const done = idx < stepIndex;
            return (
              <React.Fragment key={label}>
                <span
                  className={`px-3 py-1 rounded-full font-medium transition-all ${
                    active
                      ? "bg-indigo-600 text-white"
                      : done
                      ? "bg-green-700/40 text-green-400"
                      : "bg-slate-700 text-slate-400"
                  }`}
                >
                  {label}
                </span>
                {idx < steps.length - 1 && (
                  <span className="text-slate-600 select-none">›</span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      <div className="w-full max-w-3xl">
        {/* Step 1: Room entry */}
        {step === "room" && (
          <div className="space-y-4">
            <p className="text-slate-400 text-sm">
              Join an existing room as a participant, or create a room as the host.
            </p>
            <RoomEntry onRoomJoin={handleRoomJoin} />
          </div>
        )}

        {/* Participant waiting screen (non-admin role) */}
        {(step === "waiting" || (step === "setup" && !isHost)) && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-10 text-center shadow-lg">
            <div className="inline-flex items-center justify-center mb-4">
              <span className="h-3 w-3 rounded-full bg-amber-400 animate-pulse mr-2" />
              <span className="text-xs uppercase tracking-wider font-semibold text-amber-300">
                Participant
              </span>
            </div>
            <h2 className="text-2xl font-bold text-white mb-2">
              Waiting for host to start the quiz...
            </h2>
            <p className="text-slate-400 text-sm mb-4">
              Room Code:{" "}
              <span className="font-mono text-green-400 tracking-widest">
                {roomCode}
              </span>
            </p>
            <p className="text-slate-400 text-sm mb-6">
              Only the room creator (host) can upload or generate a quiz. Click below once the host has set it up.
            </p>
            {waitingError && (
              <p className="text-amber-300 text-sm mb-4">{waitingError}</p>
            )}
            <div className="flex gap-3 justify-center flex-wrap">
              <button
                onClick={handleTakeQuiz}
                disabled={checkingQuiz}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-600 disabled:cursor-wait text-white font-semibold rounded-lg transition-all"
              >
                {checkingQuiz ? "Checking..." : "Take Quiz"}
              </button>
              <button
                onClick={() => {
                  setWaitingError("");
                  setStep("room");
                }}
                className="px-6 py-2.5 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold rounded-lg transition-all"
              >
                Change Room
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Quiz upload/setup (host/admin only) */}
        {step === "setup" && isHost && roomCode && (
          <div className="space-y-4">
            <div className="bg-slate-800 border border-slate-700 rounded-lg p-4 mb-4 flex items-center justify-between">
              <div>
                <p className="text-slate-400 text-xs">ROOM CODE</p>
                <p className="text-xl font-mono tracking-widest text-green-400">
                  {roomCode}
                </p>
              </div>
              <span className="text-xs bg-indigo-700/40 text-indigo-300 px-3 py-1 rounded-full font-semibold">
                Host
              </span>
            </div>

            <QuizUpload onQuizUpload={handleQuizUpload} roomCode={roomCode} />
          </div>
        )}

        {/* Step 3: Done */}
        {step === "done" && (
          <div className="bg-slate-800 border border-green-700/40 rounded-xl p-10 text-center shadow-lg">
            <p className="text-5xl mb-4">✅</p>
            <h2 className="text-2xl font-bold text-green-400 mb-2">
              Quiz Ready!
            </h2>
            <p className="text-slate-300 mb-2">
              Your quiz has been uploaded and saved for room{" "}
              <span className="font-mono text-green-400">{roomCode}</span>.
            </p>
            <p className="text-slate-400 text-sm mb-6">
              Participants can now join the room and take the quiz.
            </p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => nav("/test")}
                className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg transition-all"
              >
                Go to Quiz Lobby
              </button>
              <button
                onClick={() => nav("/testDashboard")}
                className="px-6 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold rounded-lg transition-all"
              >
                View Dashboard
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
