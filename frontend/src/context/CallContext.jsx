import React, { createContext, useContext, useRef, useState } from "react";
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
  const activeRoomRef = useRef("");

  const [isInCall, setIsInCall] = useState(false);
  const [connected, setConnected] = useState(false);
  const [localStream, setLocalStream] = useState(null);
  const [remoteUsers, setRemoteUsers] = useState([]);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [activeRoom, setActiveRoom] = useState(
    normalizeRoomCode(localStorage.getItem("roomCode"))
  );

  const flushPendingCandidates = async (peerId, pc) => {
    const queued = pendingCandidatesRef.current[peerId];
    if (!queued || queued.length === 0) return;
    delete pendingCandidatesRef.current[peerId];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error("Queued ICE candidate error:", err);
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
    if (isInCall || startingCallRef.current) return;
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
      setIsInCall(true);

      const socket = io(BACKEND_URL, {
        transports: ["websocket", "polling"],
        secure: BACKEND_URL.startsWith("https"),
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        setConnected(true);
        socket.emit("join-room", {
          roomCode,
          userId: userId || socket.id,
          userName,
        });
      });

      socket.on("user-joined", async (joinedSocketId) => {
        if (!joinedSocketId || joinedSocketId === socket.id) return;
        setRemoteUsers((prev) => [...new Set([...prev, joinedSocketId])]);

        if (peerConnectionsRef.current[joinedSocketId]) {
          peerConnectionsRef.current[joinedSocketId].close();
          delete peerConnectionsRef.current[joinedSocketId];
        }

        const pc = createPeerConnection(joinedSocketId, roomCode);
        peerConnectionsRef.current[joinedSocketId] = pc;

        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);

          socket.emit("signal", {
            roomCode,
            message: offer,
            toId: joinedSocketId,
          });
        } catch (err) {
          console.error("Error creating offer:", err);
        }
      });

      socket.on("signal", async (fromId, message) => {
        if (!fromId || fromId === socket.id || !message) return;

        let pc = peerConnectionsRef.current[fromId];
        if (!pc) {
          pc = createPeerConnection(fromId, roomCode);
          peerConnectionsRef.current[fromId] = pc;
        }

        try {
          if (message.type === "offer") {
            if (pc.signalingState !== "stable") {
              await pc.setLocalDescription({ type: "rollback" });
            }
            await pc.setRemoteDescription(new RTCSessionDescription(message));
            await flushPendingCandidates(fromId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            socket.emit("signal", {
              roomCode,
              message: answer,
              toId: fromId,
            });
          } else if (message.type === "answer") {
            if (pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(new RTCSessionDescription(message));
              await flushPendingCandidates(fromId, pc);
            }
          } else if (message.candidate) {
            if (pc.remoteDescription && pc.remoteDescription.type) {
              await pc.addIceCandidate(new RTCIceCandidate(message.candidate));
            } else {
              if (!pendingCandidatesRef.current[fromId]) {
                pendingCandidatesRef.current[fromId] = [];
              }
              pendingCandidatesRef.current[fromId].push(message.candidate);
            }
          }
        } catch (err) {
          console.error("Signaling error:", err);
        }
      });

      socket.on("user-left", (id) => {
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
    let addedVideoTrack = false;

    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => {
        if (track.kind === "video") {
          addedVideoTrack = true;
          const trackToAdd = screenTrackRef.current || track;
          pc.addTrack(trackToAdd, cameraStreamRef.current);
        } else {
          pc.addTrack(track, cameraStreamRef.current);
        }
      });
    }

    if (!addedVideoTrack && screenTrackRef.current) {
      pc.addTrack(
        screenTrackRef.current,
        screenStreamRef.current || new MediaStream([screenTrackRef.current])
      );
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
        socketRef.current.emit("signal", {
          roomCode,
          message: { candidate: event.candidate },
          toId: remoteUserId,
        });
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log(`ICE state (${remoteUserId}):`, pc.iceConnectionState);
    };

    pc.ontrack = (event) => {
      console.log("Remote track received from:", remoteUserId, event.track?.kind);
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
    activeRoomRef.current = "";
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setLocalStream(null);
    setIsInCall(false);
    setConnected(false);
    setRemoteUsers([]);
    setRemoteStreams({});
    setScreenSharing(false);
  };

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
    setIsCameraOff((prev) => !prev);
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
              await sender.replaceTrack(screenTrack);
            } else {
              pc.addTrack(screenTrack, screenStream);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              socketRef.current?.emit("signal", {
                roomCode,
                message: offer,
                toId: peerId,
              });
            }
          } catch (err) {
            console.error(`Screen share replaceTrack error (${peerId}):`, err);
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
      const cameraTrack = cameraStreamRef.current?.getVideoTracks()[0] || null;
      const roomCode =
        activeRoomRef.current ||
        activeRoom ||
        normalizeRoomCode(localStorage.getItem("roomCode")) ||
        "GLOBAL";

      for (const [peerId, pc] of Object.entries(peerConnectionsRef.current)) {
        try {
          const sender = getVideoSender(pc);
          if (sender) {
            await sender.replaceTrack(cameraTrack);
          } else if (cameraTrack && cameraStreamRef.current) {
            pc.addTrack(cameraTrack, cameraStreamRef.current);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            socketRef.current?.emit("signal", {
              roomCode,
              message: offer,
              toId: peerId,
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


