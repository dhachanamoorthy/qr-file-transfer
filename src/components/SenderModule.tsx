import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Upload, Button, Slider, Progress, Space, Typography, Row, Col, Tag, Statistic, Tooltip } from 'antd';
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
  InfoCircleOutlined
} from '@ant-design/icons';
import { QRCodeSVG } from 'qrcode.react';
import { QRFramePayload, FileMetadata } from '../types/transfer';
import { sliceFileIntoChunks, generateSessionId, formatBytes, CHUNK_SIZE_BYTES } from '../utils/chunker';

const { Title, Text, Paragraph } = Typography;
const { Dragger } = Upload;

export const SenderModule: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [chunks, setChunks] = useState<QRFramePayload[]>([]);
  const [metadata, setMetadata] = useState<FileMetadata | null>(null);
  const [currentFrameIndex, setCurrentFrameIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [fps, setFps] = useState<number>(8);
  const [chunkSizeBytes, setChunkSizeBytes] = useState<number>(CHUNK_SIZE_BYTES);
  const [qrSize, setQrSize] = useState<number>(320);

  const animationTimerRef = useRef<number | null>(null);

  // Responsive QR Size calculation: min(Viewport Width * 0.75, 400px)
  const updateQrSize = useCallback(() => {
    const width = window.innerWidth;
    const computedSize = Math.min(Math.floor(width * 0.75), 400);
    setQrSize(Math.max(computedSize, 220)); // Keep minimum readable size 220px
  }, []);

  useEffect(() => {
    updateQrSize();
    window.addEventListener('resize', updateQrSize);
    return () => window.removeEventListener('resize', updateQrSize);
  }, [updateQrSize]);

  // Handle file selection and chunking
  const processFile = (selectedFile: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const buffer = e.target?.result as ArrayBuffer;
      if (!buffer) return;

      const sid = generateSessionId();
      const generatedChunks = sliceFileIntoChunks(selectedFile, buffer, sid, chunkSizeBytes);
      
      const meta: FileMetadata = {
        name: selectedFile.name,
        size: selectedFile.size,
        type: selectedFile.type || 'application/octet-stream',
        totalChunks: generatedChunks.length,
        sessionId: sid,
        estimatedCycleTimeSec: parseFloat((generatedChunks.length / fps).toFixed(1)),
      };

      setFile(selectedFile);
      setChunks(generatedChunks);
      setMetadata(meta);
      setCurrentFrameIndex(0);
      setIsPlaying(true);
    };
    reader.readAsArrayBuffer(selectedFile);
  };

  // Re-chunk if payload chunk size changes
  useEffect(() => {
    if (file) {
      processFile(file);
    }
  }, [chunkSizeBytes]);

  // Streaming timer loop
  useEffect(() => {
    if (isPlaying && chunks.length > 0) {
      const intervalMs = 1000 / fps;
      animationTimerRef.current = window.setInterval(() => {
        setCurrentFrameIndex((prevIndex) => (prevIndex + 1) % chunks.length);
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
  }, [isPlaying, fps, chunks.length]);

  const handleReset = () => {
    setIsPlaying(false);
    setFile(null);
    setChunks([]);
    setMetadata(null);
    setCurrentFrameIndex(0);
  };

  const currentPayloadString = chunks.length > 0 ? JSON.stringify(chunks[currentFrameIndex]) : '';

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>
      <Title level={3} style={{ color: '#fff', marginBottom: 24, textAlign: 'center' }}>
        Sender Module
      </Title>

      {!file ? (
        /* File Ingestion & Staging Stage */
        <Card className="glass-card" style={{ padding: 24 }}>
          <div className="custom-dragger">
            <Dragger
              name="file"
              multiple={false}
              beforeUpload={(selectedFile) => {
                processFile(selectedFile);
                return false; // Prevent automatic upload
              }}
              showUploadList={false}
              id="file-uploader-dragger"
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined style={{ fontSize: 54, color: '#1677ff' }} />
              </p>
              <p className="ant-upload-text" style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>
                Click or drag file to this area to stage for stream
              </p>
              <p className="ant-upload-hint" style={{ color: '#94a3b8' }}>
                Files will be processed entirely in your browser into micro-chunks (~500 bytes each) and streamed securely.
              </p>
            </Dragger>
          </div>
        </Card>
      ) : (
        /* Active Transmission & Metadata Stage */
        <Row gutter={[24, 24]}>
          {/* QR Stream Stage */}
          <Col xs={24} md={14}>
            <Card className="glass-card" style={{ textAlign: 'center', padding: 12 }}>
              <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Tag color={isPlaying ? 'processing' : 'warning'} style={{ borderRadius: 12, padding: '4px 12px' }}>
                  {isPlaying ? 'Streaming Active' : 'Stream Paused'}
                </Tag>

                <Tag color="geekblue" style={{ borderRadius: 12 }}>
                  Session: <code>{metadata?.sessionId}</code>
                </Tag>
              </div>

              {/* QR Container */}
              <div className="qr-stage-container" style={{ width: qrSize + 32, height: qrSize + 32 }}>
                {currentPayloadString && (
                  <QRCodeSVG
                    value={currentPayloadString}
                    size={qrSize}
                    level="L" // Low error correction as required for Version 8-12 low density
                    includeMargin={true}
                  />
                )}
              </div>

              {/* Progress Bar & Frame Status */}
              <div style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                    Frame Progress
                  </Text>
                  <Text style={{ color: '#fff', fontWeight: 600, fontSize: 13 }}>
                    Frame {currentFrameIndex + 1} / {chunks.length}
                  </Text>
                </div>
                <Progress
                  percent={parseFloat((((currentFrameIndex + 1) / chunks.length) * 100).toFixed(1))}
                  showInfo={false}
                  strokeColor={{ '0%': '#1677ff', '100%': '#06b6d4' }}
                />
              </div>

              {/* Control Strip */}
              <Space size="middle" style={{ marginTop: 24 }}>
                <Button
                  type="primary"
                  size="large"
                  icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                  onClick={() => setIsPlaying(!isPlaying)}
                  style={{ borderRadius: 10, minWidth: 140 }}
                  id="btn-toggle-stream"
                >
                  {isPlaying ? 'Pause Stream' : 'Start Stream'}
                </Button>
                <Button
                  danger
                  size="large"
                  icon={<ReloadOutlined />}
                  onClick={handleReset}
                  style={{ borderRadius: 10 }}
                  id="btn-reset-file"
                >
                  Reset File
                </Button>
              </Space>
            </Card>
          </Col>

          {/* Metadata & Controls Panel */}
          <Col xs={24} md={10}>
            <Space direction="vertical" size="large" style={{ width: '100%' }}>
              {/* Metadata Card */}
              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', marginTop: 0, marginBottom: 16 }}>
                  <FileOutlined style={{ marginRight: 8, color: '#1677ff' }} /> File Metadata
                </Title>
                
                <Row gutter={[16, 16]}>
                  <Col span={24}>
                    <Text style={{ color: '#94a3b8', fontSize: 12 }}>File Name</Text>
                    <div style={{ color: '#fff', fontWeight: 600, wordBreak: 'break-all' }}>
                      {metadata?.name}
                    </div>
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 12 }}>File Size</span>}
                      value={metadata ? formatBytes(metadata.size) : '0 B'}
                      valueStyle={{ color: '#fff', fontSize: 18, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={12}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Total Chunks (N)</span>}
                      value={metadata?.totalChunks || 0}
                      prefix={<AppstoreOutlined style={{ color: '#06b6d4' }} />}
                      valueStyle={{ color: '#fff', fontSize: 18, fontWeight: 700 }}
                    />
                  </Col>
                  <Col span={24}>
                    <Statistic
                      title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Est. Cycle Time per Pass</span>}
                      value={(metadata?.totalChunks ? metadata.totalChunks / fps : 0).toFixed(1)}
                      suffix="sec"
                      prefix={<ClockCircleOutlined style={{ color: '#10b981' }} />}
                      valueStyle={{ color: '#10b981', fontSize: 18, fontWeight: 700 }}
                    />
                  </Col>
                </Row>
              </Card>

              {/* Speed & Tuning Controls Panel */}
              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', marginTop: 0, marginBottom: 16 }}>
                  <SettingOutlined style={{ marginRight: 8, color: '#06b6d4' }} /> Transmission Controls
                </Title>

                {/* FPS Slider */}
                <div style={{ marginBottom: 16 }}>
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

                {/* Chunk Size Fine-Tuning */}
                <div style={{ marginTop: 24 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                      Payload Chunk Size
                      <Tooltip title="Size per frame. ~500 bytes maintains optimal low-density QR code acquisition for mobile camera sensors.">
                        <InfoCircleOutlined style={{ marginLeft: 6, color: '#64748b' }} />
                      </Tooltip>
                    </Text>
                    <Tag color="blue" style={{ margin: 0 }}>{chunkSizeBytes} B</Tag>
                  </div>
                  <Slider
                    min={200}
                    max={800}
                    step={50}
                    value={chunkSizeBytes}
                    onChange={(val) => setChunkSizeBytes(val)}
                    marks={{ 200: '200B', 500: '500B', 800: '800B' }}
                  />
                </div>
              </Card>
            </Space>
          </Col>
        </Row>
      )}
    </div>
  );
};
