import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Card, Button, Progress, Space, Typography, Row, Col,
  Tag, Statistic, Alert, Popconfirm, Result,
} from 'antd';
import {
  SyncOutlined,
  DownloadOutlined,
  DeleteOutlined,
  FileTextOutlined,
  AppstoreOutlined,
  ScanOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import jsQR from 'jsqr';
import {
  parseQRFramePayload,
  base64ToUint8Array,
  downloadReassembledFile,
  formatBytes,
} from '../utils/chunker';
import { ChunkMatrix } from './ChunkMatrix';

const { Title, Text } = Typography;

export const ReceiverModule: React.FC = () => {
  // ── Transfer state ──────────────────────────────────────────────────────
  const [sessionId, setSessionId]     = useState<string | null>(null);
  const [fileName, setFileName]       = useState<string>('received_file');
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [chunksMap, setChunksMap]     = useState<Map<number, Uint8Array>>(new Map());
  const [isComplete, setIsComplete]   = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);

  // ── Optical performance ─────────────────────────────────────────────────
  const [totalScans, setTotalScans]     = useState<number>(0); // every decoded frame
  const [uniqueDecodes, setUniqueDecodes] = useState<number>(0); // new chunks only

  // ── Camera state ────────────────────────────────────────────────────────
  const [isScanning, setIsScanning]   = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // ── Refs ────────────────────────────────────────────────────────────────
  const videoRef    = useRef<HTMLVideoElement>(null);
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const rafRef      = useRef<number | null>(null);
  const streamRef   = useRef<MediaStream | null>(null);
  // Keep a ref-copy of chunksMap so the rAF loop can read it without a stale closure
  const chunksRef   = useRef<Map<number, Uint8Array>>(new Map());
  const completeRef = useRef<boolean>(false);

  // Sync ref whenever state changes
  useEffect(() => { chunksRef.current = chunksMap; }, [chunksMap]);
  useEffect(() => { completeRef.current = isComplete; }, [isComplete]);

  // ── jsQR decode loop (runs on every camera frame via rAF) ───────────────
  const tickDecode = useCallback(() => {
    if (completeRef.current) return; // stop when done

    const video  = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) {
      rafRef.current = requestAnimationFrame(tickDecode);
      return;
    }

    const w = video.videoWidth;
    const h = video.videoHeight;
    if (w === 0 || h === 0) {
      rafRef.current = requestAnimationFrame(tickDecode);
      return;
    }

    canvas.width  = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) { rafRef.current = requestAnimationFrame(tickDecode); return; }

    ctx.drawImage(video, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const code = jsQR(imageData.data, w, h, { inversionAttempts: 'dontInvert' });

    if (code) {
      setTotalScans((n) => n + 1);
      const parsed = parseQRFramePayload(code.data);
      if (parsed) {
        // ── Session management ────────────────────────────────────────────
        const currentMap = chunksRef.current;
        const sid = parsed.sid;

        // If a brand-new session arrives, reset everything
        setSessionId((prev) => {
          if (prev && prev !== sid) {
            // new session → reset
            chunksRef.current = new Map();
            setChunksMap(new Map());
            setTotalChunks(0);
            setFileName('received_file');
            setTotalScans(0);
            setUniqueDecodes(0);
            completeRef.current = false;
            setIsComplete(false);
          }
          return sid;
        });

        // ── Store filename from first frame ───────────────────────────────
        if (parsed.fn) {
          setFileName(parsed.fn);
        }

        setTotalChunks(parsed.total);

        // ── Only store new chunks ─────────────────────────────────────────
        if (!currentMap.has(parsed.seq)) {
          const byteChunk = base64ToUint8Array(parsed.data);
          const updatedMap = new Map(currentMap);
          updatedMap.set(parsed.seq, byteChunk);
          chunksRef.current = updatedMap;
          setChunksMap(updatedMap);
          setUniqueDecodes((n) => n + 1);

          if (updatedMap.size === parsed.total && parsed.total > 0) {
            completeRef.current = true;
            setIsComplete(true);
            stopCamera();
            return; // no more rAF after completion
          }
        }
      }
    }

    rafRef.current = requestAnimationFrame(tickDecode);
  }, []); // intentionally empty deps – all mutable state via refs

  // ── Camera start / stop ─────────────────────────────────────────────────
  const startCamera = useCallback(async () => {
    setCameraError(null);
    setIsScanning(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera requires HTTPS or localhost.');
      return;
    }

    try {
      // Prefer rear camera; ask for highest available resolution
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width:  { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setIsScanning(true);
      rafRef.current = requestAnimationFrame(tickDecode);
    } catch (err: any) {
      console.error('Camera error:', err);
      setCameraError(err?.message || 'Unable to access camera.');
    }
  }, [tickDecode]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsScanning(false);
  }, []);

  // Start camera on mount; stop on unmount
  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Download ────────────────────────────────────────────────────────────
  const handleDownload = async () => {
    if (chunksMap.size === 0) return;
    setIsDownloading(true);
    try {
      await downloadReassembledFile(chunksMap, fileName);
    } finally {
      setIsDownloading(false);
    }
  };

  // ── Reset ───────────────────────────────────────────────────────────────
  const handleReset = () => {
    stopCamera();
    setSessionId(null);
    setFileName('received_file');
    setTotalChunks(0);
    const fresh = new Map<number, Uint8Array>();
    chunksRef.current = fresh;
    setChunksMap(fresh);
    setIsComplete(false);
    completeRef.current = false;
    setTotalScans(0);
    setUniqueDecodes(0);
    startCamera();
  };

  // ── Derived values ───────────────────────────────────────────────────────
  const receivedCount = chunksMap.size;
  const percent = totalChunks > 0 ? Math.round((receivedCount / totalChunks) * 100) : 0;
  let receivedBytes = 0;
  for (const c of chunksMap.values()) receivedBytes += c.length;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 12px', boxSizing: 'border-box' }}>

      {/* Hidden canvas used for jsQR frame extraction */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />

      {/* ── Module header ──────────────────────────────────────────────── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <Title level={3} style={{ color: '#fff', margin: 0 }}>Receiver Module</Title>
          <Text style={{ color: '#94a3b8', fontSize: 13 }}>
            jsQR frame-by-frame decode · {isScanning ? '🟢 Scanning' : '⚫ Idle'}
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
              Camera Active
            </Tag>
          )}
          {sessionId && (
            <Popconfirm
              title="Reset Receiver Session?"
              description="Clears all collected chunks."
              onConfirm={handleReset}
              okText="Yes, Reset"
              cancelText="Cancel"
            >
              <Button danger icon={<DeleteOutlined />} style={{ borderRadius: 10 }}>
                Reset
              </Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      {/* ── Camera error ────────────────────────────────────────────────── */}
      {cameraError && (
        <Alert
          type="error"
          message="Camera Access Error"
          description={cameraError}
          showIcon
          style={{ marginBottom: 16, borderRadius: 12 }}
          action={<Button size="small" type="primary" onClick={startCamera}>Retry</Button>}
        />
      )}

      {/* ── Completion banner OR live camera feed ───────────────────────── */}
      {isComplete ? (
        <Card className="glass-card pulse-badge"
          style={{ marginBottom: 20, textAlign: 'center', padding: 20, borderColor: '#10b981' }}>
          <Result
            status="success"
            title={<span style={{ color: '#fff', fontSize: 22, fontWeight: 800 }}>
              All {totalChunks} chunks received!
            </span>}
            subTitle={<span style={{ color: '#94a3b8', fontSize: 13 }}>
              {formatBytes(receivedBytes)} compressed payload · file: <strong style={{ color: '#fff' }}>{fileName}</strong>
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
                Save &ldquo;{fileName}&rdquo; to Device
              </Button>,
            ]}
          />
        </Card>
      ) : (
        /* ── Live camera feed – only shown while scanning ─────────────── */
        <Card className="glass-card" style={{ padding: 12, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
              <ScanOutlined style={{ marginRight: 6, color: '#1677ff' }} /> Live Camera Feed
            </Title>
            <Tag color="cyan" style={{ borderRadius: 8 }}>
              {sessionId ? `Session: ${sessionId}` : 'Point camera at Sender QR'}
            </Tag>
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
            {/* Viewfinder overlay */}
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

      {/* ── Progress & stats ────────────────────────────────────────────── */}
      {sessionId && (
        <Card className="glass-card" style={{ marginBottom: 20 }}>
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                Session: <code>{sessionId}</code>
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
            <Col xs={24} sm={8}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Unique Chunks Acquired</span>}
                value={receivedCount}
                suffix={totalChunks > 0 ? `/ ${totalChunks}` : ''}
                prefix={<AppstoreOutlined style={{ color: '#1677ff' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 17 }}
              />
            </Col>
            <Col xs={24} sm={8}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Payload Received</span>}
                value={formatBytes(receivedBytes)}
                prefix={<FileTextOutlined style={{ color: '#06b6d4' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 17 }}
              />
            </Col>
            <Col xs={24} sm={8}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Frames Decoded (Total)</span>}
                value={totalScans}
                suffix={uniqueDecodes > 0 ? `(${uniqueDecodes} new)` : ''}
                prefix={<SyncOutlined style={{ color: '#10b981' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 17 }}
              />
            </Col>
          </Row>
        </Card>
      )}

      {/* ── Chunk matrix ────────────────────────────────────────────────── */}
      <Card className="glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
            Chunk Matrix — {totalChunks || receivedCount || 0} total
          </Title>
          <Tag color="blue" style={{ borderRadius: 8 }}>Fixed height · no scroll</Tag>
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
