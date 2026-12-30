import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Maximize2, Minimize2, LayoutGrid, Expand, VideoOff } from "lucide-react";
import { useCall } from "../context/CallContext";

const VideoCall = () => {
  const navigate = useNavigate();
  const {
    isInCall,
    connected,
    activeRoom,
    localStream,
    remoteStreams,
    peerMediaStates,
    peerMeta,
    isMuted,
    isCameraOff,
    screenSharing,
    startCall,
    leaveCall,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
  } = useCall();

  const containerRef = useRef(null);
  const hasAutoJoinedRef = useRef(false);
  const [leftCall, setLeftCall] = useState(false);
  const [focusedId, setFocusedId] = useState(null); // null | "local" | remoteSocketId
  const [isFullscreen, setIsFullscreen] = useState(false);

  const remoteEntries = Object.entries(remoteStreams || {});
  const totalTiles = 1 + remoteEntries.length;

  useEffect(() => {
    if (!isInCall && !leftCall && !hasAutoJoinedRef.current) {
      hasAutoJoinedRef.current = true;
      startCall();
    }
  }, [isInCall, leftCall, startCall]);

  const handleLeaveCall = useCallback(() => {
    setLeftCall(true);
    setFocusedId(null);
    leaveCall();
    navigate("/dashboard");
  }, [leaveCall, navigate]);

  const handleRejoinCall = useCallback(() => {
    setLeftCall(false);
    hasAutoJoinedRef.current = true;
    startCall();
  }, [startCall]);

  // Keep focusedId valid if a remote peer leaves
  useEffect(() => {
    if (
      focusedId &&
      focusedId !== "local" &&
      !Object.prototype.hasOwnProperty.call(remoteStreams || {}, focusedId)
    ) {
      setFocusedId(null);
    }
  }, [focusedId, remoteStreams]);

  // Escape key returns from spotlight to equal grid (when not exiting fullscreen)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !document.fullscreenElement && focusedId) {
        setFocusedId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [focusedId]);

  // Track browser fullscreen state
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const toggleContainerFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current?.requestFullscreen?.();
      }
    } catch (err) {
      console.warn("Fullscreen error:", err);
    }
  }, []);

  const toggleFocus = useCallback((id) => {
    setFocusedId((prev) => (prev === id ? null : id));
  }, []);

  const gridColsClass =
    totalTiles === 1
      ? "grid-cols-1 max-w-3xl"
      : totalTiles <= 4
      ? "grid-cols-1 md:grid-cols-2 max-w-6xl"
      : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 max-w-7xl";

  const renderTile = (id, variant) => {
    const isSpotlight = variant === "spotlight";
    const isThumb = variant === "thumb";

    if (id === "local") {
      return (
        <VideoTile
          key="local"
          label={screenSharing ? "You (Sharing Screen)" : "You"}
          stream={localStream}
          muted
          showPlaceholder={isCameraOff && !screenSharing}
          placeholderText="Camera Off"
          borderClass={
            isSpotlight
              ? "border-emerald-400"
              : "border-emerald-500/80 hover:border-emerald-400"
          }
          forceContain={screenSharing || isSpotlight || isFullscreen}
          isSpotlight={isSpotlight}
          isThumb={isThumb}
          onToggleFocus={() => toggleFocus("local")}
        />
      );
    }

    const remoteStream = remoteStreams[id];
    if (!remoteStream) return null;
    const remoteState = peerMediaStates?.[id];
    const isRemoteScreen = Boolean(remoteState?.isScreenSharing);
    const remoteExplicitlyOff = remoteState?.hasVideo === false;
    const displayName =
      peerMeta?.[id]?.userName || `Peer (${id.slice(0, 5)})`;

    return (
      <VideoTile
        key={id}
        label={`${displayName}${isRemoteScreen ? " • Sharing Screen" : ""}`}
        stream={remoteStream}
        muted={false}
        showPlaceholder={remoteExplicitlyOff}
        placeholderText="Camera Off"
        isRemote
        borderClass={
          isSpotlight
            ? "border-purple-400"
            : "border-purple-500/80 hover:border-purple-400"
        }
        forceContain={isRemoteScreen || isSpotlight || isFullscreen}
        isSpotlight={isSpotlight}
        isThumb={isThumb}
        onToggleFocus={() => toggleFocus(id)}
      />
    );
  };

  const allIds = ["local", ...remoteEntries.map(([uid]) => uid)];
  const otherIds = focusedId ? allIds.filter((id) => id !== focusedId) : [];

  return (
    <div
      ref={containerRef}
      className="min-h-screen bg-black text-white px-4 py-5 md:px-6 flex flex-col justify-between gap-4"
    >
      {/* Header */}
      <div className="w-full max-w-6xl mx-auto flex items-center justify-between gap-3">
        <h2 className="text-xl md:text-2xl font-semibold tracking-tight">
          Room: <span className="font-mono text-emerald-400">{activeRoom}</span>
        </h2>
        <div className="flex items-center gap-2">
          {focusedId && (
            <button
              type="button"
              onClick={() => setFocusedId(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors"
              title="Back to Grid (Esc)"
            >
              <LayoutGrid size={14} />
              Grid View
            </button>
          )}
          <button
            type="button"
            onClick={toggleContainerFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span className="hidden sm:inline">
              {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            </span>
          </button>
        </div>
      </div>

      {/* Video Stage */}
      <div className="flex-1 flex flex-col justify-center w-full">
        {focusedId ? (
          <div className="w-full max-w-6xl mx-auto flex flex-col gap-3">
            {/* Main Spotlight Stage */}
            <div className="w-full">{renderTile(focusedId, "spotlight")}</div>

            {/* Compact Thumbnail Strip */}
            {otherIds.length > 0 && (
              <div className="flex items-center justify-center gap-3 flex-wrap pt-1">
                {otherIds.map((id) => (
                  <div key={id} className="w-44 sm:w-52 shrink-0">
                    {renderTile(id, "thumb")}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className={`grid ${gridColsClass} gap-4 w-full mx-auto`}>
            {allIds.map((id) => renderTile(id, "grid"))}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="flex flex-col items-center gap-2 pb-2">
        <div className="flex gap-3 justify-center flex-wrap">
          <button
            onClick={toggleMute}
            className={`px-4 py-2 text-white rounded-lg font-medium transition-colors ${
              isMuted
                ? "bg-red-600 hover:bg-red-700"
                : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            {isMuted ? "Unmute" : "Mute"}
          </button>

          <button
            onClick={toggleCamera}
            className={`px-4 py-2 text-white rounded-lg font-medium transition-colors ${
              isCameraOff
                ? "bg-red-600 hover:bg-red-700"
                : "bg-yellow-500 hover:bg-yellow-600"
            }`}
          >
            {isCameraOff ? "Turn On Camera" : "Turn Off Camera"}
          </button>

          <button
            onClick={toggleScreenShare}
            className={`px-4 py-2 text-white rounded-lg font-medium transition-colors ${
              screenSharing
                ? "bg-amber-600 hover:bg-amber-700"
                : "bg-purple-600 hover:bg-purple-700"
            }`}
          >
            {screenSharing ? "Stop Sharing" : "Share Screen"}
          </button>

          <button
            type="button"
            onClick={toggleContainerFullscreen}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-700 text-white rounded-lg font-medium hover:bg-slate-600 transition-colors"
            title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          </button>

          <button
            onClick={handleLeaveCall}
            className="px-4 py-2 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 transition-colors"
          >
            Leave Call
          </button>
        </div>

        {leftCall && !isInCall && (
          <button
            type="button"
            onClick={handleRejoinCall}
            className="px-4 py-2 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 transition-colors"
          >
            Rejoin Call
          </button>
        )}

        {!connected && isInCall && (
          <p className="text-sm text-gray-400">Connecting your media...</p>
        )}
      </div>
    </div>
  );
};

const VideoTile = ({
  label,
  stream,
  muted,
  showPlaceholder,
  placeholderText = "Camera Off",
  isRemote = false,
  borderClass,
  forceContain,
  isSpotlight,
  isThumb,
  onToggleFocus,
}) => {
  const tileRef = useRef(null);
  const videoRef = useRef(null);
  const [tileFullscreen, setTileFullscreen] = useState(false);
  const [isScreenLike, setIsScreenLike] = useState(false);
  const [remoteTrackInactive, setRemoteTrackInactive] = useState(false);

  // Bind srcObject whenever stream changes, tracks change, or layout moves between grid/spotlight/thumb
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !stream) {
      if (isRemote) setRemoteTrackInactive(true);
      return;
    }

    let currentVideoTrack = null;

    const handleTrackMuteOrEnd = () => {
      if (isRemote) setRemoteTrackInactive(true);
    };

    const handleTrackUnmute = () => {
      if (isRemote) setRemoteTrackInactive(false);
      videoEl.play().catch(() => {});
    };

    const detachTrackListeners = () => {
      if (currentVideoTrack) {
        currentVideoTrack.removeEventListener("mute", handleTrackMuteOrEnd);
        currentVideoTrack.removeEventListener("ended", handleTrackMuteOrEnd);
        currentVideoTrack.removeEventListener("unmute", handleTrackUnmute);
        currentVideoTrack = null;
      }
    };

    const bindStream = () => {
      if (videoEl.srcObject !== stream) {
        videoEl.srcObject = stream;
      }
      videoEl.play().catch(() => {});

      detachTrackListeners();
      const videoTrack = stream.getVideoTracks?.()[0] || null;
      currentVideoTrack = videoTrack;

      if (isRemote) {
        setRemoteTrackInactive(
          !videoTrack || videoTrack.readyState === "ended" || videoTrack.muted
        );
      }

      if (videoTrack) {
        videoTrack.addEventListener("mute", handleTrackMuteOrEnd);
        videoTrack.addEventListener("ended", handleTrackMuteOrEnd);
        videoTrack.addEventListener("unmute", handleTrackUnmute);

        const trackLabel = videoTrack.label || "";
        if (/screen|window|display|monitor/i.test(trackLabel)) {
          setIsScreenLike(true);
        }
      }
    };

    const handleMetadata = () => {
      const w = videoEl.videoWidth || 0;
      const h = videoEl.videoHeight || 0;
      setIsScreenLike(w >= 1280 && w / Math.max(1, h) >= 1.5);
    };

    bindStream();
    stream.addEventListener("addtrack", bindStream);
    stream.addEventListener("removetrack", bindStream);
    videoEl.addEventListener("loadedmetadata", handleMetadata);
    videoEl.addEventListener("resize", handleMetadata);

    return () => {
      detachTrackListeners();
      stream.removeEventListener("addtrack", bindStream);
      stream.removeEventListener("removetrack", bindStream);
      videoEl.removeEventListener("loadedmetadata", handleMetadata);
      videoEl.removeEventListener("resize", handleMetadata);
    };
  }, [stream, isSpotlight, isThumb, isRemote]);

  useEffect(() => {
    const onFsChange = () => {
      setTileFullscreen(document.fullscreenElement === tileRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const handleTileFullscreen = async (e) => {
    e.stopPropagation();
    try {
      if (document.fullscreenElement === tileRef.current) {
        await document.exitFullscreen();
      } else {
        await tileRef.current?.requestFullscreen?.();
      }
    } catch (err) {
      console.warn("Tile fullscreen error:", err);
    }
  };

  const handleSpotlightButton = (e) => {
    e.stopPropagation();
    onToggleFocus();
  };

  const useContain = forceContain || isScreenLike || tileFullscreen;
  const shouldHideVideo = Boolean(showPlaceholder || (isRemote && remoteTrackInactive));

  const sizeClass = tileFullscreen
    ? "w-screen h-screen rounded-none border-0"
    : isSpotlight
    ? "w-full aspect-video max-h-[75vh] min-h-[320px]"
    : isThumb
    ? "w-full aspect-video"
    : "w-full aspect-video min-h-[260px]";

  return (
    <div
      ref={tileRef}
      onClick={onToggleFocus}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggleFocus();
        }
      }}
      title={isSpotlight ? "Click to exit spotlight" : "Click to enlarge"}
      className={`relative group bg-slate-950 rounded-xl overflow-hidden border-2 shadow-xl transition-all cursor-pointer select-none ${borderClass} ${sizeClass}`}
    >
      <video
        ref={videoRef}
        autoPlay
        muted={muted}
        playsInline
        className={`w-full h-full ${
          useContain ? "object-contain bg-black" : "object-cover"
        } ${shouldHideVideo ? "hidden" : "block"}`}
      />

      {shouldHideVideo && (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-slate-950 text-slate-400">
          <div className="w-12 h-12 rounded-full bg-slate-800/80 border border-slate-700 flex items-center justify-center">
            <VideoOff size={isThumb ? 18 : 22} className="text-slate-400" />
          </div>
          {!isThumb && (
            <span className="text-sm font-medium text-slate-300">
              {placeholderText}
            </span>
          )}
        </div>
      )}

      {/* Label pill */}
      <div
        className={`absolute left-2.5 bottom-2.5 px-2.5 py-1 rounded-md bg-black/70 backdrop-blur-sm border border-white/10 text-white font-medium pointer-events-none ${
          isThumb ? "text-[11px]" : "text-xs md:text-sm"
        }`}
      >
        {label}
      </div>

      {/* Top-right actions: Spotlight toggle + Tile Fullscreen */}
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        <button
          type="button"
          onClick={handleSpotlightButton}
          className="p-1.5 rounded-md bg-black/70 hover:bg-black/90 border border-white/15 text-white transition-colors"
          title={isSpotlight ? "Back to Grid" : "Spotlight"}
          aria-label={isSpotlight ? "Return to grid view" : "Enlarge tile"}
        >
          {isSpotlight ? <LayoutGrid size={14} /> : <Expand size={14} />}
        </button>
        <button
          type="button"
          onClick={handleTileFullscreen}
          className="p-1.5 rounded-md bg-black/70 hover:bg-black/90 border border-white/15 text-white transition-colors"
          title={tileFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          aria-label={tileFullscreen ? "Exit tile fullscreen" : "Enter tile fullscreen"}
        >
          {tileFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>
    </div>
  );
};

export default VideoCall;
