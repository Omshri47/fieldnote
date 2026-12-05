import crypto from "node:crypto";
import type { DetectionMode, WeedDetectionBox } from "../cv/detector.js";

export type AsyncJobStatus = "queued" | "processing" | "completed" | "failed";

export interface BatchFrameInput {
  fileName: string;
  buffer: Buffer;
  mimetype: string;
  timestampSec?: number;
}

export interface BatchFrameResult {
  index: number;
  fileName: string;
  timestampSec?: number;
  detection_id: number;
  weed_count: number;
  crop_count: number;
  weed_to_crop_ratio: number;
  infestation_level: string;
  identified_weeds: string[];
  detections: WeedDetectionBox[];
  all_raw_detections: WeedDetectionBox[];
  result_url: string;
  original_url: string;
  report_url: string;
  image_width: number;
  image_height: number;
}

export interface AsyncDetectionJob {
  id: string;
  user_id: number;
  kind: "batch_images" | "video_frames";
  mode: DetectionMode;
  confidence: number;
  status: AsyncJobStatus;
  total_frames: number;
  processed_frames: number;
  progress_percent: number;
  total_weeds: number;
  total_crops: number;
  avg_weed_to_crop_ratio: number;
  peak_infestation: "Low" | "Moderate" | "High" | "Severe";
  frames: BatchFrameResult[];
  error?: string;
  created_at: string;
  updated_at: string;
}

const jobs = new Map<string, AsyncDetectionJob>();
const MAX_STORED_JOBS = 100;

const SEVERITY_RANK: Record<string, number> = {
  Low: 1,
  Moderate: 2,
  High: 3,
  Severe: 4,
};

export function enqueueAsyncDetectionJob(params: {
  userId: number;
  kind: "batch_images" | "video_frames";
  mode: DetectionMode;
  confidence: number;
  frames: BatchFrameInput[];
  processFrame: (frame: BatchFrameInput, index: number) => Promise<BatchFrameResult>;
}): AsyncDetectionJob {
  const id = `job_${crypto.randomBytes(8).toString("hex")}`;
  const now = new Date().toISOString();

  const job: AsyncDetectionJob = {
    id,
    user_id: params.userId,
    kind: params.kind,
    mode: params.mode,
    confidence: params.confidence,
    status: "queued",
    total_frames: params.frames.length,
    processed_frames: 0,
    progress_percent: 0,
    total_weeds: 0,
    total_crops: 0,
    avg_weed_to_crop_ratio: 0,
    peak_infestation: "Low",
    frames: [],
    created_at: now,
    updated_at: now,
  };

  jobs.set(id, job);
  if (jobs.size > MAX_STORED_JOBS) {
    const oldestKey = jobs.keys().next().value;
    if (oldestKey) jobs.delete(oldestKey);
  }

  // Non-blocking background frame-by-frame processing
  setImmediate(async () => {
    job.status = "processing";
    job.updated_at = new Date().toISOString();
    try {
      for (let i = 0; i < params.frames.length; i++) {
        const result = await params.processFrame(params.frames[i], i);
        job.frames.push(result);
        job.processed_frames = i + 1;
        job.progress_percent = Math.round(((i + 1) / Math.max(1, params.frames.length)) * 100);
        job.total_weeds += result.weed_count;
        job.total_crops += result.crop_count;
        job.avg_weed_to_crop_ratio =
          job.total_crops > 0
            ? Number((job.total_weeds / job.total_crops).toFixed(2))
            : Number(job.total_weeds.toFixed(2));
        if ((SEVERITY_RANK[result.infestation_level] || 1) > (SEVERITY_RANK[job.peak_infestation] || 1)) {
          job.peak_infestation = result.infestation_level as AsyncDetectionJob["peak_infestation"];
        }
        job.updated_at = new Date().toISOString();
        // Yield back to event loop between frames so server remains responsive
        await new Promise((resolve) => setImmediate(resolve));
      }
      job.status = "completed";
      job.progress_percent = 100;
      job.updated_at = new Date().toISOString();
    } catch (err) {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : "Batch processing failed.";
      job.updated_at = new Date().toISOString();
    }
  });

  return job;
}

export function getAsyncJobForUser(jobId: string, userId: number): AsyncDetectionJob | null {
  const job = jobs.get(jobId);
  if (!job || job.user_id !== userId) return null;
  return job;
}

export function listAsyncJobsForUser(userId: number): AsyncDetectionJob[] {
  return Array.from(jobs.values())
    .filter((j) => j.user_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 15);
}
