import express, { json } from "express";
import { connect, Types } from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import { Server } from "socket.io";
import { createServer } from "http";
import authRoutes from "./routes/authRoutes.js";
import { rooms, users } from "./sharedState/sharedState.js";
import roomRoutes from "./routes/roomRoutes.js";
import Quiz from "./models/Quiz.js"; // Fixed casing to match actual file
import Result from "./models/Result.js";
import User from "./models/User.js";
import { generateQuiz } from "./ai-quiz.js";
import { jsonrepair } from "jsonrepair";
import chatHistory from "./models/chatRoom.js";
import blogRouter from "./routes/blogRoutes.js";
import executeRoutes from "./routes/execute.js";

dotenv.config();

const app = express();
app.use(json());
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

app.use(cors({ origin: "*" }));

//mongoDB connection
const connectDB = async () => {
  try {
    const conn = await connect(process.env.MONGO_URI);
    console.log(`Database connected, ${conn.connection.id}`);
  } catch (error) {
    console.error("MongoDB Atlas Error:", error.message || error);
  }
};
let timeOnline = {};
let connections = {};
let callConnections = {};
let callSocketMeta = {};
let activeBattles = {};
let roomHistory = {};
let boardRecords = {};
let roomHosts = {};
let roomQuizEditors = {};
let roomUserNames = {};

const BOARD_RECORD_TYPE_ORDER = {
  document: 0,
  page: 1,
  asset: 2,
  shape: 3,
  binding: 4,
};
const ALLOWED_BOARD_RECORD_TYPES = new Set(
  Object.keys(BOARD_RECORD_TYPE_ORDER)
);
const MAX_BOARD_RECORDS_PER_ROOM = 5000;

const isValidBoardRecord = (record) =>
  Boolean(
    record &&
      typeof record === "object" &&
      !Array.isArray(record) &&
      typeof record.id === "string" &&
      record.id.length > 0 &&
      ALLOWED_BOARD_RECORD_TYPES.has(record.typeName)
  );

const sortBoardRecords = (records) =>
  [...records].sort(
    (a, b) =>
      (BOARD_RECORD_TYPE_ORDER[a?.typeName] ?? 99) -
      (BOARD_RECORD_TYPE_ORDER[b?.typeName] ?? 99)
  );

const applyBoardChanges = (roomCode, changes) => {
  if (!changes || typeof changes !== "object") return null;

  if (!boardRecords[roomCode]) {
    boardRecords[roomCode] = {};
  }
  const roomState = boardRecords[roomCode];

  const added = Array.isArray(changes.added)
    ? changes.added.filter(isValidBoardRecord)
    : [];
  const updated = Array.isArray(changes.updated)
    ? changes.updated.filter(isValidBoardRecord)
    : [];
  const removed = Array.isArray(changes.removed)
    ? changes.removed.filter((id) => typeof id === "string" && id.length > 0)
    : [];

  if (!added.length && !updated.length && !removed.length) {
    return null;
  }

  for (const id of removed) {
    delete roomState[id];
  }

  for (const record of added) {
    if (
      record.id in roomState ||
      Object.keys(roomState).length < MAX_BOARD_RECORDS_PER_ROOM
    ) {
      roomState[record.id] = record;
    }
  }

  for (const record of updated) {
    if (
      record.id in roomState ||
      Object.keys(roomState).length < MAX_BOARD_RECORDS_PER_ROOM
    ) {
      roomState[record.id] = record;
    }
  }

  return { added, updated, removed };
};

//Routes
//Routes
app.use("/api/execute", executeRoutes);
app.use("/blog", blogRouter);
app.use("/", authRoutes);
app.use("/", roomRoutes);

const normalizeRoomCode = (value) =>
  typeof value === "string" ? value.trim().toUpperCase() : "";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const SOCKET_ID_REGEX = /^[A-Za-z0-9_-]{20}$/;

const isRawIdentifier = (value, socketId = "") => {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (socketId && trimmed === socketId) return true;
  if (OBJECT_ID_REGEX.test(trimmed)) return true;
  if (SOCKET_ID_REGEX.test(trimmed)) return true;
  return false;
};

const isStrongDisplayName = (value, { userId = "", socketId = "" } = {}) => {
  if (isRawIdentifier(value, socketId)) return false;
  const trimmed = value.trim();
  if (userId && trimmed === String(userId).trim()) return false;
  return true;
};

const lookupDisplayNameFromDb = async (userId) => {
  const cleanId = String(userId || "").trim();
  if (!cleanId) return null;
  try {
    let doc = null;
    if (Types.ObjectId.isValid(cleanId) && OBJECT_ID_REGEX.test(cleanId)) {
      doc = await User.findById(cleanId).select("username name").lean();
    } else if (!SOCKET_ID_REGEX.test(cleanId)) {
      doc = await User.findOne({ uid: cleanId }).select("username name").lean();
    }
    const dbName = String(doc?.username || doc?.name || "").trim();
    return dbName && !isRawIdentifier(dbName) ? dbName : null;
  } catch (err) {
    console.warn("User display name lookup failed:", err?.message || err);
    return null;
  }
};

const ensureRoomState = (cleanRoom) => {
  if (!rooms[cleanRoom]) rooms[cleanRoom] = [];
  if (!connections[cleanRoom]) connections[cleanRoom] = [];
  if (!callConnections[cleanRoom]) callConnections[cleanRoom] = [];
  if (!roomQuizEditors[cleanRoom]) roomQuizEditors[cleanRoom] = new Set();
  if (!roomUserNames[cleanRoom]) roomUserNames[cleanRoom] = {};
};

const sanitizeBattleQuestion = (q, index, total) => {
  if (!q) return null;
  return {
    index,
    total,
    type: q.type || "mcq",
    topic: q.topic || "",
    question: q.question || "",
    codeSnippet: q.codeSnippet || "",
    options: Array.isArray(q.options) ? q.options : [],
    // Strictly never include correctAnswer or explanation before reveal!
  };
};

const clearBattleTimer = (battle) => {
  if (battle?.revealTimer) {
    clearTimeout(battle.revealTimer);
    battle.revealTimer = null;
  }
};

const getBattleHostId = (cleanRoom, battle) =>
  roomHosts[cleanRoom] || battle?.hostId || null;

const isBattleHost = (cleanRoom, requesterId, battle) => {
  const hostId = getBattleHostId(cleanRoom, battle);
  return Boolean(requesterId && hostId && requesterId === hostId);
};

const buildBattleLeaderboard = (battle) => {
  if (!battle?.participants) return [];
  const currentAnswers = battle.answers?.[battle.currentIndex] || {};

  return Object.values(battle.participants)
    .map((p) => ({
      userId: p.userId,
      userName: p.userName || "Roommate",
      score: p.score || 0,
      correctCount: p.correctCount || 0,
      wrongCount: p.wrongCount || 0,
      totalTimeSeconds: Math.round((p.totalTimeSeconds || 0) * 10) / 10,
      answeredCurrent: Boolean(currentAnswers[p.userId]),
      connected: Boolean(p.connected),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      return a.totalTimeSeconds - b.totalTimeSeconds;
    })
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
};

const buildLobbyPayload = (cleanRoom, battle) => ({
  roomCode: cleanRoom,
  quizId: battle.quizId,
  hostId: getBattleHostId(cleanRoom, battle),
  status: battle.status,
  topic: battle.topic || "",
  difficulty: battle.difficulty || "medium",
  totalQuestions: battle.totalQuestions,
  perQuestionSeconds: battle.perQuestionSeconds,
  participants: buildBattleLeaderboard(battle),
});

const persistBattleResults = async (battle) => {
  if (!battle || battle.persisted) return;
  battle.persisted = true;

  try {
    const leaderboard = buildBattleLeaderboard(battle);
    const rankMap = new Map(leaderboard.map((row) => [row.userId, row.rank]));
    const docs = [];

    for (const participant of Object.values(battle.participants)) {
      const answerEntries = [];
      let correctCount = 0;

      for (let i = 0; i < battle.totalQuestions; i++) {
        const q = battle.questions[i];
        const submitted = battle.answers?.[i]?.[participant.userId] || null;
        const isCorrect = Boolean(submitted?.isCorrect);
        if (isCorrect) correctCount += 1;

        answerEntries.push({
          questionIndex: i,
          selectedAnswer: submitted ? submitted.selectedAnswer : null,
          correctAnswer: q?.correctAnswer ?? null,
          isCorrect,
          topic: q?.topic || "",
          type: q?.type || "mcq",
          timeSpentSeconds: submitted ? submitted.timeSpentSeconds : 0,
        });
      }

      const total = battle.totalQuestions;
      const accuracy = total > 0 ? Math.round((correctCount / total) * 100) : 0;

      docs.push({
        userId: participant.userId,
        userName: participant.userName || "",
        roomCode: battle.roomCode,
        score: correctCount,
        totalQuestions: total,
        total,
        accuracy,
        timeTakenSeconds: Math.round(participant.totalTimeSeconds || 0),
        answers: answerEntries,
        aiReport: {
          mode: "battle",
          battlePoints: participant.score || 0,
          rank: rankMap.get(participant.userId) || null,
        },
      });
    }

    if (docs.length > 0) {
      await Result.insertMany(docs);
      console.log(
        `[Battle] Persisted ${docs.length} QuizAttempt results for room ${battle.roomCode}`
      );
    }
  } catch (err) {
    console.error("[Battle] Failed to persist battle results:", err);
  }
};

const revealBattleQuestion = (cleanRoom) => {
  const battle = activeBattles[cleanRoom];
  if (!battle || battle.status !== "question") return;

  clearBattleTimer(battle);
  battle.status = "reveal";

  const idx = battle.currentIndex;
  const q = battle.questions[idx];
  if (!q) return;

  const optionCounts = new Array(
    Array.isArray(q.options) ? q.options.length : 0
  ).fill(0);
  const qAnswers = battle.answers?.[idx] || {};
  for (const ans of Object.values(qAnswers)) {
    if (
      typeof ans?.selectedAnswer === "number" &&
      ans.selectedAnswer >= 0 &&
      ans.selectedAnswer < optionCounts.length
    ) {
      optionCounts[ans.selectedAnswer] += 1;
    }
  }

  io.to(cleanRoom).emit("battle:reveal", {
    roomCode: cleanRoom,
    hostId: getBattleHostId(cleanRoom, battle),
    questionIndex: idx,
    totalQuestions: battle.totalQuestions,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation || "",
    optionCounts,
    leaderboard: buildBattleLeaderboard(battle),
    isLastQuestion: idx >= battle.totalQuestions - 1,
  });
};

const startBattleQuestion = (cleanRoom, index) => {
  const battle = activeBattles[cleanRoom];
  if (!battle) return;

  clearBattleTimer(battle);
  if (index >= battle.totalQuestions) {
    finishBattle(cleanRoom);
    return;
  }

  battle.currentIndex = index;
  battle.status = "question";
  const now = Date.now();
  battle.questionStartedAt = now;
  battle.questionEndsAt = now + battle.perQuestionSeconds * 1000;
  if (!battle.answers[index]) battle.answers[index] = {};

  battle.revealTimer = setTimeout(() => {
    revealBattleQuestion(cleanRoom);
  }, battle.perQuestionSeconds * 1000 + 250);

  const sanitized = sanitizeBattleQuestion(
    battle.questions[index],
    index,
    battle.totalQuestions
  );

  io.to(cleanRoom).emit("battle:question", {
    roomCode: cleanRoom,
    hostId: getBattleHostId(cleanRoom, battle),
    questionIndex: index,
    totalQuestions: battle.totalQuestions,
    perQuestionSeconds: battle.perQuestionSeconds,
    questionStartedAt: battle.questionStartedAt,
    questionEndsAt: battle.questionEndsAt,
    question: sanitized,
    totalParticipants: Object.keys(battle.participants).length,
  });
};

const finishBattle = async (cleanRoom) => {
  const battle = activeBattles[cleanRoom];
  if (!battle) return;

  clearBattleTimer(battle);
  battle.status = "finished";

  const leaderboard = buildBattleLeaderboard(battle);
  io.to(cleanRoom).emit("battle:finished", {
    roomCode: cleanRoom,
    hostId: getBattleHostId(cleanRoom, battle),
    topic: battle.topic || "",
    difficulty: battle.difficulty || "medium",
    totalQuestions: battle.totalQuestions,
    leaderboard,
  });

  await persistBattleResults(battle);
};

const detachSocketFromBattle = (socketId, cleanRoom) => {
  const battle = activeBattles[cleanRoom];
  if (!battle?.participants) return;
  let changed = false;
  for (const participant of Object.values(battle.participants)) {
    if (participant.socketIds?.has(socketId)) {
      participant.socketIds.delete(socketId);
      if (participant.socketIds.size === 0) {
        participant.connected = false;
      }
      changed = true;
    }
  }
  if (changed && battle.status === "lobby") {
    io.to(cleanRoom).emit("battle:lobby-update", buildLobbyPayload(cleanRoom, battle));
  }
};

const getLiveCallSockets = (cleanRoom) => {
  if (!cleanRoom || !Array.isArray(callConnections[cleanRoom])) return [];
  const live = [];
  const seen = new Set();
  for (const id of callConnections[cleanRoom]) {
    if (!id || seen.has(id)) continue;
    const activeSocket = io.sockets.sockets.get(id);
    if (!activeSocket) {
      delete callSocketMeta[id];
      continue;
    }
    seen.add(id);
    live.push(id);
  }
  callConnections[cleanRoom] = live;
  return live;
};

const removeCallSocket = (socketId, cleanRoom) => {
  if (!cleanRoom || !socketId) return false;
  let wasCallSocket = false;
  if (Array.isArray(callConnections[cleanRoom])) {
    wasCallSocket = callConnections[cleanRoom].includes(socketId);
    callConnections[cleanRoom] = callConnections[cleanRoom].filter(
      (id) => id !== socketId
    );
  }
  delete callSocketMeta[socketId];
  if (wasCallSocket) {
    const remainingCallSockets = getLiveCallSockets(cleanRoom);
    for (const peerId of remainingCallSockets) {
      io.to(peerId).emit("user-left", socketId);
    }
  }
  return wasCallSocket;
};

const getCleanRoomMembers = (cleanRoom) => {
  if (!cleanRoom) return [];

  // Prune disconnected/stale socket IDs from connections[cleanRoom]
  if (Array.isArray(connections[cleanRoom])) {
    const liveSocketIds = [];
    const seenSocketIds = new Set();
    const activeSocketUserIds = [];

    for (const id of connections[cleanRoom]) {
      if (!id || seenSocketIds.has(id)) continue;
      const activeSocket = io.sockets.sockets.get(id);
      if (!activeSocket) continue;
      seenSocketIds.add(id);
      liveSocketIds.push(id);
      const uid = String(
        activeSocket.data?.userId || activeSocket.userId || ""
      ).trim();
      if (uid) activeSocketUserIds.push(uid);
    }

    connections[cleanRoom] = liveSocketIds;

    // Rebuild rooms[cleanRoom] from active sockets so stale/duplicate entries never linger
    const uniqueMembers = Array.from(new Set(activeSocketUserIds));
    rooms[cleanRoom] = uniqueMembers;
    return uniqueMembers;
  }

  const rawMembers = Array.isArray(rooms[cleanRoom]) ? rooms[cleanRoom] : [];
  const uniqueMembers = Array.from(
    new Set(
      rawMembers
        .filter(Boolean)
        .map((id) => String(id).trim())
        .filter(Boolean)
    )
  );
  rooms[cleanRoom] = uniqueMembers;
  return uniqueMembers;
};

const getRoomMetaPayload = (roomCode) => {
  const cleanRoom = normalizeRoomCode(roomCode);
  const editors = roomQuizEditors[cleanRoom];
  const memberNames = {};
  const members = rooms[cleanRoom] || [];
  const namesMap = roomUserNames[cleanRoom] || {};
  for (const memberId of members) {
    const storedName = namesMap[memberId];
    if (storedName && !isRawIdentifier(storedName)) {
      memberNames[memberId] = storedName;
    }
  }
  return {
    roomCode: cleanRoom,
    hostId: roomHosts[cleanRoom] || null,
    quizEditors: editors ? Array.from(editors) : [],
    memberNames,
  };
};

const emitRoomMeta = (roomCode) => {
  const cleanRoom = normalizeRoomCode(roomCode);
  if (!cleanRoom) return;
  io.to(cleanRoom).emit("room-meta", getRoomMetaPayload(cleanRoom));
};

const emitRoomPresence = (roomCode) => {
  const cleanRoom = normalizeRoomCode(roomCode);
  if (!cleanRoom) return;
  const members = getCleanRoomMembers(cleanRoom);
  io.to(cleanRoom).emit("room-users", members.length);
  io.to(cleanRoom).emit("active-room-members", members);
  emitRoomMeta(cleanRoom);
};

const hasOtherActiveSocketInRoom = (roomCode, userId, excludeSocketId) => {
  if (!userId) return false;
  const socketIds = connections[roomCode] || [];
  for (const id of socketIds) {
    if (id === excludeSocketId) continue;
    const otherSocket = io.sockets.sockets.get(id);
    if (
      otherSocket &&
      (otherSocket.data?.userId === userId || otherSocket.userId === userId)
    ) {
      return true;
    }
  }
  return false;
};

const removeSocketFromRoom = (
  socket,
  roomCode,
  explicitUserId,
  { emitUserLeft = false } = {}
) => {
  const cleanRoom = normalizeRoomCode(roomCode);
  if (!cleanRoom) return;

  const leavingUserId = String(
    explicitUserId || socket.data?.userId || socket.userId || ""
  ).trim();

  if (Array.isArray(connections[cleanRoom])) {
    connections[cleanRoom] = connections[cleanRoom].filter(
      (id) => id !== socket.id
    );
  }

  let wasCallSocket = false;
  if (Array.isArray(callConnections[cleanRoom])) {
    wasCallSocket = callConnections[cleanRoom].includes(socket.id);
    callConnections[cleanRoom] = callConnections[cleanRoom].filter(
      (id) => id !== socket.id
    );
  }
  delete callSocketMeta[socket.id];
  detachSocketFromBattle(socket.id, cleanRoom);

  socket.leave(cleanRoom);

  const stillConnected = hasOtherActiveSocketInRoom(
    cleanRoom,
    leavingUserId,
    socket.id
  );

  if (leavingUserId && !stillConnected) {
    if (Array.isArray(rooms[cleanRoom])) {
      rooms[cleanRoom] = rooms[cleanRoom].filter((id) => id !== leavingUserId);
    }
    if (users[leavingUserId] === cleanRoom) {
      delete users[leavingUserId];
    }

    const now = new Date().toISOString();
    if (!roomHistory[cleanRoom]) roomHistory[cleanRoom] = [];
    roomHistory[cleanRoom].push({
      userId: leavingUserId,
      action: "leave",
      time: now,
      roomCode: cleanRoom,
    });
    io.to(cleanRoom).emit("room-history", roomHistory[cleanRoom]);
  }

  if (emitUserLeft && wasCallSocket) {
    const remainingCallSockets = getLiveCallSockets(cleanRoom);
    for (const peerId of remainingCallSockets) {
      io.to(peerId).emit("user-left", socket.id);
    }
  }

  emitRoomPresence(cleanRoom);

  if (socket.data?.roomCode === cleanRoom) {
    socket.data.roomCode = null;
  }
  if (socket.roomCode === cleanRoom) {
    socket.roomCode = null;
  }
  if (socket.data?.isCallSocket) {
    socket.data.isCallSocket = false;
  }
};

io.on("connection", (socket) => {
  console.log("Client connected with id:", socket.id);

  socket.on("join-room", async ({ roomCode, userId, userName, isCreator, isCallSocket } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode);
      if (!cleanRoom) return;

      const cleanUserId = String(userId || userName || socket.id).trim();
      const incomingName = typeof userName === "string" ? userName.trim() : "";

      ensureRoomState(cleanRoom);

      const existingName = roomUserNames[cleanRoom][cleanUserId] || "";
      let resolvedName = "";

      if (isStrongDisplayName(incomingName, { userId: cleanUserId, socketId: socket.id })) {
        resolvedName = incomingName;
      } else if (isStrongDisplayName(existingName, { userId: cleanUserId, socketId: socket.id })) {
        resolvedName = existingName;
      } else {
        const dbName = await lookupDisplayNameFromDb(cleanUserId);
        if (dbName) {
          resolvedName = dbName;
        } else if (incomingName && !isRawIdentifier(incomingName, socket.id)) {
          resolvedName = incomingName;
        } else if (existingName && !isRawIdentifier(existingName, socket.id)) {
          resolvedName = existingName;
        }
      }

      if (resolvedName) {
        roomUserNames[cleanRoom][cleanUserId] = resolvedName;
      }

      socket.data.roomCode = cleanRoom;
      socket.data.userId = cleanUserId;
      socket.data.userName = resolvedName || existingName || "";
      socket.userId = cleanUserId;
      socket.roomCode = cleanRoom;
      socket.join(cleanRoom);

      console.log(
        "Join-room payload:",
        cleanRoom,
        cleanUserId,
        resolvedName || "(unresolved)",
        { isCreator, isCallSocket: isCallSocket === true }
      );

      if (!rooms[cleanRoom].includes(cleanUserId)) {
        rooms[cleanRoom].push(cleanUserId);
      }
      users[cleanUserId] = cleanRoom;

      // First user to join/create becomes host, or explicit creator claims host
      if (isCreator === true || !roomHosts[cleanRoom]) {
        roomHosts[cleanRoom] = cleanUserId;
      }

      if (!connections[cleanRoom].includes(socket.id)) {
        connections[cleanRoom].push(socket.id);
      }

      timeOnline[socket.id] = new Date();

      if (!roomHistory[cleanRoom]) {
        roomHistory[cleanRoom] = [];
      }
      const lastEvent = roomHistory[cleanRoom].slice(-1)[0];
      if (
        !lastEvent ||
        lastEvent.userId !== cleanUserId ||
        lastEvent.action !== "join"
      ) {
        roomHistory[cleanRoom].push({
          userId: cleanUserId,
          roomCode: cleanRoom,
          action: "join",
          time: new Date().toISOString(),
        });
      }

      // Only notify active WebRTC call peers when a call socket joins (never SideBar/Board/etc.)
      if (isCallSocket === true) {
        socket.data.isCallSocket = true;

        // Replace any older/stale call socket for the same userId in this room
        const priorSockets = getLiveCallSockets(cleanRoom);
        const staleForUser = priorSockets.filter((id) => {
          if (id === socket.id) return false;
          const meta = callSocketMeta[id];
          const oldSocket = io.sockets.sockets.get(id);
          const oldUid = meta?.userId || oldSocket?.data?.userId || "";
          return Boolean(cleanUserId && oldUid && oldUid === cleanUserId);
        });
        for (const staleId of staleForUser) {
          console.log(
            `[Call] Removing stale call socket ${staleId} for user ${cleanUserId} in ${cleanRoom}`
          );
          removeCallSocket(staleId, cleanRoom);
        }

        if (!callConnections[cleanRoom].includes(socket.id)) {
          callConnections[cleanRoom].push(socket.id);
        }
        callSocketMeta[socket.id] = {
          userId: cleanUserId,
          userName: resolvedName || "",
          roomCode: cleanRoom,
        };

        const liveCallSockets = getLiveCallSockets(cleanRoom);
        const existingPeers = liveCallSockets.filter((id) => id !== socket.id);
        const peerInfoMap = {};
        for (const peerId of existingPeers) {
          const meta = callSocketMeta[peerId];
          const peerSock = io.sockets.sockets.get(peerId);
          const uid = meta?.userId || peerSock?.data?.userId || "";
          const uname =
            meta?.userName ||
            roomUserNames[cleanRoom]?.[uid] ||
            peerSock?.data?.userName ||
            "";
          peerInfoMap[peerId] = { userId: uid, userName: uname };
        }
        const selfMeta = { userId: cleanUserId, userName: resolvedName || "" };
        console.log(
          `[Call] ${socket.id} (${resolvedName || cleanUserId}) joined call in ${cleanRoom}. Existing peers:`,
          existingPeers
        );
        socket.emit("call:peers", existingPeers, peerInfoMap);
        for (const peerId of existingPeers) {
          io.to(peerId).emit("user-joined", socket.id, liveCallSockets, selfMeta);
        }
      }

      io.to(cleanRoom).emit("room-history", roomHistory[cleanRoom]);
      emitRoomPresence(cleanRoom);

      console.log(`User ${cleanUserId} (${resolvedName || "Roommate"}) joined room ${cleanRoom}`);
      try {
        const foundChat = await chatHistory.findOne({ roomId: cleanRoom });
        if (foundChat && foundChat.chats) {
          const historyPayload = foundChat.chats.map((c) => ({
            message: c.content,
            client: c.sender,
            timestamp: c.time,
          }));
          socket.emit("chat-history", historyPayload);
        }
      } catch (err) {
        console.error("Error fetching chat history from DB:", err);
      }
    } catch (error) {
      console.error("Error in join-room:", error);
    }
  });

  socket.on("quiz:grant-permission", ({ roomCode, targetUserId } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const cleanTarget = String(targetUserId || "").trim();
      const requesterId = String(
        socket.data?.userId || socket.userId || ""
      ).trim();

      if (!cleanRoom || !cleanTarget) return;
      if (!roomHosts[cleanRoom] || requesterId !== roomHosts[cleanRoom]) {
        console.warn(
          `Unauthorized quiz:grant-permission by ${requesterId} in ${cleanRoom}`
        );
        return;
      }

      ensureRoomState(cleanRoom);
      roomQuizEditors[cleanRoom].add(cleanTarget);
      emitRoomMeta(cleanRoom);
      console.log(
        `Host ${requesterId} granted quiz permission to ${cleanTarget} in ${cleanRoom}`
      );
    } catch (error) {
      console.error("Error in quiz:grant-permission:", error);
    }
  });

  socket.on("quiz:revoke-permission", ({ roomCode, targetUserId } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const cleanTarget = String(targetUserId || "").trim();
      const requesterId = String(
        socket.data?.userId || socket.userId || ""
      ).trim();

      if (!cleanRoom || !cleanTarget) return;
      if (!roomHosts[cleanRoom] || requesterId !== roomHosts[cleanRoom]) {
        console.warn(
          `Unauthorized quiz:revoke-permission by ${requesterId} in ${cleanRoom}`
        );
        return;
      }

      ensureRoomState(cleanRoom);
      roomQuizEditors[cleanRoom].delete(cleanTarget);
      emitRoomMeta(cleanRoom);
      console.log(
        `Host ${requesterId} revoked quiz permission from ${cleanTarget} in ${cleanRoom}`
      );
    } catch (error) {
      console.error("Error in quiz:revoke-permission:", error);
    }
  });

  socket.on("room:kick-member", ({ roomCode, targetUserId } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const cleanTarget = String(targetUserId || "").trim();
      const requesterId = String(
        socket.data?.userId || socket.userId || ""
      ).trim();

      if (!cleanRoom || !cleanTarget) return;
      if (!roomHosts[cleanRoom] || requesterId !== roomHosts[cleanRoom]) {
        console.warn(
          `Unauthorized room:kick-member by ${requesterId} in ${cleanRoom}`
        );
        return;
      }
      if (cleanTarget === roomHosts[cleanRoom]) return;

      const candidateIds = new Set(connections[cleanRoom] || []);
      const adapterRoom = io.sockets.adapter.rooms.get(cleanRoom);
      if (adapterRoom) {
        for (const id of adapterRoom) {
          candidateIds.add(id);
        }
      }

      const kickedSocketIds = [];
      for (const id of candidateIds) {
        const targetSocket = io.sockets.sockets.get(id);
        if (!targetSocket) continue;
        const targetUid = String(
          targetSocket.data?.userId || targetSocket.userId || ""
        ).trim();
        if (targetUid === cleanTarget) {
          kickedSocketIds.push(id);
          targetSocket.emit("room:kicked", {
            roomCode: cleanRoom,
            reason: "Removed by host",
          });
          targetSocket.leave(cleanRoom);
          if (targetSocket.data?.roomCode === cleanRoom) {
            targetSocket.data.roomCode = null;
          }
          if (targetSocket.roomCode === cleanRoom) {
            targetSocket.roomCode = null;
          }
        }
      }

      if (Array.isArray(connections[cleanRoom])) {
        const kickedSet = new Set(kickedSocketIds);
        connections[cleanRoom] = connections[cleanRoom].filter(
          (id) => !kickedSet.has(id)
        );
      }
      const kickedCallSocketIds = [];
      if (Array.isArray(callConnections[cleanRoom])) {
        const kickedSet = new Set(kickedSocketIds);
        for (const id of callConnections[cleanRoom]) {
          if (kickedSet.has(id)) kickedCallSocketIds.push(id);
        }
        callConnections[cleanRoom] = callConnections[cleanRoom].filter(
          (id) => !kickedSet.has(id)
        );
      }
      if (Array.isArray(rooms[cleanRoom])) {
        rooms[cleanRoom] = rooms[cleanRoom].filter((id) => id !== cleanTarget);
      }
      if (roomQuizEditors[cleanRoom]) {
        roomQuizEditors[cleanRoom].delete(cleanTarget);
      }
      if (users[cleanTarget] === cleanRoom) {
        delete users[cleanTarget];
      }

      const remainingCallSockets = getLiveCallSockets(cleanRoom);
      for (const kickedId of kickedCallSocketIds) {
        delete callSocketMeta[kickedId];
        for (const peerId of remainingCallSockets) {
          io.to(peerId).emit("user-left", kickedId);
        }
      }

      if (!roomHistory[cleanRoom]) roomHistory[cleanRoom] = [];
      roomHistory[cleanRoom].push({
        userId: cleanTarget,
        action: "kicked",
        time: new Date().toISOString(),
        roomCode: cleanRoom,
      });
      io.to(cleanRoom).emit("room-history", roomHistory[cleanRoom]);

      emitRoomPresence(cleanRoom);
      console.log(
        `Host ${requesterId} kicked ${cleanTarget} (${kickedSocketIds.length} sockets) from ${cleanRoom}`
      );
    } catch (error) {
      console.error("Error in room:kick-member:", error);
    }
  });
  socket.on("get-room-history", ({ roomCode, userId }) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode);
      console.log(`Sending room history for ${cleanRoom} to ${userId}`);
      if (roomHistory[cleanRoom]) {
        socket.emit("room-history", roomHistory[cleanRoom]); // Renamed
      } else {
        socket.emit("room-history", []);
      }
    } catch (err) {
      console.error("Error sending room history:", err);
    }
  });

  socket.on("signal", ({ roomCode, to, toId, signal, message } = {}) => {
    try {
      const targetId = String(to || toId || "").trim();
      const payload = signal || message;
      if (!payload) {
        console.warn(`[Signal] Dropped empty signal from ${socket.id}`);
        return;
      }
      if (!targetId) {
        console.warn(`[Signal] Dropped signal from ${socket.id}: missing target 'to'`);
        return;
      }
      if (targetId === socket.id) {
        console.warn(`[Signal] Dropped self-targeted signal from ${socket.id}`);
        return;
      }

      const targetSocket = io.sockets.sockets.get(targetId);
      if (!targetSocket) {
        console.warn(`[Signal] Target socket ${targetId} not connected (from ${socket.id})`);
        return;
      }

      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const targetRoom = normalizeRoomCode(targetSocket.data?.roomCode);
      if (cleanRoom && targetRoom && cleanRoom !== targetRoom) {
        console.warn(
          `[Signal] Room mismatch: ${socket.id} (${cleanRoom}) -> ${targetId} (${targetRoom})`
        );
        return;
      }

      const signalType = payload.type || (payload.candidate ? "ice" : "unknown");
      console.log(
        `[Signal] ${signalType} (${cleanRoom || "NO_ROOM"}): ${socket.id} -> ${targetId}`
      );
      io.to(targetId).emit("signal", { from: socket.id, signal: payload });
    } catch (error) {
      console.error("Error in signal:", error);
    }
  });

  socket.on("call:media-state", ({ roomCode, userId, hasVideo, isScreenSharing } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      if (!cleanRoom) return;
      const callPeers = getLiveCallSockets(cleanRoom).filter(
        (id) => id !== socket.id
      );
      const statePayload = {
        from: socket.id,
        userId: String(userId || socket.data?.userId || "").trim(),
        hasVideo: Boolean(hasVideo),
        isScreenSharing: Boolean(isScreenSharing),
      };
      console.log(
        `[Call] media-state (${cleanRoom}) from ${socket.id}:`,
        statePayload
      );
      for (const peerId of callPeers) {
        io.to(peerId).emit("call:media-state", statePayload);
      }
    } catch (error) {
      console.error("Error in call:media-state:", error);
    }
  });

  socket.on("cursor-position", ({ userId, position }) => {
    try {
      const room = socket.roomCode;
      if (room && userId && position) {
        socket.to(room).emit("cursor-position", { userId, position });
      }
    } catch (error) {
      console.error("Error in cursor-position:", error);
    }
  });

  socket.on("editor", ({ change, code }) => {
    try {
      const cleanRoom = normalizeRoomCode(code);
      if (!cleanRoom || typeof change !== "string") return;
      socket.to(cleanRoom).emit("editor", change);
    } catch (error) {
      console.error("Error in editor:", error);
    }
  });

  socket.on("board:request-state", ({ roomCode } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode);
      if (!cleanRoom) return;
      if (!socket.rooms.has(cleanRoom)) {
        socket.join(cleanRoom);
        socket.roomCode = cleanRoom;
        socket.data.roomCode = cleanRoom;
      }
      const initialized = Object.prototype.hasOwnProperty.call(
        boardRecords,
        cleanRoom
      );
      const records = sortBoardRecords(
        Object.values(boardRecords[cleanRoom] || {})
      );
      socket.emit("board:state", {
        roomCode: cleanRoom,
        records,
        initialized,
      });
    } catch (error) {
      console.error("Error in board:request-state:", error);
    }
  });

  socket.on("board:update", ({ roomCode, changes } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode);
      if (!cleanRoom) return;
      const sanitized = applyBoardChanges(cleanRoom, changes);
      if (!sanitized) return;
      socket.to(cleanRoom).emit("board:update", {
        roomCode: cleanRoom,
        changes: sanitized,
        senderId: socket.id,
      });
    } catch (error) {
      console.error("Error in board:update:", error);
    }
  });

  socket.on("board:clear", ({ roomCode } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode);
      if (!cleanRoom) return;
      const roomState = boardRecords[cleanRoom];
      if (roomState) {
        for (const [id, record] of Object.entries(roomState)) {
          if (record?.typeName === "shape" || record?.typeName === "binding") {
            delete roomState[id];
          }
        }
      } else {
        boardRecords[cleanRoom] = {};
      }
      socket.to(cleanRoom).emit("board:clear", {
        roomCode: cleanRoom,
        senderId: socket.id,
      });
    } catch (error) {
      console.error("Error in board:clear:", error);
    }
  });

  socket.on("text-message", async ({ message, client, code }) => {
  try {
    const cleanRoom = normalizeRoomCode(code);
    if (!cleanRoom) return;
    console.log("Incoming message:", message, "from", client, "to room:", cleanRoom);

    const msgPayload = {
      message,
      client,
      timestamp: new Date().toISOString(),
    };

    io.to(cleanRoom).emit("text-message", msgPayload);

    let foundRoom = await chatHistory.findOne({ roomId: cleanRoom });
    if (!foundRoom) {
      foundRoom = new chatHistory({ roomId: cleanRoom, users: [client], chats: [] });
    }

    foundRoom.chats.push({
      sender: client,
      content: message,
      time: new Date(),
      status: { delivered: true },
    });

    await foundRoom.save();
    console.log("Message saved to DB for room:", cleanRoom);
  } catch (error) {
    console.error("Error in text-message:", error);
  }
});

  socket.on("battle:join-lobby", async ({ roomCode, userId, userName } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      if (!cleanRoom) return;

      const cleanUserId = String(
        userId || socket.data?.userId || socket.id
      ).trim();
      ensureRoomState(cleanRoom);

      if (!socket.rooms.has(cleanRoom)) {
        socket.join(cleanRoom);
      }
      socket.data.roomCode = cleanRoom;
      socket.data.userId = cleanUserId;
      socket.roomCode = cleanRoom;
      socket.userId = cleanUserId;

      // Resolve display name cleanly
      let resolvedName = "";
      const incomingName = typeof userName === "string" ? userName.trim() : "";
      const cachedName = roomUserNames[cleanRoom][cleanUserId] || "";
      if (isStrongDisplayName(incomingName, { userId: cleanUserId, socketId: socket.id })) {
        resolvedName = incomingName;
      } else if (isStrongDisplayName(cachedName, { userId: cleanUserId, socketId: socket.id })) {
        resolvedName = cachedName;
      } else {
        const dbName = await lookupDisplayNameFromDb(cleanUserId);
        resolvedName = dbName || incomingName || cachedName || "Roommate";
      }
      if (resolvedName && !isRawIdentifier(resolvedName, socket.id)) {
        roomUserNames[cleanRoom][cleanUserId] = resolvedName;
      }

      if (!roomHosts[cleanRoom]) {
        roomHosts[cleanRoom] = cleanUserId;
      }

      let battle = activeBattles[cleanRoom];
      if (!battle) {
        const quiz = await Quiz.findOne({ roomCode: cleanRoom }).lean();
        if (!quiz || !Array.isArray(quiz.quizData) || quiz.quizData.length === 0) {
          socket.emit("battle:error", {
            message: "No quiz found for this room. Ask the host to create one first.",
          });
          return;
        }

        battle = {
          roomCode: cleanRoom,
          quizId: quiz._id?.toString() || cleanRoom,
          topic: quiz.topic || "",
          difficulty: quiz.difficulty || "medium",
          hostId: roomHosts[cleanRoom] || cleanUserId,
          status: "lobby",
          questions: quiz.quizData,
          totalQuestions: quiz.quizData.length,
          perQuestionSeconds: quiz.perQuestionSeconds || 30,
          currentIndex: -1,
          questionStartedAt: null,
          questionEndsAt: null,
          revealTimer: null,
          participants: {},
          answers: {},
          persisted: false,
        };
        activeBattles[cleanRoom] = battle;
      }

      if (!battle.participants[cleanUserId]) {
        battle.participants[cleanUserId] = {
          userId: cleanUserId,
          userName: resolvedName || "Roommate",
          score: 0,
          correctCount: 0,
          wrongCount: 0,
          totalTimeSeconds: 0,
          socketIds: new Set(),
          connected: true,
        };
      }
      const participant = battle.participants[cleanUserId];
      if (resolvedName && !isRawIdentifier(resolvedName, socket.id)) {
        participant.userName = resolvedName;
      }
      participant.socketIds.add(socket.id);
      participant.connected = true;

      // Send full current state to joining/reconnecting socket (never leaking correctAnswer during question!)
      const statePayload = buildLobbyPayload(cleanRoom, battle);
      if (battle.status === "question" && battle.currentIndex >= 0) {
        statePayload.questionIndex = battle.currentIndex;
        statePayload.questionStartedAt = battle.questionStartedAt;
        statePayload.questionEndsAt = battle.questionEndsAt;
        statePayload.question = sanitizeBattleQuestion(
          battle.questions[battle.currentIndex],
          battle.currentIndex,
          battle.totalQuestions
        );
        const userAns = battle.answers?.[battle.currentIndex]?.[cleanUserId];
        statePayload.lockedAnswer = userAns ? userAns.selectedAnswer : null;
        statePayload.answeredCount = Object.keys(
          battle.answers?.[battle.currentIndex] || {}
        ).length;
      } else if (battle.status === "reveal" && battle.currentIndex >= 0) {
        const q = battle.questions[battle.currentIndex];
        const optionCounts = new Array(
          Array.isArray(q?.options) ? q.options.length : 0
        ).fill(0);
        for (const ans of Object.values(battle.answers?.[battle.currentIndex] || {})) {
          if (
            typeof ans?.selectedAnswer === "number" &&
            ans.selectedAnswer >= 0 &&
            ans.selectedAnswer < optionCounts.length
          ) {
            optionCounts[ans.selectedAnswer] += 1;
          }
        }
        statePayload.questionIndex = battle.currentIndex;
        statePayload.question = sanitizeBattleQuestion(
          q,
          battle.currentIndex,
          battle.totalQuestions
        );
        statePayload.correctAnswer = q?.correctAnswer;
        statePayload.explanation = q?.explanation || "";
        statePayload.optionCounts = optionCounts;
        statePayload.isLastQuestion = battle.currentIndex >= battle.totalQuestions - 1;
        statePayload.leaderboard = buildBattleLeaderboard(battle);
      } else if (battle.status === "finished") {
        statePayload.leaderboard = buildBattleLeaderboard(battle);
      }

      socket.emit("battle:state", statePayload);
      io.to(cleanRoom).emit("battle:lobby-update", buildLobbyPayload(cleanRoom, battle));
    } catch (error) {
      console.error("Error in battle:join-lobby:", error);
      socket.emit("battle:error", { message: "Failed to join battle lobby." });
    }
  });

  socket.on("battle:start", async ({ roomCode } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const requesterId = String(socket.data?.userId || socket.userId || "").trim();
      const battle = activeBattles[cleanRoom];
      if (!battle) {
        socket.emit("battle:error", { message: "Battle lobby not initialized." });
        return;
      }
      if (!isBattleHost(cleanRoom, requesterId, battle)) {
        socket.emit("battle:error", { message: "Only the host can start the battle." });
        return;
      }

      // Reload latest quiz from DB if starting fresh or restarting
      try {
        const latestQuiz = await Quiz.findOne({ roomCode: cleanRoom }).lean();
        if (latestQuiz && Array.isArray(latestQuiz.quizData) && latestQuiz.quizData.length > 0) {
          battle.quizId = latestQuiz._id?.toString() || cleanRoom;
          battle.topic = latestQuiz.topic || "";
          battle.difficulty = latestQuiz.difficulty || "medium";
          battle.questions = latestQuiz.quizData;
          battle.totalQuestions = latestQuiz.quizData.length;
          battle.perQuestionSeconds = latestQuiz.perQuestionSeconds || 30;
        }
      } catch (err) {
        console.warn("[Battle] Using cached quiz on start:", err?.message || err);
      }

      // Reset participant scores & answers cleanly
      battle.answers = {};
      battle.persisted = false;
      for (const participant of Object.values(battle.participants)) {
        participant.score = 0;
        participant.correctCount = 0;
        participant.wrongCount = 0;
        participant.totalTimeSeconds = 0;
      }

      console.log(`[Battle] Host ${requesterId} started battle in ${cleanRoom}`);
      startBattleQuestion(cleanRoom, 0);
    } catch (error) {
      console.error("Error in battle:start:", error);
    }
  });

  socket.on("battle:submit-answer", ({ roomCode, questionIndex, selectedAnswer } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const userId = String(socket.data?.userId || socket.userId || "").trim();
      const battle = activeBattles[cleanRoom];
      if (!battle || battle.status !== "question" || !userId) return;

      const idx = Number(questionIndex);
      if (idx !== battle.currentIndex) return;

      const q = battle.questions[idx];
      if (!q || !Array.isArray(q.options)) return;

      const choice = Number(selectedAnswer);
      if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) {
        return;
      }

      if (!battle.answers[idx]) battle.answers[idx] = {};
      if (battle.answers[idx][userId]) return; // Prevent double-submit

      const now = Date.now();
      const elapsedMs = Math.max(0, now - (battle.questionStartedAt || now));
      const totalMs = Math.max(1000, battle.perQuestionSeconds * 1000);
      const timeSpentSeconds = Math.min(
        battle.perQuestionSeconds,
        Math.round(elapsedMs / 100) / 10
      );
      const remainingRatio = Math.max(
        0,
        Math.min(1, ((battle.questionEndsAt || now) - now) / totalMs)
      );
      const isCorrect = choice === q.correctAnswer;
      const points = isCorrect ? Math.round(500 + 500 * remainingRatio) : 0;

      battle.answers[idx][userId] = {
        selectedAnswer: choice,
        isCorrect,
        points,
        timeSpentSeconds,
        submittedAt: now,
      };

      const participant = battle.participants[userId];
      if (participant) {
        participant.score = (participant.score || 0) + points;
        if (isCorrect) participant.correctCount = (participant.correctCount || 0) + 1;
        else participant.wrongCount = (participant.wrongCount || 0) + 1;
        participant.totalTimeSeconds = (participant.totalTimeSeconds || 0) + timeSpentSeconds;
      }

      // Ack WITHOUT revealing correctAnswer or isCorrect before reveal!
      socket.emit("battle:answer-ack", {
        questionIndex: idx,
        selectedAnswer: choice,
        locked: true,
      });

      const answeredUserIds = Object.keys(battle.answers[idx]);
      const connectedParticipants = Object.values(battle.participants).filter(
        (p) => p.connected
      );
      io.to(cleanRoom).emit("battle:progress", {
        questionIndex: idx,
        answeredCount: answeredUserIds.length,
        totalParticipants: Object.keys(battle.participants).length,
        answeredUserIds,
      });

      // Auto-reveal if every connected participant has answered
      const allConnectedAnswered =
        connectedParticipants.length > 0 &&
        connectedParticipants.every((p) => Boolean(battle.answers[idx][p.userId]));
      if (allConnectedAnswered) {
        clearBattleTimer(battle);
        battle.revealTimer = setTimeout(() => {
          revealBattleQuestion(cleanRoom);
        }, 350);
      }
    } catch (error) {
      console.error("Error in battle:submit-answer:", error);
    }
  });

  socket.on("battle:reveal", ({ roomCode } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const requesterId = String(socket.data?.userId || socket.userId || "").trim();
      const battle = activeBattles[cleanRoom];
      if (!battle) return;
      if (!isBattleHost(cleanRoom, requesterId, battle)) {
        socket.emit("battle:error", { message: "Only the host can reveal answers." });
        return;
      }
      revealBattleQuestion(cleanRoom);
    } catch (error) {
      console.error("Error in battle:reveal:", error);
    }
  });

  socket.on("battle:next", ({ roomCode } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const requesterId = String(socket.data?.userId || socket.userId || "").trim();
      const battle = activeBattles[cleanRoom];
      if (!battle) return;
      if (!isBattleHost(cleanRoom, requesterId, battle)) {
        socket.emit("battle:error", { message: "Only the host can advance questions." });
        return;
      }

      if (battle.status === "question") {
        revealBattleQuestion(cleanRoom);
        return;
      }

      const nextIndex = battle.currentIndex + 1;
      if (nextIndex >= battle.totalQuestions) {
        finishBattle(cleanRoom);
      } else {
        startBattleQuestion(cleanRoom, nextIndex);
      }
    } catch (error) {
      console.error("Error in battle:next:", error);
    }
  });

  socket.on("battle:reset", ({ roomCode } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode || socket.data?.roomCode);
      const requesterId = String(socket.data?.userId || socket.userId || "").trim();
      const battle = activeBattles[cleanRoom];
      if (!battle) return;
      if (!isBattleHost(cleanRoom, requesterId, battle)) {
        socket.emit("battle:error", { message: "Only the host can reset the battle." });
        return;
      }
      clearBattleTimer(battle);
      battle.status = "lobby";
      battle.currentIndex = -1;
      battle.questionStartedAt = null;
      battle.questionEndsAt = null;
      battle.answers = {};
      battle.persisted = false;
      for (const participant of Object.values(battle.participants)) {
        participant.score = 0;
        participant.correctCount = 0;
        participant.wrongCount = 0;
        participant.totalTimeSeconds = 0;
      }
      io.to(cleanRoom).emit("battle:state", buildLobbyPayload(cleanRoom, battle));
    } catch (error) {
      console.error("Error in battle:reset:", error);
    }
  });

  socket.on("room-users", (roomCode) => {
    const cleanRoom = normalizeRoomCode(roomCode);
    if (!cleanRoom) return;
    emitRoomPresence(cleanRoom);
  });

  socket.on("ping-check", (cb) => {
    cb(); // Immediately call the callback
  });
  const handleLeaveCallEvent = (payload = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(
        payload.roomCode || socket.data?.roomCode || callSocketMeta[socket.id]?.roomCode
      );
      if (!cleanRoom) return;
      const removed = removeCallSocket(socket.id, cleanRoom);
      socket.data.isCallSocket = false;
      console.log(
        `[Call] ${socket.id} left call in ${cleanRoom} (removed=${removed})`
      );
    } catch (error) {
      console.error("Error in call:leave:", error);
    }
  };
  socket.on("call:leave", handleLeaveCallEvent);
  socket.on("leave-call", handleLeaveCallEvent);

  socket.on("leave-room", (payload = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(
        payload.roomCode || payload.code || socket.data?.roomCode
      );
      if (!cleanRoom) return;
      const leavingUserId =
        payload.userId || payload.client || socket.data?.userId;

      removeSocketFromRoom(socket, cleanRoom, leavingUserId, {
        emitUserLeft: true,
      });
      console.log(`User ${leavingUserId} left room ${cleanRoom}`);
    } catch (error) {
      console.error("Error in leave-room:", error);
    }
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
    try {
      const joinedRooms = new Set();
      for (const room in connections) {
        if (connections[room].includes(socket.id)) {
          joinedRooms.add(normalizeRoomCode(room));
        }
      }
      for (const room in callConnections) {
        if (callConnections[room].includes(socket.id)) {
          joinedRooms.add(normalizeRoomCode(room));
        }
      }
      for (const room in activeBattles) {
        detachSocketFromBattle(socket.id, room);
      }
      if (socket.data?.roomCode) {
        joinedRooms.add(normalizeRoomCode(socket.data.roomCode));
      }

      for (const room of joinedRooms) {
        if (!room) continue;
        removeSocketFromRoom(socket, room, socket.data?.userId, {
          emitUserLeft: true,
        });
        console.log(
          `Notified room ${room} about user ${socket.data?.userId || socket.id} disconnecting`
        );
      }
      delete timeOnline[socket.id];
    } catch (error) {
      console.error("Error in disconnect:", error);
    }
  });
});

// Fallback quiz used when AI generation fails
const FALLBACK_QUIZ = [
  {
    question: "What does HTML stand for?",
    options: ["HyperText Markup Language", "HighText Machine Language", "HyperText and links Markup Language", "None of the above"],
    correctAnswer: 0,
  },
  {
    question: "Which of the following is a JavaScript framework?",
    options: ["Django", "Laravel", "React", "Flask"],
    correctAnswer: 2,
  },
  {
    question: "What is the time complexity of binary search?",
    options: ["O(n)", "O(n²)", "O(log n)", "O(1)"],
    correctAnswer: 2,
  },
  {
    question: "Which HTTP method is used to submit form data?",
    options: ["GET", "DELETE", "PUT", "POST"],
    correctAnswer: 3,
  },
  {
    question: "What does CSS stand for?",
    options: ["Creative Style Sheets", "Cascading Style Sheets", "Computer Style Sheets", "Colorful Style Sheets"],
    correctAnswer: 1,
  },
];

const ALLOWED_QUIZ_MODES = new Set(["classic", "battle"]);
const ALLOWED_QUIZ_DIFFICULTIES = new Set(["easy", "medium", "hard", "mixed"]);
const ALLOWED_QUESTION_TYPES = new Set([
  "mcq",
  "true_false",
  "code_output",
  "find_bug",
]);
const ALLOWED_QUIZ_COUNTS = [5, 10, 15, 20];

const normalizeQuizSettings = (body = {}) => {
  const rawMode = String(body.mode || "classic").trim().toLowerCase();
  const mode = ALLOWED_QUIZ_MODES.has(rawMode) ? rawMode : "classic";

  const rawDiff = String(body.difficulty || "medium").trim().toLowerCase();
  const difficulty = ALLOWED_QUIZ_DIFFICULTIES.has(rawDiff) ? rawDiff : "medium";

  const rawDuration = Number(body.durationMinutes);
  const durationMinutes =
    Number.isFinite(rawDuration) && rawDuration >= 1
      ? Math.min(180, Math.round(rawDuration))
      : 10;

  const rawPerQ = Number(body.perQuestionSeconds);
  const perQuestionSeconds =
    Number.isFinite(rawPerQ) && rawPerQ >= 5
      ? Math.min(300, Math.round(rawPerQ))
      : 30;

  const rawCount = Number(body.count);
  const count = ALLOWED_QUIZ_COUNTS.includes(rawCount) ? rawCount : 5;

  const rawTypes = Array.isArray(body.questionTypes)
    ? body.questionTypes
    : typeof body.questionTypes === "string"
      ? body.questionTypes.split(",")
      : [];
  const questionTypes = Array.from(
    new Set(
      rawTypes
        .map((t) => String(t || "").trim().toLowerCase())
        .filter((t) => ALLOWED_QUESTION_TYPES.has(t))
    )
  );

  const topicSource = body.topic ?? body.subjects ?? "";
  const topic = Array.isArray(topicSource)
    ? topicSource.map((s) => String(s).trim()).filter(Boolean).join(", ")
    : String(topicSource || "").trim();

  return {
    mode,
    difficulty,
    durationMinutes,
    perQuestionSeconds,
    count,
    questionTypes: questionTypes.length > 0 ? questionTypes : ["mcq"],
    topic,
  };
};

const formatAiQuizQuestions = (rawQuizData, fallbackTopic = "") => {
  if (!Array.isArray(rawQuizData)) return [];

  return rawQuizData
    .map((q) => {
      if (!q || typeof q !== "object") return null;
      const questionText =
        typeof q.question === "string" ? q.question.trim() : "";
      const rawType = String(q.type || "mcq").trim().toLowerCase();
      const type = ALLOWED_QUESTION_TYPES.has(rawType) ? rawType : "mcq";

      let options = Array.isArray(q.options)
        ? q.options.map((opt) => String(opt ?? "").trim()).filter(Boolean)
        : [];
      if (type === "true_false" && options.length < 2) {
        options = ["True", "False"];
      }
      if (!questionText || options.length < 2) return null;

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
      } else if (rawCorrect !== undefined && rawCorrect !== null) {
        const target = String(rawCorrect).trim();
        correctAnswer = options.indexOf(target);
        if (correctAnswer < 0) {
          correctAnswer = options.findIndex(
            (opt) => opt.toLowerCase() === target.toLowerCase()
          );
        }
      }

      if (correctAnswer < 0 || correctAnswer >= options.length) {
        correctAnswer = 0;
      }

      return {
        type,
        topic:
          (typeof q.topic === "string" && q.topic.trim()) ||
          fallbackTopic ||
          "General",
        question: questionText,
        codeSnippet:
          typeof q.codeSnippet === "string" ? q.codeSnippet.trim() : "",
        options,
        correctAnswer,
        explanation:
          typeof q.explanation === "string" ? q.explanation.trim() : "",
      };
    })
    .filter(Boolean);
};

app.post("/api/init-quiz", async (req, res) => {
  const body = req.body || {};
  const roomCode = normalizeRoomCode(body.roomCode);
  const shouldSave = body.save !== false;

  if (!roomCode) {
    return res
      .status(400)
      .json({ success: false, error: "roomCode is required." });
  }

  const settings = normalizeQuizSettings(body);
  let formattedData;
  let usedFallback = false;

  try {
    const response = await generateQuiz({
      topic: settings.topic,
      count: settings.count,
      difficulty: settings.difficulty,
      questionTypes: settings.questionTypes,
    });
    const rawQuizData = Array.isArray(response)
      ? response
      : response?.questions || [];

    formattedData = formatAiQuizQuestions(rawQuizData, settings.topic);
    if (!formattedData.length) {
      throw new Error("No valid questions returned from AI generator.");
    }

    console.log(
      `AI quiz generated successfully: ${formattedData.length} questions (mode=${settings.mode}, difficulty=${settings.difficulty}, types=${settings.questionTypes.join(",")}).`
    );
  } catch (aiError) {
    console.error(
      "AI quiz generation failed; using fallback quiz:",
      aiError.message
    );
    formattedData = formatAiQuizQuestions(FALLBACK_QUIZ, settings.topic || "Web Basics");
    usedFallback = true;
  }

  if (!shouldSave) {
    return res.json({
      success: true,
      usedFallback,
      saved: false,
      message: usedFallback
        ? "AI quiz generation failed; loaded fallback quiz for preview."
        : "Quiz generated! Review and edit before publishing.",
      quizData: formattedData,
      mode: settings.mode,
      difficulty: settings.difficulty,
      durationMinutes: settings.durationMinutes,
      perQuestionSeconds: settings.perQuestionSeconds,
      topic: settings.topic,
    });
  }

  try {
    await Quiz.findOneAndUpdate(
      { roomCode },
      {
        roomCode,
        mode: settings.mode,
        difficulty: settings.difficulty,
        durationMinutes: settings.durationMinutes,
        perQuestionSeconds: settings.perQuestionSeconds,
        topic: settings.topic,
        quizData: formattedData,
      },
      { upsert: true, new: true }
    );
    return res.json({
      success: true,
      usedFallback,
      saved: true,
      message: usedFallback
        ? "AI quiz generation failed; loaded fallback quiz."
        : "Quiz initialized successfully!",
      quizData: formattedData,
      mode: settings.mode,
      difficulty: settings.difficulty,
      durationMinutes: settings.durationMinutes,
      perQuestionSeconds: settings.perQuestionSeconds,
      topic: settings.topic,
    });
  } catch (dbError) {
    console.error("DB error saving quiz:", dbError);
    return res
      .status(500)
      .json({ success: false, error: "Failed to save quiz to database." });
  }
});

app.post("/api/save-quiz", async (req, res) => {
  try {
    const body = req.body || {};
    const roomCode = normalizeRoomCode(body.roomCode);
    const rawQuizData = body.quizData;

    // Validate received data
    if (!roomCode || !Array.isArray(rawQuizData) || rawQuizData.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid JSON format" });
    }

    for (const question of rawQuizData) {
      if (
        !question ||
        typeof question.question !== "string" ||
        !question.question.trim() ||
        !Array.isArray(question.options) ||
        question.options.length < 2 ||
        typeof question.correctAnswer !== "number" ||
        question.correctAnswer < 0 ||
        question.correctAnswer >= question.options.length
      ) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid question format" });
      }
    }

    const settings = normalizeQuizSettings(body);
    const quizData = formatAiQuizQuestions(rawQuizData, settings.topic);

    const saved = await Quiz.findOneAndUpdate(
      { roomCode },
      {
        roomCode,
        mode: settings.mode,
        difficulty: settings.difficulty,
        durationMinutes: settings.durationMinutes,
        perQuestionSeconds: settings.perQuestionSeconds,
        topic: settings.topic,
        quizData,
      },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: "Quiz saved successfully!",
      quizData: saved.quizData,
      mode: saved.mode,
      difficulty: saved.difficulty,
      durationMinutes: saved.durationMinutes,
      perQuestionSeconds: saved.perQuestionSeconds,
      topic: saved.topic,
    });
  } catch (error) {
    console.error("Error saving quiz:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// API to Fetch Quiz
app.post("/api/get-quiz", async (req, res) => {
  const roomCode = normalizeRoomCode(req.body?.roomCode);

  if (!roomCode) {
    return res
      .status(400)
      .json({ success: false, message: "roomCode is required." });
  }

  try {
    const quiz = await Quiz.findOne({ roomCode });
    if (!quiz) {
      return res
        .status(404)
        .json({ success: false, message: "No quiz found for this room." });
    }
    return res.json({
      success: true,
      quizData: quiz.quizData,
      mode: quiz.mode || "classic",
      difficulty: quiz.difficulty || "medium",
      durationMinutes: quiz.durationMinutes || 10,
      perQuestionSeconds: quiz.perQuestionSeconds || 30,
      topic: quiz.topic || "",
    });
  } catch (error) {
    console.error("Quiz fetch error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.post("/results", async (req, res) => {
  try {
    const {
      userId,
      userName,
      score,
      totalQuestions,
      total,
      accuracy,
      timeTakenSeconds,
      answers,
      aiReport,
    } = req.body || {};
    const roomCode = normalizeRoomCode(req.body?.roomCode);
    const safeAnswers = Array.isArray(answers) ? answers : [];
    const resolvedTotal = Number(total ?? totalQuestions ?? safeAnswers.length ?? 0);
    const resolvedScore = Number(score ?? 0);
    const resolvedAccuracy =
      accuracy !== undefined && Number.isFinite(Number(accuracy))
        ? Number(accuracy)
        : resolvedTotal > 0
          ? Math.round((resolvedScore / resolvedTotal) * 100)
          : 0;

    const newResult = new Result({
      userId: String(userId || "").trim(),
      userName: String(userName || "").trim(),
      roomCode,
      score: resolvedScore,
      totalQuestions: resolvedTotal,
      total: resolvedTotal,
      accuracy: resolvedAccuracy,
      timeTakenSeconds: Number.isFinite(Number(timeTakenSeconds))
        ? Math.max(0, Math.round(Number(timeTakenSeconds)))
        : 0,
      answers: safeAnswers,
      aiReport: aiReport ?? null,
    });

    await newResult.save();
    return res.status(201).json({ success: true, result: newResult });
  } catch (error) {
    console.error("Error saving results:", error);
    return res.status(500).json({
      success: false,
      message: "Error saving results",
      error: error.message,
    });
  }
});

app.get("/results", async (req, res) => {
  try {
    const { userId } = req.query;
    const roomCode = normalizeRoomCode(req.query?.roomCode);
    const filter = {};
    if (userId) filter.userId = String(userId);
    if (roomCode) filter.roomCode = roomCode;

    const results = await Result.find(filter).sort({ createdAt: -1, _id: -1 });
    return res.json(results);
  } catch (error) {
    console.error("Error fetching results:", error);
    return res.status(500).json({
      success: false,
      message: "Error fetching results",
      error: error.message,
    });
  }
});

app.get("/api/room-analytics", async (req, res) => {
  try {
    const roomCode = normalizeRoomCode(req.query?.roomCode);
    if (!roomCode) {
      return res
        .status(400)
        .json({ success: false, message: "roomCode is required." });
    }

    const [quiz, attempts] = await Promise.all([
      Quiz.findOne({ roomCode }).lean(),
      Result.find({ roomCode }).sort({ createdAt: -1, _id: -1 }).lean(),
    ]);

    const quizQuestions = Array.isArray(quiz?.quizData) ? quiz.quizData : [];
    const totalQuestions =
      quizQuestions.length || attempts[0]?.totalQuestions || 0;

    // Best/latest attempt per participant for the room leaderboard
    const latestByUser = new Map();
    for (const attempt of attempts) {
      const uid = String(attempt.userId || "").trim();
      if (!uid) continue;
      if (!latestByUser.has(uid)) {
        latestByUser.set(uid, attempt);
      }
    }

    const leaderboard = Array.from(latestByUser.values())
      .map((a) => {
        const total = Number(a.total ?? a.totalQuestions ?? totalQuestions ?? 0);
        const score = Number(a.score ?? 0);
        const accuracy =
          a.accuracy !== undefined && Number.isFinite(Number(a.accuracy))
            ? Number(a.accuracy)
            : total > 0
              ? Math.round((score / total) * 100)
              : 0;
        const resolvedName =
          (a.userName && !isRawIdentifier(a.userName) && a.userName) ||
          (roomUserNames[roomCode]?.[a.userId] &&
            !isRawIdentifier(roomUserNames[roomCode][a.userId]) &&
            roomUserNames[roomCode][a.userId]) ||
          (a.userId && !isRawIdentifier(a.userId) && a.userId.length <= 12 && /^[a-zA-Z _-]+$/.test(a.userId)
            ? a.userId
            : "Roommate");

        return {
          _id: a._id,
          userId: a.userId,
          userName: resolvedName,
          score,
          totalQuestions: total,
          accuracy,
          timeTakenSeconds: Number(a.timeTakenSeconds || 0),
          battlePoints:
            a.aiReport && typeof a.aiReport === "object"
              ? a.aiReport.battlePoints ?? null
              : null,
          mode:
            a.aiReport && typeof a.aiReport === "object" && a.aiReport.mode
              ? a.aiReport.mode
              : quiz?.mode || "classic",
          status: "Completed",
          completedAt: a.createdAt || null,
        };
      })
      .sort((a, b) => {
        if ((b.battlePoints ?? -1) !== (a.battlePoints ?? -1)) {
          return (b.battlePoints ?? -1) - (a.battlePoints ?? -1);
        }
        if (b.score !== a.score) return b.score - a.score;
        return a.timeTakenSeconds - b.timeTakenSeconds;
      })
      .map((row, idx) => ({ ...row, rank: idx + 1 }));

    const participantCount = leaderboard.length;
    const roomAverageScore =
      participantCount > 0
        ? Math.round(
            (leaderboard.reduce((acc, r) => acc + r.score, 0) / participantCount) *
              10
          ) / 10
        : 0;
    const roomAverageAccuracy =
      participantCount > 0
        ? Math.round(
            leaderboard.reduce((acc, r) => acc + r.accuracy, 0) /
              participantCount
          )
        : 0;
    const roomAverageTimeSeconds =
      participantCount > 0
        ? Math.round(
            leaderboard.reduce((acc, r) => acc + r.timeTakenSeconds, 0) /
              participantCount
          )
        : 0;

    // Question-wise accuracy across latest attempts
    const statsCount = Math.max(
      quizQuestions.length,
      ...Array.from(latestByUser.values()).map((a) =>
        Array.isArray(a.answers) ? a.answers.length : 0
      ),
      0
    );

    const questionStats = [];
    for (let i = 0; i < statsCount; i++) {
      const q = quizQuestions[i] || null;
      let qAttempts = 0;
      let qCorrect = 0;
      for (const a of latestByUser.values()) {
        const entry = Array.isArray(a.answers)
          ? a.answers.find((ans) => ans?.questionIndex === i)
          : null;
        if (entry) {
          qAttempts += 1;
          if (entry.isCorrect) qCorrect += 1;
        }
      }
      questionStats.push({
        questionIndex: i,
        question: q?.question || `Question ${i + 1}`,
        topic: q?.topic || "",
        type: q?.type || "mcq",
        correctAnswer: q?.correctAnswer ?? null,
        explanation: q?.explanation || "",
        attempts: qAttempts,
        correctCount: qCorrect,
        accuracy: qAttempts > 0 ? Math.round((qCorrect / qAttempts) * 100) : 0,
      });
    }

    return res.json({
      success: true,
      roomCode,
      hostId: roomHosts[roomCode] || null,
      quizMode: quiz?.mode || "classic",
      topic: quiz?.topic || "",
      difficulty: quiz?.difficulty || "medium",
      totalQuestions,
      participantCount,
      roomAverageScore,
      roomAverageAccuracy,
      roomAverageTimeSeconds,
      leaderboard,
      questionStats,
      attemptsCount: attempts.length,
    });
  } catch (error) {
    console.error("Error computing room analytics:", error);
    return res.status(500).json({
      success: false,
      message: "Error computing room analytics",
      error: error.message,
    });
  }
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, (err) => {
  if (err) {
    console.error("Error starting server:", err);
    return;
  }
  connectDB();
  console.log(`Server is listening on port ${PORT}!`);
});

