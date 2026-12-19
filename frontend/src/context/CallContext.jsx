import React, { createContext, useContext, useRef, useState } from "react";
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

export const CallProvider = ({ children }) => {
  const socketRef = useRef(null);
  const peerConnectionsRef = useRef({});
  const pendingCandidatesRef = useRef({});
  const localStreamRef = useRef(null);
  const screenTrackRef = useRef(null);
  const startingCallRef = useRef(false);
  const activeRoomRef = useRef("");

  const [isInCall, setIsInCall] = useState(false);
  const [connected, setConnected] = useState(false);
  const [remoteUsers, setRemoteUsers] = useState([]);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [activeRoom, setActiveRoom] = useState(localStorage.getItem("roomCode") || "");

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

  const startCall = async () => {
    if (isInCall || startingCallRef.current) return;
    startingCallRef.current = true;
    const roomCode = localStorage.getItem("roomCode") || "GLOBAL";
    activeRoomRef.current = roomCode;
    setActiveRoom(roomCode);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      localStreamRef.current = stream;
      setIsInCall(true);

      socketRef.current = io(BACKEND_URL, {
        transports: ["websocket"],
        secure: BACKEND_URL.startsWith("https"),
      });

      socketRef.current.on("connect", () => {
        setConnected(true);
        socketRef.current.emit("join-room", {
          roomCode,
          userId: socketRef.current.id,
        });
      });

      socketRef.current.on("user-joined", async (joinedUserId) => {
        if (!joinedUserId || joinedUserId === socketRef.current?.id) return;
        setRemoteUsers((prev) => [...new Set([...prev, joinedUserId])]);

        if (peerConnectionsRef.current[joinedUserId]) {
          peerConnectionsRef.current[joinedUserId].close();
          delete peerConnectionsRef.current[joinedUserId];
        }

        const pc = createPeerConnection(joinedUserId, roomCode);
        peerConnectionsRef.current[joinedUserId] = pc;

        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);

          socketRef.current.emit("signal", {
            roomCode,
            message: offer,
            toId: joinedUserId,
          });
        } catch (err) {
          console.error("Error creating offer:", err);
        }
      });

      socketRef.current.on("signal", async (fromId, message) => {
        if (!fromId || fromId === socketRef.current?.id || !message) return;

        let pc = peerConnectionsRef.current[fromId];
        if (!pc) {
          pc = createPeerConnection(fromId, roomCode);
          peerConnectionsRef.current[fromId] = pc;
        }

        try {
          if (message.type === "offer") {
            await pc.setRemoteDescription(new RTCSessionDescription(message));
            await flushPendingCandidates(fromId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            socketRef.current.emit("signal", {
              roomCode,
              message: answer,
              toId: fromId,
            });
          } else if (message.type === "answer") {
            await pc.setRemoteDescription(new RTCSessionDescription(message));
            await flushPendingCandidates(fromId, pc);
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

      socketRef.current.on("user-left", (id) => {
        if (peerConnectionsRef.current[id]) {
          peerConnectionsRef.current[id].close();
          delete peerConnectionsRef.current[id];
        }
        delete pendingCandidatesRef.current[id];
        setRemoteUsers((prev) => prev.filter((u) => u !== id));
        setRemoteStreams((prev) => {
          const updated = { ...prev };
          delete updated[id];
          return updated;
        });
      });
    } catch (err) {
      console.error("Failed to start media call:", err);
    } finally {
      startingCallRef.current = false;
    }
  };

  const createPeerConnection = (remoteUserId, roomCode) => {
    const pc = new RTCPeerConnection(iceConfig);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        const trackToAdd =
          track.kind === "video" && screenTrackRef.current
            ? screenTrackRef.current
            : track;
        pc.addTrack(trackToAdd, localStreamRef.current);
      });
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
      console.log("Remote track received from:", remoteUserId, event.streams);
      const stream =
        event.streams && event.streams[0]
          ? event.streams[0]
          : new MediaStream([event.track]);
      setRemoteStreams((prev) => ({
        ...prev,
        [remoteUserId]: stream,
      }));
    };

    return pc;
  };

  const getVideoSender = (pc) => {
    return (
      pc.getSenders().find((s) => s.track?.kind === "video") ||
      pc.getTransceivers().find((t) => t.receiver?.track?.kind === "video")?.sender ||
      null
    );
  };

  const leaveCall = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenTrackRef.current) {
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
    }
    Object.values(peerConnectionsRef.current).forEach((pc) => pc.close());
    peerConnectionsRef.current = {};
    pendingCandidatesRef.current = {};
    startingCallRef.current = false;
    activeRoomRef.current = "";
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    setIsInCall(false);
    setConnected(false);
    setRemoteUsers([]);
    setRemoteStreams({});
    setScreenSharing(false);
  };

  const toggleMute = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = !t.enabled));
    setIsMuted((prev) => !prev);
  };

  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = !t.enabled));
    setIsCameraOff((prev) => !prev);
  };

  const toggleScreenShare = async () => {
    if (!screenSharing) {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const screenTrack = screenStream.getVideoTracks()[0];
        if (!screenTrack) return;
        screenTrackRef.current = screenTrack;

        const roomCode = activeRoomRef.current || activeRoom || localStorage.getItem("roomCode") || "GLOBAL";

        for (const [peerId, pc] of Object.entries(peerConnectionsRef.current)) {
          try {
            const sender = getVideoSender(pc);
            if (sender) {
              await sender.replaceTrack(screenTrack);
            } else {
              pc.addTrack(screenTrack, localStreamRef.current || screenStream);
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

        screenTrack.onended = () => stopScreenShare();
        setScreenSharing(true);
      } catch (err) {
        console.error("Screen share error:", err);
      }
    } else {
      await stopScreenShare();
    }
  };

  const stopScreenShare = async () => {
    const videoTrack = localStreamRef.current?.getVideoTracks()[0] || null;
    for (const [peerId, pc] of Object.entries(peerConnectionsRef.current)) {
      try {
        const sender = getVideoSender(pc);
        if (sender && videoTrack) {
          await sender.replaceTrack(videoTrack);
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
    setScreenSharing(false);
  };

  return (
    <CallContext.Provider
      value={{
        isInCall,
        connected,
        activeRoom,
        localStream: localStreamRef.current,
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


