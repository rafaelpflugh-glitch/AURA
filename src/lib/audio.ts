function floatTo16BitPcm(input: Float32Array, inputSampleRate: number, targetSampleRate = 16000): Int16Array {
  if (inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.floor(input.length / ratio);
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const idx = Math.floor(i * ratio);
    const s = Math.max(-1, Math.min(1, input[idx]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

import type { MeetingAudioSource } from '../types';

const PREFERRED_MIC_KEY = 'aura_preferred_mic_id';

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  isExternalHint: boolean;
}

export function getSavedMicDeviceId(): string {
  return localStorage.getItem(PREFERRED_MIC_KEY) || '';
}

export function setSavedMicDeviceId(deviceId: string): void {
  if (deviceId) {
    localStorage.setItem(PREFERRED_MIC_KEY, deviceId);
  } else {
    localStorage.removeItem(PREFERRED_MIC_KEY);
  }
}

export async function listAudioInputDevices(requestPermissionIfEmpty = false): Promise<AudioDeviceOption[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];

  let devices = await navigator.mediaDevices.enumerateDevices();
  let inputs = devices.filter((d) => d.kind === 'audioinput');

  const hasLabels = inputs.some((d) => d.label && d.label.trim().length > 0);
  if (requestPermissionIfEmpty && !hasLabels && navigator.mediaDevices.getUserMedia) {
    const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    tempStream.getTracks().forEach((t) => t.stop());
    devices = await navigator.mediaDevices.enumerateDevices();
    inputs = devices.filter((d) => d.kind === 'audioinput');
  }

  return inputs.map((d, idx) => {
    const label = d.label?.trim() || `Microfone ${idx + 1}`;
    const lower = label.toLowerCase();
    const isExternalHint =
      lower.includes('usb') ||
      lower.includes('conference') ||
      lower.includes('jabra') ||
      lower.includes('poly') ||
      lower.includes('logitech') ||
      lower.includes('bluetooth') ||
      lower.includes('speakerphone') ||
      lower.includes('external') ||
      lower.includes('sala');
    return {
      deviceId: d.deviceId,
      label,
      isExternalHint,
    };
  });
}

function buildAudioConstraints(sourceMode: MeetingAudioSource, deviceId?: string): MediaTrackConstraints {
  const base: MediaTrackConstraints =
    sourceMode === 'room_mic'
      ? {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
        }
      : {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };

  if (deviceId) {
    base.deviceId = { exact: deviceId };
  }
  return base;
}

export async function createMixedAudioStream(
  sourceMode: MeetingAudioSource,
  options?: { deviceId?: string }
): Promise<{
  stream: MediaStream;
  cleanup: () => void;
}> {
  let micStream: MediaStream;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: buildAudioConstraints(sourceMode, options?.deviceId),
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (options?.deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: buildAudioConstraints(sourceMode),
      });
    } else {
      throw err;
    }
  }

  if (sourceMode === 'mic' || sourceMode === 'room_mic') {
    return {
      stream: micStream,
      cleanup: () => micStream.getTracks().forEach((t) => t.stop()),
    };
  }

  // System/Tab audio + Mic mixed into one destination stream
  const displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: true,
  });

  const audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();

  const micSource = audioCtx.createMediaStreamSource(micStream);
  micSource.connect(dest);

  const displayAudioTracks = displayStream.getAudioTracks();
  if (displayAudioTracks.length > 0) {
    const sysStream = new MediaStream(displayAudioTracks);
    const sysSource = audioCtx.createMediaStreamSource(sysStream);
    sysSource.connect(dest);
  }

  // Keep video alive while Chrome shares tab audio; cleaned up together on stop.
  return {
    stream: dest.stream,
    cleanup: () => {
      micStream.getTracks().forEach((t) => t.stop());
      displayStream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
    },
  };
}

export class PcmCapture {
  private audioCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private cleanupStream: (() => void) | null = null;

  async start(opts: {
    sourceMode: MeetingAudioSource;
    deviceId?: string;
    existingStream?: MediaStream;
    onPcmChunk: (base64Pcm16: string, rmsLevel: number) => void;
  }): Promise<void> {
    let stream = opts.existingStream;
    if (!stream) {
      const mixed = await createMixedAudioStream(opts.sourceMode, { deviceId: opts.deviceId });
      stream = mixed.stream;
      this.cleanupStream = mixed.cleanup;
    }

    this.audioCtx = new AudioContext();
    this.sourceNode = this.audioCtx.createMediaStreamSource(stream);
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);

    const silentGain = this.audioCtx.createGain();
    silentGain.gain.value = 0;

    this.processor.onaudioprocess = (ev) => {
      const input = ev.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < input.length; i++) {
        sum += input[i] * input[i];
      }
      const rms = Math.sqrt(sum / input.length);
      const pcm16 = floatTo16BitPcm(input, this.audioCtx!.sampleRate, 16000);
      const b64 = arrayBufferToBase64(pcm16.buffer as ArrayBuffer);
      opts.onPcmChunk(b64, rms);
    };

    this.sourceNode.connect(this.processor);
    this.processor.connect(silentGain);
    silentGain.connect(this.audioCtx.destination);
  }

  stop(): void {
    try {
      this.processor?.disconnect();
      this.sourceNode?.disconnect();
      this.audioCtx?.close().catch(() => {});
    } finally {
      this.cleanupStream?.();
      this.processor = null;
      this.sourceNode = null;
      this.audioCtx = null;
      this.cleanupStream = null;
    }
  }
}

export class PcmPlayer {
  private audioCtx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();

  private ensureContext(): AudioContext {
    if (!this.audioCtx) {
      this.audioCtx = new AudioContext({ sampleRate: 24000 });
      this.nextStartTime = this.audioCtx.currentTime;
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  enqueueBase64Pcm24k(base64: string): void {
    const ctx = this.ensureContext();
    const bytes = base64ToUint8Array(base64);
    const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 0x8000;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, this.nextStartTime);
    src.start(startAt);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
    };
  }

  interrupt(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.audioCtx) {
      this.nextStartTime = this.audioCtx.currentTime;
    }
  }

  close(): void {
    this.interrupt();
    this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
  }
}

export class MicLevelTester {
  private capture = new PcmCapture();

  async start(deviceId: string | undefined, sourceMode: MeetingAudioSource, onLevel: (level: number) => void): Promise<void> {
    await this.capture.start({
      sourceMode: sourceMode === 'meeting_pc' ? 'mic' : sourceMode,
      deviceId: deviceId || undefined,
      onPcmChunk: (_b64, rms) => {
        onLevel(Math.min(1, rms * 10));
      },
    });
  }

  stop(): void {
    this.capture.stop();
  }
}
