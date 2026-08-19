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
  CompressOutlined
} from '@ant-design/icons';
import { QRCodeSVG } from 'qrcode.react';
import { DirectChunkFrame, FileMetadata } from '../types/transfer';
import {
  sliceFileIntoCompactPayloads,
  generateSessionId,
  formatBytes,
  calculateAdaptiveChunkSize,
  estimateQRVersion,
  compressBuffer,
  DEFAULT_CHUNK_SIZE_BYTES
} from '../utils/chunker';

const { Title, Text } = Typography;
const { Dragger } = Upload;

export const SenderModule: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [allFrames, setAllFrames] = useState<DirectChunkFrame[]>([]);
  const [metadata, setMetadata] = useState<FileMetadata | null>(null);
  const [currentFrameIndex, setCurrentFrameIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isCompressing, setIsCompressing] = useState<boolean>(false);
  const [fps, setFps] = useState<number>(8);
  
  // Responsive Display Sizing
  const [qrSize, setQrSize] = useState<number>(320);
  const [isAutoChunkSize, setIsAutoChunkSize] = useState<boolean>(true);
  const [manualChunkSize, setManualChunkSize] = useState<number>(DEFAULT_CHUNK_SIZE_BYTES);

  const animationTimerRef = useRef<number | null>(null);

  // Compute active chunk size (Default ~350B for instant mobile optical read)
  const activeChunkSize = isAutoChunkSize
    ? calculateAdaptiveChunkSize(qrSize)
    : manualChunkSize;

  // Responsive QR Size calculation: min(Viewport Width * 0.75, 380px)
  const updateQrSize = useCallback(() => {
    const width = window.innerWidth;
    const computedSize = Math.min(Math.floor(width * 0.75), 380);
    setQrSize(Math.max(computedSize, 220));
  }, []);

  useEffect(() => {
    updateQrSize();
    window.addEventListener('resize', updateQrSize);
    return () => window.removeEventListener('resize', updateQrSize);
  }, [updateQrSize]);

  // Process file with GZIP compression into Direct Stream Payloads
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

      // 2. Direct Chunk Payload Slicing: first frame carries fn+fps, rest are compact
      const prepared = sliceFileIntoCompactPayloads(
        selectedFile,
        selectedFile.size,
        compressedBytes,
        sid,
        chunkSize,
        fps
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
      setIsPlaying(true); // Direct Stream: Start streaming immediately upon upload!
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
    setFile(null);
    setAllFrames([]);
    setMetadata(null);
    setCurrentFrameIndex(0);
  };

  const currentFrame = allFrames[currentFrameIndex];
  const currentPayloadString = currentFrame ? JSON.stringify(currentFrame) : '';
  const currentQRVersion = currentPayloadString ? estimateQRVersion(currentPayloadString.length) : 8;

  const dataSeqDisplay = `Chunk ${currentFrameIndex + 1} / ${allFrames.length}`;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 12px', boxSizing: 'border-box' }}>
      <Title level={3} style={{ color: '#fff', marginBottom: 20, textAlign: 'center' }}>
        Sender Module
      </Title>

      {!file ? (
        /* File Ingestion Stage */
        <Card className="glass-card" style={{ padding: 16 }}>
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
                <InboxOutlined style={{ fontSize: 48, color: '#1677ff' }} />
              </p>
              <p className="ant-upload-text" style={{ color: '#fff', fontSize: 16, fontWeight: 600 }}>
                Click or drag file to start streaming immediately
              </p>
              <p className="ant-upload-hint" style={{ color: '#94a3b8', fontSize: 12 }}>
                GZIP compressed & sliced into high-speed QR chunks for instant mobile optical acquisition.
              </p>
            </Dragger>
          </div>
        </Card>
      ) : (
        /* Active Transmission Stage */
        <Row gutter={[20, 20]}>
          {/* QR Display Stage with BRIGHT WHITE HIGH-CONTRAST BACKGROUND & LEVEL M ALIGNMENT PATTERNS */}
          <Col xs={24} md={14}>
            <Card className="glass-card" style={{ textAlign: 'center', padding: 12 }}>
              <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <Tag color={isPlaying ? 'processing' : 'warning'} style={{ borderRadius: 12, padding: '4px 10px' }}>
                  {isPlaying ? 'Streaming Active' : 'Stream Paused'}
                </Tag>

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
                  width: qrSize + 36,
                  height: qrSize + 36,
                  background: '#ffffff',
                  borderRadius: 20,
                  padding: 18,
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
                    level="L" // Medium Error Correction (15%) forces larger/more alignment pattern grids & fault tolerance
                    includeMargin={true}
                    bgColor="#ffffff"
                    fgColor="#000000"
                    style={{ shapeRendering: 'crispEdges' }}
                  />
                )}
              </div>

              {/* Status & Control Actions */}
              <div style={{ marginTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={{ color: '#94a3b8', fontSize: 13, fontWeight: 600 }}>
                    {dataSeqDisplay}
                  </Text>
                  <Text style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>
                    Frame {currentFrameIndex + 1} / {allFrames.length}
                  </Text>
                </div>
                <Progress
                  percent={parseFloat((((currentFrameIndex + 1) / allFrames.length) * 100).toFixed(1))}
                  showInfo={false}
                  strokeColor={{ '0%': '#1677ff', '100%': '#06b6d4' }}
                />
              </div>

              {/* Controls */}
              <Space size="middle" style={{ marginTop: 20, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button
                  type="primary"
                  size="large"
                  icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                  onClick={() => setIsPlaying(!isPlaying)}
                  style={{ borderRadius: 10, minWidth: 130 }}
                  id="btn-toggle-stream"
                >
                  {isPlaying ? 'Pause Stream' : 'Resume Stream'}
                </Button>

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
            <Space direction="vertical" size="middle" style={{ width: '100%' }}>
              {/* Metadata & Compression Card */}
              <Card className="glass-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
                    <FileOutlined style={{ marginRight: 6, color: '#1677ff' }} /> File & Stream Info
                  </Title>
                  {metadata && metadata.compressionRatio > 0 && (
                    <Tag color="green" icon={<CompressOutlined />} style={{ borderRadius: 10, fontWeight: 700 }}>
                      ⚡ {metadata.compressionRatio}% Compressed
                    </Tag>
                  )}
                </div>
                
                <Row gutter={[12, 12]}>
                  <Col span={24}>
                    <Text style={{ color: '#94a3b8', fontSize: 11 }}>File Name</Text>
                    <div style={{ color: '#fff', fontWeight: 600, fontSize: 14, wordBreak: 'break-all' }}>
                      {metadata?.name}
                    </div>
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Original Size</span>}
                      value={metadata ? formatBytes(metadata.originalSize) : '0 B'}
                      valueStyle={{ color: '#fff', fontSize: 15, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>GZIP Stream</span>}
                      value={metadata ? formatBytes(metadata.compressedSize) : '0 B'}
                      valueStyle={{ color: '#10b981', fontSize: 15, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Data Chunks (N)</span>}
                      value={metadata?.totalChunks || 0}
                      prefix={<AppstoreOutlined style={{ color: '#06b6d4' }} />}
                      valueStyle={{ color: '#fff', fontSize: 15, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Est. Cycle Time</span>}
                      value={(allFrames.length / fps).toFixed(1)}
                      suffix="sec"
                      prefix={<ClockCircleOutlined style={{ color: '#10b981' }} />}
                      valueStyle={{ color: '#10b981', fontSize: 15, fontWeight: 700 }}
                    />
                  </Col>
                </Row>
              </Card>

              {/* Speed & Dynamic Screen Tuning Controls Panel */}
              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', marginTop: 0, marginBottom: 12, fontSize: 15 }}>
                  <SettingOutlined style={{ marginRight: 6, color: '#06b6d4' }} /> Transmission Controls
                </Title>

                {/* FPS Slider */}
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                      <ThunderboltOutlined style={{ marginRight: 4, color: '#06b6d4' }} /> Stream Speed (FPS)
                    </Text>
                    <Tag color="cyan" style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>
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
                <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Space size={4}>
                      <ExpandOutlined style={{ color: '#1677ff' }} />
                      <Text style={{ color: '#fff', fontWeight: 600, fontSize: 12 }}>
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
                    <div style={{ background: 'rgba(22, 119, 255, 0.1)', border: '1px solid rgba(22, 119, 255, 0.2)', padding: '8px 12px', borderRadius: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span style={{ color: '#94a3b8' }}>Canvas: {qrSize}px</span>
                        <Tag color="blue" style={{ margin: 0, fontWeight: 700 }}>
                          {activeChunkSize} B / Chunk
                        </Tag>
                      </div>
                    </div>
                  ) : (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                        <Text style={{ color: '#94a3b8', fontSize: 11 }}>Manual Chunk Size</Text>
                        <Tag color="blue" style={{ margin: 0 }}>{manualChunkSize} B</Tag>
                      </div>
                      <Slider
                        min={150}
                        max={800}
                        step={50}
                        value={manualChunkSize}
                        onChange={(val) => setManualChunkSize(val)}
                        marks={{ 150: '150B', 350: '350B', 800: '800B' }}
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
