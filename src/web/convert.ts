// instagram-mcp/src/web/convert.ts
// Phones record in 4K and some apps save uncompressed sound. Instagram takes neither, so the video is made to fit here, on the person's own device.
// Loaded only when somebody adds a video.
// Limits: https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
import { BlobSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat, Output, QTFF, Quality } from "mediabunny";

const MB = 1024 * 1024;
const MAX_WIDTH = 1920;
const MAX_BITRATE = 25_000_000;

export interface Plan {
  width: number;
  height: number;
  bitrate: number;
  /** Only when the video has too many or too few pictures a second. */
  frameRate?: number;
  picture: boolean;
  sound: boolean;
}

const open = (file: Blob): Input => new Input({ source: new BlobSource(file), formats: [MP4, QTFF] });

/** What has to change before Instagram takes this video. Null when it is fine as it is. */
export async function check(file: Blob): Promise<Plan | null> {
  const input = open(file);
  try {
    const video = (await input.canRead()) ? await input.getPrimaryVideoTrack() : null;
    if (!video) return null;
    const audio = await input.getPrimaryAudioTrack();
    const [width, height, coded, codec, duration, stats] = await Promise.all([
      video.getDisplayWidth(), video.getDisplayHeight(), video.getCodedWidth(), video.getCodec(), input.computeDuration(), video.computePacketStats(600),
    ]);
    const rate = stats.averagePacketRate;
    // A video short enough for a Story has to fit the smaller limit of a Story too.
    const limit = (duration <= 60.5 ? 100 : 300) * MB;
    const slow = rate < 22.9;
    const fast = rate > 60.5;
    const picture = Math.max(width, coded) > MAX_WIDTH || !["avc", "hevc"].includes(codec ?? "") || slow || fast
      || file.size > limit || (file.size * 8) / duration > MAX_BITRATE;
    const sound = Boolean(audio) && ((await audio!.getCodec()) !== "aac" || (await audio!.getNumberOfChannels()) > 2 || (await audio!.getSampleRate()) > 48_000);
    if (!picture && !sound) return null;
    const scale = Math.min(1, MAX_WIDTH / Math.max(width, height), 1080 / Math.min(width, height));
    const even = (side: number): number => Math.max(2, Math.round((side * scale) / 2) * 2);
    return {
      width: even(width),
      height: even(height),
      bitrate: Math.round(Math.min(rate > 40 ? 14_000_000 : 10_000_000, (limit * 0.85 * 8) / duration)),
      frameRate: fast ? 60 : slow ? 30 : undefined,
      picture,
      sound,
    };
  } finally {
    input.dispose();
  }
}

/** Makes the MP4. Null when this browser can't. */
export async function convert(file: Blob, plan: Plan, signal: AbortSignal, onProgress: (done: number) => void): Promise<Blob | null> {
  const input = open(file);
  try {
    const target = new BufferTarget();
    const { width, height, frameRate, bitrate } = plan;
    const work = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }),
      tracks: "primary",
      showWarnings: false,
      // Copied as it is, without any loss, when only the sound has to change.
      video: plan.picture
        ? { codec: "avc", width, height, fit: "fill", frameRate, quality: new Quality({ bitrate, bitrateMode: "variable" }), allowTransformationMetadata: false, forceTranscode: true }
        : {},
      audio: plan.sound ? { codec: "aac", numberOfChannels: 2, sampleRate: 48_000, quality: new Quality({ bitrate: 128_000 }), forceTranscode: true } : {},
    });
    // A track that can't be converted would be missing without a word, for example a video without its sound.
    if (!work.isValid || work.discardedTracks.length) return null;
    work.onProgress = onProgress;
    const stop = (): void => void work.cancel();
    signal.addEventListener("abort", stop);
    try {
      await work.execute();
    } finally {
      signal.removeEventListener("abort", stop);
    }
    return new Blob([target.buffer!], { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}
