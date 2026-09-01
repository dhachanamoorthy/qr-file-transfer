import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Upload, Button, Slider, Progress, Space, Typography, Row, Col, Tag, Statistic, Tooltip, Switch } from 'antd';
import {
  InboxOutlined, PlayCircleOutlined, PauseCircleOutlined, ReloadOutlined,
  FileOutlined, ClockCircleOutlined, AppstoreOutlined, ThunderboltOutlined,
  SettingOutlined, InfoCircleOutlined, ExpandOutlined, CompressOutlined,
} from '@ant-design/icons';
import { QRCodeSVG } from 'qrcode.react';
import { DirectChunkFrame, FileMetadata } from '../types/transfer';
import {
  sliceFileIntoCompactPayloads,
  serializeFrame,
  generateSessionId,
  formatBytes,
  calculateAdaptiveChunkSize,
  estimateQRVersion,
  compressBuffer,
  DEFAULT_CHUNK_SIZE_BYTES,
} from '../utils/chunker';

const { Title, Text } = Typography;
const { Dragger } = Upload;

export const SenderModule: React.FC = () => {
  const [file, setFile]               = useState<File | null>(null);
  const [allFrames, setAllFrames]     = useState<DirectChunkFrame[]>([]);
  const [metadata, setMetadata]       = useState<FileMetadata | null>(null);
  const [frameIdx, setFrameIdx]       = useState<number>(0);
  const [isPlaying, setIsPlaying]     = useState<boolean>(false);
  const [isCompressing, setIsCompressing] = useState<boolean>(false);
  const [isBlinking, setIsBlinking]   = useState<boolean>(false); // inter-frame white flash
  const [fps, setFps]                 = useState<number>(5);      // default 5 FPS

  // Responsive QR size
  const [qrSize, setQrSize]           = useState<number>(320);
  const [isAutoChunk, setIsAutoChunk] = useState<boolean>(true);
  const [manualChunk, setManualChunk] = useState<number>(DEFAULT_CHUNK_SIZE_BYTES);

  const intervalRef  = useRef<number | null>(null);
  const blinkRef     = useRef<number | null>(null);

  const activeChunkSize = isAutoChunk ? calculateAdaptiveChunkSize(qrSize) : manualChunk;

  // ── Responsive QR size ────────────────────────────────────────────────────
  const updateQrSize = useCallback(() => {
    const w = window.innerWidth;
    setQrSize(Math.max(220, Math.min(Math.floor(w * 0.72), 400)));
  }, []);

  useEffect(() => {
    updateQrSize();
    window.addEventListener('resize', updateQrSize);
    return () => window.removeEventListener('resize', updateQrSize);
  }, [updateQrSize]);

  // ── File processing ───────────────────────────────────────────────────────
  const processFile = useCallback(async (selectedFile: File, chunkSize: number, currentFps: number) => {
    setIsCompressing(true);
    setIsPlaying(false);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const buffer = e.target?.result as ArrayBuffer;
      if (!buffer) { setIsCompressing(false); return; }

      const compressedBytes = await compressBuffer(buffer);
      const sid = generateSessionId();

      const prepared = sliceFileIntoCompactPayloads(
        selectedFile, selectedFile.size, compressedBytes, sid, chunkSize, currentFps,
      );

      const ratio = Math.max(0, Math.round((1 - compressedBytes.length / selectedFile.size) * 100));

      setFile(selectedFile);
      setAllFrames(prepared.allFrames);
      setFrameIdx(0);
      setIsPlaying(true);
      setIsCompressing(false);
      setMetadata({
        name: selectedFile.name,
        originalSize: selectedFile.size,
        compressedSize: compressedBytes.length,
        compressionRatio: ratio,
        type: selectedFile.type || 'application/octet-stream',
        totalChunks: prepared.dataFrames.length,
        sessionId: sid,
        estimatedCycleTimeSec: parseFloat((prepared.allFrames.length / currentFps).toFixed(1)),
        chunkSizeUsed: chunkSize,
      });
    };
    reader.readAsArrayBuffer(selectedFile);
  }, []);

  useEffect(() => {
    if (file) processFile(file, activeChunkSize, fps);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChunkSize]);

  // ── Streaming loop with inter-frame white blink ───────────────────────────
  useEffect(() => {
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
    if (blinkRef.current)    { clearTimeout(blinkRef.current);     blinkRef.current = null; }

    if (!isPlaying || allFrames.length === 0) return;

    const intervalMs = 1000 / fps;
    // White blink = 25% of frame time, capped at 70ms. Helps camera acquire next QR cleanly.
    const blinkMs = Math.min(70, Math.floor(intervalMs * 0.25));

    intervalRef.current = window.setInterval(() => {
      // 1. Show white blank
      setIsBlinking(true);

      // 2. After blinkMs, advance frame and clear blink
      blinkRef.current = window.setTimeout(() => {
        setIsBlinking(false);
        setFrameIdx((prev) => (prev + 1) % allFrames.length);
      }, blinkMs);
    }, intervalMs);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (blinkRef.current)    clearTimeout(blinkRef.current);
    };
  }, [isPlaying, fps, allFrames.length]);

  const handleReset = () => {
    setIsPlaying(false);
    setFile(null);
    setAllFrames([]);
    setMetadata(null);
    setFrameIdx(0);
    setIsBlinking(false);
  };

  // ── Serialise current frame to the alphanumeric-safe wire string ──────────
  const currentFrame = allFrames[frameIdx];
  const wireString   = currentFrame ? serializeFrame(currentFrame) : '';
  const qrVersion    = wireString ? estimateQRVersion(wireString.length) : 0;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 12px', boxSizing: 'border-box' }}>
      <Title level={3} style={{ color: '#fff', marginBottom: 20, textAlign: 'center' }}>
        Sender Module
      </Title>

      {!file ? (
        <Card className="glass-card" style={{ padding: 16 }}>
          {isCompressing && (
            <div style={{ textAlign: 'center', marginBottom: 16, color: '#06b6d4' }}>
              ⚙️ Compressing &amp; chunking file…
            </div>
          )}
          <div className="custom-dragger">
            <Dragger
              name="file"
              multiple={false}
              beforeUpload={(f) => { processFile(f, activeChunkSize, fps); return false; }}
              showUploadList={false}
              id="file-uploader-dragger"
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined style={{ fontSize: 48, color: '#1677ff' }} />
              </p>
              <p className="ant-upload-text" style={{ color: '#fff', fontSize: 16, fontWeight: 600 }}>
                Click or drag file — streams instantly
              </p>
              <p className="ant-upload-hint" style={{ color: '#94a3b8', fontSize: 12 }}>
                GZIP compressed · Base45 alphanumeric QR · EC=L
              </p>
            </Dragger>
          </div>
        </Card>
      ) : (
        <Row gutter={[20, 20]}>
          {/* ── QR Display ───────────────────────────────────────────────── */}
          <Col xs={24} md={14}>
            <Card className="glass-card" style={{ textAlign: 'center', padding: 12 }}>
              <div style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <Tag color={isPlaying ? 'processing' : 'warning'} style={{ borderRadius: 12, padding: '4px 10px' }}>
                  {isBlinking ? '⬜ Frame gap' : isPlaying ? '▶ Streaming' : '⏸ Paused'}
                </Tag>
                <Space size={4}>
                  <Tag color="purple" style={{ borderRadius: 12 }}>
                    QR v{qrVersion} · Alphanumeric · L
                  </Tag>
                  <Tag color="geekblue" style={{ borderRadius: 12 }}>
                    {metadata?.sessionId}
                  </Tag>
                </Space>
              </div>

              {/* Bright white QR stage — pure white background for max contrast */}
              <div
                className="qr-stage-container"
                style={{
                  width: qrSize + 40,
                  height: qrSize + 40,
                  background: '#ffffff',
                  borderRadius: 20,
                  padding: 20,
                  boxShadow: '0 16px 48px rgba(255,255,255,0.25), 0 0 0 1px rgba(255,255,255,0.8)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto',
                  transition: 'background 0.05s',
                }}
              >
                {/* Show pure white during inter-frame blink */}
                {!isBlinking && wireString && (
                  <QRCodeSVG
                    value={wireString}
                    size={qrSize}
                    level="L"          // Max data capacity
                    includeMargin={false} // We handle quiet zone via padding
                    bgColor="#ffffff"
                    fgColor="#000000"
                    style={{ shapeRendering: 'crispEdges', display: 'block' }}
                  />
                )}
              </div>

              {/* Progress */}
              <div style={{ marginTop: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={{ color: '#94a3b8', fontSize: 13, fontWeight: 600 }}>
                    Frame {frameIdx + 1} / {allFrames.length}
                  </Text>
                  <Text style={{ color: '#64748b', fontSize: 11 }}>
                    {wireString.length} chars/frame
                  </Text>
                </div>
                <Progress
                  percent={parseFloat((((frameIdx + 1) / allFrames.length) * 100).toFixed(1))}
                  showInfo={false}
                  strokeColor={{ '0%': '#1677ff', '100%': '#06b6d4' }}
                />
              </div>

              {/* Controls */}
              <Space size="middle" style={{ marginTop: 18, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button
                  type="primary" size="large"
                  icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                  onClick={() => setIsPlaying(!isPlaying)}
                  style={{ borderRadius: 10, minWidth: 130 }}
                >
                  {isPlaying ? 'Pause' : 'Resume'}
                </Button>
                <Button
                  danger size="large"
                  icon={<ReloadOutlined />}
                  onClick={handleReset}
                  style={{ borderRadius: 10 }}
                >
                  Change File
                </Button>
              </Space>
            </Card>
          </Col>

          {/* ── Metadata + Controls ──────────────────────────────────────── */}
          <Col xs={24} md={10}>
            <Space direction="vertical" size="middle" style={{ width: '100%' }}>
              {/* File info */}
              <Card className="glass-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
                    <FileOutlined style={{ marginRight: 6, color: '#1677ff' }} /> File &amp; Stream Info
                  </Title>
                  {metadata && metadata.compressionRatio > 0 && (
                    <Tag color="green" icon={<CompressOutlined />} style={{ borderRadius: 10, fontWeight: 700 }}>
                      ⚡ {metadata.compressionRatio}% GZIP
                    </Tag>
                  )}
                </div>

                <Row gutter={[12, 12]}>
                  <Col span={24}>
                    <Text style={{ color: '#94a3b8', fontSize: 11 }}>File Name</Text>
                    <div style={{ color: '#fff', fontWeight: 600, fontSize: 13, wordBreak: 'break-all' }}>
                      {metadata?.name}
                    </div>
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Original</span>}
                      value={metadata ? formatBytes(metadata.originalSize) : '–'}
                      valueStyle={{ color: '#fff', fontSize: 14, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Compressed</span>}
                      value={metadata ? formatBytes(metadata.compressedSize) : '–'}
                      valueStyle={{ color: '#10b981', fontSize: 14, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Chunks (N)</span>}
                      value={metadata?.totalChunks ?? 0}
                      prefix={<AppstoreOutlined style={{ color: '#06b6d4' }} />}
                      valueStyle={{ color: '#fff', fontSize: 14, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Cycle Time</span>}
                      value={allFrames.length > 0 ? (allFrames.length / fps).toFixed(1) : '–'}
                      suffix="s"
                      prefix={<ClockCircleOutlined style={{ color: '#10b981' }} />}
                      valueStyle={{ color: '#10b981', fontSize: 14, fontWeight: 700 }}
                    />
                  </Col>
                </Row>
              </Card>

              {/* Transmission controls */}
              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', marginTop: 0, marginBottom: 12, fontSize: 15 }}>
                  <SettingOutlined style={{ marginRight: 6, color: '#06b6d4' }} /> Controls
                </Title>

                {/* FPS */}
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                      <ThunderboltOutlined style={{ marginRight: 4, color: '#06b6d4' }} /> Stream Speed
                    </Text>
                    <Tag color="cyan" style={{ fontWeight: 700, margin: 0 }}>{fps} FPS</Tag>
                  </div>
                  <Slider
                    min={2} max={12} value={fps}
                    onChange={(v) => setFps(v)}
                    marks={{ 2: '2', 5: '5 ✓', 8: '8', 12: '12' }}
                    id="fps-slider"
                  />
                  <Text style={{ color: '#475569', fontSize: 10 }}>
                    Lower FPS = more camera frames per QR = higher decode rate
                  </Text>
                </div>

                {/* Auto chunk size */}
                <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Space size={4}>
                      <ExpandOutlined style={{ color: '#1677ff' }} />
                      <Text style={{ color: '#fff', fontWeight: 600, fontSize: 12 }}>Screen-Adaptive Chunks</Text>
                      <Tooltip title="Adjusts chunk size based on QR display width. Smaller screen → smaller chunks → lower QR version → faster decode.">
                        <InfoCircleOutlined style={{ color: '#64748b' }} />
                      </Tooltip>
                    </Space>
                    <Switch checked={isAutoChunk} onChange={setIsAutoChunk} />
                  </div>

                  {isAutoChunk ? (
                    <div style={{ background: 'rgba(22,119,255,0.08)', border: '1px solid rgba(22,119,255,0.2)', padding: '8px 12px', borderRadius: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span style={{ color: '#94a3b8' }}>Canvas {qrSize}px → QR v{qrVersion}</span>
                        <Tag color="blue" style={{ margin: 0, fontWeight: 700 }}>{activeChunkSize} B/chunk</Tag>
                      </div>
                    </div>
                  ) : (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                        <Text style={{ color: '#94a3b8', fontSize: 11 }}>Manual Chunk Size</Text>
                        <Tag color="blue" style={{ margin: 0 }}>{manualChunk} B</Tag>
                      </div>
                      <Slider
                        min={150} max={600} step={50}
                        value={manualChunk}
                        onChange={setManualChunk}
                        marks={{ 150: '150', 300: '300', 600: '600' }}
                      />
                    </div>
                  )}
                </div>
              </Card>
            </Space>
          </Col>
        </Row>
      )}
    </div>
  );
};
