import React from "react";
import { User, Crown, ShieldCheck, ShieldOff, UserX } from "lucide-react";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const SOCKET_ID_REGEX = /^[A-Za-z0-9_-]{20}$/;

const isRawId = (value) => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return true;
  return OBJECT_ID_REGEX.test(trimmed) || SOCKET_ID_REGEX.test(trimmed);
};

const getDisplayName = (memberId, memberNames, isMe) => {
  const resolved = String(memberNames?.[memberId] || "").trim();
  if (resolved && !isRawId(resolved)) {
    return resolved;
  }
  if (isMe) {
    const localName = String(
      localStorage.getItem("userName") ||
        localStorage.getItem("username") ||
        localStorage.getItem("name") ||
        ""
    ).trim();
    if (localName && !isRawId(localName)) {
      return localName;
    }
  }
  const cleanId = String(memberId || "").trim();
  if (cleanId && !isRawId(cleanId) && cleanId.length <= 12 && /^[a-zA-Z _-]+$/.test(cleanId)) {
    return cleanId;
  }
  return "Roommate";
};

export default function ActiveMembers({
  members = [],
  currentUser,
  hostId = null,
  quizEditors = [],
  memberNames = {},
  onGrantQuiz,
  onRevokeQuiz,
  onKickMember,
}) {
  const getAvatarColor = (name) => {
    let hash = 0;
    const str = name || "User";
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colors = [
      "from-emerald-500 to-teal-600",
      "from-blue-500 to-cyan-600",
      "from-purple-600 to-indigo-600",
      "from-amber-500 to-orange-600",
      "from-rose-500 to-pink-600",
    ];
    return colors[Math.abs(hash) % colors.length];
  };

  const getInitials = (name) => {
    return name ? name.substring(0, 2).toUpperCase() : "U";
  };

  const cleanMembers = Array.from(
    new Set(
      members
        .filter(Boolean)
        .map((m) => String(m).trim())
        .filter(Boolean)
    )
  );

  const normalizedEditors = Array.isArray(quizEditors) ? quizEditors : [];
  const isViewerHost = Boolean(currentUser && hostId && currentUser === hostId);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg w-full max-w-md select-none">
      <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-800">
        <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
          <User className="w-4 h-4 text-purple-400" />
          Active Roommates
        </h3>
        <div className="flex items-center gap-1.5 bg-emerald-500/15 text-emerald-400 px-2 py-0.5 rounded-full text-xs font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          {cleanMembers.length} Online
        </div>
      </div>

      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
        {cleanMembers.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-3">
            No active roommates yet.
          </p>
        ) : (
          cleanMembers.map((memberId) => {
            const isMe = Boolean(currentUser && memberId === currentUser);
            const displayName = getDisplayName(memberId, memberNames, isMe);
            const isHost = Boolean(hostId && memberId === hostId);
            const canQuiz = normalizedEditors.includes(memberId);

            return (
              <div
                key={memberId}
                className="flex flex-col gap-2 p-2.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 border border-slate-700/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-full bg-gradient-to-tr ${getAvatarColor(
                        displayName
                      )} flex items-center justify-center text-white text-xs font-bold shrink-0 shadow-sm`}
                    >
                      {getInitials(displayName)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-100 truncate flex items-center gap-1.5 flex-wrap">
                        <span className="truncate max-w-[140px]" title={displayName}>
                          {displayName}
                        </span>
                        {isMe && (
                          <span className="text-[10px] text-purple-400 font-semibold">
                            (You)
                          </span>
                        )}
                        {isHost && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            <Crown className="w-2.5 h-2.5" />
                            Host
                          </span>
                        )}
                        {!isHost && canQuiz && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            Quiz
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {isHost
                          ? "Room Host"
                          : canQuiz
                          ? "Can Create Quiz"
                          : "Collaborator"}
                      </p>
                    </div>
                  </div>
                </div>

                {isViewerHost && !isMe && (
                  <div className="flex items-center gap-1.5 pl-10">
                    <button
                      type="button"
                      onClick={() =>
                        canQuiz
                          ? onRevokeQuiz?.(memberId)
                          : onGrantQuiz?.(memberId)
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                        canQuiz
                          ? "bg-amber-600/20 hover:bg-amber-600/35 text-amber-300 border border-amber-500/30"
                          : "bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30"
                      }`}
                    >
                      {canQuiz ? (
                        <>
                          <ShieldOff className="w-3 h-3" />
                          Revoke Quiz
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3 h-3" />
                          Allow Quiz
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onKickMember?.(memberId)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-rose-600/20 hover:bg-rose-600/35 text-rose-300 border border-rose-500/30 transition-colors"
                    >
                      <UserX className="w-3 h-3" />
                      Remove
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
