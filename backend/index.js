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

const PORT = process.env.PORT || 5000;
server.listen(PORT, (err) => {
  if (err) {
    console.error("Error starting server:", err);
    return;
  }
  connectDB();
  console.log(`Server is listening on port ${PORT}!`);
});

