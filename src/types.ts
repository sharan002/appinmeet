export interface Participant {
  socketId: string;
  name: string;
  isInstructor: boolean;
  isMicEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
  joinedAt: number;
}

export interface ChatMessage {
  id: string;
  socketId: string;
  sender: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface Recording {
  id: string;
  timestamp: string;
  duration: string;
  blobUrl: string;
  size: string;
  recordingType?: "video" | "audio";
}
