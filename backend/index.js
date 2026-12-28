import express, { json } from "express";
import { connect } from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import { Server } from "socket.io";
import { createServer } from "http";
import authRoutes from "./routes/authRoutes.js";
import { rooms, users } from "./sharedState/sharedState.js";
import roomRoutes from "./routes/roomRoutes.js";
import Quiz from "./models/Quiz.js"; // Fixed casing to match actual file
import Result from "./models/Result.js";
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
let roomHistory = {};
let boardRecords = {};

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

const emitRoomPresence = (roomCode) => {
  const members = rooms[roomCode] || [];
  io.to(roomCode).emit("room-users", members.length);
  io.to(roomCode).emit("active-room-members", members);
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

  if (emitUserLeft) {
    io.to(cleanRoom).emit("user-left", socket.id);
  }

  emitRoomPresence(cleanRoom);

  if (socket.data?.roomCode === cleanRoom) {
    socket.data.roomCode = null;
  }
  if (socket.roomCode === cleanRoom) {
    socket.roomCode = null;
  }
};

io.on("connection", (socket) => {
  console.log("Client connected with id:", socket.id);

  socket.on("join-room", async ({ roomCode, userId, userName } = {}) => {
    try {
      const cleanRoom = normalizeRoomCode(roomCode);
      if (!cleanRoom) return;

      const cleanUserId = String(userId || userName || socket.id).trim();
      socket.data.roomCode = cleanRoom;
      socket.data.userId = cleanUserId;
      socket.userId = cleanUserId;
      socket.roomCode = cleanRoom;
      socket.join(cleanRoom);

      console.log("Join-room payload:", cleanRoom, cleanUserId);

      if (!rooms[cleanRoom]) rooms[cleanRoom] = [];
      if (!rooms[cleanRoom].includes(cleanUserId)) {
        rooms[cleanRoom].push(cleanUserId);
      }
      users[cleanUserId] = cleanRoom;

      if (!connections[cleanRoom]) connections[cleanRoom] = [];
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

      io.to(cleanRoom).emit("user-joined", socket.id, connections[cleanRoom]);
      io.to(cleanRoom).emit("room-history", roomHistory[cleanRoom]);
      emitRoomPresence(cleanRoom);

      console.log(`User ${cleanUserId} joined room ${cleanRoom}`);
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
  socket.on("get-room-history", ({ roomCode, userId }) => {
    try {
      console.log(`Sending room history for ${roomCode} to ${userId}`);
      if (roomHistory[roomCode]) {
        socket.emit("room-history", roomHistory[roomCode]); // Renamed
      } else {
        socket.emit("room-history", []);
      }
    } catch (err) {
      console.error("Error sending room history:", err);
    }
  });

  socket.on("signal", ({ roomCode, message, toId }) => {
    try {
      if (!message) return;
      if (toId && toId !== socket.id) {
        io.to(toId).emit("signal", socket.id, message);
      } else if (roomCode) {
        socket.to(roomCode).emit("signal", socket.id, message);
      }
    } catch (error) {
      console.error("Error in signal:", error);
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
      if (!code || typeof change !== "string") return;
      socket.to(code).emit("editor", change);
    } catch (error) {
      console.error("Error in editor:", error);
    }
  });

  socket.on("board:request-state", ({ roomCode } = {}) => {
    try {
      const cleanRoom = typeof roomCode === "string" ? roomCode.trim() : "";
      if (!cleanRoom) return;
      if (!socket.rooms.has(cleanRoom)) {
        socket.join(cleanRoom);
        socket.roomCode = cleanRoom;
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
      const cleanRoom = typeof roomCode === "string" ? roomCode.trim() : "";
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
      const cleanRoom = typeof roomCode === "string" ? roomCode.trim() : "";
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
    console.log("Incoming message:", message, "from", client, "to room:", code);

    const msgPayload = {
      message,
      client,
      timestamp: new Date().toISOString(),
    };

    io.to(code).emit("text-message", msgPayload);

    let foundRoom = await chatHistory.findOne({ roomId: code });
    if (!foundRoom) {
      foundRoom = new chatHistory({ roomId: code, users: [client], chats: [] });
    }

    foundRoom.chats.push({
      sender: client,
      content: message,
      time: new Date(),
      status: { delivered: true },
    });

    await foundRoom.save();
    console.log("Message saved to DB for room:", code);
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

const formatAiQuizQuestions = (rawQuizData) => {
  if (!Array.isArray(rawQuizData)) return [];

  return rawQuizData
    .map((q) => {
      if (!q || typeof q !== "object") return null;
      const questionText =
        typeof q.question === "string" ? q.question.trim() : "";
      const options = Array.isArray(q.options)
        ? q.options.map((opt) => String(opt).trim()).filter(Boolean)
        : [];
      if (!questionText || options.length < 2) return null;

      let correctAnswer = -1;
      if (
        typeof q.correctOption === "number" &&
        Number.isInteger(q.correctOption) &&
        q.correctOption >= 0 &&
        q.correctOption < options.length
      ) {
        correctAnswer = q.correctOption;
      } else if (
        typeof q.correctAnswer === "number" &&
        Number.isInteger(q.correctAnswer) &&
        q.correctAnswer >= 0 &&
        q.correctAnswer < options.length
      ) {
        correctAnswer = q.correctAnswer;
      } else if (q.correctOption !== undefined && q.correctOption !== null) {
        const target = String(q.correctOption).trim();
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
        question: questionText,
        options,
        correctAnswer,
        explanation: typeof q.explanation === "string" ? q.explanation.trim() : "",
      };
    })
    .filter(Boolean);
};

app.post("/api/init-quiz", async (req, res) => {
  const { subjects, difficulty } = req.body || {};
  const roomCode = normalizeRoomCode(req.body?.roomCode);

  if (!roomCode) {
    return res
      .status(400)
      .json({ success: false, error: "roomCode is required." });
  }

  const normalizedSubjects = Array.isArray(subjects)
    ? subjects.map((s) => String(s).trim()).filter(Boolean).join(", ")
    : typeof subjects === "string"
      ? subjects.split(",").map((s) => s.trim()).filter(Boolean).join(", ")
      : "";

  let formattedData;
  let usedFallback = false;

  try {
    const response = await generateQuiz(normalizedSubjects, difficulty);
    const rawQuizData = Array.isArray(response)
      ? response
      : response?.questions || [];

    formattedData = formatAiQuizQuestions(rawQuizData);
    if (!formattedData.length) {
      throw new Error("No valid questions returned from AI generator.");
    }

    console.log(
      "AI quiz generated successfully:",
      formattedData.length,
      "questions."
    );
  } catch (aiError) {
    console.error(
      "AI quiz generation failed; using fallback quiz:",
      aiError.message
    );
    formattedData = FALLBACK_QUIZ;
    usedFallback = true;
  }

  try {
    await Quiz.findOneAndUpdate(
      { roomCode },
      { roomCode, quizData: formattedData },
      { upsert: true, new: true }
    );
    return res.json({
      success: true,
      usedFallback,
      message: usedFallback
        ? "AI quiz generation failed; loaded fallback quiz."
        : "Quiz initialized successfully!",
      quizData: formattedData,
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
    const roomCode = normalizeRoomCode(req.body?.roomCode);
    const quizData = req.body?.quizData;

    // Validate received data
    if (!roomCode || !Array.isArray(quizData)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid JSON format" });
    }

    for (const question of quizData) {
      if (
        typeof question.question !== "string" ||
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

    // Save to DB
    let existingQuiz = await Quiz.findOne({ roomCode });
    if (existingQuiz) {
      existingQuiz.quizData = quizData;
      await existingQuiz.save();
    } else {
      await Quiz.create({ roomCode, quizData });
    }

    res.json({ success: true, message: "Quiz saved successfully!" });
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
    return res.json({ success: true, quizData: quiz.quizData });
  } catch (error) {
    console.error("Quiz fetch error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

app.post("/results", async (req, res) => {
  try {
    const { userId, score, totalQuestions, answers } = req.body || {};
    const roomCode = normalizeRoomCode(req.body?.roomCode);

    const newResult = new Result({
      userId,
      roomCode,
      score,
      totalQuestions,
      answers,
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

