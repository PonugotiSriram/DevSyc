import React, { useEffect, useRef } from "react";
import { useCall } from "../context/CallContext";

const VideoCall = () => {
  const {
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
  } = useCall();

  const localVideoRef = useRef(null);

  useEffect(() => {
    if (!isInCall) {
      startCall();
    }
  }, [isInCall]);

  useEffect(() => {
    const videoEl = localVideoRef.current;
    if (!videoEl || !localStream) return;

    const attach = () => {
      if (videoEl.srcObject !== localStream) {
        videoEl.srcObject = localStream;
      }
      videoEl
        .play()
        .catch((err) => console.warn("Local video play warning:", err));
    };

    attach();
    localStream.addEventListener("addtrack", attach);
    localStream.addEventListener("removetrack", attach);

    return () => {
      localStream.removeEventListener("addtrack", attach);
      localStream.removeEventListener("removetrack", attach);
    };
  }, [localStream, screenSharing]);

  return (
    <div className="text-center min-h-screen bg-black text-white p-6">
      <h2 className="text-2xl font-semibold mb-6">Room: {activeRoom}</h2>

      <div className="flex justify-center gap-5 flex-wrap">
        <div>
          <h4 className="text-lg font-medium mb-2">
            {screenSharing ? "You (Sharing Screen)" : "You"}
          </h4>
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`w-[300px] h-[225px] object-cover rounded-lg border-4 border-green-500 shadow-lg ${
              isCameraOff && !screenSharing ? "opacity-30" : "opacity-100"
            }`}
          />
        </div>

        {Object.entries(remoteStreams).map(([uid, stream]) => (
          <RemoteVideoCard key={uid} userId={uid} stream={stream} />
        ))}
      </div>

      <div className="mt-8 flex gap-4 justify-center flex-wrap">
        <button
          onClick={toggleMute}
          className={`px-4 py-2 text-white rounded transition-colors ${
            isMuted ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"
          }`}
        >
          {isMuted ? "Unmute" : "Mute"}
        </button>

        <button
          onClick={toggleCamera}
          className={`px-4 py-2 text-white rounded transition-colors ${
            isCameraOff ? "bg-red-600 hover:bg-red-700" : "bg-yellow-500 hover:bg-yellow-600"
          }`}
        >
          {isCameraOff ? "Turn On Camera" : "Turn Off Camera"}
        </button>

        <button
          onClick={toggleScreenShare}
          className={`px-4 py-2 text-white rounded transition-colors ${
            screenSharing
              ? "bg-amber-600 hover:bg-amber-700"
              : "bg-purple-600 hover:bg-purple-700"
          }`}
        >
          {screenSharing ? "Stop Sharing" : "Share Screen"}
        </button>

        <button
          onClick={leaveCall}
          className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700"
        >
          Leave Call
        </button>
      </div>

      {!connected && isInCall && (
        <p className="mt-6 text-gray-400">Connecting your media...</p>
      )}
    </div>
  );
};

const RemoteVideoCard = ({ userId, stream }) => {
  const videoRef = useRef(null);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !stream) return;

    const bindStream = () => {
      videoEl.srcObject = null;
      videoEl.srcObject = stream;
      videoEl
        .play()
        .catch((err) => console.warn("Remote video play warning:", err));
    };

    bindStream();
    stream.addEventListener("addtrack", bindStream);
    stream.addEventListener("removetrack", bindStream);

    return () => {
      stream.removeEventListener("addtrack", bindStream);
      stream.removeEventListener("removetrack", bindStream);
    };
  }, [stream]);

  return (
    <div>
      <h4 className="text-lg font-medium mb-2">Peer ({userId.slice(0, 5)})</h4>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className="w-[300px] h-[225px] object-cover rounded-lg border-4 border-purple-500 shadow-lg"
      />
    </div>
  );
};

export default VideoCall;
