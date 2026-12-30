import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import io from "socket.io-client";
import { BACKEND_URL } from "../config";

const CallContext = createContext(null);

const iceServers = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

if (import.meta.env.VITE_TURN_URL) {
  iceServers.push({
    urls: import.meta.env.VITE_TURN_URL,
    username: import.meta.env.VITE_TURN_USERNAME || undefined,
    credential: import.meta.env.VITE_TURN_CREDENTIAL || undefined,
  });
}

const iceConfig = { iceServers };

const normalizeRoomCode = (value) =>
  String(value || "").trim().toUpperCase();

export const CallProvider = ({ children }) => {
  const navigate = useNavigate();
  const socketRef = useRef(null);
  const peerConnectionsRef = useRef({});
  const pendingCandidatesRef = useRef({});
  const remoteTrackSetsRef = useRef({});
  const cameraStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const screenTrackRef = useRef(null);
  const stoppingScreenRef = useRef(false);
  const startingCallRef = useRef(false);
  const inCallRef = useRef(false);
  const activeRoomRef = useRef("");
  const userIdRef = useRef("");

  const [isInCall, setIsInCall] = useState(false);
  const [connected, setConnected] = useState(false);
  const [localStream, setLocalStream] = useState(null);
  const [remoteUsers, setRemoteUsers] = useState([]);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [peerMediaStates, setPeerMediaStates] = useState({});
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [activeRoom, setActiveRoom] = useState(
    normalizeRoomCode(localStorage.getItem("roomCode"))
  );

  const getCurrentLocalHasVideo = () => {
    if (screenTrackRef.current && screenTrackRef.current.readyState === "live") {
      return true;
    }
    const camTrack = cameraStreamRef.current?.getVideoTracks?.()[0];
    return Boolean(camTrack && camTrack.readyState === "live" && camTrack.enabled);
  };

  const emitMediaState = (hasVideo, isScreenSharing) => {
    const socket = socketRef.current;
    const roomCode =
      activeRoomRef.current ||
      normalizeRoomCode(localStorage.getItem("roomCode")) ||
      "GLOBAL";
    if (!socket || !socket.connected) return;
    socket.emit("call:media-state", {
      roomCode,
      userId: userIdRef.current || socket.id,
      hasVideo: Boolean(hasVideo),
      isScreenSharing: Boolean(isScreenSharing),
    });
  };

  const flushPendingCandidates = async (peerId, pc) => {
    const queued = pendingCandidatesRef.current[peerId];
    if (!queued || queued.length === 0) return;
    delete pendingCandidatesRef.current[peerId];
    console.log(`[WebRTC] Flushing ${queued.length} queued ICE candidates for ${peerId}`);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error(`[WebRTC] Queued ICE candidate error (${peerId}):`, err);
      }
    }
  };

  const getVideoSender = (pc) => {
    const trackSender = pc
      .getSenders()
      .find((s) => s.track && s.track.kind === "video");
    if (trackSender) return trackSender;

    const transceiverSender = pc
      .getTransceivers()
      .find((t) => t.receiver?.track?.kind === "video")?.sender;
    return transceiverSender || null;
  };

  const updateRemoteStreamForPeer = (remoteUserId, event) => {
    if (!remoteTrackSetsRef.current[remoteUserId]) {
      remoteTrackSetsRef.current[remoteUserId] = new Map();
    }
    const trackMap = remoteTrackSetsRef.current[remoteUserId];

    if (event.streams && event.streams[0]) {
      for (const track of event.streams[0].getTracks()) {
        if (track.readyState !== "ended") {
          trackMap.set(track.kind, track);
        }
      }
    }
    if (event.track && event.track.readyState !== "ended") {
      trackMap.set(event.track.kind, event.track);
    }

    const rebuildStream = () => {
      const activeTracks = Array.from(trackMap.values()).filter(
        (t) => t && t.readyState !== "ended"
      );
      const freshStream = new MediaStream(activeTracks);
      setRemoteStreams((prev) => ({
        ...prev,
        [remoteUserId]: freshStream,
      }));
    };

    if (event.track) {
      event.track.onunmute = rebuildStream;
      event.track.onended = () => {
        if (trackMap.get(event.track.kind)?.id === event.track.id) {
          trackMap.delete(event.track.kind);
        }
        rebuildStream();
      };
    }

    rebuildStream();
  };

  const acquireLocalMedia = async () => {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
    } catch (err) {
      console.warn("Camera+mic unavailable, falling back to audio-only:", err);
      return await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: true,
      });
    }
  };

  const startCall = async () => {
    if (inCallRef.current || isInCall || startingCallRef.current) return;
    startingCallRef.current = true;
    const roomCode = normalizeRoomCode(localStorage.getItem("roomCode")) || "GLOBAL";
    activeRoomRef.current = roomCode;
    setActiveRoom(roomCode);

    const userId = (
      localStorage.getItem("userId") ||
      localStorage.getItem("userName") ||
      (localStorage.getItem("email") || "").split("@")[0] ||
      "User"
    ).trim();
    userIdRef.current = userId;
    const userName = (
      localStorage.getItem("userName") ||
      localStorage.getItem("username") ||
      localStorage.getItem("name") ||
      ""
    ).trim();

    try {
      const stream = await acquireLocalMedia();
      cameraStreamRef.current = stream;
      setLocalStream(stream);
      setIsCameraOff(stream.getVideoTracks().length === 0);
      inCallRef.current = true;
      setIsInCall(true);

      // Ensure no previous call socket remains connected or lingers in callConnections
      if (socketRef.current) {
        console.log(`[WebRTC] Disconnecting previous call socket: ${socketRef.current.id}`);
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }

      const socket = io(BACKEND_URL, {
        transports: ["websocket", "polling"],
        secure: BACKEND_URL.startsWith("https"),
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        setConnected(true);
        console.log(`[WebRTC] Call socket connected: ${socket.id} joining room ${roomCode}`);
        socket.emit("join-room", {
          roomCode,
          userId: userId || socket.id,
          userName,
          isCallSocket: true,
        });
        emitMediaState(
          getCurrentLocalHasVideo(),
          Boolean(screenTrackRef.current && screenTrackRef.current.readyState === "live")
        );
      });

      socket.on("call:media-state", ({ from, userId: remoteUid, hasVideo, isScreenSharing } = {}) => {
        if (!from || from === socket.id) return;
        console.log(`[WebRTC] call:media-state <- ${from}:`, { hasVideo, isScreenSharing });
        setPeerMediaStates((prev) => ({
          ...prev,
          [from]: {
            userId: remoteUid,
            hasVideo: Boolean(hasVideo),
            isScreenSharing: Boolean(isScreenSharing),
          },
        }));
      });

      socket.on("disconnect", (reason) => {
        setConnected(false);
        console.warn(`[WebRTC] Call socket disconnected (${socket.id}):`, reason);
      });

      socket.on("connect_error", (err) => {
        console.error("[WebRTC] Call socket connect_error:", err?.message || err);
      });

      socket.on("call:peers", (existingPeers) => {
        console.log(
          `[WebRTC] Existing call peers in ${roomCode}:`,
          existingPeers
        );
      });

      socket.on("user-joined", async (joinedSocketId, callPeers) => {
        console.log("[WebRTC] user-joined:", joinedSocketId, "callPeers:", callPeers);
        if (!joinedSocketId || joinedSocketId === socket.id) return;
        setRemoteUsers((prev) => [...new Set([...prev, joinedSocketId])]);

        if (peerConnectionsRef.current[joinedSocketId]) {
          peerConnectionsRef.current[joinedSocketId].close();
          delete peerConnectionsRef.current[joinedSocketId];
        }

        const pc = createPeerConnection(joinedSocketId, roomCode);
        peerConnectionsRef.current[joinedSocketId] = pc;

        try {
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true,
          });
          await pc.setLocalDescription(offer);
          console.log(`[WebRTC] Sending offer -> ${joinedSocketId}`);
          socket.emit("signal", {
            roomCode,
            to: joinedSocketId,
            signal: offer,
          });
          emitMediaState(
            getCurrentLocalHasVideo(),
            Boolean(screenTrackRef.current && screenTrackRef.current.readyState === "live")
          );
        } catch (err) {
          console.error(`[WebRTC] Error creating offer (${joinedSocketId}):`, err);
        }
      });

      socket.on("signal", async (arg1, arg2) => {
        const fromId =
          arg1 && typeof arg1 === "object" && "from" in arg1 ? arg1.from : arg1;
        const payload =
          arg1 && typeof arg1 === "object" && "signal" in arg1 ? arg1.signal : arg2;

        if (!fromId || fromId === socket.id || !payload) return;

        const signalType = payload.type || (payload.candidate ? "ice" : "unknown");
        console.log(`[WebRTC] Received signal (${signalType}) <- ${fromId}`);

        let pc = peerConnectionsRef.current[fromId];
        if (!pc) {
          pc = createPeerConnection(fromId, roomCode);
          peerConnectionsRef.current[fromId] = pc;
        }

        try {
          if (payload.type === "offer") {
            if (pc.signalingState !== "stable") {
              console.warn(
                `[WebRTC] Rolling back signalingState=${pc.signalingState} for offer from ${fromId}`
              );
              await pc.setLocalDescription({ type: "rollback" });
            }
            await pc.setRemoteDescription(new RTCSessionDescription(payload));
            await flushPendingCandidates(fromId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            console.log(`[WebRTC] Sending answer -> ${fromId}`);
            socket.emit("signal", {
              roomCode,
              to: fromId,
              signal: answer,
            });
          } else if (payload.type === "answer") {
            if (pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(new RTCSessionDescription(payload));
              await flushPendingCandidates(fromId, pc);
            } else {
              console.warn(
                `[WebRTC] Ignored answer from ${fromId} in signalingState=${pc.signalingState}`
              );
            }
          } else if (payload.candidate) {
            if (pc.remoteDescription && pc.remoteDescription.type) {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            } else {
              console.log(`[WebRTC] Queueing ICE candidate <- ${fromId}`);
              if (!pendingCandidatesRef.current[fromId]) {
                pendingCandidatesRef.current[fromId] = [];
              }
              pendingCandidatesRef.current[fromId].push(payload.candidate);
            }
          }
        } catch (err) {
          console.error(`[WebRTC] Signaling error (${fromId}, ${signalType}):`, err);
        }
      });

      socket.on("user-left", (id) => {
        console.log("[WebRTC] user-left:", id);
        if (peerConnectionsRef.current[id]) {
          peerConnectionsRef.current[id].close();
          delete peerConnectionsRef.current[id];
        }
        delete pendingCandidatesRef.current[id];
        delete remoteTrackSetsRef.current[id];
        setRemoteUsers((prev) => prev.filter((u) => u !== id));
        setRemoteStreams((prev) => {
          const updated = { ...prev };
          delete updated[id];
          return updated;
        });
        setPeerMediaStates((prev) => {
          const updated = { ...prev };
          delete updated[id];
          return updated;
        });
      });

      socket.on("room:kicked", (payload = {}) => {
        toast.error("You were removed from the room by the host");
        const kickedRoom = normalizeRoomCode(payload.roomCode || roomCode);
        localStorage.removeItem("roomCode");
        if (
          normalizeRoomCode(localStorage.getItem("hostRoomCode")) === kickedRoom
        ) {
          localStorage.removeItem("hostRoomCode");
        }
        leaveCall();
        navigate("/dashboard");
      });
    } catch (err) {
      console.error("Failed to start media call:", err);
      toast.error("Could not access microphone or camera.");
    } finally {
      startingCallRef.current = false;
    }
  };

  const createPeerConnection = (remoteUserId, roomCode) => {
    const pc = new RTCPeerConnection(iceConfig);
    let addedAudioTrack = false;
    let addedVideoTrack = false;

    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => {
        if (track.kind === "video") {
          addedVideoTrack = true;
          const trackToAdd = screenTrackRef.current || track;
          pc.addTrack(trackToAdd, cameraStreamRef.current);
        } else if (track.kind === "audio") {
          addedAudioTrack = true;
          pc.addTrack(track, cameraStreamRef.current);
        } else {
          pc.addTrack(track, cameraStreamRef.current);
        }
      });
    }

    if (!addedVideoTrack && screenTrackRef.current) {
      addedVideoTrack = true;
      pc.addTrack(
        screenTrackRef.current,
        screenStreamRef.current || new MediaStream([screenTrackRef.current])
      );
    }

    // Ensure peers with no local audio/video track (camera off / audio-only) still negotiate receiving both
    if (!addedAudioTrack) {
      console.log(`[WebRTC] No local audio track; adding recv/send audio transceiver for ${remoteUserId}`);
      pc.addTransceiver("audio", { direction: "sendrecv" });
    }
    if (!addedVideoTrack) {
      console.log(`[WebRTC] No local video track; adding recv/send video transceiver for ${remoteUserId}`);
      pc.addTransceiver("video", { direction: "sendrecv" });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
        console.log(`[WebRTC] Sending ICE candidate -> ${remoteUserId}`);
        socketRef.current.emit("signal", {
          roomCode,
          to: remoteUserId,
          signal: { candidate: event.candidate },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      console.log(`[WebRTC] connectionState (${remoteUserId}):`, pc.connectionState);
    };

    pc.oniceconnectionstatechange = () => {
      console.log(`[WebRTC] iceConnectionState (${remoteUserId}):`, pc.iceConnectionState);
    };

    pc.ontrack = (event) => {
      console.log(
        `[WebRTC] ontrack (${remoteUserId}): kind=${event.track?.kind}, readyState=${event.track?.readyState}, streams=${event.streams?.length || 0}`
      );
      updateRemoteStreamForPeer(remoteUserId, event);
    };

    return pc;
  };

  const leaveCall = () => {
    if (screenTrackRef.current) {
      screenTrackRef.current.onended = null;
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    Object.values(peerConnectionsRef.current).forEach((pc) => pc.close());
    peerConnectionsRef.current = {};
    pendingCandidatesRef.current = {};
    remoteTrackSetsRef.current = {};
    stoppingScreenRef.current = false;
    startingCallRef.current = false;
    inCallRef.current = false;
    activeRoomRef.current = "";
    if (socketRef.current) {
      socketRef.current.removeAllListeners();
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setLocalStream(null);
    setIsInCall(false);
    setConnected(false);
    setRemoteUsers([]);
    setRemoteStreams({});
    setPeerMediaStates({});
    setScreenSharing(false);
  };

  // Cleanup on provider unmount (prevents stale sockets in callConnections / StrictMode)
  useEffect(() => {
    return () => {
      leaveCall();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMute = () => {
    if (!cameraStreamRef.current) return;
    cameraStreamRef.current
      .getAudioTracks()
      .forEach((t) => (t.enabled = !t.enabled));
    setIsMuted((prev) => !prev);
  };

  const toggleCamera = () => {
    if (!cameraStreamRef.current) return;
    const videoTracks = cameraStreamRef.current.getVideoTracks();
    if (videoTracks.length === 0) return;
    videoTracks.forEach((t) => (t.enabled = !t.enabled));
    const hasLiveEnabledVideo = videoTracks.some(
      (t) => t.readyState === "live" && t.enabled
    );
    setIsCameraOff(!hasLiveEnabledVideo);
    const activeScreen = Boolean(
      screenTrackRef.current && screenTrackRef.current.readyState === "live"
    );
    emitMediaState(activeScreen ? true : hasLiveEnabledVideo, activeScreen);
  };

  const toggleScreenShare = async () => {
    if (!screenSharing) {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
        });
        const screenTrack = screenStream.getVideoTracks()[0];
        if (!screenTrack) {
          screenStream.getTracks().forEach((t) => t.stop());
          return;
        }

        screenStreamRef.current = screenStream;
        screenTrackRef.current = screenTrack;

        const roomCode =
          activeRoomRef.current ||
          activeRoom ||
          normalizeRoomCode(localStorage.getItem("roomCode")) ||
          "GLOBAL";

        for (const [peerId, pc] of Object.entries(peerConnectionsRef.current)) {
          try {
            const sender = getVideoSender(pc);
            if (sender) {
              const transceiver = pc
                .getTransceivers()
                .find((t) => t.sender === sender);
              const needsRenegotiation =
                !sender.track ||
                (transceiver &&
                  transceiver.currentDirection !== "sendrecv" &&
                  transceiver.currentDirection !== "sendonly");
              if (transceiver) {
                transceiver.direction = "sendrecv";
              }
              console.log(
                `[WebRTC] Replacing video track with screenTrack -> ${peerId} (renegotiate=${needsRenegotiation})`
              );
              await sender.replaceTrack(screenTrack);
              if (needsRenegotiation) {
                const offer = await pc.createOffer({
                  offerToReceiveAudio: true,
                  offerToReceiveVideo: true,
                });
                await pc.setLocalDescription(offer);
                socketRef.current?.emit("signal", {
                  roomCode,
                  to: peerId,
                  signal: offer,
                });
              }
            } else {
              console.log(`[WebRTC] No video sender; adding screenTrack & renegotiating -> ${peerId}`);
              pc.addTrack(screenTrack, screenStream);
              const offer = await pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true,
              });
              await pc.setLocalDescription(offer);
              socketRef.current?.emit("signal", {
                roomCode,
                to: peerId,
                signal: offer,
              });
            }
          } catch (err) {
            console.error(`[WebRTC] Screen share error (${peerId}):`, err);
          }
        }

        // Update local preview stream to show the shared screen (preserve audio tracks)
        const audioTracks = cameraStreamRef.current
          ? cameraStreamRef.current.getAudioTracks()
          : [];
        setLocalStream(new MediaStream([screenTrack, ...audioTracks]));

        // Handle browser native "Stop sharing" button
        screenTrack.onended = () => {
          stopScreenShare();
        };

        setScreenSharing(true);
        emitMediaState(true, true);
      } catch (err) {
        console.error("Screen share error:", err);
      }
    } else {
      await stopScreenShare();
    }
  };

  const stopScreenShare = async () => {
    if (stoppingScreenRef.current) return;
    stoppingScreenRef.current = true;

    try {
      const rawCameraTrack = cameraStreamRef.current?.getVideoTracks()[0] || null;
      const liveCameraTrack =
        rawCameraTrack && rawCameraTrack.readyState === "live"
          ? rawCameraTrack
          : null;
      const roomCode =
        activeRoomRef.current ||
        activeRoom ||
        normalizeRoomCode(localStorage.getItem("roomCode")) ||
        "GLOBAL";

      for (const [peerId, pc] of Object.entries(peerConnectionsRef.current)) {
        try {
          const sender = getVideoSender(pc);
          if (sender) {
            if (liveCameraTrack) {
              console.log(`[WebRTC] Restoring live camera track -> ${peerId}`);
              await sender.replaceTrack(liveCameraTrack);
            } else {
              console.log(`[WebRTC] No live camera track; clearing video sender -> ${peerId}`);
              await sender.replaceTrack(null);
            }
          } else if (liveCameraTrack && cameraStreamRef.current) {
            pc.addTrack(liveCameraTrack, cameraStreamRef.current);
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: true,
            });
            await pc.setLocalDescription(offer);
            socketRef.current?.emit("signal", {
              roomCode,
              to: peerId,
              signal: offer,
            });
          }
        } catch (err) {
          console.error(`Restore camera track error (${peerId}):`, err);
        }
      }

      if (screenTrackRef.current) {
        screenTrackRef.current.onended = null;
        screenTrackRef.current.stop();
        screenTrackRef.current = null;
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }

      setLocalStream(cameraStreamRef.current || null);
      setScreenSharing(false);
      emitMediaState(Boolean(liveCameraTrack && liveCameraTrack.enabled), false);
    } finally {
      stoppingScreenRef.current = false;
    }
  };

  return (
    <CallContext.Provider
      value={{
        isInCall,
        connected,
        activeRoom,
        localStream,
        remoteStreams,
        remoteUsers,
        peerMediaStates,
        isMuted,
        isCameraOff,
        screenSharing,
        startCall,
        leaveCall,
        toggleMute,
        toggleCamera,
        toggleScreenShare,
      }}
    >
      {children}
    </CallContext.Provider>
  );
};

export const useCall = () => useContext(CallContext);


