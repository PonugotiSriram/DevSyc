import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Users, X } from "lucide-react";
import { toast } from "react-toastify";
import io from "socket.io-client";
import { cn } from "../lib/utils";
import { useCall } from "../context/CallContext";
import ActiveMembers from "../components/ActiveMembers";
import { BACKEND_URL } from "../config";

// MUI Icons
import HomeIcon from "@mui/icons-material/Home";
import EditRoundedIcon from "@mui/icons-material/EditRounded";
import CodeIcon from "@mui/icons-material/Code";
import QuizIcon from "@mui/icons-material/Quiz";
import ForumIcon from "@mui/icons-material/Forum";
import VideoChatRoundedIcon from "@mui/icons-material/VideoChatRounded";
import DashboardCustomizeRoundedIcon from "@mui/icons-material/DashboardCustomizeRounded";
import BuildRoundedIcon from "@mui/icons-material/BuildRounded";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import PersonIcon from "@mui/icons-material/Person";

const normalizeRoomCode = (value) =>
  String(value || "").trim().toUpperCase();

const getStoredUserId = () =>
  (
    localStorage.getItem("userId") ||
    localStorage.getItem("userName") ||
    (localStorage.getItem("email") || "").split("@")[0] ||
    "User"
  ).trim();

const getStoredUserName = () =>
  (
    localStorage.getItem("userName") ||
    localStorage.getItem("username") ||
    localStorage.getItem("name") ||
    ""
  ).trim();

const hideNavbarPaths = ["/", "/signup", "/login"];

const Sidebar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [roomCode, setRoomCode] = useState(() =>
    normalizeRoomCode(localStorage.getItem("roomCode"))
  );
  const [members, setMembers] = useState([]);
  const [hostId, setHostId] = useState(null);
  const [quizEditors, setQuizEditors] = useState([]);
  const [memberNames, setMemberNames] = useState({});
  const [unreadChat, setUnreadChat] = useState(
    parseInt(localStorage.getItem("chat_unread") || "0", 10)
  );

  const socketRef = useRef(null);
  const popoverRef = useRef(null);
  const triggerRef = useRef(null);

  const navigate = useNavigate();
  const location = useLocation();
  const { isInCall } = useCall() || {};

  const currentUserId = getStoredUserId();
  const currentUserName = getStoredUserName();
  const isHiddenRoute = hideNavbarPaths.includes(location.pathname);

  const toggleSidebar = () => setIsOpen((prev) => !prev);

  // Keep roomCode synchronized on navigation and storage events
  useEffect(() => {
    const syncRoomCode = () => {
      const next = normalizeRoomCode(localStorage.getItem("roomCode"));
      setRoomCode((prev) => (prev === next ? prev : next));
    };

    syncRoomCode();
    window.addEventListener("storage", syncRoomCode);
    window.addEventListener("focus", syncRoomCode);
    return () => {
      window.removeEventListener("storage", syncRoomCode);
      window.removeEventListener("focus", syncRoomCode);
    };
  }, [location.pathname]);

  // Close popover if user leaves the room or enters a hidden route
  useEffect(() => {
    if (!roomCode || isHiddenRoute) {
      setShowMembers(false);
    }
  }, [roomCode, isHiddenRoute]);

  // Close popover on outside click or Escape key
  useEffect(() => {
    if (!showMembers) return;

    const handleOutsideClick = (event) => {
      const clickedPopover = popoverRef.current?.contains(event.target);
      const clickedTrigger = triggerRef.current?.contains(event.target);
      if (!clickedPopover && !clickedTrigger) {
        setShowMembers(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setShowMembers(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showMembers]);

  // Connect socket to BACKEND_URL and track room members, metadata, chat unread, and kicks
  useEffect(() => {
    if (!roomCode || isHiddenRoute) {
      setMembers([]);
      setHostId(null);
      setQuizEditors([]);
      setMemberNames({});
      return;
    }

    const socket = io(BACKEND_URL, {
      transports: ["websocket", "polling"],
      secure: BACKEND_URL.startsWith("https"),
      reconnection: true,
    });
    socketRef.current = socket;

    const userId = getStoredUserId();
    const userName = getStoredUserName();
    const isCreator =
      normalizeRoomCode(localStorage.getItem("hostRoomCode")) === roomCode;

    const join = () => {
      socket.emit("join-room", {
        roomCode,
        userId,
        userName,
        isCreator,
      });
    };

    const handleMembers = (list) => {
      if (Array.isArray(list)) {
        setMembers(
          Array.from(
            new Set(
              list
                .filter(Boolean)
                .map((m) => String(m).trim())
                .filter(Boolean)
            )
          )
        );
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
      setShowMembers(false);
      setRoomCode("");
      setMembers([]);
      setHostId(null);
      setQuizEditors([]);
      setMemberNames({});
      window.dispatchEvent(new Event("storage"));
      socket.disconnect();
      navigate("/dashboard");
    };

    const handleIncoming = (data) => {
      const currentRoom = normalizeRoomCode(localStorage.getItem("roomCode"));
      const activeUserId = getStoredUserId();
      const activeUserName = getStoredUserName();

      // Save to background storage so Forums has it when opened
      if (currentRoom && data) {
        try {
          const current = JSON.parse(
            localStorage.getItem(`chat_${currentRoom}`) || "[]"
          );
          current.push({
            ...data,
            timestamp: data.timestamp || new Date().toISOString(),
          });
          localStorage.setItem(`chat_${currentRoom}`, JSON.stringify(current));
        } catch (e) {
          console.error("Storage error:", e);
        }
      }

      // If user is NOT on the chat page and message is from someone else -> show badge
      if (
        window.location.pathname !== "/forums" &&
        data?.client !== activeUserId &&
        data?.client !== activeUserName
      ) {
        setUnreadChat((prev) => {
          const next = prev + 1;
          localStorage.setItem("chat_unread", next.toString());
          return next;
        });
      }
    };

    socket.on("connect", join);
    socket.on("active-room-members", handleMembers);
    socket.on("room-meta", handleRoomMeta);
    socket.on("room:kicked", handleKicked);
    socket.on("text-message", handleIncoming);

    if (socket.connected) {
      join();
    }

    return () => {
      socket.off("connect", join);
      socket.off("active-room-members", handleMembers);
      socket.off("room-meta", handleRoomMeta);
      socket.off("room:kicked", handleKicked);
      socket.off("text-message", handleIncoming);
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [roomCode, isHiddenRoute, navigate]);

  // Listen for chat-read events & clear unread count when viewing /forums
  useEffect(() => {
    const handleReadEvent = () => {
      setUnreadChat(0);
      localStorage.setItem("chat_unread", "0");
    };
    window.addEventListener("chat-read", handleReadEvent);

    if (location.pathname === "/forums") {
      handleReadEvent();
    }

    return () => {
      window.removeEventListener("chat-read", handleReadEvent);
    };
  }, [location.pathname]);

  const handleGrantQuiz = useCallback(
    (targetUserId) => {
      if (!roomCode) return;
      socketRef.current?.emit("quiz:grant-permission", {
        roomCode,
        targetUserId,
      });
    },
    [roomCode]
  );

  const handleRevokeQuiz = useCallback(
    (targetUserId) => {
      if (!roomCode) return;
      socketRef.current?.emit("quiz:revoke-permission", {
        roomCode,
        targetUserId,
      });
    },
    [roomCode]
  );

  const handleKickMember = useCallback(
    (targetUserId) => {
      if (!roomCode) return;
      socketRef.current?.emit("room:kick-member", {
        roomCode,
        targetUserId,
      });
    },
    [roomCode]
  );

  const handleLogOut = () => {
    socketRef.current?.disconnect();
    socketRef.current = null;
    localStorage.removeItem("isLogin");
    localStorage.clear();
    setShowMembers(false);
    setRoomCode("");
    window.dispatchEvent(new Event("storage"));
    navigate("/");
  };

  const navItems = [
    { name: "Home", link: "/dashboard", icon: <HomeIcon /> },
    { name: "Board", link: "/editor", icon: <EditRoundedIcon /> },
    { name: "Collab", link: "/collab", icon: <CodeIcon /> },
    {
      name: "Chat Room",
      link: "/forums",
      icon: <ForumIcon />,
      badge: unreadChat > 0 ? (unreadChat > 9 ? "9+" : unreadChat) : null,
    },
    {
      name: "Video Call",
      link: "/videoCall",
      icon: <VideoChatRoundedIcon />,
      indicator: isInCall ? "bg-emerald-500 animate-pulse" : null,
    },
    { name: "Quiz", link: "/test", icon: <QuizIcon /> },
    { name: "Test Dashboard", link: "/testDashboard", icon: <DashboardCustomizeRoundedIcon /> },
    { name: "Test Setup", link: "/testSetup", icon: <BuildRoundedIcon /> },
  ];

  if (isHiddenRoute) return null;

  const displayMembers = members.length > 0 ? members : roomCode ? [currentUserId] : [];
  const memberCount = members.length;

  return (
    <>
      <motion.div
        initial={{ width: "60px" }}
        animate={{
          width: isOpen ? "200px" : "60px",
          transition: { duration: 0.3, ease: "easeInOut" },
        }}
        className="fixed top-0 left-0 h-screen bg-[#1e1e1e] text-white z-40 flex flex-col shadow-lg select-none"
      >
        {/* Toggle */}
        <div className="flex justify-center items-center p-2 border-b border-gray-800">
          <button
            onClick={toggleSidebar}
            className="p-1 rounded-full hover:bg-gray-700 transition-colors"
          >
            {isOpen ? <ChevronLeftIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
          </button>
        </div>

        {/* Navigation Items */}
        <div className="flex-1 overflow-y-auto py-4">
          <ul className="space-y-6">
            {navItems.map((item, index) => {
              const isActive = location.pathname === item.link;
              return (
                <li key={index} className="relative">
                  <a
                    href={item.link}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(item.link);
                    }}
                    className={cn(
                      "flex items-center transition-colors relative",
                      isOpen ? "px-4" : "justify-center",
                      isActive ? "text-purple-400 font-semibold" : "text-gray-400 hover:text-white"
                    )}
                    title={!isOpen ? item.name : ""}
                  >
                    <div className="relative flex items-center justify-center">
                      <span className="text-xl">{item.icon}</span>

                      {/* Visible Red Badge on Collapsed Sidebar */}
                      {!isOpen && item.badge && (
                        <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 bg-red-500 text-[10px] font-extrabold text-white rounded-full flex items-center justify-center ring-2 ring-[#1e1e1e] shadow-md z-10">
                          {item.badge}
                        </span>
                      )}

                      {/* Video Call Indicator */}
                      {!isOpen && item.indicator && (
                        <span className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ${item.indicator} ring-2 ring-[#1e1e1e]`} />
                      )}
                    </div>

                    {isOpen && (
                      <div className="flex items-center justify-between w-full ml-3">
                        <span className="text-sm truncate">{item.name}</span>

                        {/* Red Badge with Count on Expanded Sidebar */}
                        {item.badge && (
                          <span className="px-2 py-0.5 bg-red-500 text-white text-xs font-bold rounded-full shadow">
                            {item.badge}
                          </span>
                        )}

                        {item.indicator && (
                          <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-mono">
                            <span className={`w-2 h-2 rounded-full ${item.indicator}`} />
                            Live
                          </span>
                        )}
                      </div>
                    )}
                  </a>
                </li>
              );
            })}

            {/* Persistent Roommates Icon (only when in a room) */}
            {roomCode && (
              <li className="relative pt-2 border-t border-gray-800/80">
                <button
                  ref={triggerRef}
                  type="button"
                  onClick={() => setShowMembers((prev) => !prev)}
                  className={cn(
                    "flex items-center transition-colors relative w-full",
                    isOpen ? "px-4" : "justify-center",
                    showMembers
                      ? "text-emerald-400 font-semibold"
                      : "text-gray-400 hover:text-white"
                  )}
                  title={!isOpen ? `Roommates (${memberCount})` : ""}
                  aria-label="Toggle active roommates"
                  aria-expanded={showMembers}
                >
                  <div className="relative flex items-center justify-center">
                    <Users size={22} />
                    {!isOpen && (
                      <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 bg-emerald-600 text-[10px] font-bold text-white rounded-full flex items-center justify-center ring-2 ring-[#1e1e1e] shadow-md z-10">
                        {memberCount}
                      </span>
                    )}
                  </div>

                  {isOpen && (
                    <div className="flex items-center justify-between w-full ml-3">
                      <span className="text-sm truncate">Roommates</span>
                      <span className="px-2 py-0.5 bg-emerald-600/90 text-white text-xs font-bold rounded-full shadow">
                        {memberCount}
                      </span>
                    </div>
                  )}
                </button>
              </li>
            )}
          </ul>
        </div>

        {/* Profile & Logout */}
        <div className="p-4 border-t border-gray-800 flex flex-col gap-3">
          <button
            onClick={() => navigate("/profile")}
            className={cn(
              "flex items-center transition-colors w-full",
              isOpen ? "px-4 py-2" : "justify-center py-2",
              "text-green-400 hover:text-green-300"
            )}
          >
            <span className="text-xl">
              <PersonIcon />
            </span>
            {isOpen && <span className="ml-3 text-sm">Profile</span>}
          </button>

          <button
            onClick={handleLogOut}
            className={cn(
              "flex items-center transition-colors w-full",
              isOpen ? "px-4 py-2" : "justify-center py-2",
              "text-red-400 hover:text-red-300"
            )}
          >
            <span className="text-xl">
              <LogoutRoundedIcon />
            </span>
            {isOpen && <span className="ml-3 text-sm">Log Out</span>}
          </button>
        </div>
      </motion.div>

      {/* Floating Roommates Popover/Drawer anchored to the right of the sidebar */}
      <AnimatePresence>
        {showMembers && roomCode && (
          <motion.div
            ref={popoverRef}
            initial={{ opacity: 0, x: -12, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -12, scale: 0.98 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            style={{ left: isOpen ? "212px" : "72px" }}
            className="fixed bottom-20 z-50 w-80 max-w-[calc(100vw-84px)] max-h-[calc(100vh-6rem)] overflow-y-auto rounded-2xl bg-slate-950/95 border border-slate-700/80 shadow-2xl backdrop-blur-md p-2 transition-[left] duration-300"
          >
            <div className="flex items-center justify-between px-2 pt-1 pb-2 mb-1 border-b border-slate-800/80">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="text-xs font-mono text-slate-300 truncate">
                  Room: <strong className="text-emerald-400">{roomCode}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowMembers(false)}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                aria-label="Close roommates panel"
              >
                <X size={14} />
              </button>
            </div>
            <ActiveMembers
              members={displayMembers}
              currentUser={currentUserId}
              hostId={hostId}
              quizEditors={quizEditors}
              memberNames={
                currentUserName
                  ? {
                      ...memberNames,
                      [currentUserId]:
                        memberNames[currentUserId] || currentUserName,
                    }
                  : memberNames
              }
              onGrantQuiz={handleGrantQuiz}
              onRevokeQuiz={handleRevokeQuiz}
              onKickMember={handleKickMember}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Layout */}
      <div
        className="min-h-screen transition-all duration-300"
        style={{ paddingLeft: isOpen ? "200px" : "60px" }}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, x: 300 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -300 }}
            transition={{ duration: 0.3 }}
            className="w-full h-full"
          />
        </AnimatePresence>
      </div>
    </>
  );
};

export default Sidebar;
