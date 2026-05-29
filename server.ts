import express from "express";
import http from "http";
import path from "path";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import { Participant, ChatMessage } from "./src/types";

type RTCIceServer = { urls: string | string[]; username?: string; credential?: string };

const app = express();
const httpServer = http.createServer(app);
// Allow PORT override for cloud deployments (Cloud Run injects $PORT automatically)
const PORT = parseInt(process.env.PORT || "3000", 10);

// Middleware for JSON parsing
app.use(express.json());

// In-memory store for active meeting rooms
// Structure: { [roomId]: { [socketId]: Participant } }
const meetingRooms: Record<string, Record<string, Participant>> = {};

// Helper to generate a random room ID in the format: xxx-yyyy-zzz
function generateRoomId(): string {
  const segment1 = Math.random().toString(36).substring(2, 5);
  const segment2 = Math.random().toString(36).substring(2, 6);
  const segment3 = Math.random().toString(36).substring(2, 5);
  return `${segment1}-${segment2}-${segment3}`;
}

// REST Api endpoints
app.post("/api/meeting/create", (req, res) => {
  const roomId = generateRoomId();
  meetingRooms[roomId] = {};
  res.json({ roomId });
});

app.get("/api/meeting/validate/:id", (req, res) => {
  const { id } = req.params;
  const exists = !!meetingRooms[id];
  res.json({ exists, roomId: id });
});

// Returns ICE server config to the frontend.
// In production, add TURN_URL / TURN_USERNAME / TURN_CREDENTIAL env vars so
// WebRTC works through firewalls and symmetric NAT (STUN alone won't).
app.get("/api/ice-config", (_req, res) => {
  const iceServers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" }
  ];

  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME || "",
      credential: process.env.TURN_CREDENTIAL || ""
    });
  }

  res.json({ iceServers });
});

// In production lock CORS to the APP_URL; fall back to wildcard for local dev
const corsOrigin = process.env.NODE_ENV === "production" && process.env.APP_URL
  ? process.env.APP_URL
  : "*";

// Configure Socket.io server with CORS and WebSockets transport options
const io = new Server(httpServer, {
  cors: {
    origin: corsOrigin,
    methods: ["GET", "POST"]
  }
});

// WebSocket signaling namespace and connection handling
io.on("connection", (socket) => {
  let currentRoomId: string | null = null;

  socket.on("join-room", ({ roomId, name, isInstructor, isMicEnabled, isVideoEnabled }) => {
    currentRoomId = roomId;
    socket.join(roomId);

    // Dynamic classroom meeting validation
    if (!meetingRooms[roomId]) {
      meetingRooms[roomId] = {};
    }

    const newParticipant: Participant = {
      socketId: socket.id,
      name: name || `Student (${socket.id.substring(0, 4)})`,
      isInstructor: !!isInstructor,
      isMicEnabled: !!isMicEnabled,
      isVideoEnabled: !!isVideoEnabled,
      isScreenSharing: false,
      isHandRaised: false,
      joinedAt: Date.now()
    };

    meetingRooms[roomId][socket.id] = newParticipant;

    // Send the list of existing users to the newcomer
    const otherUsers = Object.values(meetingRooms[roomId]).filter(p => p.socketId !== socket.id);
    socket.emit("room-users", { users: otherUsers });

    // Notify other users about this new participant
    socket.to(roomId).emit("user-joined", newParticipant);

    // Emit system-generated chat message notifying classroom
    const systemMsg: ChatMessage = {
      id: `${socket.id}_join_${Date.now()}`,
      socketId: "system",
      sender: "System",
      text: `${newParticipant.name} joined the classroom.`,
      timestamp: Date.now(),
      isSystem: true
    };
    io.to(roomId).emit("chat-message-received", systemMsg);
  });

  // Relay ICE candidate to a specific peer
  socket.on("signal-ice-candidate", ({ targetSocketId, candidate, connectionType }) => {
    if (currentRoomId) {
      io.to(targetSocketId).emit("signal-ice-candidate", {
        senderSocketId: socket.id,
        candidate,
        connectionType
      });
    }
  });

  // Relay WebRTC Offer session description protocol
  socket.on("signal-offer", ({ targetSocketId, sdp, connectionType }) => {
    if (currentRoomId) {
      io.to(targetSocketId).emit("signal-offer", {
        senderSocketId: socket.id,
        sdp,
        connectionType
      });
    }
  });

  // Relay WebRTC Answer session description protocol
  socket.on("signal-answer", ({ targetSocketId, sdp, connectionType }) => {
    if (currentRoomId) {
      io.to(targetSocketId).emit("signal-answer", {
        senderSocketId: socket.id,
        sdp,
        connectionType
      });
    }
  });

  // Microphone toggle relay
  socket.on("toggle-audio", ({ isMicEnabled }) => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      meetingRooms[currentRoomId][socket.id].isMicEnabled = isMicEnabled;
      socket.to(currentRoomId).emit("user-audio-toggled", {
        socketId: socket.id,
        isMicEnabled
      });
    }
  });

  // Camera video stream toggle relay
  socket.on("toggle-video", ({ isVideoEnabled }) => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      meetingRooms[currentRoomId][socket.id].isVideoEnabled = isVideoEnabled;
      socket.to(currentRoomId).emit("user-video-toggled", {
        socketId: socket.id,
        isVideoEnabled
      });
    }
  });

  // Screen sharing state toggle
  socket.on("toggle-screen", ({ isScreenSharing }) => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      meetingRooms[currentRoomId][socket.id].isScreenSharing = isScreenSharing;
      socket.to(currentRoomId).emit("user-screen-toggled", {
        socketId: socket.id,
        isScreenSharing
      });

      // Also announce a system message about screen sharing
      const user = meetingRooms[currentRoomId][socket.id];
      const statusMsg: ChatMessage = {
        id: `${socket.id}_screen_${Date.now()}`,
        socketId: "system",
        sender: "System",
        text: `${user.name} is ${isScreenSharing ? "now sharing their screen" : "stopped sharing screen"}.`,
        timestamp: Date.now(),
        isSystem: true
      };
      io.to(currentRoomId).emit("chat-message-received", statusMsg);
    }
  });

  // Raised hands events inside classroom
  socket.on("raise-hand", ({ isHandRaised }) => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      meetingRooms[currentRoomId][socket.id].isHandRaised = isHandRaised;
      socket.to(currentRoomId).emit("user-hand-toggled", {
        socketId: socket.id,
        isHandRaised
      });
    }
  });

  // Broadcast message to room chat
  socket.on("send-chat-message", ({ text }) => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      const user = meetingRooms[currentRoomId][socket.id];
      const chatMsg: ChatMessage = {
        id: `msg_${Math.random().toString(36).substring(2, 9)}_${Date.now()}`,
        socketId: socket.id,
        sender: user.name,
        text,
        timestamp: Date.now(),
        isSystem: false
      };
      io.to(currentRoomId).emit("chat-message-received", chatMsg);
    }
  });

  // Instructor Admin Control: Force mute student
  socket.on("instructor-mute-participant", ({ targetSocketId }) => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      const user = meetingRooms[currentRoomId][socket.id];
      if (user.isInstructor) {
        io.to(targetSocketId).emit("force-mute");
        
        // Broadcast System Alert
        const targetUser = meetingRooms[currentRoomId][targetSocketId];
        const text = targetUser ? `${targetUser.name} was muted by the Instructor.` : "A student was muted by the Instructor.";
        const alertMsg: ChatMessage = {
          id: `mute_${targetSocketId}_${Date.now()}`,
          socketId: "system",
          sender: "System",
          text,
          timestamp: Date.now(),
          isSystem: true
        };
        io.to(currentRoomId).emit("chat-message-received", alertMsg);
      }
    }
  });

  // Instructor Admin Control: Force stop screen sharing
  socket.on("instructor-stop-screen-share", ({ targetSocketId }) => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      const user = meetingRooms[currentRoomId][socket.id];
      if (user.isInstructor) {
        io.to(targetSocketId).emit("force-stop-screen");
      }
    }
  });

  // Instructor Admin Control: Terminate classroom meeting for all participants
  socket.on("instructor-end-meeting", () => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      const user = meetingRooms[currentRoomId][socket.id];
      if (user.isInstructor) {
        io.to(currentRoomId).emit("meeting-ended");
        delete meetingRooms[currentRoomId];
      }
    }
  });

  // Client socket disconnection
  socket.on("disconnect", () => {
    if (currentRoomId && meetingRooms[currentRoomId] && meetingRooms[currentRoomId][socket.id]) {
      const leavingParticipant = meetingRooms[currentRoomId][socket.id];
      delete meetingRooms[currentRoomId][socket.id];

      // If room is empty, delete it
      if (Object.keys(meetingRooms[currentRoomId]).length === 0) {
        delete meetingRooms[currentRoomId];
      } else {
        // Broadcast event: User Left
        socket.to(currentRoomId).emit("user-left", {
          socketId: socket.id,
          name: leavingParticipant.name
        });

        const systemMsg: ChatMessage = {
          id: `${socket.id}_leave_${Date.now()}`,
          socketId: "system",
          sender: "System",
          text: `${leavingParticipant.name} left the classroom.`,
          timestamp: Date.now(),
          isSystem: true
        };
        io.to(currentRoomId).emit("chat-message-received", systemMsg);
      }
    }
  });
});

// Setting up hot-reloading development vs compiled static output production
const runAsynchronously = async () => {
  if (process.env.NODE_ENV !== "production") {
    // Vite middleware for lightning-fast HMR and bundling
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    // Serve production static build
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server actively running on interface: http://0.0.0.0:${PORT}`);
  });
};

runAsynchronously().catch((e) => {
  console.error("Critical server configuration failure during initialization:", e);
});
