import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Card, Button, Progress, Space, Typography, Row, Col,
  Tag, Statistic, Alert, Popconfirm, Result,
} from 'antd';
import {
  SyncOutlined, DownloadOutlined, DeleteOutlined,
  FileTextOutlined, AppstoreOutlined, ScanOutlined, CheckCircleOutlined,
} from '@ant-design/icons';
import jsQR from 'jsqr';
import {
  parseQRFramePayload,
  decodeChunkData,
  downloadReassembledFile,
  formatBytes,
} from '../utils/chunker';
import { ChunkMatrix } from './ChunkMatrix';

const { Title, Text } = Typography;

// jsQR decode resolution cap — ~9× faster than full 1080p, still reliable for v1-20
const DECODE_W = 640;

export const ReceiverModule: React.FC = () => {
  // ── Transfer state ───────────────────────────────────────────────────────
  const [sessionId, setSessionId]     = useState<string | null>(null);
  const [fileName, setFileName]       = useState<string>('received_file');
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [chunksMap, setChunksMap]     = useState<Map<number, Uint8Array>>(new Map());
  const [isComplete, setIsComplete]   = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);

  // ── Optical performance counters ─────────────────────────────────────────
  const [totalScans, setTotalScans]       = useState<number>(0);
  const [uniqueDecodes, setUniqueDecodes] = useState<number>(0);

  // ── Camera state ─────────────────────────────────────────────────────────
  const [isScanning, setIsScanning]   = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // ── Refs ─────────────────────────────────────────────────────────────────
  const videoRef    = useRef<HTMLVideoElement>(null);
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const ctxRef      = useRef<CanvasRenderingContext2D | null>(null); // cached context
  const rafRef      = useRef<number | null>(null);
  const streamRef   = useRef<MediaStream | null>(null);

  // Ref-copies of mutable state so rAF closure never goes stale
  const chunksRef   = useRef<Map<number, Uint8Array>>(new Map());
  const sessionRef  = useRef<string | null>(null);
  const completeRef = useRef<boolean>(false);

  useEffect(() => { chunksRef.current  = chunksMap;   }, [chunksMap]);
  useEffect(() => { sessionRef.current = sessionId;   }, [sessionId]);
  useEffect(() => { completeRef.current = isComplete; }, [isComplete]);

  // ── jsQR decode loop ─────────────────────────────────────────────────────
  //
  // Runs on EVERY camera frame via requestAnimationFrame.
  // Canvas is scaled to max DECODE_W px wide → ~9× faster than 1080p decode.
  // Context is created once and cached to avoid repeated getContext() overhead.
  //
  const tickDecode = useCallback(() => {
    if (completeRef.current) return;

    const video  = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas || video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA) {
      rafRef.current = requestAnimationFrame(tickDecode);
      return;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw === 0 || vh === 0) {
      rafRef.current = requestAnimationFrame(tickDecode);
      return;
    }

    // Downscale to max DECODE_W — only resize canvas when dimensions change
    const scale = Math.min(1, DECODE_W / vw);
    const dw = Math.round(vw * scale);
    const dh = Math.round(vh * scale);

    if (canvas.width !== dw || canvas.height !== dh) {
      canvas.width  = dw;
      canvas.height = dh;
      ctxRef.current = canvas.getContext('2d', { willReadFrequently: true });
    }

    const ctx = ctxRef.current;
    if (!ctx) { rafRef.current = requestAnimationFrame(tickDecode); return; }

    ctx.drawImage(video, 0, 0, dw, dh);
    const imageData = ctx.getImageData(0, 0, dw, dh);

    // inversionAttempts:'dontInvert' — QR is black-on-white, saves ~50% jsQR work
    const code = jsQR(imageData.data, dw, dh, { inversionAttempts: 'dontInvert' });

    if (code?.data) {
      setTotalScans((n) => n + 1);
      const parsed = parseQRFramePayload(code.data);

      if (parsed) {
        const { sid, seq, total, fn, data } = parsed;

        // Session change? Reset state atomically via refs first
        if (sessionRef.current && sessionRef.current !== sid) {
          sessionRef.current  = sid;
          chunksRef.current   = new Map();
          completeRef.current = false;
          setSessionId(sid);
          setChunksMap(new Map());
          setTotalChunks(0);
          setFileName('received_file');
          setIsComplete(false);
          setTotalScans(0);
          setUniqueDecodes(0);
        } else if (!sessionRef.current) {
          sessionRef.current = sid;
          setSessionId(sid);
        }

        // Capture filename from first frame
        if (fn) setFileName(fn);
        setTotalChunks(total);

        // Store new chunk only (ignore duplicates without Map copy)
        if (!chunksRef.current.has(seq)) {
          const bytes = decodeChunkData(parsed); // handles both base45 & base64
          const updated = new Map(chunksRef.current);
          updated.set(seq, bytes);
          chunksRef.current = updated;
          setChunksMap(updated);
          setUniqueDecodes((n) => n + 1);

          if (updated.size === total && total > 0) {
            completeRef.current = true;
            setIsComplete(true);
            stopCamera();
            return; // done — no more rAF
          }
        }
      }
    }

    rafRef.current = requestAnimationFrame(tickDecode);
  }, []); // empty deps — all state accessed via refs

  // ── Camera start / stop ──────────────────────────────────────────────────
  const startCamera = useCallback(async () => {
    setCameraError(null);
    setIsScanning(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera requires HTTPS or localhost (secure context).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' }, // prefer rear camera
          width:  { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try { await videoRef.current.play(); } catch { /* autoPlay handles it */ }
      }

      setIsScanning(true);
      rafRef.current = requestAnimationFrame(tickDecode);
    } catch (err: any) {
      console.error('Camera error:', err);
      setCameraError(err?.message ?? 'Unable to access camera.');
    }
  }, [tickDecode]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsScanning(false);
  }, []);

  // Auto-start camera on mount
  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Download ─────────────────────────────────────────────────────────────
  const handleDownload = async () => {
    if (!chunksMap.size) return;
    setIsDownloading(true);
    try {
      await downloadReassembledFile(chunksMap, fileName);
    } finally {
      setIsDownloading(false);
    }
  };

  // ── Reset ─────────────────────────────────────────────────────────────────
  const handleReset = () => {
    stopCamera();
    const fresh = new Map<number, Uint8Array>();
    chunksRef.current   = fresh;
    sessionRef.current  = null;
    completeRef.current = false;
    setSessionId(null);
    setFileName('received_file');
    setTotalChunks(0);
    setChunksMap(fresh);
    setIsComplete(false);
    setTotalScans(0);
    setUniqueDecodes(0);
    startCamera();
  };

  // ── Derived values ────────────────────────────────────────────────────────
  const receivedCount = chunksMap.size;
  const percent = totalChunks > 0 ? Math.round((receivedCount / totalChunks) * 100) : 0;
  const hitRate = totalScans > 0 ? Math.round((uniqueDecodes / totalScans) * 100) : 0;

  let receivedBytes = 0;
  for (const c of chunksMap.values()) receivedBytes += c.length;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 12px', boxSizing: 'border-box' }}>

      {/* Hidden canvas — jsQR reads from this, NOT the video element directly */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />

      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <Title level={3} style={{ color: '#fff', margin: 0 }}>Receiver Module</Title>
          <Text style={{ color: '#94a3b8', fontSize: 13 }}>
            jsQR · 640px canvas · Base45 alphanumeric · EC=L
          </Text>
        </div>

        <Space wrap>
          {isComplete && (
            <Tag color="green" icon={<CheckCircleOutlined />}
              style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13, fontWeight: 700 }}>
              Transfer Complete
            </Tag>
          )}
          {!isComplete && isScanning && (
            <Tag color="processing" icon={<SyncOutlined spin />}
              style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13 }}>
              Scanning Active
            </Tag>
          )}
          {sessionId && (
            <Popconfirm
              title="Reset session?"
              description="Clears all collected chunks."
              onConfirm={handleReset}
              okText="Reset"
              cancelText="Cancel"
            >
              <Button danger icon={<DeleteOutlined />} style={{ borderRadius: 10 }}>Reset</Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      {cameraError && (
        <Alert
          type="error"
          message="Camera Error"
          description={cameraError}
          showIcon
          style={{ marginBottom: 16, borderRadius: 12 }}
          action={<Button size="small" type="primary" onClick={startCamera}>Retry</Button>}
        />
      )}

      {/* ── Completion banner OR live camera feed ────────────────────────── */}
      {isComplete ? (
        <Card className="glass-card pulse-badge"
          style={{ marginBottom: 20, textAlign: 'center', padding: 20, borderColor: '#10b981' }}>
          <Result
            status="success"
            title={<span style={{ color: '#fff', fontSize: 22, fontWeight: 800 }}>
              All {totalChunks} chunks received!
            </span>}
            subTitle={<span style={{ color: '#94a3b8', fontSize: 13 }}>
              {formatBytes(receivedBytes)} compressed · file: <strong style={{ color: '#fff' }}>{fileName}</strong>
              <br />
              <span style={{ color: '#64748b', fontSize: 11 }}>
                Hit rate: {hitRate}% ({uniqueDecodes} new / {totalScans} scanned)
              </span>
            </span>}
            extra={[
              <Button
                key="dl"
                type="primary"
                size="large"
                icon={<DownloadOutlined />}
                loading={isDownloading}
                onClick={handleDownload}
                style={{
                  borderRadius: 12, height: 48, padding: '0 32px', fontSize: 16, fontWeight: 700,
                  background: 'linear-gradient(135deg, #10b981 0%, #06b6d4 100%)',
                  border: 'none', boxShadow: '0 8px 24px rgba(16,185,129,0.4)',
                }}
              >
                Save &ldquo;{fileName}&rdquo;
              </Button>,
            ]}
          />
        </Card>
      ) : (
        /* ── Live camera feed (hides automatically on completion) ────────── */
        <Card className="glass-card" style={{ padding: 12, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
              <ScanOutlined style={{ marginRight: 6, color: '#1677ff' }} /> Camera — Live Decode
            </Title>
            <Space size={6}>
              {totalScans > 0 && (
                <Tag color={hitRate >= 50 ? 'success' : 'warning'} style={{ borderRadius: 8 }}>
                  {hitRate}% hit rate
                </Tag>
              )}
              <Tag color="cyan" style={{ borderRadius: 8 }}>
                {sessionId ? `Session: ${sessionId}` : 'Point camera at Sender QR'}
              </Tag>
            </Space>
          </div>

          <div style={{
            position: 'relative', width: '100%', height: 280,
            background: '#000', borderRadius: 16, overflow: 'hidden',
          }}>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
            <div className="viewfinder-target-box">
              <div className="viewfinder-corner corner-tl" />
              <div className="viewfinder-corner corner-tr" />
              <div className="viewfinder-corner corner-bl" />
              <div className="viewfinder-corner corner-br" />
              <div className="laser-line" />
            </div>
          </div>
        </Card>
      )}

      {/* ── Progress & stats ─────────────────────────────────────────────── */}
      {sessionId && (
        <Card className="glass-card" style={{ marginBottom: 20 }}>
          <div style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                Session <code>{sessionId}</code>
                {fileName && <span style={{ marginLeft: 8, color: '#64748b' }}>· {fileName}</span>}
              </Text>
              <Text style={{ color: '#fff', fontWeight: 700 }}>{percent}%</Text>
            </div>
            <Progress
              percent={percent}
              status={isComplete ? 'success' : 'active'}
              strokeColor={{ '0%': '#1677ff', '100%': '#10b981' }}
            />
          </div>

          <Row gutter={[12, 12]}>
            <Col xs={12} sm={6}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Chunks</span>}
                value={receivedCount}
                suffix={totalChunks > 0 ? `/ ${totalChunks}` : ''}
                prefix={<AppstoreOutlined style={{ color: '#1677ff' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 16 }}
              />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Received</span>}
                value={formatBytes(receivedBytes)}
                prefix={<FileTextOutlined style={{ color: '#06b6d4' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 16 }}
              />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>New Decodes</span>}
                value={uniqueDecodes}
                prefix={<SyncOutlined style={{ color: '#10b981' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 16 }}
              />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Hit Rate</span>}
                value={hitRate}
                suffix="%"
                valueStyle={{ color: hitRate >= 50 ? '#10b981' : '#f59e0b', fontWeight: 700, fontSize: 16 }}
              />
            </Col>
          </Row>
        </Card>
      )}

      {/* ── Chunk matrix ─────────────────────────────────────────────────── */}
      <Card className="glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
            Chunk Matrix — {totalChunks || receivedCount || 0} chunks
          </Title>
          <Tag color="blue" style={{ borderRadius: 8 }}>Fixed · no scroll</Tag>
        </div>
        <ChunkMatrix
          totalChunks={totalChunks || receivedCount}
          acquiredChunks={chunksMap}
          fixedHeight={250}
        />
      </Card>
    </div>
  );
};
