export class ClassroomAudioRecorder {
  private audioContext: AudioContext | null = null;
  private destNode: MediaStreamAudioDestinationNode | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private localSource: MediaStreamAudioSourceNode | null = null;
  private remoteSources: Map<string, MediaStreamAudioSourceNode> = new Map();
  private startTime: number = 0;
  private hasVideoTrack: boolean = false;

  constructor() {}

  private async initContext(): Promise<void> {
    if (!this.audioContext) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.audioContext = new AudioCtx();
      this.destNode = this.audioContext.createMediaStreamDestination();
    }
    // Must await resume() — it returns a Promise; not awaiting it means recording
    // starts while the context is still suspended, producing silent output.
    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }
  }

  public async startRecording(
    localStream: MediaStream | null,
    remoteStreams: Map<string, MediaStream>,
    activeScreenStream: MediaStream | null = null
  ): Promise<boolean> {
    try {
      await this.initContext();
      if (!this.audioContext || !this.destNode) return false;

      this.audioChunks = [];
      this.startTime = Date.now();
      this.hasVideoTrack = false;

      // Mix local microphone audio
      if (localStream && localStream.getAudioTracks().length > 0) {
        try {
          const source = this.audioContext.createMediaStreamSource(localStream);
          source.connect(this.destNode);
          this.localSource = source;
        } catch (e) {
          console.error("Failed to connect local mic to recorder mixer:", e);
        }
      }

      // Mix remote participant audios
      remoteStreams.forEach((stream, socketId) => {
        if (stream && stream.getAudioTracks().length > 0) {
          try {
            const source = this.audioContext!.createMediaStreamSource(stream);
            source.connect(this.destNode!);
            this.remoteSources.set(socketId, source);
          } catch (e) {
            console.error(`Failed to connect remote socket ${socketId} to mixer:`, e);
          }
        }
      });

      // Prepare recording media stream (mix in video if active screen share is supplied)
      let streamToRecord: MediaStream = this.destNode.stream;
      const videoTracks = activeScreenStream ? activeScreenStream.getVideoTracks() : [];
      
      if (videoTracks.length > 0) {
        this.hasVideoTrack = true;
        const combinedStream = new MediaStream();
        // Add the video track from the screenshare
        combinedStream.addTrack(videoTracks[0]);
        // Add the mixed audio track
        const outAudioTracks = this.destNode.stream.getAudioTracks();
        if (outAudioTracks.length > 0) {
          combinedStream.addTrack(outAudioTracks[0]);
        }
        streamToRecord = combinedStream;
      }

      // Select encoding format depending on type
      let options: MediaRecorderOptions = {};
      if (this.hasVideoTrack) {
        options = { mimeType: "video/webm;codecs=vp9,opus" };
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
          options = { mimeType: "video/webm;codecs=vp8,opus" };
        }
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
          options = { mimeType: "video/webm" };
        }
      } else {
        options = { mimeType: "audio/webm;codecs=opus" };
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
          options = { mimeType: "audio/ogg;codecs=opus" };
        }
      }
      if (options.mimeType && !MediaRecorder.isTypeSupported(options.mimeType)) {
        options = {};
      }

      this.mediaRecorder = new MediaRecorder(streamToRecord, options);

      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          this.audioChunks.push(event.data);
        }
      };

      this.mediaRecorder.start(1000);
      return true;
    } catch (err) {
      console.error("Recording initialization crash:", err);
      return false;
    }
  }


  // Handle dynamic additions who join mid-session
  public updateRemoteStreams(remoteStreams: Map<string, MediaStream>) {
    if (!this.audioContext || !this.destNode) return;

    remoteStreams.forEach((stream, socketId) => {
      if (stream && stream.getAudioTracks().length > 0 && !this.remoteSources.has(socketId)) {
        try {
          const source = this.audioContext!.createMediaStreamSource(stream);
          source.connect(this.destNode!);
          this.remoteSources.set(socketId, source);
        } catch (e) {
          console.warn(`Dynamic track source connection warning for ${socketId}:`, e);
        }
      }
    });
  }

  public updateLocalStream(localStream: MediaStream | null) {
    if (!this.audioContext || !this.destNode) return;

    if (this.localSource) {
      try {
        this.localSource.disconnect();
      } catch (e) {}
      this.localSource = null;
    }

    if (localStream && localStream.getAudioTracks().length > 0) {
      try {
        const source = this.audioContext.createMediaStreamSource(localStream);
        source.connect(this.destNode);
        this.localSource = source;
      } catch (e) {
        console.warn("Could not update local mic source for recorder:", e);
      }
    }
  }

  // Handle peer leave
  public removeRemoteStream(socketId: string) {
    const source = this.remoteSources.get(socketId);
    if (source) {
      try {
        source.disconnect();
      } catch (e) {}
      this.remoteSources.delete(socketId);
    }
  }

  public stopRecording(): Promise<{ blob: Blob; durationSec: number; recordingType: "video" | "audio" } | null> {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === "inactive") {
        resolve(null);
        return;
      }

      this.mediaRecorder.onstop = () => {
        const durationSec = Math.round((Date.now() - this.startTime) / 1000);
        const mimeType = this.mediaRecorder?.mimeType || (this.hasVideoTrack ? "video/webm" : "audio/webm");
        const combinedBlob = new Blob(this.audioChunks, { type: mimeType });
        const recordingType: "video" | "audio" = this.hasVideoTrack ? "video" : "audio";

        // Cleanup
        if (this.localSource) {
          try {
            this.localSource.disconnect();
          } catch (e) {}
          this.localSource = null;
        }

        this.remoteSources.forEach((source) => {
          try {
            source.disconnect();
          } catch (e) {}
        });
        this.remoteSources.clear();

        resolve({ blob: combinedBlob, durationSec, recordingType });
      };

      this.mediaRecorder.stop();
    });
  }
}
export const classroomRecorder = new ClassroomAudioRecorder();
