import React, { useRef, useEffect, useState } from "react";
import { Mic, MicOff, Monitor, Hand, UserSquare } from "lucide-react";

interface VideoCardProps {
  stream: MediaStream | null;
  name: string;
  isLocal?: boolean;
  isMuted: boolean;
  isScreen?: boolean;
  isHandRaised?: boolean;
  isCameraOff?: boolean;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  stream,
  name,
  isLocal = false,
  isMuted,
  isScreen = false,
  isHandRaised = false,
  isCameraOff = false,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Bind the media stream to HTML5 Video srcObject
  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl && stream) {
       videoEl.srcObject = stream;
       // Play stream immediately
       videoEl.play().catch(err => {
         console.warn(`Autoplay restriction triggered on video feed: ${name}`, err);
       });
    }
  }, [stream, name]);

  // Remote camera cards need an audio element even when camera is paused.
  // Otherwise audio tracks arrive and can be recorded, but nothing plays them.
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl || !stream) return;

    audioEl.srcObject = stream;
    audioEl.volume = 1;
    audioEl.play().catch(err => {
      console.warn(`Autoplay restriction triggered on audio feed: ${name}`, err);
    });

    return () => {
      audioEl.srcObject = null;
    };
  }, [stream, name]);

  // Dynamic Audio Analyser to detect and animate Speaking Levels in real-time
  useEffect(() => {
    if (!stream || isMuted || isScreen) {
      setIsSpeaking(false);
      return;
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      setIsSpeaking(false);
      return;
    }

    let audioCtx: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let animId: number | null = null;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      audioCtx = new AudioCtx();
      
      // Avoid browser suspended state on empty user gesture
      if (audioCtx.state === "suspended") {
        const resumeCtx = () => {
          audioCtx?.resume();
          window.removeEventListener("click", resumeCtx);
        };
        window.addEventListener("click", resumeCtx);
      }

      source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);

      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const checkVolume = () => {
        if (!analyser) return;
        analyser.getByteFrequencyData(dataArray);
        let total = 0;
        for (let i = 0; i < bufferLength; i++) {
          total += dataArray[i];
        }
        const average = total / bufferLength;
        // Speaking threshold: Average frequency bin magnitude greater than 10
        setIsSpeaking(average > 10);
        animId = requestAnimationFrame(checkVolume);
      };

      checkVolume();
    } catch (e) {
      console.warn("Could not attach audio analyser for speech visualization:", e);
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
      if (source) source.disconnect();
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
    };
  }, [stream, isMuted, isScreen]);

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-slate-850 border-2 transition-all duration-300 aspect-video flex flex-col justify-between select-none shadow-lg ${
        isSpeaking && !isMuted
          ? "border-green-500 shadow-[0_0_20px_rgba(34,197,94,0.15)] scale-[1.01]"
          : isHandRaised
          ? "border-amber-500 shadow-[0_0_20px_rgba(245,158,11,0.15)]"
          : "border-slate-800"
      }`}
      id={`videocard-${isScreen ? "screen" : "cam"}-${name.replace(/\s+/g, "").toLowerCase()}`}
    >
      {/* Video stream content or Avatar Placeholder */}
      <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-slate-900 z-0">
        {!isLocal && !isScreen && stream && (
          <audio
            ref={audioRef}
            autoPlay
            muted={isMuted}
          />
        )}

        {!isCameraOff && stream ? (
          <video
            ref={videoRef}
            className={`w-full h-full ${isScreen ? "object-contain" : "object-cover"} rounded-xl`}
            playsInline
            autoPlay
            muted={!isScreen} // Camera audio is handled by the hidden audio element; screen audio stays on the video.
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-3">
            <div className="w-16 h-16 rounded-full bg-slate-850 border border-slate-750 flex items-center justify-center text-slate-300 font-bold text-xl shadow-inner font-display uppercase tracking-widest animate-pulse">
              {name.substring(0, 2)}
            </div>
            <div className="text-[11px] text-slate-500 font-medium">Camera is paused</div>
          </div>
        )}
      </div>

      {/* Floating Indicators Overlay */}
      <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between z-10 pointer-events-none gap-2">
        {/* Connection Type Indicator: Screen vs WebCam */}
        <div className="flex items-center gap-1.5 bg-slate-950/75 border border-slate-800 backdrop-blur-md px-2.5 py-1 rounded-lg text-[10px] font-semibold tracking-wide text-slate-300">
          {isScreen ? (
            <>
              <Monitor className="w-3 h-3 text-green-400" />
              <span>SHARED SCREEN</span>
            </>
          ) : (
            <>
              <UserSquare className="w-3.5 h-3.5" />
              <span>{name}</span>
            </>
          )}
        </div>

        {/* Dynamic Speech Indicator / Raised Hand signs */}
        <div className="flex items-center gap-1.5 pointer-events-none">
          {isHandRaised && (
            <div className="bg-amber-500 text-slate-950 p-1.5 rounded-lg border border-amber-400 animate-bounce shadow-md">
              <Hand className="w-4.5 h-4.5 fill-current" />
            </div>
          )}

          {isSpeaking && !isMuted && !isScreen && (
            <div className="bg-green-500/10 border border-green-500/20 backdrop-blur-md px-2 py-1.5 rounded-lg flex items-center gap-1">
              <span className="voice-wave voice-wave-1 w-0.5 max-h-4 bg-green-400 rounded-full" />
              <span className="voice-wave voice-wave-2 w-0.5 max-h-4 bg-green-400 rounded-full" />
              <span className="voice-wave voice-wave-3 w-0.5 max-h-3 bg-green-400 rounded-full" />
              <span className="voice-wave voice-wave-4 w-0.5 max-h-3 bg-green-400 rounded-full" />
            </div>
          )}
        </div>
      </div>

      {/* Bottom overlay: Name tag + mute statuses */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-center justify-between z-10 pointer-events-none">
        <span className="bg-slate-950/70 text-[10px] font-mono border border-slate-800/80 px-2 py-0.5 rounded text-slate-400">
          {isLocal ? "Local Stream" : "Remote Stream"}
        </span>

        {/* Audio Mute tag */}
        {!isScreen && (
          <div className={`p-1.5 rounded-lg backdrop-blur-md border ${
            isMuted
              ? "bg-rose-500/20 text-rose-400 border-rose-500/40"
              : "bg-slate-950/60 text-slate-300 border-slate-800"
          }`}>
            {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </div>
        )}
      </div>
    </div>
  );
};
export default VideoCard;
