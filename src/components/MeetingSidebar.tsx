import React, { useState, useRef, useEffect } from "react";
import { MessageSquare, Users, Send, Mic, MicOff, Video, VideoOff, Monitor, Hand, Bell, Award } from "lucide-react";
import { Participant, ChatMessage } from "../types";

interface MeetingSidebarProps {
  participants: Participant[];
  messages: ChatMessage[];
  currentSocketId: string;
  isInstructor: boolean;
  onSendMessage: (text: string) => void;
  onMuteParticipant?: (socketId: string) => void;
  onStopScreenShare?: (socketId: string) => void;
}

export const MeetingSidebar: React.FC<MeetingSidebarProps> = ({
  participants,
  messages,
  currentSocketId,
  isInstructor,
  onSendMessage,
  onMuteParticipant,
  onStopScreenShare,
}) => {
  const [activeTab, setActiveTab] = useState<"chat" | "participants">("chat");
  const [messageText, setMessageText] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Auto scroll to latest chat messages
  useEffect(() => {
    if (activeTab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, activeTab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim()) return;
    onSendMessage(messageText);
    setMessageText("");
  };

  return (
    <aside className="w-full xl:w-96 flex flex-col bg-slate-900 border-t xl:border-t-0 xl:border-l border-slate-800 h-[450px] xl:h-[calc(100vh-73px)]" id="meeting-sidebar">
      {/* Sliding Tab Header */}
      <div className="flex border-b border-slate-850 p-2 gap-1 bg-slate-950/45">
        <button
          onClick={() => setActiveTab("chat")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-xs font-semibold tracking-wide transition-all duration-200 cursor-pointer ${
            activeTab === "chat"
              ? "bg-slate-800 text-green-400 border border-slate-700/50"
              : "text-slate-400 hover:text-slate-200 hover:bg-slate-850"
          }`}
          id="tab-chat-btn"
        >
          <MessageSquare className="w-4 h-4" />
          Class Chat
          {messages.length > 0 && (
            <span className="bg-green-500/20 text-green-400 border border-green-500/30 text-[10px] px-1.5 py-0.5 rounded-full font-mono">
              {messages.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("participants")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-xs font-semibold tracking-wide transition-all duration-200 cursor-pointer ${
            activeTab === "participants"
              ? "bg-slate-800 text-green-400 border border-slate-700/50"
              : "text-slate-400 hover:text-slate-200 hover:bg-slate-850"
          }`}
          id="tab-participants-btn"
        >
          <Users className="w-4 h-4" />
          Roster
          <span className="bg-slate-800 text-slate-300 text-[10px] px-1.5 py-0.5 rounded-full border border-slate-700/30 font-mono">
            {participants.length}
          </span>
        </button>
      </div>

      {/* Tab Panels */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab === "chat" ? (
          <div className="flex-1 flex flex-col justify-between overflow-hidden">
            {/* Messages Screen */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4" id="chat-messages-container">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
                  <MessageSquare className="w-10 h-10 stroke-[1.5] mb-2 text-slate-600" />
                  <p className="text-xs">Class discussions will appear here.</p>
                  <p className="text-[10px] text-slate-600 mt-1">Keep it professional and educational.</p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMe = msg.socketId === currentSocketId;
                  const isSystem = msg.isSystem;

                  if (isSystem) {
                    return (
                      <div
                        key={msg.id}
                        className="flex items-center justify-center gap-2 text-[11px] text-zinc-400 bg-slate-950/40 border border-slate-900 px-3 py-1.5 rounded-md text-center font-mono my-2"
                      >
                        <Bell className="w-3 h-3 text-emerald-500" />
                        <span>{msg.text}</span>
                      </div>
                    );
                  }

                  const senderPeer = participants.find(p => p.socketId === msg.socketId);
                  const isInstructorSender = senderPeer?.isInstructor || msg.sender === "System" || false;

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col max-w-[85%] ${isMe ? "ml-auto items-end" : "mr-auto items-start"}`}
                    >
                      <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
                        <span className={`text-[10px] font-semibold text-slate-400 ${isInstructorSender ? "text-emerald-400 flex items-center gap-1" : ""}`}>
                          {isInstructorSender && <Award className="w-2.5 h-2.5" />}
                          {msg.sender}
                        </span>
                        <span className="text-[9px] text-slate-500 font-mono">
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <div
                        className={`rounded-xl px-3.5 py-2 text-xs leading-relaxed break-words border ${
                          isMe
                            ? "bg-green-600 border-green-500/20 text-white font-medium shadow-[0_4px_12px_rgba(22,163,74,0.15)] rounded-tr-none"
                            : isInstructorSender
                            ? "bg-emerald-950/40 border-emerald-500/20 text-emerald-100 rounded-tl-none"
                            : "bg-slate-800 border-slate-700/50 text-slate-200 rounded-tl-none"
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Chat Send Input Bar */}
            <form onSubmit={handleSubmit} className="p-3 border-t border-slate-800/80 bg-slate-950/50 flex gap-2" id="chat-input-form">
              <input
                type="text"
                placeholder="Ask classroom or message students..."
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="flex-1 bg-slate-900 border border-slate-800 focus:border-green-500/40 focus:outline-none rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 transition-colors font-sans"
                id="chat-text-input"
              />
              <button
                type="submit"
                disabled={!messageText.trim()}
                className="flex items-center justify-center p-2 rounded-lg bg-green-600 hover:bg-green-500 disabled:bg-slate-800 disabled:text-slate-600 text-white transition-colors cursor-pointer"
                id="chat-send-submit"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        ) : (
          /* Participants List Panel */
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5" id="participants-container">
            {participants.map((person) => {
              const isMe = person.socketId === currentSocketId;
              return (
                <div
                  key={person.socketId}
                  className="flex items-center justify-between p-3 rounded-lg border border-slate-800/60 bg-slate-850/40 hover:bg-slate-850/70 hover:border-slate-800 transition-all text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold font-display tracking-wider text-sm ${
                        person.isInstructor
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-semibold"
                          : "bg-slate-800 text-slate-300 border border-slate-700/50"
                      }`}>
                        {person.name.substring(0, 2).toUpperCase()}
                      </div>
                    </div>

                    <div className="flex flex-col min-w-0">
                      <span className="font-semibold text-slate-100 flex items-center gap-1 truncate text-xs">
                        {person.name} {isMe && <span className="text-[10px] text-green-400 font-mono font-normal">(Me)</span>}
                        {person.isInstructor && (
                          <span className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[9px] px-1.5 py-0.2 rounded font-mono font-medium scale-90 origin-left">
                            Instr.
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[9px] text-slate-500 truncate mt-0.5">ID: {person.socketId.substring(0, 6)}...</span>
                    </div>
                  </div>

                  {/* Right: Mute controls and hand indicators */}
                  <div className="flex items-center gap-2 shrink-0">
                    {/* Hand raised status */}
                    {person.isHandRaised && (
                      <div className="bg-amber-500/20 text-amber-400 border border-amber-500/30 p-1 rounded-md animate-bounce" title="Hand Raised">
                        <Hand className="w-3.5 h-3.5 fill-current" />
                      </div>
                    )}
                    {/* Screen Sharing Status */}
                    {person.isScreenSharing && (
                      <div className="bg-sky-500/10 text-sky-400 border border-sky-500/20 p-1 rounded-md" title="Sharing screen">
                        <Monitor className="w-3.5 h-3.5" />
                      </div>
                    )}
                    {/* Camera Status */}
                    <div className={person.isVideoEnabled ? "text-slate-400 bg-slate-800/50 p-1 rounded" : "text-rose-400 bg-rose-500/10 p-1 rounded"}>
                      {person.isVideoEnabled ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                    </div>
                    {/* Microphone Status */}
                    <div className={person.isMicEnabled ? "text-slate-400 bg-slate-800/50 p-1 rounded" : "text-rose-400 bg-rose-500/10 p-1 rounded"}>
                      {person.isMicEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    </div>

                    {/* Admin Actions: Allow instructors to mute other students */}
                    {isInstructor && !isMe && !person.isInstructor && (
                      <div className="flex items-center gap-1 ml-1 pl-1 border-l border-slate-800">
                        {person.isMicEnabled && onMuteParticipant && (
                          <button
                            onClick={() => onMuteParticipant(person.socketId)}
                            className="bg-rose-600/20 hover:bg-rose-600/30 text-rose-400 border border-rose-600/30 p-1 rounded-md cursor-pointer text-[10px] font-semibold flex items-center gap-0.5 hover:shadow-[0_0_12px_rgba(239,68,68,0.2)] transition-all"
                            title="Force Mute Student Audio"
                          >
                            <MicOff className="w-3 h-3" />
                            <span>Mute</span>
                          </button>
                        )}
                        {person.isScreenSharing && onStopScreenShare && (
                          <button
                            onClick={() => onStopScreenShare(person.socketId)}
                            className="bg-amber-600/20 hover:bg-amber-600/30 text-amber-400 border border-amber-600/30 p-1 rounded-md cursor-pointer text-[10px] font-semibold flex items-center gap-0.5"
                            title="Force Stop Screen Share"
                          >
                            <Monitor className="w-3 h-3" />
                            <span>Stop</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
