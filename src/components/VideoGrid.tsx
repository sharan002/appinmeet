import React from "react";
import { Participant } from "../types";
import { VideoCard } from "./VideoCard";

interface VideoGridProps {
  participants: Participant[];
  currentSocketId: string;
  localStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remoteStreams: Map<string, MediaStream>;
  remoteScreenStreams: Map<string, MediaStream>;
  localMuted: boolean;
  localCameraOff: boolean;
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  participants,
  currentSocketId,
  localStream,
  localScreenStream,
  remoteStreams,
  remoteScreenStreams,
  localMuted,
  localCameraOff,
}) => {
  // Determine if there is any active screen share in the meeting room
  const localIsScreenSharing = !!localScreenStream;
  const remoteScreenId = Array.from(remoteScreenStreams.keys())[0]; // Get the socketId of the active remote sharing peer
  const hasActiveScreenShare = localIsScreenSharing || !!remoteScreenId;

  // Compile list of video cards to render in meeting
  const renderCards = () => {
    return participants.map((peer) => {
      const isMe = peer.socketId === currentSocketId;
      
      // Select appropriate main camera stream
      const stream = isMe ? localStream : (remoteStreams.get(peer.socketId) || null);
      const isMuted = isMe ? localMuted : !peer.isMicEnabled;
      const isCameraOff = isMe ? localCameraOff : !peer.isVideoEnabled;

      return {
        id: peer.socketId,
        name: peer.name,
        stream,
        isMuted,
        isLocal: isMe,
        isScreen: false,
        isHandRaised: peer.isHandRaised,
        isCameraOff
      };
    });
  };

  const webcamCards = renderCards();

  // Pick the active screen sharing details
  const getActiveScreenDetails = () => {
    if (localIsScreenSharing && localScreenStream) {
      const me = participants.find(p => p.socketId === currentSocketId);
      return {
        id: "local-screen",
        name: `${me?.name || "Instructor"}'s Screen`,
        stream: localScreenStream,
        isMuted: true,
        isLocal: true,
        isScreen: true,
        isCameraOff: false
      };
    } else if (remoteScreenId) {
      const remotePeer = participants.find(p => p.socketId === remoteScreenId);
      const stream = remoteScreenStreams.get(remoteScreenId) || null;
      return {
        id: `remote-screen-${remoteScreenId}`,
        name: `${remotePeer?.name || "Student"}'s Screen`,
        stream,
        isMuted: true,
        isLocal: false,
        isScreen: true,
        isCameraOff: false
      };
    }
    return null;
  };

  const activeScreenShare = getActiveScreenDetails();

  // Decide responsive grid layouts based on participant volume
  const getGridClass = (cardCount: number) => {
    if (cardCount <= 1) return "grid-cols-1 max-w-4xl mx-auto";
    if (cardCount === 2) return "grid-cols-1 md:grid-cols-2 max-w-6xl mx-auto";
    if (cardCount === 3) return "grid-cols-1 md:grid-cols-3 max-w-full mx-auto";
    if (cardCount === 4) return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 max-w-6xl mx-auto";
    return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 max-w-full mx-auto";
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col justify-center min-h-0 bg-slate-950/20" id="classroom-video-stage">
      {hasActiveScreenShare && activeScreenShare ? (
        /* Spotlight layout prioritizing the screen share stream */
        <div className="flex flex-col xl:flex-row h-full w-full gap-5">
          {/* Main big display with screen sharing stream */}
          <div className="flex-[3] flex flex-col justify-center min-h-[300px] xl:min-h-0">
            <VideoCard
              stream={activeScreenShare.stream}
              name={activeScreenShare.name}
              isLocal={activeScreenShare.isLocal}
              isMuted={activeScreenShare.isMuted}
              isScreen={true}
              isCameraOff={false}
            />
          </div>

          {/* Filmstrip with camera feeds */}
          <div className="flex-1 flex xl:flex-col overflow-x-auto xl:overflow-x-hidden xl:overflow-y-auto gap-4 p-1 max-h-[160px] xl:max-h-full xl:w-72 shrink-0">
            {webcamCards.map((card) => (
              <div key={card.id} className="w-[200px] xl:w-full shrink-0">
                <VideoCard
                  stream={card.stream}
                  name={card.name}
                  isLocal={card.isLocal}
                  isMuted={card.isMuted}
                  isScreen={false}
                  isHandRaised={card.isHandRaised}
                  isCameraOff={card.isCameraOff}
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Regular tile layout */
        <div className="w-full flex items-center justify-center">
          <div className={`grid gap-4 sm:gap-6 w-full ${getGridClass(webcamCards.length)}`}>
            {webcamCards.map((card) => (
              <VideoCard
                key={card.id}
                stream={card.stream}
                name={card.name}
                isLocal={card.isLocal}
                isMuted={card.isMuted}
                isScreen={false}
                isHandRaised={card.isHandRaised}
                isCameraOff={card.isCameraOff}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
export default VideoGrid;
