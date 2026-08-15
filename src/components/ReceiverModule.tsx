import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Button, Progress, Space, Typography, Row, Col, Tag, Statistic, Alert, Popconfirm, Result } from 'antd';
import {
  SyncOutlined,
  CameraOutlined,
  DownloadOutlined,
  DeleteOutlined,
  FileTextOutlined,
  AppstoreOutlined,
  ExclamationCircleOutlined,
  CheckCircleOutlined,
  ScanOutlined,
  RocketOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import { BrowserMultiFormatReader } from '@zxing/library';
import { parseQRFramePayload, base64ToUint8Array, downloadReassembledFile, formatBytes } from '../utils/chunker';
import { FountainDecoder } from '../utils/fountain';
import { ChunkMatrix } from './ChunkMatrix';
import { ViewfinderModal } from './ViewfinderModal';

const { Title, Text, Paragraph } = Typography;

export const ReceiverModule: React.FC = () => {
  // Transfer State
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [totalSize, setTotalSize] = useState<number>(0);
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [chunksMap, setChunksMap] = useState<Map<number, Uint8Array>>(new Map());
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [scannedFrameCount, setScannedFrameCount] = useState<number>(0);

  // Workflow Confirmation State
  const [isMetaReceived, setIsMetaReceived] = useState<boolean>(false);
  const [isMetaConfirmed, setIsMetaConfirmed] = useState<boolean>(false);

  // Scanner & Stream State
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);

  // Decoder & Video Element Refs
  const fountainDecoderRef = useRef<FountainDecoder | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const inlineVideoRef = useRef<HTMLVideoElement | null>(null);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);

  // Process decoded QR payload string using Fountain Decoder
  const handleDecodedPayload = useCallback((rawText: string) => {
    const parsed = parseQRFramePayload(rawText);
    if (!parsed) return;

    setScannedFrameCount((prev) => prev + 1);

    if (parsed.type === 'meta') {
      // Received Metadata Frame [sid, -1, fn, size, total]
      setSessionId((currentSid) => {
        if (currentSid !== parsed.sid) {
          setFileName(parsed.fn);
          setTotalSize(parsed.size);
          setTotalChunks(parsed.total);
          setIsMetaReceived(true);
          // Initialize new Fountain Decoder
          fountainDecoderRef.current = new FountainDecoder(parsed.total);
          setChunksMap(new Map());
          setIsComplete(false);
          return parsed.sid;
        }
        return currentSid;
      });

    } else if (parsed.type === 'data') {
      // Received Zero-Metadata Data Frame [seq, data]
      const byteChunk = base64ToUint8Array(parsed.data);

      if (fountainDecoderRef.current) {
        const newlyResolved = fountainDecoderRef.current.addPacket(parsed.seq, byteChunk);
        if (newlyResolved || fountainDecoderRef.current.resolvedChunks.size > chunksMap.size) {
          const updatedResolvedMap = new Map(fountainDecoderRef.current.resolvedChunks);
          setChunksMap(updatedResolvedMap);

          const status = fountainDecoderRef.current.getProgress();
          if (status.isComplete) {
            setIsComplete(true);
          }
        }
      } else {
        // Fallback direct chunking if meta frame not scanned yet
        setChunksMap((prevMap) => {
          if (prevMap.has(parsed.seq)) return prevMap;
          const updatedMap = new Map(prevMap);
          updatedMap.set(parsed.seq, byteChunk);
          return updatedMap;
        });
      }
    }
  }, [chunksMap.size]);

  // Continuous camera decoding using ZXing
  const startBackgroundScanner = useCallback(async () => {
    try {
      setCameraError(null);
      setIsScanning(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera access is not supported on this browser context (requires HTTPS or localhost).');
        setIsScanning(false);
        return;
      }

      const reader = new BrowserMultiFormatReader();
      zxingReaderRef.current = reader;

      const targetVideo = inlineVideoRef.current || bgVideoRef.current;

      if (targetVideo) {
        await reader.decodeFromVideoDevice(
          null, // Use default/back camera device
          targetVideo,
          (result, err) => {
            if (result && result.getText()) {
              handleDecodedPayload(result.getText());
            }
          }
        );

        if (targetVideo.srcObject instanceof MediaStream) {
          setMediaStream(targetVideo.srcObject);
        }
      }
    } catch (err: any) {
      console.error('Camera initialization error:', err);
      setCameraError(err?.message || 'Unable to access camera device.');
      setIsScanning(false);
    }
  }, [handleDecodedPayload]);

  const stopBackgroundScanner = useCallback(() => {
    if (zxingReaderRef.current) {
      zxingReaderRef.current.reset();
      zxingReaderRef.current = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
      setMediaStream(null);
    }
    setIsScanning(false);
  }, [mediaStream]);

  useEffect(() => {
    startBackgroundScanner();
    return () => {
      stopBackgroundScanner();
    };
  }, []);

  const handleDownload = () => {
    if (chunksMap.size === 0) return;
    const downloadName = fileName || `airgap_received_file_${sessionId || 'transfer'}`;
    downloadReassembledFile(chunksMap, downloadName);
  };

  const handleResetSession = () => {
    fountainDecoderRef.current = null;
    setSessionId(null);
    setFileName('');
    setTotalSize(0);
    setTotalChunks(0);
    setChunksMap(new Map());
    setIsComplete(false);
    setIsMetaReceived(false);
    setIsMetaConfirmed(false);
    setScannedFrameCount(0);
  };

  const handleConfirmMetadata = () => {
    setIsMetaConfirmed(true);
  };

  const receivedCount = chunksMap.size;
  const percent = totalChunks > 0 ? Math.round((receivedCount / totalChunks) * 100) : 0;
  const receivedBytes = Math.round((totalSize * receivedCount) / (totalChunks || 1));

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>
      {/* Hidden fallback video element */}
      <video
        ref={bgVideoRef}
        muted
        playsInline
        style={{ width: 1, height: 1, opacity: 0, position: 'absolute', pointerEvents: 'none' }}
      />

      {/* Module Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <Title level={3} style={{ color: '#fff', margin: 0 }}>
            Receiver Module
          </Title>
          <Text style={{ color: '#94a3b8', fontSize: 13 }}>
            Fountain Code (FEC) rateless QR camera scanner & dynamic chunk matrix
          </Text>
        </div>

        <Space wrap>
          {isScanning ? (
            <Tag color="success" icon={<SyncOutlined spin />} style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13 }}>
              Camera Scanner Active
            </Tag>
          ) : (
            <Tag color="error" icon={<ExclamationCircleOutlined />} style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13 }}>
              Scanner Inactive
            </Tag>
          )}

          <Tag color="gold" icon={<ThunderboltOutlined />} style={{ padding: '6px 12px', borderRadius: 20, fontSize: 12 }}>
            Fountain FEC Enabled
          </Tag>

          <Button
            type="primary"
            icon={<CameraOutlined />}
            onClick={() => setIsModalOpen(true)}
            style={{ borderRadius: 10 }}
            id="btn-view-camera-viewfinder"
          >
            Viewfinder Modal
          </Button>

          {sessionId && (
            <Popconfirm
              title="Reset Receiver Session?"
              description="This will clear all collected chunks for current session."
              onConfirm={handleResetSession}
              okText="Yes, Reset"
              cancelText="Cancel"
            >
              <Button danger icon={<DeleteOutlined />} style={{ borderRadius: 10 }} id="btn-reset-receiver">
                Reset Session
              </Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      {cameraError && (
        <Alert
          type="error"
          message="Camera Access Error"
          description={cameraError}
          showIcon
          style={{ marginBottom: 20, borderRadius: 12 }}
          action={
            <Button size="small" type="primary" onClick={startBackgroundScanner}>
              Retry Camera Access
            </Button>
          }
        />
      )}

      {/* Decoupled Viewfinder Modal */}
      <ViewfinderModal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        stream={mediaStream}
        cameraError={cameraError}
      />

      {/* WORKFLOW STAGE 1: File Metadata Confirmation Card */}
      {isMetaReceived && !isMetaConfirmed && (
        <Card className="glass-card pulse-badge" style={{ marginBottom: 24, padding: 12, borderColor: '#06b6d4' }}>
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <Tag color="cyan" style={{ borderRadius: 20, padding: '4px 16px', fontSize: 14, marginBottom: 12 }}>
              <CheckCircleOutlined style={{ marginRight: 6 }} /> Sender File Metadata Scanned
            </Tag>
            <Title level={4} style={{ color: '#fff', margin: '4px 0 8px 0' }}>
              Incoming File Transfer Request
            </Title>
            <Paragraph style={{ color: '#94a3b8', fontSize: 14 }}>
              The Sender has staged a file. Confirm details below to start receiving stream chunks.
            </Paragraph>
          </div>

          <Row gutter={[16, 16]} style={{ background: 'rgba(15, 23, 42, 0.8)', padding: 16, borderRadius: 12, marginBottom: 20 }}>
            <Col xs={24} sm={12}>
              <Text style={{ color: '#94a3b8', fontSize: 12 }}>File Name</Text>
              <div style={{ color: '#fff', fontWeight: 700, fontSize: 16, wordBreak: 'break-all' }}>
                {fileName}
              </div>
            </Col>
            <Col xs={12} sm={6}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 12 }}>File Size</span>}
                value={formatBytes(totalSize)}
                valueStyle={{ color: '#fff', fontSize: 16, fontWeight: 700 }}
              />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Total Chunks ($N$)</span>}
                value={totalChunks}
                prefix={<AppstoreOutlined style={{ color: '#06b6d4' }} />}
                valueStyle={{ color: '#fff', fontSize: 16, fontWeight: 700 }}
              />
            </Col>
          </Row>

          <div style={{ textAlign: 'center' }}>
            <Space size="middle">
              <Button
                type="primary"
                size="large"
                icon={<RocketOutlined />}
                onClick={handleConfirmMetadata}
                style={{
                  borderRadius: 12,
                  height: 48,
                  padding: '0 32px',
                  fontSize: 16,
                  fontWeight: 700,
                  background: 'linear-gradient(135deg, #1677ff 0%, #06b6d4 100%)',
                  border: 'none',
                  boxShadow: '0 8px 24px rgba(22, 119, 255, 0.4)'
                }}
                id="btn-confirm-start-receiving"
              >
                Confirm & Start Receiving Stream
              </Button>
              <Button danger size="large" onClick={handleResetSession} style={{ borderRadius: 12, height: 48 }}>
                Cancel
              </Button>
            </Space>
          </div>
        </Card>
      )}

      {/* Completion Banner */}
      {isComplete && (
        <Card className="glass-card pulse-badge" style={{ marginBottom: 24, textAlign: 'center', padding: 24, borderColor: '#10b981' }}>
          <Result
            status="success"
            title={<span style={{ color: '#fff', fontSize: 24, fontWeight: 800 }}>Fountain File Reconstruction Complete!</span>}
            subTitle={
              <span style={{ color: '#94a3b8', fontSize: 15 }}>
                All {totalChunks} chunks ({formatBytes(totalSize)}) decoded and assembled cleanly for <strong>{fileName || 'Target File'}</strong>.
              </span>
            }
            extra={[
              <Button
                type="primary"
                size="large"
                key="download"
                icon={<DownloadOutlined />}
                onClick={handleDownload}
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
                id="btn-save-file-to-device"
              >
                Save File to Device
              </Button>
            ]}
          />
        </Card>
      )}

      {/* RECEIVER SCREEN LAYOUT:
          1. TOP: Scanner UI (Live Video Viewfinder)
          2. MIDDLE: Progress Bar & Transfer Statistics
          3. BOTTOM: No-Scroll Dynamic Chunk Matrix (Chunk Bucketing UI)
      */}
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        {/* 1. TOP: Scanner UI */}
        <Card className="glass-card" style={{ padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Title level={5} style={{ color: '#fff', margin: 0 }}>
              <ScanOutlined style={{ marginRight: 8, color: '#1677ff' }} /> QR Scanner Camera Feed
            </Title>
            <Tag color="cyan" style={{ borderRadius: 8 }}>
              {isMetaConfirmed ? 'Fountain FEC Stream Active' : 'Scanning Meta Info'}
            </Tag>
          </div>

          <div
            style={{
              position: 'relative',
              width: '100%',
              height: 280,
              background: '#000',
              borderRadius: 16,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <video
              ref={inlineVideoRef}
              autoPlay
              playsInline
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />

            {/* Target Box Overlay */}
            <div className="viewfinder-target-box">
              <div className="viewfinder-corner corner-tl" />
              <div className="viewfinder-corner corner-tr" />
              <div className="viewfinder-corner corner-bl" />
              <div className="viewfinder-corner corner-br" />
              <div className="laser-line" />
            </div>
          </div>
        </Card>

        {/* 2. MIDDLE: Progress & Statistics */}
        {(isMetaConfirmed || sessionId) && (
          <Card className="glass-card">
            {/* Progress Bar */}
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                  File: <strong>{fileName || 'Awaiting Metadata...'}</strong> (Session: <code>{sessionId}</code>)
                </Text>
                <Text style={{ color: '#fff', fontWeight: 700 }}>
                  {percent}% Completed
                </Text>
              </div>
              <Progress
                percent={percent}
                status={isComplete ? 'success' : 'active'}
                strokeColor={{ '0%': '#1677ff', '100%': '#10b981' }}
              />
            </div>

            <Row gutter={[16, 16]}>
              <Col xs={24} sm={8}>
                <Statistic
                  title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Resolved Chunks</span>}
                  value={receivedCount}
                  suffix={totalChunks > 0 ? `/ ${totalChunks}` : ''}
                  prefix={<AppstoreOutlined style={{ color: '#1677ff' }} />}
                  valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 18 }}
                />
              </Col>
              <Col xs={24} sm={8}>
                <Statistic
                  title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Received Bytes</span>}
                  value={formatBytes(receivedBytes)}
                  suffix={totalSize > 0 ? `of ${formatBytes(totalSize)}` : ''}
                  prefix={<FileTextOutlined style={{ color: '#06b6d4' }} />}
                  valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 18 }}
                />
              </Col>
              <Col xs={24} sm={8}>
                <Statistic
                  title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Scanned Frame Packets</span>}
                  value={scannedFrameCount}
                  prefix={<SyncOutlined style={{ color: '#10b981' }} />}
                  valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 18 }}
                />
              </Col>
            </Row>
          </Card>
        )}

        {/* 3. BOTTOM: No-Scroll Dynamic Chunk Matrix (Chunk Bucketing UI below Scanner) */}
        <Card className="glass-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Title level={5} style={{ color: '#fff', margin: 0 }}>
              No-Scroll Chunk Bucketing Matrix ($N$ = {totalChunks || receivedCount || 0})
            </Title>
            <Tag color="blue" style={{ borderRadius: 8 }}>
              Fixed 250px Container
            </Tag>
          </div>

          <ChunkMatrix
            totalChunks={totalChunks || receivedCount}
            acquiredChunks={chunksMap}
            fixedHeight={250}
          />
        </Card>
      </Space>
    </div>
  );
};
