import React, { useState, useEffect } from "react";
import { Copy, Check, Users, Shield, Link, Circle, Clock } from "lucide-react";

interface MeetingHeaderProps {
  roomId: string;
  isInstructor: boolean;
  participantCount: number;
  isRecording: boolean;
  recordingDuration: number;
  userName: string;
}

export const MeetingHeader: React.FC<MeetingHeaderProps> = ({
  roomId,
  isInstructor,
  participantCount,
  isRecording,
  recordingDuration,
  userName,
}) => {
  const [copied, setCopied] = useState(false);
  const [time, setTime] = useState("");

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    };
    updateTime();
    const timerId = setInterval(updateTime, 1000);
    return () => clearInterval(timerId);
  }, []);

  const copyInviteLink = () => {
    const inviteUrl = `${window.location.origin}/?room=${roomId}`;
    navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatDuration = (seconds: number) => {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${min.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
  };

  return (
    <header className="flex flex-col md:flex-row items-stretch md:items-center justify-between bg-slate-900/80 backdrop-blur-md border-b border-slate-800 px-6 py-4 gap-4" id="meeting-header">
      {/* Left section: App Brand and Classroom Status */}
      <div className="flex items-center gap-3">
        <div className="px-3 py-1 bg-green-500/10 text-green-400 border border-green-500/20 rounded-md font-mono text-xs font-bold tracking-widest flex items-center gap-1.5 shadow-[0_0_15px_rgba(34,197,94,0.1)]">
          <Circle className="w-2.5 h-2.5 fill-current animate-pulse text-green-500" />
          CLASSROOM
        </div>
        <div className="h-5 w-[1px] bg-slate-800 hidden sm:block"></div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
          <h2 className="font-display font-semibold text-sm text-slate-100 flex items-center gap-1.5" id="classroom-meeting-id">
            ID: <span className="font-mono text-slate-300 select-all">{roomId}</span>
          </h2>
          <button
            onClick={copyInviteLink}
            className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-green-400 transition-colors bg-slate-800/50 hover:bg-slate-800 px-2 py-1 rounded border border-slate-700/50 cursor-pointer self-start"
            title="Copy classroom join link"
            id="copy-invite-btn"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-green-400" />
                Copied Link!
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Invitation
              </>
            )}
          </button>
        </div>
      </div>

      {/* Middle section: Rec Indicator */}
      {isRecording && (
        <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-1.5 rounded-full text-xs font-semibold animate-pulse shadow-lg self-center" id="recording-banner">
          <Circle className="w-2.5 h-2.5 fill-red-500 text-red-500" />
          <span>RECORDING AUDIO</span>
          <span className="font-mono ml-1.5 text-red-200 bg-red-950/40 px-2 py-0.5 rounded text-[11px]">{formatDuration(recordingDuration)}</span>
        </div>
      )}

      {/* Right section: Active state, clock, role tags */}
      <div className="flex items-center justify-end gap-3.5">
        <div className="flex items-center gap-2 text-xs text-slate-400 bg-slate-800/40 border border-slate-800/80 px-3 py-1.5 rounded-lg">
          <Users className="w-3.5 h-3.5 text-slate-400" />
          <span className="font-mono font-medium text-slate-200">{participantCount}</span>
          <span className="text-[11px] text-slate-500">present</span>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 bg-slate-800/40 border border-slate-800/80 px-3 py-1.5 rounded-lg">
          {isInstructor ? (
            <span className="flex items-center gap-1 text-emerald-400 font-semibold" id="instructor-indicator">
              <Shield className="w-3.5 h-3.5" />
              Instructor
            </span>
          ) : (
            <span className="text-slate-300 font-medium" id="student-indicator">Student</span>
          )}
          <span className="text-slate-500 bg-slate-800 px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wider font-semibold max-w-[80px] truncate" title={userName}>
            {userName}
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-1.5 text-slate-400 font-mono text-xs">
          <Clock className="w-3.5 h-3.5 text-slate-500" />
          <span>{time}</span>
        </div>
      </div>
    </header>
  );
};
