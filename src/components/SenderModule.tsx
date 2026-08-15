import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Upload, Button, Slider, Progress, Space, Typography, Row, Col, Tag, Statistic, Tooltip, Switch } from 'antd';
import {
  InboxOutlined,
  PlayCircleOutlined,
  PauseCircleOutlined,
  ReloadOutlined,
  FileOutlined,
  ClockCircleOutlined,
  AppstoreOutlined,
  ThunderboltOutlined,
  SettingOutlined,
  InfoCircleOutlined,
  ExpandOutlined,
  RocketOutlined,
  QrcodeOutlined,
  CompressOutlined
} from '@ant-design/icons';
import { QRCodeSVG } from 'qrcode.react';
import { CompactQRFrame, FileMetadata } from '../types/transfer';
import {
  sliceFileIntoCompactPayloads,
  generateSessionId,
  formatBytes,
  calculateAdaptiveChunkSize,
  estimateQRVersion,
  compressBuffer
} from '../utils/chunker';

const { Title, Text } = Typography;
const { Dragger } = Upload;

export const SenderModule: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [allFrames, setAllFrames] = useState<CompactQRFrame[]>([]);
  const [metadata, setMetadata] = useState<FileMetadata | null>(null);
  const [currentFrameIndex, setCurrentFrameIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isStaged, setIsStaged] = useState<boolean>(false);
  const [isCompressing, setIsCompressing] = useState<boolean>(false);
  const [fps, setFps] = useState<number>(8);
  
  // Responsive Display Sizing
  const [qrSize, setQrSize] = useState<number>(340);
  const [isAutoChunkSize, setIsAutoChunkSize] = useState<boolean>(true);
  const [manualChunkSize, setManualChunkSize] = useState<number>(500);

  const animationTimerRef = useRef<number | null>(null);

  // Compute active chunk size
  const activeChunkSize = isAutoChunkSize
    ? calculateAdaptiveChunkSize(qrSize)
    : manualChunkSize;

  // Responsive QR Size calculation: min(Viewport Width * 0.75, 400px)
  const updateQrSize = useCallback(() => {
    const width = window.innerWidth;
    const computedSize = Math.min(Math.floor(width * 0.75), 400);
    setQrSize(Math.max(computedSize, 220));
  }, []);

  useEffect(() => {
    updateQrSize();
    window.addEventListener('resize', updateQrSize);
    return () => window.removeEventListener('resize', updateQrSize);
  }, [updateQrSize]);

  // Process file with GZIP compression into Compact Stream Payloads
  const processFile = useCallback(async (selectedFile: File, chunkSize: number) => {
    setIsCompressing(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const buffer = e.target?.result as ArrayBuffer;
      if (!buffer) {
        setIsCompressing(false);
        return;
      }

      // 1. Client-Side GZIP Compression
      const compressedBytes = await compressBuffer(buffer);
      const sid = generateSessionId();

      // 2. Slice into Zero-Metadata Stream Payload
      const prepared = sliceFileIntoCompactPayloads(
        selectedFile,
        selectedFile.size,
        compressedBytes,
        sid,
        chunkSize
      );

      const ratio = Math.max(0, Math.round((1 - compressedBytes.length / selectedFile.size) * 100));

      const meta: FileMetadata = {
        name: selectedFile.name,
        originalSize: selectedFile.size,
        compressedSize: compressedBytes.length,
        compressionRatio: ratio,
        type: selectedFile.type || 'application/octet-stream',
        totalChunks: prepared.dataFrames.length,
        sessionId: sid,
        estimatedCycleTimeSec: parseFloat((prepared.allFrames.length / fps).toFixed(1)),
        chunkSizeUsed: chunkSize,
      };

      setFile(selectedFile);
      setAllFrames(prepared.allFrames);
      setMetadata(meta);
      setCurrentFrameIndex(0);
      setIsStaged(true);
      setIsPlaying(false);
      setIsCompressing(false);
    };
    reader.readAsArrayBuffer(selectedFile);
  }, [fps]);

  // Re-chunk if active chunk size changes
  useEffect(() => {
    if (file) {
      processFile(file, activeChunkSize);
    }
  }, [activeChunkSize]);

  // Streaming timer loop
  useEffect(() => {
    if (isPlaying && allFrames.length > 0) {
      const intervalMs = 1000 / fps;
      animationTimerRef.current = window.setInterval(() => {
        setCurrentFrameIndex((prevIndex) => (prevIndex + 1) % allFrames.length);
      }, intervalMs);
    } else {
      if (animationTimerRef.current !== null) {
        clearInterval(animationTimerRef.current);
        animationTimerRef.current = null;
      }
    }

    return () => {
      if (animationTimerRef.current !== null) {
        clearInterval(animationTimerRef.current);
      }
    };
  }, [isPlaying, fps, allFrames.length]);

  const handleReset = () => {
    setIsPlaying(false);
    setIsStaged(false);
    setFile(null);
    setAllFrames([]);
    setMetadata(null);
    setCurrentFrameIndex(0);
  };

  const handleStartBroadcast = () => {
    setIsStaged(false);
    setIsPlaying(true);
  };

  const renderedFrameIndex = isStaged ? 0 : currentFrameIndex;
  const currentFrame = allFrames[renderedFrameIndex];
  const currentPayloadString = currentFrame ? JSON.stringify(currentFrame) : '';
  const currentQRVersion = currentPayloadString ? estimateQRVersion(currentPayloadString.length) : 8;

  const isMetaFrame = Array.isArray(currentFrame) && currentFrame[1] === -1;
  const seqIdx = currentFrame && typeof currentFrame[0] === 'number' && !isMetaFrame ? currentFrame[0] : 0;
  const dataSeqDisplay = isMetaFrame
    ? 'File Meta Info QR (Compact Tuple)'
    : `Chunk ${seqIdx + 1} / ${metadata?.totalChunks || 0}`;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>
      <Title level={3} style={{ color: '#fff', marginBottom: 24, textAlign: 'center' }}>
        Sender Module
      </Title>

      {!file ? (
        /* File Ingestion Stage */
        <Card className="glass-card" style={{ padding: 24 }}>
          <div className="custom-dragger">
            <Dragger
              name="file"
              multiple={false}
              beforeUpload={(selectedFile) => {
                processFile(selectedFile, activeChunkSize);
                return false;
              }}
              showUploadList={false}
              id="file-uploader-dragger"
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined style={{ fontSize: 54, color: '#1677ff' }} />
              </p>
              <p className="ant-upload-text" style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>
                Click or drag file to stage for optical stream
              </p>
              <p className="ant-upload-hint" style={{ color: '#94a3b8' }}>
                Files are compressed locally using GZIP and converted to bright high-contrast QR frames.
              </p>
            </Dragger>
          </div>
        </Card>
      ) : (
        /* Staged or Active Transmission Stage */
        <Row gutter={[24, 24]}>
          {/* QR Display Stage with BRIGHT WHITE HIGH-CONTRAST BACKGROUND & ENHANCED ALIGNMENT PATTERNS */}
          <Col xs={24} md={14}>
            <Card className="glass-card" style={{ textAlign: 'center', padding: 12 }}>
              <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                {isStaged ? (
                  <Tag color="cyan" icon={<QrcodeOutlined />} style={{ borderRadius: 12, padding: '4px 12px' }}>
                    Staged: Scan File Meta Info First
                  </Tag>
                ) : (
                  <Tag color={isPlaying ? 'processing' : 'warning'} style={{ borderRadius: 12, padding: '4px 12px' }}>
                    {isPlaying ? 'Streaming Active' : 'Stream Paused'}
                  </Tag>
                )}

                <Space size={4}>
                  <Tag color="purple" style={{ borderRadius: 12 }}>
                    QR Ver ~{currentQRVersion} (EC: M)
                  </Tag>
                  <Tag color="geekblue" style={{ borderRadius: 12 }}>
                    Session: <code>{metadata?.sessionId}</code>
                  </Tag>
                </Space>
              </div>

              {/* BRIGHT WHITE HIGH-CONTRAST QR CONTAINER STAGE */}
              <div
                className="qr-stage-container"
                style={{
                  width: qrSize + 48,
                  height: qrSize + 48,
                  background: '#ffffff',
                  borderRadius: 24,
                  padding: 24,
                  boxShadow: '0 16px 48px rgba(255, 255, 255, 0.25), 0 0 0 1px rgba(255, 255, 255, 0.8)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto'
                }}
              >
                {currentPayloadString && (
                  <QRCodeSVG
                    value={currentPayloadString}
                    size={qrSize}
                    level="M" // Medium Error Correction (15%) forces larger/more alignment pattern grids & fault tolerance
                    includeMargin={true}
                    bgColor="#ffffff"
                    fgColor="#000000"
                    style={{ shapeRendering: 'crispEdges' }} // Crisp alignment pattern box edges
                  />
                )}
              </div>

              {/* Status & Control Actions */}
              <div style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <Text style={{ color: isMetaFrame ? '#06b6d4' : '#94a3b8', fontSize: 13, fontWeight: 600 }}>
                    {dataSeqDisplay}
                  </Text>
                  <Text style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>
                    Frame {renderedFrameIndex + 1} / {allFrames.length}
                  </Text>
                </div>
                <Progress
                  percent={parseFloat((((renderedFrameIndex + 1) / allFrames.length) * 100).toFixed(1))}
                  showInfo={false}
                  strokeColor={{ '0%': '#1677ff', '100%': '#06b6d4' }}
                />
              </div>

              {/* Controls */}
              <Space size="middle" style={{ marginTop: 24, flexWrap: 'wrap', justifyContent: 'center' }}>
                {isStaged ? (
                  <Button
                    type="primary"
                    size="large"
                    icon={<RocketOutlined />}
                    onClick={handleStartBroadcast}
                    disabled={isCompressing}
                    style={{
                      borderRadius: 12,
                      height: 48,
                      padding: '0 32px',
                      fontSize: 16,
                      fontWeight: 700,
                      background: 'linear-gradient(135deg, #10b981 0%, #06b6d4 100%)',
                      border: 'none',
                      boxShadow: '0 8px 24px rgba(16, 185, 129, 0.4)'
                    }}
                    id="btn-start-stream-broadcast"
                  >
                    Start Stream Broadcast
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    size="large"
                    icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                    onClick={() => setIsPlaying(!isPlaying)}
                    style={{ borderRadius: 10, minWidth: 140 }}
                    id="btn-toggle-stream"
                  >
                    {isPlaying ? 'Pause Stream' : 'Resume Stream'}
                  </Button>
                )}

                <Button
                  danger
                  size="large"
                  icon={<ReloadOutlined />}
                  onClick={handleReset}
                  style={{ borderRadius: 10 }}
                  id="btn-reset-file"
                >
                  Change File
                </Button>
              </Space>
            </Card>
          </Col>

          {/* Metadata & Controls Panel */}
          <Col xs={24} md={10}>
            <Space direction="vertical" size="large" style={{ width: '100%' }}>
              {/* Metadata & Compression Card */}
              <Card className="glass-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <Title level={5} style={{ color: '#fff', margin: 0 }}>
                    <FileOutlined style={{ marginRight: 8, color: '#1677ff' }} /> File & Compression Info
                  </Title>
                  {metadata && metadata.compressionRatio > 0 && (
                    <Tag color="green" icon={<CompressOutlined />} style={{ borderRadius: 10, fontWeight: 700 }}>
                      ⚡ {metadata.compressionRatio}% Compressed
                    </Tag>
                  )}
                </div>
                
                <Row gutter={[16, 16]}>
                  <Col span={24}>
                    <Text style={{ color: '#94a3b8', fontSize: 12 }}>File Name</Text>
                    <div style={{ color: '#fff', fontWeight: 600, wordBreak: 'break-all' }}>
                      {metadata?.name}
                    </div>
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Original Size</span>}
                      value={metadata ? formatBytes(metadata.originalSize) : '0 B'}
                      valueStyle={{ color: '#fff', fontSize: 16, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 12 }}>GZIP Compressed</span>}
                      value={metadata ? formatBytes(metadata.compressedSize) : '0 B'}
                      valueStyle={{ color: '#10b981', fontSize: 16, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Data Chunks (N)</span>}
                      value={metadata?.totalChunks || 0}
                      prefix={<AppstoreOutlined style={{ color: '#06b6d4' }} />}
                      valueStyle={{ color: '#fff', fontSize: 16, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Est. Cycle Time</span>}
                      value={(allFrames.length / fps).toFixed(1)}
                      suffix="sec"
                      prefix={<ClockCircleOutlined style={{ color: '#10b981' }} />}
                      valueStyle={{ color: '#10b981', fontSize: 16, fontWeight: 700 }}
                    />
                  </Col>
                </Row>
              </Card>

              {/* Speed & Dynamic Screen Tuning Controls Panel */}
              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', marginTop: 0, marginBottom: 16 }}>
                  <SettingOutlined style={{ marginRight: 8, color: '#06b6d4' }} /> Transmission Controls
                </Title>

                {/* FPS Slider */}
                <div style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: '#94a3b8' }}>
                      <ThunderboltOutlined style={{ marginRight: 6, color: '#06b6d4' }} /> Stream Speed (FPS)
                    </Text>
                    <Tag color="cyan" style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>
                      {fps} FPS
                    </Tag>
                  </div>
                  <Slider
                    min={2}
                    max={15}
                    value={fps}
                    onChange={(val) => setFps(val)}
                    marks={{
                      2: '2 FPS',
                      8: '8 FPS (Default)',
                      15: '15 FPS'
                    }}
                    id="fps-speed-slider"
                  />
                </div>

                {/* Screen-Aware Adaptive Chunk Sizing Toggle */}
                <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <Space size={6}>
                      <ExpandOutlined style={{ color: '#1677ff' }} />
                      <Text style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>
                        Screen-Aware QR Auto-Scaling
                      </Text>
                      <Tooltip title="Dynamically scales chunk size and QR Version density based on display container width.">
                        <InfoCircleOutlined style={{ color: '#64748b' }} />
                      </Tooltip>
                    </Space>
                    <Switch
                      checked={isAutoChunkSize}
                      onChange={(checked) => setIsAutoChunkSize(checked)}
                      id="switch-auto-chunk-size"
                    />
                  </div>

                  {isAutoChunkSize ? (
                    <div style={{ background: 'rgba(22, 119, 255, 0.1)', border: '1px solid rgba(22, 119, 255, 0.2)', padding: '10px 14px', borderRadius: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                        <span style={{ color: '#94a3b8' }}>Rendered Canvas: {qrSize}px</span>
                        <Tag color="blue" style={{ margin: 0, fontWeight: 700 }}>
                          {activeChunkSize} B / Chunk
                        </Tag>
                      </div>
                    </div>
                  ) : (
                    <div style={{ marginTop: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text style={{ color: '#94a3b8', fontSize: 12 }}>Manual Chunk Size</Text>
                        <Tag color="blue" style={{ margin: 0 }}>{manualChunkSize} B</Tag>
                      </div>
                      <Slider
                        min={200}
                        max={1200}
                        step={50}
                        value={manualChunkSize}
                        onChange={(val) => setManualChunkSize(val)}
                        marks={{ 200: '200B', 500: '500B', 1200: '1200B' }}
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
