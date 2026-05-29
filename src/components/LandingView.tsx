import React, { useState, useEffect, useRef } from "react";
import { Video, Award, User, Loader2, Play, Circle, Sparkles, Mic, MicOff, VideoOff } from "lucide-react";

interface LandingViewProps {
  onJoinMeeting: (roomId: string, name: string, isInstructor: boolean, audioEnabled: boolean, videoEnabled: boolean, audioDeviceId?: string) => void;
  initialRoomId?: string;
}

export const LandingView: React.FC<LandingViewProps> = ({ onJoinMeeting, initialRoomId = "" }) => {
  const [name, setName] = useState("");
  const [roomId, setRoomId] = useState(initialRoomId);
  const [isInstructor, setIsInstructor] = useState(false);
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState("");

  // Pre-joining camera/mic configuration states
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState("");
  const [localPreviewStream, setLocalPreviewStream] = useState<MediaStream | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);

  // Parse URL search parameters for automatic invite codes
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get("room");
    if (urlRoom) {
      setRoomId(urlRoom);
    }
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
        console.warn("Could not enumerate microphone devices:", err);
      }
    };

    loadAudioDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", loadAudioDevices);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", loadAudioDevices);
  }, []);

  // Set up local camera/microphone media stream for pre-join validation checking
  useEffect(() => {
    let activeStream: MediaStream | null = null;

    const startPreviewVecs = async () => {
      if (!camOn && !micOn) {
        setLocalPreviewStream(null);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: camOn ? { width: 640, height: 480, facingMode: "user" } : false,
          audio: micOn
            ? {
                deviceId: selectedAudioDeviceId ? { exact: selectedAudioDeviceId } : undefined,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                sampleRate: 48000,
                channelCount: 1
              }
            : false
        });
        activeStream = stream;
        setLocalPreviewStream(stream);

        const devices = await navigator.mediaDevices.enumerateDevices();
        setAudioDevices(devices.filter(device => device.kind === "audioinput"));

        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play().catch(() => {});
        }
      } catch (err) {
        console.warn("Camera preview initialization failed:", err);
      }
    };

    startPreviewVecs();

    return () => {
      if (activeStream) {
        activeStream.getTracks().forEach(track => track.stop());
      }
    };
  }, [camOn, micOn, selectedAudioDeviceId]);

  const handleCreateMeeting = async () => {
    if (!name.trim()) {
      setValidationError("Please specify your name before starting a classroom meeting.");
      return;
    }
    setValidationError("");
    setLoading(true);

    try {
      const response = await fetch("/api/meeting/create", { method: "POST" });
      const data = await response.json();
      setLoading(false);

      if (data && data.roomId) {
        // Clean up preview stream
        if (localPreviewStream) {
          localPreviewStream.getTracks().forEach(t => t.stop());
        }
        onJoinMeeting(data.roomId, name, true, micOn, camOn, selectedAudioDeviceId || undefined);
      }
    } catch (err) {
      console.error(err);
      setValidationError("Failed to create room server side. Try checking if server is online.");
      setLoading(false);
    }
  };

  const handleJoinMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setValidationError("Please set your name before entering the classroom.");
      return;
    }
    if (!roomId.trim()) {
      setValidationError("Please enter a valid classroom meeting ID.");
      return;
    }
    setValidationError("");
    setLoading(true);

    try {
      const trimmedId = roomId.trim().toLowerCase();
      const response = await fetch(`/api/meeting/validate/${trimmedId}`);
      const data = await response.json();
      setLoading(false);

      if (data && data.exists) {
        // Clean up preview stream
        if (localPreviewStream) {
          localPreviewStream.getTracks().forEach(t => t.stop());
        }
        onJoinMeeting(trimmedId, name, isInstructor, micOn, camOn, selectedAudioDeviceId || undefined);
      } else {
        setValidationError("The requested Classroom ID does not exist. Check accuracy and try again.");
      }
    } catch (err) {
      console.error(err);
      setValidationError("Failure connecting to meeting signaling service.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070d19] flex items-center justify-center p-4 sm:p-6" id="landing-page-container">
      {/* Visual background details */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden z-0 opacity-15">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-green-500 rounded-full blur-[160px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-emerald-750 rounded-full blur-[160px]" />
      </div>

      <div className="w-full max-w-5xl bg-slate-900/40 border border-slate-800/80 rounded-3xl backdrop-blur-xl shadow-2xl overflow-hidden flex flex-col lg:flex-row relative z-10" id="landing-box-card">
        
        {/* Left Side: Pre-Flight Camera/Mic preview stream */}
        <div className="flex-1 bg-slate-950/40 p-6 sm:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800/60">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="bg-green-500/10 text-green-400 border border-green-500/20 text-[10px] px-2.5 py-1 rounded font-mono font-bold uppercase tracking-wider">
                V3.0 WebRTC
              </span>
              <div className="h-4 w-[1px] bg-slate-850"></div>
              <span className="text-slate-500 text-xs font-mono">P2P Low-Latency</span>
            </div>
            <h1 className="font-display font-extrabold text-3xl text-slate-100 leading-tight tracking-tight">
              Classroom <span className="text-transparent bg-clip-text bg-gradient-to-r from-green-400 to-emerald-500">Live Connect</span>
            </h1>
            <p className="text-slate-400 text-xs mt-2.5 max-w-sm leading-relaxed">
              Verify your camera feed and mic activity below. Ensure lighting and audio connection is ready for study.
            </p>
          </div>

          {/* Interactive Preview Viewport */}
          <div className="my-6 relative border-2 border-slate-800/80 rounded-2xl aspect-video bg-slate-950 overflow-hidden flex items-center justify-center group shadow-lg">
            {camOn && localPreviewStream ? (
              <video
                ref={previewVideoRef}
                className="w-full h-full object-cover scale-x-[-1]" // mirror local preview
                playsInline
                autoPlay
                muted
              />
            ) : (
              <div className="flex flex-col items-center gap-3">
                <div className="w-14 h-14 bg-slate-900 border border-slate-800 text-slate-500 rounded-full flex items-center justify-center">
                  <VideoOff className="w-6 h-6" />
                </div>
                <p className="text-[11px] text-slate-500 font-semibold font-mono">Camera is currently disabled</p>
              </div>
            )}

            {/* Float control overlay */}
            <div className="absolute bottom-3 left-0 right-0 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setMicOn(p => !p)}
                className={`p-2.5 rounded-full border transition-all cursor-pointer ${
                  micOn
                    ? "bg-slate-900/90 border-slate-800/80 text-green-400 hover:bg-slate-850"
                    : "bg-rose-500/20 border-rose-500/30 text-rose-400 hover:bg-rose-500/30"
                }`}
                title={micOn ? "Mute Microphone" : "Unmute Microphone"}
              >
                {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setCamOn(p => !p)}
                className={`p-2.5 rounded-full border transition-all cursor-pointer ${
                  camOn
                    ? "bg-slate-900/90 border-slate-800/80 text-green-400 hover:bg-slate-850"
                    : "bg-rose-500/20 border-rose-500/30 text-rose-400 hover:bg-rose-500/30"
                }`}
                title={camOn ? "Disable Camera" : "Enable Camera"}
              >
                {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="text-[10px] text-slate-500 border-t border-slate-850 pt-4 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-green-500" />
            <span>Ready to learn? Input details on the right to start.</span>
          </div>
        </div>

        {/* Right Side: Join controls and forms */}
        <div className="flex-1 p-6 sm:p-10 flex flex-col justify-between">
          <div className="space-y-6">
            <h3 className="font-display font-semibold text-lg text-slate-200">
              Identify Yourself
            </h3>

            {/* Error dialog */}
            {validationError && (
              <div className="bg-rose-950/40 border border-rose-500/20 text-rose-400 rounded-xl p-3.5 text-xs text-center font-medium animate-pulse">
                {validationError}
              </div>
            )}

            {/* Input Name */}
            <div className="space-y-2">
              <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                Your Full Name
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-2.5 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  placeholder="e.g. Professor Smith, Student Shindu"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (validationError) setValidationError("");
                  }}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-green-500/55 focus:outline-none rounded-xl px-10 py-2.5 text-sm text-slate-100 placeholder-slate-600 transition-colors"
                  id="landing-user-name"
                />
              </div>
            </div>

            {/* Admin Select role */}
            <div className="space-y-2">
              <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                Classroom Role
              </label>
              <div className="grid grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => setIsInstructor(false)}
                  className={`border p-3.5 rounded-xl text-left transition-all relative flex flex-col justify-between cursor-pointer ${
                    !isInstructor
                      ? "bg-slate-950 border-green-500/40 shadow-inner"
                      : "bg-slate-900/40 border-slate-800 hover:border-slate-800"
                  }`}
                >
                  <User className={`w-5 h-5 mb-2 ${!isInstructor ? "text-green-400" : "text-slate-500"}`} />
                  <div>
                    <h4 className="font-bold text-xs text-slate-200">Student</h4>
                    <p className="text-[10px] text-slate-500 mt-0.5">Learn, ask, share screen.</p>
                  </div>
                  {!isInstructor && <Circle className="w-2 h-2 fill-green-400 text-green-400 absolute right-3 top-3" />}
                </button>

                <button
                  type="button"
                  onClick={() => setIsInstructor(true)}
                  className={`border p-3.5 rounded-xl text-left transition-all relative flex flex-col justify-between cursor-pointer ${
                    isInstructor
                      ? "bg-slate-950 border-emerald-500/40 shadow-inner"
                      : "bg-slate-900/40 border-slate-800 hover:border-slate-800"
                  }`}
                >
                  <Award className={`w-5 h-5 mb-2 ${isInstructor ? "text-emerald-400" : "text-slate-500"}`} />
                  <div>
                    <h4 className="font-bold text-xs text-slate-200">Instructor</h4>
                    <p className="text-[10px] text-slate-500 mt-0.5">Moderate, mute, supervise classes.</p>
                  </div>
                  {isInstructor && <Circle className="w-2 h-2 fill-emerald-400 text-emerald-400 absolute right-3 top-3" />}
                </button>
              </div>
            </div>

            {/* Microphone device selection */}
            <div className="space-y-2">
              <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                Microphone Input
              </label>
              <div className="relative">
                <Mic className="absolute left-3.5 top-2.5 w-4 h-4 text-slate-500" />
                <select
                  value={selectedAudioDeviceId}
                  onChange={(e) => setSelectedAudioDeviceId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-green-500/55 focus:outline-none rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-100 transition-colors"
                  id="select-audio-input-device"
                >
                  {audioDevices.length === 0 ? (
                    <option value="">System default microphone</option>
                  ) : (
                    audioDevices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || `Microphone ${index + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <p className="text-[10px] text-slate-500">
                Select your Bluetooth headset mic here if Windows/Chrome did not choose it automatically.
              </p>
            </div>

            {/* Form actions: Split into Create New or Join Existing */}
            <div className="border-t border-slate-850 pt-5 space-y-4">
              {/* Box 1: Start Classroom Instantly */}
              <div>
                <button
                  type="button"
                  onClick={handleCreateMeeting}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-550 hover:to-green-550 disabled:from-slate-800 disabled:to-slate-850 text-white font-semibold py-3 rounded-xl text-xs tracking-wide shadow-lg cursor-pointer transform hover:-translate-y-0.5 transition-all text-center"
                  id="btn-create-classroom"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      INSTANT START (NEW CLASSROOM)
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center text-slate-700 text-[10px] font-mono justify-center gap-3">
                <span className="h-[1px] flex-1 bg-slate-850"></span>
                <span>OR SIGN IN TO RECURRING CLASS</span>
                <span className="h-[1px] flex-1 bg-slate-850"></span>
              </div>

              {/* Box 2: Join Existing room */}
              <form onSubmit={handleJoinMeeting} className="flex gap-2.5">
                <input
                  type="text"
                  placeholder="Enter Meeting ID (xxx-yyyy-zzz)"
                  value={roomId}
                  onChange={(e) => {
                    setRoomId(e.target.value);
                    if (validationError) setValidationError("");
                  }}
                  className="flex-1 bg-slate-950 border border-slate-800 focus:border-green-500/40 focus:outline-none rounded-xl px-3 text-xs text-slate-100 placeholder-slate-700 font-mono text-center tracking-widest"
                  id="input-meeting-id"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="bg-slate-800 py-3 px-5 border border-slate-755 hover:bg-slate-750 text-slate-200 hover:border-slate-500 font-bold text-xs rounded-xl cursor-pointer hover:shadow-lg transition-all shrink-0 uppercase tracking-widest"
                  id="btn-join-meeting"
                >
                  JOIN
                </button>
              </form>
            </div>
          </div>

          <div className="text-[10px] text-slate-600 font-mono text-center mt-6">
            Authorized by Google WebRTC Engine. Low Latency Video Streaming.
          </div>
        </div>
      </div>
    </div>
  );
};
export default LandingView;
