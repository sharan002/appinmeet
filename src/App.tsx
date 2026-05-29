import React, { useState, useEffect, useRef } from "react";
import { io, Socket } from "socket.io-client";
import { Participant, ChatMessage, Recording } from "./types";
import { LandingView } from "./components/LandingView";
import { MeetingHeader } from "./components/MeetingHeader";
import { VideoGrid } from "./components/VideoGrid";
import { MeetingSidebar } from "./components/MeetingSidebar";
import { MeetingControls } from "./components/MeetingControls";
import { classroomRecorder } from "./utils/classroomRecorder";
import { AlertCircle, Ban, DoorOpen, Download, FolderHeart, History, Info, Sparkles, Video, Check, Copy, X, Award } from "lucide-react";

// Default STUN-only config; overwritten once /api/ice-config responds.
// In production the server injects TURN credentials so peers behind NAT
// and corporate firewalls can still connect.
let peerConfig: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
};

fetch("/api/ice-config")
  .then(r => r.json())
  .then(data => { if (data?.iceServers) peerConfig = { iceServers: data.iceServers }; })
  .catch(() => {}); // keep STUN-only default on failure

export default function App() {
  // Join parameters state
  const [inMeeting, setInMeeting] = useState(false);
  const [roomId, setRoomId] = useState("");
  const [userName, setUserName] = useState("");
  const [isInstructor, setIsInstructor] = useState(false);

  // Classroom media stream states
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  const [remoteScreenStreams, setRemoteScreenStreams] = useState<Map<string, MediaStream>>(new Map());

  // Interactive controls states
  const [localMuted, setLocalMuted] = useState(false);
  const [localCameraOff, setLocalCameraOff] = useState(false);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState("");
  const [micLevel, setMicLevel] = useState(0);

  // Classroom chat and member rosters
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [recordingList, setRecordingList] = useState<Recording[]>([]);
  const [showRecordingsDrawer, setShowRecordingsDrawer] = useState(false);

  // System notification banner states
  const [alertText, setAlertText] = useState("");
  const [showInviteModal, setShowInviteModal] = useState(false);

  // WebRTC & Signaller peer dictionary references
  const socketRef = useRef<Socket | null>(null);
  const peerConnections = useRef<Record<string, RTCPeerConnection>>({});
  const screenPeerConnections = useRef<Record<string, RTCPeerConnection>>({});
  const localStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Ref mirror so WebRTC callbacks (closures) always see the current recording state
  const isRecordingRef = useRef(false);

  // Pre-join perm checking fallbacks
  useEffect(() => {
    return () => {
      // Complete teardown on unmount
      cleanupClassroom();
    };
  }, []);

  useEffect(() => {
    const loadAudioDevices = async () => {
      if (!navigator.mediaDevices?.enumerateDevices) return;

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const mics = devices.filter(device => device.kind === "audioinput");
        setAudioDevices(mics);
        setSelectedAudioDeviceId(current => current || mics[0]?.deviceId || "");
      } catch (err) {
        console.warn("Could not refresh microphone devices:", err);
      }
    };

    loadAudioDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", loadAudioDevices);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", loadAudioDevices);
  }, []);

  useEffect(() => {
    if (!localStream) {
      setMicLevel(0);
      return;
    }

    const audioTracks = localStream.getAudioTracks();
    if (audioTracks.length === 0) {
      setMicLevel(0);
      return;
    }

    let audioCtx: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let animId: number | null = null;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      audioCtx = new AudioCtx();
      source = audioCtx.createMediaStreamSource(localStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);

      const samples = new Uint8Array(analyser.frequencyBinCount);
      const readLevel = () => {
        if (!analyser) return;
        analyser.getByteFrequencyData(samples);
        const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
        setMicLevel(Math.round(average));
        animId = requestAnimationFrame(readLevel);
      };
      readLevel();
    } catch (err) {
      console.warn("Could not monitor local microphone level:", err);
      setMicLevel(0);
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
      if (source) source.disconnect();
      if (audioCtx) audioCtx.close().catch(() => {});
    };
  }, [localStream]);

  const getAudioConstraints = (deviceId?: string): MediaTrackConstraints => ({
    deviceId: deviceId ? { exact: deviceId } : undefined,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    sampleRate: 48000,
    channelCount: 1
  });

  // Sync state mutations to socket.io-client updates
  const handleJoinClassroom = async (
    targetRoomId: string,
    chosenName: string,
    chosenIsInstructor: boolean,
    audioOn: boolean,
    camOn: boolean,
    audioDeviceId?: string
  ) => {
    setRoomId(targetRoomId);
    setUserName(chosenName);
    setIsInstructor(chosenIsInstructor);
    setLocalMuted(!audioOn);
    setLocalCameraOff(!camOn);
    setSelectedAudioDeviceId(audioDeviceId || selectedAudioDeviceId);

    try {
      // 1. Capture user Media Streams of local device
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: camOn ? { width: 640, height: 480, facingMode: "user" } : false,
          // Explicit constraints work with any input device: Bluetooth headset,
          // 3.5mm jack, or built-in mic — the OS routes to whichever is set
          // as the system default. echoCancellation/noiseSuppression improve
          // quality on all device types.
          audio: getAudioConstraints(audioDeviceId || selectedAudioDeviceId)
        });
        
        // Disable tracks matching the user pre-join buttons
        stream.getAudioTracks().forEach(track => {
          track.enabled = audioOn;
        });
        stream.getVideoTracks().forEach(track => {
          track.enabled = camOn;
        });

        setLocalStream(stream);
        localStreamRef.current = stream;
      } catch (err) {
        console.warn("Could not capture both mic & webcam, attempting audio/mic only fallback:", err);
        try {
          // Fallback - Try just audio
          stream = await navigator.mediaDevices.getUserMedia({
            audio: getAudioConstraints(audioDeviceId || selectedAudioDeviceId),
            video: false
          });
          setLocalStream(stream);
          localStreamRef.current = stream;
          setLocalCameraOff(true);
        } catch (e) {
          console.error("Critical: Microphone capture failed entirely.", e);
          triggerAlert("Could not capture microphone or camera device. Audio and video features will not work.");
        }
      }

      // 2. Establish Socket.io connection to backend signaling room
      const socket = io(window.location.origin);
      socketRef.current = socket;

      socket.on("connect", () => {
        // Publish identity to signalling server
        socket.emit("join-room", {
          roomId: targetRoomId,
          name: chosenName,
          isInstructor: chosenIsInstructor,
          isMicEnabled: audioOn,
          isVideoEnabled: camOn
        });
      });

      // Synchronize list of active participants
      socket.on("room-users", ({ users }: { users: Participant[] }) => {
        // Inject self into participants grid for visual layout rendering
        const selfParticipant: Participant = {
          socketId: socket.id || "me",
          name: chosenName,
          isInstructor: chosenIsInstructor,
          isMicEnabled: audioOn,
          isVideoEnabled: camOn,
          isScreenSharing: false,
          isHandRaised: false,
          joinedAt: Date.now()
        };
        setParticipants([selfParticipant, ...users]);

        // Automatically establish WebRTC mesh connections to existing participants
        // In our glare-prevention pattern, EXISTING users will initiate connection. 
        // Thus, newly joined users do nothing but wait for incoming offers.
      });

      // Handle other peer connections
      socket.on("user-joined", (newscomer: Participant) => {
        setParticipants(prev => {
          // Prevent duplicates
          if (prev.some(p => p.socketId === newscomer.socketId)) return prev;
          return [...prev, newscomer];
        });

        // Current user is an EXISTING user! So we INITIATE the Main peer connection to the newscomer.
        createPeerConnection(newscomer.socketId, "main", true);
      });

      socket.on("user-left", ({ socketId, name }) => {
        // Disconnect respective connections
        cleanupPeer(socketId, "main");
        cleanupPeer(socketId, "screen");

        setParticipants(prev => prev.filter(p => p.socketId !== socketId));
      });

      socket.on("chat-message-received", (msg: ChatMessage) => {
        setMessages(prev => [...prev, msg]);
      });

      // Handle peer-to-peer signalling exchanges
      socket.on("signal-offer", async ({ senderSocketId, sdp, connectionType }) => {
        // Received offer from peer, create ANSWER description
        try {
          const pc = createPeerConnection(senderSocketId, connectionType, false);
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          socket.emit("signal-answer", {
            targetSocketId: senderSocketId,
            sdp: pc.localDescription,
            connectionType
          });
        } catch (err) {
          console.error("WebRTC offer resolving error:", err);
        }
      });

      socket.on("signal-answer", async ({ senderSocketId, sdp, connectionType }) => {
        // Received answer description from peer, assign remote session decs
        try {
          const pc = connectionType === "main" 
            ? peerConnections.current[senderSocketId] 
            : screenPeerConnections.current[senderSocketId];
          
          if (pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          }
        } catch (err) {
          console.error("WebRTC answer resolving error:", err);
        }
      });

      socket.on("signal-ice-candidate", async ({ senderSocketId, candidate, connectionType }) => {
        // Add ICE candidate received from signaling server
        try {
          const pc = connectionType === "main" 
            ? peerConnections.current[senderSocketId] 
            : screenPeerConnections.current[senderSocketId];
          
          if (pc) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
        } catch (err) {
          console.error("Error setting ICE candidate:", err);
        }
      });

      // Interactive state sync listeners
      socket.on("user-audio-toggled", ({ socketId, isMicEnabled }) => {
        setParticipants(prev => prev.map(p => p.socketId === socketId ? { ...p, isMicEnabled } : p));
      });

      socket.on("user-video-toggled", ({ socketId, isVideoEnabled }) => {
        setParticipants(prev => prev.map(p => p.socketId === socketId ? { ...p, isVideoEnabled } : p));
      });

      socket.on("user-screen-toggled", ({ socketId, isScreenSharing }) => {
        setParticipants(prev => prev.map(p => p.socketId === socketId ? { ...p, isScreenSharing } : p));
        if (!isScreenSharing) {
          // Remotely stop screen sharing connection cleanup
          cleanupPeer(socketId, "screen");
        }
      });

      socket.on("user-hand-toggled", ({ socketId, isHandRaised }) => {
        setParticipants(prev => prev.map(p => p.socketId === socketId ? { ...p, isHandRaised } : p));
        if (isHandRaised) {
          // Play clean non-intrusive sound alert or trigger subtle vibration
          try {
            const context = new (window.AudioContext || (window as any).webkitAudioContext)();
            const osc = context.createOscillator();
            const gain = context.createGain();
            osc.connect(gain);
            gain.connect(context.destination);
            osc.frequency.setValueAtTime(440, context.currentTime); // A4 MIDI
            gain.gain.setValueAtTime(0.08, context.currentTime);
            osc.start();
            osc.stop(context.currentTime + 0.15); // beep duration
          } catch(e){}
        }
      });

      // Admin Instructor triggers
      socket.on("force-mute", () => {
        disableLocalMicrophone();
        triggerAlert("You have been muted by the Instructor.");
      });

      socket.on("force-stop-screen", () => {
        terminateLocalScreenSharing();
        triggerAlert("Your screen-share was stopped by the Instructor.");
      });

      socket.on("meeting-ended", () => {
        triggerAlert("The Instructor ended meeting for everyone.");
        cleanupClassroom();
        setInMeeting(false);
      });

      setInMeeting(true);
      if (chosenIsInstructor) {
        setShowInviteModal(true);
      }
    } catch (err) {
      console.error("Classroom login crash:", err);
      triggerAlert("System error setting up camera devices/sockets.");
    }
  };

  // Helper popup alerts
  const triggerAlert = (text: string) => {
    setAlertText(text);
    setTimeout(() => setAlertText(""), 6000);
  };

  // Turn microphone off locally
  const disableLocalMicrophone = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(track => {
        track.enabled = false;
      });
    }
    setLocalMuted(true);
    if (socketRef.current) {
      socketRef.current.emit("toggle-audio", { isMicEnabled: false });
    }
    setParticipants(prev => prev.map(p => p.socketId === socketRef.current?.id ? { ...p, isMicEnabled: false } : p));
  };

  // Toggle local mic
  const handleToggleMic = () => {
    const nextState = !localMuted;
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(track => {
        track.enabled = !nextState;
      });
    }
    setLocalMuted(nextState);
    if (socketRef.current) {
      socketRef.current.emit("toggle-audio", { isMicEnabled: !nextState });
    }
    setParticipants(prev => prev.map(p => p.socketId === socketRef.current?.id ? { ...p, isMicEnabled: !nextState } : p));
  };

  const handleChangeAudioDevice = async (deviceId: string) => {
    setSelectedAudioDeviceId(deviceId);

    try {
      const replacementStream = await navigator.mediaDevices.getUserMedia({
        audio: getAudioConstraints(deviceId || undefined),
        video: false
      });
      const [newAudioTrack] = replacementStream.getAudioTracks();

      if (!newAudioTrack) {
        triggerAlert("Selected microphone did not provide an audio track.");
        return;
      }

      newAudioTrack.enabled = !localMuted;

      const previousStream = localStreamRef.current;
      const nextStream = new MediaStream();

      if (previousStream) {
        previousStream.getVideoTracks().forEach(track => nextStream.addTrack(track));
        previousStream.getAudioTracks().forEach(track => {
          previousStream.removeTrack(track);
          track.stop();
        });
      }

      nextStream.addTrack(newAudioTrack);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);

      (Object.values(peerConnections.current) as RTCPeerConnection[]).forEach(pc => {
        const sender = pc.getSenders().find(s => s.track?.kind === "audio");
        sender?.replaceTrack(newAudioTrack).catch(err => {
          console.warn("Could not replace outgoing microphone track:", err);
        });
      });

      if (isRecordingRef.current) {
        classroomRecorder.updateLocalStream(nextStream);
      }

      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter(device => device.kind === "audioinput"));
      triggerAlert("Microphone input switched. Speak now and watch the mic level move.");
    } catch (err) {
      console.error("Microphone switch failed:", err);
      triggerAlert("Could not switch microphone. Check Windows input settings and browser permission.");
    }
  };

  // Toggle local camera
  const handleToggleCamera = () => {
    const nextState = !localCameraOff;
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach(track => {
        track.enabled = !nextState;
      });
    }
    setLocalCameraOff(nextState);
    if (socketRef.current) {
      socketRef.current.emit("toggle-video", { isVideoEnabled: !nextState });
    }
    setParticipants(prev => prev.map(p => p.socketId === socketRef.current?.id ? { ...p, isVideoEnabled: !nextState } : p));
  };

  // Handler for Screen Sharing (Toggle)
  const handleToggleScreenShare = async () => {
    if (localScreenStream) {
      terminateLocalScreenSharing();
    } else {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true // Captures system sounds if student shares screen
        });

        setLocalScreenStream(stream);
        localScreenStreamRef.current = stream;

        // Auto stop hook if user stops sharing via browser native "Stop Sharing" floating overlay
        stream.getVideoTracks()[0].onended = () => {
          terminateLocalScreenSharing();
        };

        if (socketRef.current) {
          socketRef.current.emit("toggle-screen", { isScreenSharing: true });
        }
        setParticipants(prev => prev.map(p => p.socketId === socketRef.current?.id ? { ...p, isScreenSharing: true } : p));

        // Since current user shared their screen, WE INITIATE Screen connection to all OTHER participants
        participants.forEach(peer => {
          if (peer.socketId !== socketRef.current?.id) {
            createPeerConnection(peer.socketId, "screen", true);
          }
        });

      } catch (err) {
        console.warn("Screen share declined or failed:", err);
      }
    }
  };

  const terminateLocalScreenSharing = () => {
    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach(track => track.stop());
      setLocalScreenStream(null);
      localScreenStreamRef.current = null;
    }

    // Close all screen-type peer connections
    Object.keys(screenPeerConnections.current).forEach(sid => {
      cleanupPeer(sid, "screen");
    });

    if (socketRef.current) {
      socketRef.current.emit("toggle-screen", { isScreenSharing: false });
    }
    setParticipants(prev => prev.map(p => p.socketId === socketRef.current?.id ? { ...p, isScreenSharing: false } : p));
  };

  // Hand raising trigger
  const handleToggleHand = () => {
    const nextState = !isHandRaised;
    setIsHandRaised(nextState);
    if (socketRef.current) {
      socketRef.current.emit("raise-hand", { isHandRaised: nextState });
    }
    setParticipants(prev => prev.map(p => p.socketId === socketRef.current?.id ? { ...p, isHandRaised: nextState } : p));
  };

  const handleSendMessage = (text: string) => {
    if (socketRef.current) {
      socketRef.current.emit("send-chat-message", { text });
    }
  };

  // Dynamic Audio Recording controller
  const handleToggleRecording = async () => {
    if (isRecording) {
      // Stop Recording
      setIsRecording(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }

      isRecordingRef.current = false;
      const result = await classroomRecorder.stopRecording();
      if (result) {
        const { blob, durationSec, recordingType } = result;
        const blobUrl = URL.createObjectURL(blob);
        const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);

        const newRecord: Recording = {
          id: `rec_${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
          duration: `${Math.floor(durationSec / 60)}m ${durationSec % 60}s`,
          blobUrl,
          size: `${sizeMb} MB`,
          recordingType
        };

        setRecordingList(prev => [newRecord, ...prev]);
        setShowRecordingsDrawer(true);

        // Instant Native Direct Download
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = recordingType === "video"
          ? `classroom-lecture-video-${Date.now()}.webm`
          : `classroom-vocal-recording-${Date.now()}.webm`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        triggerAlert(recordingType === "video"
          ? "Lecture video (screen & vocal audios) compiled and downloaded!"
          : "Classroom vocals recording compiled and downloaded!");
      }
    } else {
      // Start Recording
      setRecordingDuration(0);
      
      // Compile other students/teachers media source streams
      const audioStreamsMap = new Map<string, MediaStream>();
      participants.forEach(p => {
        if (p.socketId !== socketRef.current?.id) {
          const s = remoteStreams.get(p.socketId);
          if (s) audioStreamsMap.set(p.socketId, s);
        }
      });

      // Find active screen share (local or remote) for lecture visual recording
      let activeScreenStreamToRecord: MediaStream | null = null;
      if (localScreenStreamRef.current) {
        activeScreenStreamToRecord = localScreenStreamRef.current;
      } else {
        for (const [socketId, stream] of remoteScreenStreams.entries()) {
          const part = participants.find(p => p.socketId === socketId);
          if (part && part.isScreenSharing) {
            activeScreenStreamToRecord = stream;
            break;
          }
        }
      }

      const success = await classroomRecorder.startRecording(localStream, audioStreamsMap, activeScreenStreamToRecord);
      if (success) {
        isRecordingRef.current = true;
        setIsRecording(true);
        recordingTimerRef.current = setInterval(() => {
          setRecordingDuration(prev => prev + 1);
        }, 1000);
      } else {
        triggerAlert("Recorder failed to initialize! Ensure your permissions are active.");
      }
    }
  };

  // Instructor Admin Control overrides
  const handleInstructorMuteParticipant = (targetSocketId: string) => {
    if (isInstructor && socketRef.current) {
      socketRef.current.emit("instructor-mute-participant", { targetSocketId });
    }
  };

  const handleInstructorStopScreenShare = (targetSocketId: string) => {
    if (isInstructor && socketRef.current) {
      socketRef.current.emit("instructor-stop-screen-share", { targetSocketId });
    }
  };

  // Leave meeting reset triggers
  const handleLeaveMeeting = () => {
    if (isInstructor) {
      // Let Instructor choose to terminate classroom or just slide out
      const terminate = window.confirm("Terminate room completely (Ending class for overall students)?\nChoose Cancel to just disconnect yourself.");
      if (terminate && socketRef.current) {
        socketRef.current.emit("instructor-end-meeting");
        return;
      }
    }

    cleanupClassroom();
    setInMeeting(false);
  };

  // WebRTC mesh peer connection setup builder
  const createPeerConnection = (targetSocketId: string, connectionType: "main" | "screen", isInitiator: boolean) => {
    const pc = new RTCPeerConnection(peerConfig);

    // 1. Assign local video/audio tracks to this Peer Connection context
    if (connectionType === "main") {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }
    } else if (connectionType === "screen") {
      if (localScreenStreamRef.current) {
        localScreenStreamRef.current?.getTracks().forEach(track => {
          pc.addTrack(track, localScreenStreamRef.current!);
        });
      }
    }

    // 2. Transmit candidate back on dynamic events
    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
        socketRef.current.emit("signal-ice-candidate", {
          targetSocketId,
          candidate: event.candidate,
          connectionType
        });
      }
    };

    // 3. Receive incoming tracks from peers
    pc.ontrack = (event) => {
      const liveStream = event.streams[0];
      if (connectionType === "main") {
        setRemoteStreams(prev => {
          const next = new Map(prev);
          next.set(targetSocketId, liveStream);
          return next;
        });

        // Use the ref (not state) to avoid stale closure — state captured at
        // closure creation time is always the initial value inside ontrack.
        if (isRecordingRef.current) {
          classroomRecorder.updateRemoteStreams(new Map([[targetSocketId, liveStream]]));
        }
      } else if (connectionType === "screen") {
        setRemoteScreenStreams(prev => {
          const next = new Map(prev);
          next.set(targetSocketId, liveStream);
          return next;
        });
      }
    };

    // 4. Set Ice Disconnect monitors
    pc.oniceconnectionstatechange = () => {
      if (
        pc.iceConnectionState === "disconnected" ||
        pc.iceConnectionState === "failed" ||
        pc.iceConnectionState === "closed"
      ) {
        cleanupPeer(targetSocketId, connectionType);
      }
    };

    // Store in respective dictionary
    if (connectionType === "main") {
      peerConnections.current[targetSocketId] = pc;
    } else {
      screenPeerConnections.current[targetSocketId] = pc;
    }

    // 5. If initiator, generate SDG offer descriptor
    if (isInitiator) {
      pc.createOffer()
        .then(offer => pc.setLocalDescription(offer))
        .then(() => {
          if (socketRef.current) {
            socketRef.current.emit("signal-offer", {
              targetSocketId,
              sdp: pc.localDescription,
              connectionType
            });
          }
        })
        .catch(err => console.error("Could not construct local session offer:", err));
    }

    return pc;
  };

  const cleanupPeer = (targetSocketId: string, connectionType: "main" | "screen") => {
    if (connectionType === "main") {
      const pc = peerConnections.current[targetSocketId];
      if (pc) {
        pc.close();
        delete peerConnections.current[targetSocketId];
      }
      setRemoteStreams(prev => {
        const next = new Map(prev);
        next.delete(targetSocketId);
        return next;
      });
      classroomRecorder.removeRemoteStream(targetSocketId);
    } else {
      const pc = screenPeerConnections.current[targetSocketId];
      if (pc) {
        pc.close();
        delete screenPeerConnections.current[targetSocketId];
      }
      setRemoteScreenStreams(prev => {
        const next = new Map(prev);
        next.delete(targetSocketId);
        return next;
      });
    }
  };

  const cleanupClassroom = () => {
    // Stop recording timer
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
    }
    classroomRecorder.stopRecording().catch(() => {});

    // Shutdown local webcam tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
      localStreamRef.current = null;
    }
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      setLocalStream(null);
    }

    // Shutdown local screen shares
    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach(track => track.stop());
      localScreenStreamRef.current = null;
    }
    if (localScreenStream) {
      localScreenStream.getTracks().forEach(track => track.stop());
      setLocalScreenStream(null);
    }

    // Close all peer connections
    (Object.values(peerConnections.current) as RTCPeerConnection[]).forEach(pc => pc.close());
    (Object.values(screenPeerConnections.current) as RTCPeerConnection[]).forEach(pc => pc.close());
    peerConnections.current = {};
    screenPeerConnections.current = {};

    // Clear structures
    setRemoteStreams(new Map());
    setRemoteScreenStreams(new Map());
    setParticipants([]);
    setMessages([]);

    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col font-sans selection:bg-green-500/30 selection:text-green-200 overflow-hidden relative" id="app-root-container">
      
      {/* Dynamic Overlay Alerts Banner */}
      {alertText && (
        <div className="fixed top-20 left-1/2 transform -translate-x-1/2 z-50 bg-rose-950 border border-rose-500/30 text-rose-300 text-xs font-semibold px-5 py-3 rounded-full flex items-center gap-2 shadow-2xl animate-bounce" id="meeting-alert-banner">
          <AlertCircle className="w-4 h-4 text-rose-400" />
          <span>{alertText}</span>
        </div>
      )}

      {!inMeeting ? (
        <LandingView onJoinMeeting={handleJoinClassroom} />
      ) : (
        /* Inside Active Classroom View */
        <div className="flex-1 flex flex-col h-screen max-h-screen overflow-hidden">
          {/* Header */}
          <MeetingHeader
            roomId={roomId}
            isInstructor={isInstructor}
            participantCount={participants.length}
            isRecording={isRecording}
            recordingDuration={recordingDuration}
            userName={userName}
          />

          {/* Main classroom arena */}
          <div className="flex-1 flex flex-col xl:flex-row min-h-0 relative">
            
            {/* Stage: Video/Screen grid block */}
            <div className="flex-1 flex flex-col min-h-0 relative">
              <VideoGrid
                participants={participants}
                currentSocketId={socketRef.current?.id || "me"}
                localStream={localStream}
                localScreenStream={localScreenStream}
                remoteStreams={remoteStreams}
                remoteScreenStreams={remoteScreenStreams}
                localMuted={localMuted}
                localCameraOff={localCameraOff}
              />

              {/* Float Trigger: Recordings drawer toggle shortcut */}
              {recordingList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRecordingsDrawer(prev => !prev)}
                  className="absolute bottom-4 left-6 z-20 bg-slate-900/90 border border-slate-750 backdrop-blur-md px-3.5 py-1.8 rounded-xl text-xs text-slate-300 hover:text-green-400 font-semibold cursor-pointer shadow-lg flex items-center gap-1.5 hover:shadow-green-500/10 hover:border-green-500/30 transition-all active:scale-95"
                  id="recordings-drawer-toggle"
                >
                  <History className="w-4 h-4 text-green-500" />
                  <span>Class Recordings ({recordingList.length})</span>
                </button>
              )}
            </div>

            {/* Sidebar (Chat / Participants) toggled laterally */}
            {showSidebar && (
              <MeetingSidebar
                participants={participants}
                messages={messages}
                currentSocketId={socketRef.current?.id || "me"}
                isInstructor={isInstructor}
                onSendMessage={handleSendMessage}
                onMuteParticipant={handleInstructorMuteParticipant}
                onStopScreenShare={handleInstructorStopScreenShare}
              />
            )}
          </div>

          <MeetingControls
            isMicEnabled={!localMuted}
            isVideoEnabled={!localCameraOff}
            isScreenSharing={!!localScreenStream}
            isHandRaised={isHandRaised}
            showSidebar={showSidebar}
            isRecording={isRecording}
            recordingDuration={recordingDuration}
            isInstructor={isInstructor}
            audioDevices={audioDevices}
            selectedAudioDeviceId={selectedAudioDeviceId}
            micLevel={micLevel}
            onToggleMic={handleToggleMic}
            onChangeAudioDevice={handleChangeAudioDevice}
            onToggleCamera={handleToggleCamera}
            onToggleScreenShare={handleToggleScreenShare}
            onToggleHand={handleToggleHand}
            onToggleSidebar={() => setShowSidebar(!showSidebar)}
            onToggleRecording={handleToggleRecording}
            onLeaveMeeting={handleLeaveMeeting}
          />
        </div>
      )}

      {/* History Recordings slide drawer */}
      {showRecordingsDrawer && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-end" id="recordings-drawer-back">
          <div className="w-full max-w-md bg-slate-900 h-full border-l border-slate-800 p-6 flex flex-col justify-between shadow-2xl animate-fade-in">
            <div>
              <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
                <h3 className="font-display font-bold text-base text-slate-100 flex items-center gap-2">
                  <FolderHeart className="w-5 h-5 text-green-400" />
                  Lesson Recordings
                </h3>
                <button
                  onClick={() => setShowRecordingsDrawer(false)}
                  className="text-slate-400 hover:text-slate-200 text-xs px-2.5 py-1.5 rounded-lg border border-slate-800 hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  Close Drawer
                </button>
              </div>

              <div className="space-y-3.5 overflow-y-auto max-h-[70vh] pr-1">
                {recordingList.map((rec) => (
                  <div key={rec.id} className="bg-slate-950 border border-slate-850 p-4 rounded-xl flex items-center justify-between gap-3 text-xs leading-5">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-200 font-accent truncate flex items-center gap-1.5">
                        {rec.recordingType === "video" ? (
                          <Video className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-green-500 animate-pulse" />
                        )}
                        <span>{rec.recordingType === "video" ? "Lecture Video (Screen + Audio)" : "Class Vocals Audio Only"}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono mt-0.5 flex items-center gap-1.5 font-sans">
                        <span>Time: {rec.timestamp}</span>
                        <span>•</span>
                        <span>Len: {rec.duration}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] text-slate-500 bg-slate-900 px-1.5 py-1 rounded font-mono border border-slate-850">
                        {rec.size}
                      </span>
                      <a
                        href={rec.blobUrl}
                        download={rec.recordingType === "video"
                          ? `classroom-lecture-video-${rec.id}.webm`
                          : `classroom-vocal-recording-${rec.id}.webm`}
                        className="bg-green-600/10 hover:bg-green-600 text-green-400 hover:text-white border border-green-500/20 p-2 rounded-lg cursor-pointer transition-colors"
                        title="Download locally again"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-5 text-center text-[11px] text-slate-500 leading-relaxed font-mono flex items-center gap-1.5 justify-center">
              <Info className="w-4 h-4 text-slate-400" />
              <span>Recordings persist only in active browser session.</span>
            </div>
          </div>
        </div>
      )}

      {/* Instructor Share Link Welcome Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in" id="instructor-invite-modal-container">
          <div className="w-full max-w-lg bg-slate-900 border-2 border-emerald-500/20 text-slate-100 rounded-3xl p-6 shadow-[0_0_50px_rgba(16,185,129,0.15)] relative overflow-hidden flex flex-col gap-4">
            
            {/* Top header decoration */}
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 to-green-500" />
            
            <button
              type="button"
              onClick={() => setShowInviteModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-100 p-1.5 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              title="Close Modal"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-start gap-4 mt-2">
              <div className="p-3 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-2xl shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[9px] px-2.5 py-0.5 rounded-full font-mono font-bold uppercase tracking-wider">
                  Instructor Mode Active
                </span>
                <h3 className="font-display font-extrabold text-lg text-slate-100 tracking-tight mt-1.5">
                  Classroom Live! Share Invitation
                </h3>
                <p className="text-slate-400 text-xs mt-1.5 leading-relaxed">
                  You are now hosting this classroom. Share the connection URL or meeting ID below with students or co-instructors so they can join you immediately.
                </p>
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-850 p-4 rounded-2xl space-y-4">
              {/* Meeting ID section */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-900 pb-3">
                <div>
                  <span className="text-[10px] text-slate-500 font-mono tracking-wider uppercase block">Meeting ID Code</span>
                  <span className="font-mono font-extrabold text-base text-zinc-100 tracking-widest uppercase select-all">{roomId}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(roomId);
                    triggerAlert("Meeting ID copied to clipboard!");
                  }}
                  className="bg-slate-900 hover:bg-slate-850 border border-slate-800 hover:border-slate-750 px-3 py-1.5 rounded-xl text-[11px] font-bold text-slate-300 hover:text-green-400 transition-all flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy ID</span>
                </button>
              </div>

              {/* Direct Link section */}
              <div>
                <span className="text-[10px] text-slate-500 font-mono tracking-wider uppercase block mb-1.5">Direct Student Invitation URL</span>
                <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 py-2 px-3.5 rounded-xl">
                  <span className="flex-1 truncate font-mono text-xs text-slate-400 select-all tracking-tight">
                    {window.location.origin}/?room={roomId}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const inviteUrl = `${window.location.origin}/?room=${roomId}`;
                      navigator.clipboard.writeText(inviteUrl);
                      triggerAlert("Student invitation URL copied!");
                    }}
                    className="bg-green-600 hover:bg-green-500 font-bold text-[11px] px-3.5 py-1.5 rounded-lg text-white transition-all shadow hover:shadow-green-500/10 flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Full Link</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3.5 mt-2 border-t border-slate-850 pt-4">
              <div className="text-[10px] text-slate-500 font-mono flex-1 leading-normal">
                ✓ Students click your link & enter their names to appear instantly.
              </div>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="bg-slate-800 hover:bg-slate-750 text-slate-200 hover:text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Let's Start Class!
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
