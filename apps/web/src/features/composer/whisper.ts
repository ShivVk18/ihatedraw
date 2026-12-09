"use client";

/**
 * Browser-side speech-to-text powered by OpenAI Whisper Large v3 Turbo
 * (`onnx-community/whisper-large-v3-turbo` via `@huggingface/transformers`).
 * Supports Hinglish, Hindi, and English directly in the browser with WebGPU/WASM
 * and caches model weights in Browser Cache Storage.
 */

export const WHISPER_MODEL_ID = "onnx-community/whisper-large-v3-turbo";
const READY_STORAGE_KEY = "sketchdoc_whisper_turbo_cached";

export type WhisperLanguageMode = "auto" | "hi" | "en";

export type WhisperModelState =
  | "unloaded"
  | "downloading"
  | "ready"
  | "error";

export interface WhisperDownloadProgress {
  progress: number; // 0..100
  file?: string;
  status?: string;
}

type AsrPipeline = (
  audio: Float32Array,
  options?: {
    task?: "transcribe" | "translate";
    language?: string;
    return_timestamps?: boolean;
    chunk_length_s?: number;
    stride_length_s?: number;
  },
) => Promise<{ text: string } | Array<{ text: string }>>;

let cachedPipeline: AsrPipeline | null = null;
let loadPromise: Promise<AsrPipeline> | null = null;

export function isWhisperCachedHint(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(READY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function isWhisperLoaded(): boolean {
  return cachedPipeline !== null;
}

async function detectWebGpu(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("gpu" in navigator)) return false;
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export async function loadWhisperModel(
  onProgress?: (info: WhisperDownloadProgress) => void,
): Promise<AsrPipeline> {
  if (cachedPipeline) return cachedPipeline;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    env.allowLocalModels = false;
    env.useBrowserCache = true;

    const hasWebGpu = await detectWebGpu();
    const fileProgress = new Map<string, { loaded: number; total: number }>();

    const handleProgress = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const ev = raw as {
        status?: string;
        file?: string;
        progress?: number;
        loaded?: number;
        total?: number;
      };
      if (ev.file && typeof ev.loaded === "number" && typeof ev.total === "number" && ev.total > 0) {
        fileProgress.set(ev.file, { loaded: ev.loaded, total: ev.total });
        let loadedSum = 0;
        let totalSum = 0;
        for (const v of fileProgress.values()) {
          loadedSum += v.loaded;
          totalSum += v.total;
        }
        const pct = totalSum > 0 ? Math.min(100, Math.round((loadedSum / totalSum) * 100)) : 0;
        onProgress?.({ progress: pct, file: ev.file, status: ev.status });
      } else if (typeof ev.progress === "number") {
        onProgress?.({
          progress: Math.min(100, Math.round(ev.progress)),
          file: ev.file,
          status: ev.status,
        });
      }
    };

    let asr: unknown;
    try {
      asr = await pipeline("automatic-speech-recognition", WHISPER_MODEL_ID, {
        device: hasWebGpu ? "webgpu" : "wasm",
        dtype: {
          encoder_model: hasWebGpu ? "fp16" : "q8",
          decoder_model_merged: "q4",
        },
        progress_callback: handleProgress,
      });
    } catch {
      // Fallback to quantized WASM if WebGPU fails on this device
      asr = await pipeline("automatic-speech-recognition", WHISPER_MODEL_ID, {
        device: "wasm",
        dtype: "q8",
        progress_callback: handleProgress,
      });
    }

    cachedPipeline = asr as AsrPipeline;
    try {
      window.localStorage.setItem(READY_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
    onProgress?.({ progress: 100, status: "ready" });
    return cachedPipeline;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });

  return loadPromise;
}

/**
 * Decodes recorded microphone audio (WebM/MP4/WAV) and resamples to 16 kHz mono
 * Float32Array required by Whisper.
 */
export async function decodeAudioTo16kMono(blob: Blob): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function transcribeWithWhisper(
  blob: Blob,
  language: WhisperLanguageMode = "auto",
): Promise<string> {
  const asr = await loadWhisperModel();
  const audio = await decodeAudioTo16kMono(blob);
  const out = await asr(audio, {
    task: "transcribe",
    ...(language !== "auto" ? { language } : {}),
    return_timestamps: false,
    chunk_length_s: 30,
    stride_length_s: 5,
  });
  const text = Array.isArray(out) ? out.map((c) => c.text).join(" ") : out.text;
  return text.trim();
}
