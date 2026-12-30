import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { Tldraw } from "@tldraw/tldraw";
import "@tldraw/tldraw/tldraw.css";
import { io } from "socket.io-client";
import ActiveMembers from "../components/ActiveMembers";
import { BACKEND_URL } from "../config";

const RECORD_TYPE_ORDER = {
  document: 0,
  page: 1,
  asset: 2,
  shape: 3,
  binding: 4,
};

const ALLOWED_RECORD_TYPES = new Set(Object.keys(RECORD_TYPE_ORDER));

const sortRecords = (records) =>
  [...records].sort(
    (a, b) =>
      (RECORD_TYPE_ORDER[a?.typeName] ?? 99) -
      (RECORD_TYPE_ORDER[b?.typeName] ?? 99)
  );

const getCurrentRoomCode = () =>
  (localStorage.getItem("roomCode") || "GLOBAL").trim().toUpperCase() ||
  "GLOBAL";

const getCurrentUserId = () =>
  (
    localStorage.getItem("userId") ||
    localStorage.getItem("userName") ||
    (localStorage.getItem("email") || "").split("@")[0] ||
    "Guest"
  ).trim();

const getCurrentUserName = () =>
  (
    localStorage.getItem("userName") ||
    localStorage.getItem("userId") ||
    (localStorage.getItem("email") || "").split("@")[0] ||
    "Guest"
  ).trim();

const applyRemoteChanges = (editor, changes) => {
  if (!editor?.store || !changes || typeof changes !== "object") return;
  const store = editor.store;
  const added = Array.isArray(changes.added) ? changes.added : [];
  const updated = Array.isArray(changes.updated) ? changes.updated : [];
  const removed = Array.isArray(changes.removed) ? changes.removed : [];

  const toPut = sortRecords(
    [...added, ...updated].filter(
      (record) =>
        record &&
        typeof record === "object" &&
        typeof record.id === "string" &&
        ALLOWED_RECORD_TYPES.has(record.typeName)
    )
  );
  const toRemove = removed.filter(
    (id) => typeof id === "string" && store.has(id)
  );

  if (!toPut.length && !toRemove.length) return;

  try {
    store.mergeRemoteChanges(() => {
      if (toPut.length) {
        store.put(toPut);
      }
      if (toRemove.length) {
        store.remove(toRemove);
      }
    });
  } catch (error) {
    console.error("Failed to apply remote board changes:", error);
  }
};

const Board = () => {
  const nav = useNavigate();
  const [roomCode, setRoomCode] = useState(getCurrentRoomCode);
  const [isConnected, setIsConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState(0);
  const [roomMembers, setRoomMembers] = useState([]);
  const [hostId, setHostId] = useState(null);
  const [quizEditors, setQuizEditors] = useState([]);
  const [memberNames, setMemberNames] = useState({});
  const [showMembers, setShowMembers] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const membersPopoverRef = useRef(null);
  const editorRef = useRef(null);
  const socketRef = useRef(null);
  const storeUnsubRef = useRef(null);
  const hasSeededRef = useRef(false);
  const currentUserId = getCurrentUserId();
  const currentUserName = getCurrentUserName();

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

  // Keep roomCode synchronized if it changes in another tab
  useEffect(() => {
    const handleStorage = (event) => {
      if (event.key === "roomCode") {
        setRoomCode(getCurrentRoomCode());
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  // Connect socket to configured BACKEND_URL and sync board events for roomCode
  useEffect(() => {
    hasSeededRef.current = false;
    const socket = io(BACKEND_URL, {
      transports: ["websocket", "polling"],
      secure: BACKEND_URL.startsWith("https"),
      reconnection: true,
    });
    socketRef.current = socket;

    const joinAndRequestState = () => {
      const userId = getCurrentUserId();
      const userName = getCurrentUserName();
      const isKnownHost =
        (localStorage.getItem("hostRoomCode") || "").trim().toUpperCase() ===
        roomCode;
      setIsConnected(true);
      socket.emit("join-room", {
        roomCode,
        userId,
        userName,
        isCreator: isKnownHost,
      });
      socket.emit("board:request-state", { roomCode });
    };

    const handleDisconnect = () => {
      setIsConnected(false);
      setOnlineCount(0);
    };

    const handleRoomUsers = (count) => {
      if (typeof count === "number" && Number.isFinite(count)) {
        setOnlineCount(count);
      }
    };

    const handleActiveMembers = (members) => {
      if (Array.isArray(members)) {
        const clean = Array.from(
          new Set(members.filter(Boolean).map((m) => String(m).trim()))
        );
        setRoomMembers(clean);
        setOnlineCount(clean.length);
      }
    };

    const handleRoomMeta = (meta = {}) => {
      if (
        meta.roomCode &&
        String(meta.roomCode).trim().toUpperCase() !== roomCode
      ) {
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
      const kickedRoom = String(payload.roomCode || roomCode)
        .trim()
        .toUpperCase();
      localStorage.removeItem("roomCode");
      if (
        (localStorage.getItem("hostRoomCode") || "").trim().toUpperCase() ===
        kickedRoom
      ) {
        localStorage.removeItem("hostRoomCode");
      }
      socket.disconnect();
      nav("/dashboard");
    };

    const handleBoardState = ({
      roomCode: stateRoom,
      records,
      initialized,
    } = {}) => {
      if (stateRoom && stateRoom !== roomCode) return;
      const editor = editorRef.current;
      if (!editor?.store || !Array.isArray(records)) return;

      if (records.length > 0) {
        hasSeededRef.current = true;
        applyRemoteChanges(editor, { added: records });
      } else if (initialized) {
        // Server intentionally has an empty board for this room (e.g. after Clear)
        hasSeededRef.current = true;
        const staleIds = editor.store
          .allRecords()
          .filter(
            (record) =>
              record.typeName === "shape" || record.typeName === "binding"
          )
          .map((record) => record.id);
        if (staleIds.length) {
          applyRemoteChanges(editor, { removed: staleIds });
        }
      } else if (!hasSeededRef.current) {
        // Server has no state for this room yet (e.g. fresh start or Render restart);
        // seed once from local shapes if any exist.
        const localRecords = editor.store
          .allRecords()
          .filter((record) => ALLOWED_RECORD_TYPES.has(record.typeName));
        const hasShapes = localRecords.some(
          (record) => record.typeName === "shape"
        );
        if (hasShapes) {
          hasSeededRef.current = true;
          socket.emit("board:update", {
            roomCode,
            changes: {
              added: sortRecords(localRecords),
              updated: [],
              removed: [],
            },
          });
        }
      }
    };

    const handleBoardUpdate = ({
      roomCode: updateRoom,
      changes,
      senderId,
    } = {}) => {
      if (senderId && senderId === socket.id) return;
      if (updateRoom && updateRoom !== roomCode) return;
      const editor = editorRef.current;
      if (!editor?.store) return;
      hasSeededRef.current = true;
      applyRemoteChanges(editor, changes);
    };

    const handleBoardClear = ({ roomCode: clearRoom, senderId } = {}) => {
      if (senderId && senderId === socket.id) return;
      if (clearRoom && clearRoom !== roomCode) return;
      const editor = editorRef.current;
      if (!editor?.store) return;
      const idsToRemove = editor.store
        .allRecords()
        .filter(
          (record) =>
            record.typeName === "shape" || record.typeName === "binding"
        )
        .map((record) => record.id);
      if (idsToRemove.length) {
        applyRemoteChanges(editor, { removed: idsToRemove });
      }
    };

    socket.on("connect", joinAndRequestState);
    socket.on("disconnect", handleDisconnect);
    socket.on("room-users", handleRoomUsers);
    socket.on("active-room-members", handleActiveMembers);
    socket.on("room-meta", handleRoomMeta);
    socket.on("room:kicked", handleKicked);
    socket.on("board:state", handleBoardState);
    socket.on("board:update", handleBoardUpdate);
    socket.on("board:clear", handleBoardClear);

    if (socket.connected) {
      joinAndRequestState();
    }

    return () => {
      socket.off("connect", joinAndRequestState);
      socket.off("disconnect", handleDisconnect);
      socket.off("room-users", handleRoomUsers);
      socket.off("active-room-members", handleActiveMembers);
      socket.off("room-meta", handleRoomMeta);
      socket.off("room:kicked", handleKicked);
      socket.off("board:state", handleBoardState);
      socket.off("board:update", handleBoardUpdate);
      socket.off("board:clear", handleBoardClear);
      socket.disconnect();
      socketRef.current = null;
      setIsConnected(false);
      setOnlineCount(0);
    };
  }, [roomCode, nav]);

  // Attach store listener once editor is ready and room socket is active
  useEffect(() => {
    const editor = editorRef.current;
    if (!editorReady || !editor?.store) return;

    if (storeUnsubRef.current) {
      storeUnsubRef.current();
      storeUnsubRef.current = null;
    }

    const unsubscribe = editor.store.listen(
      (entry) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected || entry.source !== "user") return;

        const { added = {}, updated = {}, removed = {} } = entry.changes || {};
        const addedRecords = Object.values(added).filter((record) =>
          ALLOWED_RECORD_TYPES.has(record?.typeName)
        );
        const updatedRecords = Object.values(updated)
          .map((pair) => (Array.isArray(pair) ? pair[1] : null))
          .filter(
            (record) => record && ALLOWED_RECORD_TYPES.has(record.typeName)
          );
        const removedIds = Object.keys(removed).filter(
          (id) =>
            removed[id] && ALLOWED_RECORD_TYPES.has(removed[id].typeName)
        );

        if (
          !addedRecords.length &&
          !updatedRecords.length &&
          !removedIds.length
        ) {
          return;
        }

        hasSeededRef.current = true;
        socket.emit("board:update", {
          roomCode,
          changes: {
            added: addedRecords,
            updated: updatedRecords,
            removed: removedIds,
          },
        });
      },
      { source: "user", scope: "document" }
    );

    storeUnsubRef.current = unsubscribe;

    return () => {
      unsubscribe();
      if (storeUnsubRef.current === unsubscribe) {
        storeUnsubRef.current = null;
      }
    };
  }, [editorReady, roomCode]);

  const handleMount = useCallback(
    (editor) => {
      editorRef.current = editor;
      setEditorReady(true);

      const socket = socketRef.current;
      if (socket?.connected) {
        socket.emit("board:request-state", { roomCode });
      }
    },
    [roomCode]
  );

  const handleClearBoard = useCallback(() => {
    const editor = editorRef.current;
    if (!editor?.store) return;

    const idsToRemove = editor.store
      .allRecords()
      .filter(
        (record) => record.typeName === "shape" || record.typeName === "binding"
      )
      .map((record) => record.id);

    if (idsToRemove.length) {
      editor.store.mergeRemoteChanges(() => {
        editor.store.remove(idsToRemove);
      });
    }

    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit("board:clear", { roomCode });
    }
  }, [roomCode]);

  useEffect(() => {
    return () => {
      editorRef.current = null;
      setEditorReady(false);
    };
  }, [roomCode]);

  const handleGrantQuiz = useCallback(
    (targetUserId) => {
      socketRef.current?.emit("quiz:grant-permission", {
        roomCode,
        targetUserId,
      });
    },
    [roomCode]
  );

  const handleRevokeQuiz = useCallback(
    (targetUserId) => {
      socketRef.current?.emit("quiz:revoke-permission", {
        roomCode,
        targetUserId,
      });
    },
    [roomCode]
  );

  const handleKickMember = useCallback(
    (targetUserId) => {
      socketRef.current?.emit("room:kick-member", {
        roomCode,
        targetUserId,
      });
    },
    [roomCode]
  );

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        marginLeft: "4.5rem",
        zIndex: 10,
      }}
    >
      <div
        ref={membersPopoverRef}
        style={{
          position: "absolute",
          top: 10,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 400,
          pointerEvents: "auto",
        }}
        className="relative flex items-center gap-2 rounded-full bg-slate-900/90 border border-slate-700 px-3 py-1 text-xs text-slate-200 shadow-md backdrop-blur"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            isConnected ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
          }`}
          title={isConnected ? "Synced" : "Connecting..."}
        />
        <span className="font-mono text-slate-300">Room: {roomCode}</span>
        <span className="text-slate-600">|</span>
        <button
          type="button"
          onClick={() => setShowMembers((prev) => !prev)}
          className="text-emerald-400 hover:text-emerald-300 font-medium transition-colors"
          title="View and manage active roommates"
        >
          {onlineCount} Online
        </button>
        <span className="text-slate-600">|</span>
        <button
          type="button"
          onClick={handleClearBoard}
          className="text-rose-400 hover:text-rose-300 font-medium transition-colors"
          title="Clear board for everyone in this room"
        >
          Clear
        </button>

        {showMembers && (
          <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 z-50 w-80">
            <ActiveMembers
              members={roomMembers.length > 0 ? roomMembers : [currentUserId]}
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

      <Tldraw
        key={roomCode}
        persistenceKey={`devsync-board-${roomCode}`}
        onMount={handleMount}
      />
    </div>
  );
};

export default Board;
