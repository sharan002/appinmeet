import React, { useState } from "react";
import { Mic, MicOff, Video, VideoOff, Monitor, MonitorOff, Hand, MessageSquare, PhoneOff, Circle, Check, ChevronDown, Award } from "lucide-react";

interface MeetingControlsProps {
  isMicEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
  showSidebar: boolean;
  isRecording: boolean;
  recordingDuration: number;
  isInstructor: boolean;
  audioDevices: MediaDeviceInfo[];
  selectedAudioDeviceId: string;
  micLevel: number;
  onToggleMic: () => void;
  onChangeAudioDevice: (deviceId: string) => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onToggleHand: () => void;
  onToggleSidebar: () => void;
  onToggleRecording: () => void;
  onLeaveMeeting: () => void;
}

export const MeetingControls: React.FC<MeetingControlsProps> = ({
  isMicEnabled,
  isVideoEnabled,
  isScreenSharing,
  isHandRaised,
  showSidebar,
  isRecording,
  recordingDuration,
  isInstructor,
  audioDevices,
  selectedAudioDeviceId,
  micLevel,
  onToggleMic,
  onChangeAudioDevice,
  onToggleCamera,
  onToggleScreenShare,
  onToggleHand,
  onToggleSidebar,
  onToggleRecording,
  onLeaveMeeting,
}) => {
  const [showRecordingTooltip, setShowRecordingTooltip] = useState(false);

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div className="bg-slate-950/95 border-t border-slate-800/80 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4 select-none relative" id="meeting-controls-bar">
      {/* Left side: Class Role details / Copy link shortcut */}
      <div className="flex items-center gap-2 text-xs text-slate-400 order-2 sm:order-1">
        <span className="bg-slate-900 border border-slate-800 px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1">
          Role: <span className={isInstructor ? "text-emerald-400 font-bold" : "text-sky-300 font-bold"}>
            {isInstructor ? "Instructor" : "Student"}
          </span>
        </span>
        {isInstructor && (
          <span className="hidden md:flex bg-emerald-950/45 border border-emerald-500/10 text-emerald-400 px-2.5 py-1 rounded-md text-[11px] items-center gap-1 font-mono">
            <Award className="w-3.5 h-3.5" /> Room Admin
          </span>
        )}
      </div>

      {/* Center: Major media sliders & controls */}
      <div className="flex items-center justify-center gap-4 order-1 sm:order-2">
        {/* Toggle Microphone */}
        <button
          onClick={onToggleMic}
          className={`relative group p-3.5 rounded-full border transition-all duration-300 transform active:scale-95 cursor-pointer flex items-center justify-center ${
            isMicEnabled
              ? "bg-slate-850 border-slate-700/60 hover:bg-slate-800 text-slate-200"
              : "bg-rose-600/20 text-rose-400 border-rose-600/30 hover:bg-rose-600/30"
          }`}
          title={isMicEnabled ? "Mute Microphone" : "Unmute Microphone"}
          id="control-mic-btn"
        >
          {isMicEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
        </button>

        {/* Toggle Video Camera */}
        <button
          onClick={onToggleCamera}
          className={`relative group p-3.5 rounded-full border transition-all duration-300 transform active:scale-95 cursor-pointer flex items-center justify-center ${
            isVideoEnabled
              ? "bg-slate-850 border-slate-700/60 hover:bg-slate-800 text-slate-200"
              : "bg-rose-600/20 text-rose-400 border-rose-600/30 hover:bg-rose-600/30"
          }`}
          title={isVideoEnabled ? "Disable Camera" : "Enable Camera"}
          id="control-camera-btn"
        >
          {isVideoEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>

        {/* Toggle Screen Sharing */}
        <button
          onClick={onToggleScreenShare}
          className={`relative group p-3.5 rounded-full border transition-all duration-300 transform active:scale-95 cursor-pointer flex items-center justify-center ${
            isScreenSharing
              ? "bg-green-600 border-green-500/20 hover:bg-green-550 text-white"
              : "bg-slate-850 border-slate-700/60 hover:bg-slate-800 text-slate-200 hover:border-slate-500"
          }`}
          title={isScreenSharing ? "Stop Screen Share" : "Share Entire Screen"}
          id="control-screen-btn"
        >
          {isScreenSharing ? <MonitorOff className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
        </button>

        {/* Toggle Hand Raised */}
        <button
          onClick={onToggleHand}
          className={`relative group p-3.5 rounded-full border transition-all duration-300 transform active:scale-95 cursor-pointer flex items-center justify-center ${
            isHandRaised
              ? "bg-amber-500 text-slate-950 border-amber-400 font-bold hover:bg-amber-400"
              : "bg-slate-850 border-slate-700/60 hover:bg-slate-800 text-slate-200 hover:border-slate-500"
          }`}
          title={isHandRaised ? "Lower Raised Hand" : "Raise Hand for Question"}
          id="control-hand-btn"
        >
          <Hand className={`w-5 h-5 ${isHandRaised ? "fill-current" : ""}`} />
        </button>

        {/* Dynamic Voice Recording Controls */}
        <button
          onClick={onToggleRecording}
          className={`relative p-3.5 rounded-full border transition-all duration-300 transform active:scale-95 cursor-pointer flex items-center justify-center ${
            isRecording
              ? "bg-red-650 border-red-500 hover:bg-red-600 text-white shadow-[0_0_15px_rgba(239,68,68,0.35)]"
              : "bg-slate-850 border-slate-700/60 hover:bg-slate-800 text-slate-200 hover:border-slate-500"
          }`}
          title={isRecording ? `Stop Audio Record (Duration ${formatDuration(recordingDuration)})` : "Record Classroom Voices"}
          id="control-record-btn"
        >
          <Circle className={`w-5 h-5 ${isRecording ? "fill-current animate-pulse text-red-100" : "text-rose-500"}`} />
        </button>

        {/* Leave Classroom (Red Button) */}
        <button
          onClick={onLeaveMeeting}
          className="p-3.5 rounded-full border border-rose-700 bg-rose-750 hover:bg-rose-600 text-white transition-all duration-300 transform active:scale-95 focus:outline-none cursor-pointer flex items-center justify-center shadow-[0_4px_12px_rgba(225,29,72,0.2)] hover:shadow-[0_4px_16px_rgba(225,29,72,0.35)]"
          title="Disconnect from Classroom"
          id="control-leave-btn"
        >
          <PhoneOff className="w-5 h-5 transition-transform" />
        </button>
      </div>

      {/* Right side: Chat Pane Indicator toggler */}
      <div className="flex items-center gap-3.5 order-3">
        <div className="hidden lg:flex items-center gap-2 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2 min-w-[260px]">
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            <select
              value={selectedAudioDeviceId}
              onChange={(e) => onChangeAudioDevice(e.target.value)}
              className="bg-transparent text-[11px] text-slate-300 focus:outline-none truncate cursor-pointer"
              title="Microphone input device"
              id="meeting-audio-device-select"
            >
              {audioDevices.length === 0 ? (
                <option value="">System default microphone</option>
              ) : (
                audioDevices.map((device, index) => (
                  <option key={device.deviceId || index} value={device.deviceId} className="bg-slate-950 text-slate-100">
                    {device.label || `Microphone ${index + 1}`}
                  </option>
                ))
              )}
            </select>
            <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  micLevel > 8 ? "bg-green-400" : "bg-slate-600"
                }`}
                style={{ width: `${Math.min(100, micLevel * 4)}%` }}
              />
            </div>
          </div>
        </div>

        <button
          onClick={onToggleSidebar}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition-all duration-200 cursor-pointer ${
            showSidebar
              ? "bg-slate-800 border-slate-700 text-green-400"
              : "bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          }`}
          id="control-sidebar-toggle-btn"
        >
          <MessageSquare className="w-4 h-4" />
          <span>Interactive Sidebar</span>
        </button>
      </div>
    </div>
  );
};
