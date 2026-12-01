import { useCallback, useEffect, useRef, useState } from 'react';
import type { DecodeResponse } from '../workers/decode.worker';

/** Longest side, in pixels, of the square handed to the decoder */
const MAX_DECODE_SIZE = 1080;

/**
 * Runs the camera and decodes the centre square of its frames on a pool of
 * workers. Frames that arrive while every worker is busy are dropped.
 */
export function useQrScanner(onBytes: (bytes: Uint8Array) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stopRef = useRef<() => void>(() => {});
  const onBytesRef = useRef(onBytes);
  onBytesRef.current = onBytes;

  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    stopRef.current();
    stopRef.current = () => {};
    setIsScanning(false);
  }, []);

  const start = useCallback(async () => {
    stop();
    setError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera requires HTTPS or localhost (secure context).');
      return;
    }

    let stopped = false;
    let stream: MediaStream | null = null;
    let cancelNextFrame = () => {};
    const workers: Worker[] = [];
    stopRef.current = () => {
      stopped = true;
      cancelNextFrame();
      stream?.getTracks().forEach((t) => t.stop());
      workers.forEach((w) => w.terminate());
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });
      // stop() may have run while the permission prompt was open
      if (stopped) { media.getTracks().forEach((t) => t.stop()); return; }
      stream = media;

      const video = videoRef.current!;
      video.srcObject = media;
      try { await video.play(); } catch { /* autoPlay handles it */ }
      if (stopped) return;

      const idle: Worker[] = [];
      const count = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
      for (let i = 0; i < count; i++) {
        const worker = new Worker(new URL('../workers/decode.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<DecodeResponse>) => {
          if (stopped) return;
          idle.push(worker);
          if (data.error) setError(`Decoder error: ${data.error}`);
          else if (data.bytes) onBytesRef.current(data.bytes);
        };
        worker.onerror = (e) => setError(`Decoder failed to load: ${e.message}`);
        workers.push(worker);
        idle.push(worker);
      }

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

      const capture = () => {
        const { videoWidth: vw, videoHeight: vh } = video;
        if (!vw || !vh || !idle.length) return;

        const crop = Math.min(vw, vh);
        const size = Math.min(crop, MAX_DECODE_SIZE);
        if (canvas.width !== size) canvas.width = canvas.height = size;

        ctx.drawImage(video, (vw - crop) / 2, (vh - crop) / 2, crop, crop, 0, 0, size, size);
        const image = ctx.getImageData(0, 0, size, size);
        idle.pop()!.postMessage(image, [image.data.buffer]);
      };

      // requestVideoFrameCallback fires once per new camera frame
      const perVideoFrame = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
      const schedule = () => {
        const tick = () => {
          if (stopped) return;
          capture();
          schedule();
        };
        if (perVideoFrame) {
          const id = video.requestVideoFrameCallback(tick);
          cancelNextFrame = () => video.cancelVideoFrameCallback(id);
        } else {
          const id = requestAnimationFrame(tick);
          cancelNextFrame = () => cancelAnimationFrame(id);
        }
      };
      schedule();
      setIsScanning(true);
    } catch (err) {
      if (stopped) return;
      stop();
      setError(err instanceof Error ? err.message : 'Unable to access camera.');
    }
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { videoRef, isScanning, error, start, stop };
}
