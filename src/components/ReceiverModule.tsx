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
  ScanOutlined,
  CheckCircleOutlined
} from '@ant-design/icons';
import { BrowserMultiFormatReader } from '@zxing/library';
import { parseQRFramePayload, base64ToUint8Array, downloadReassembledFile, formatBytes } from '../utils/chunker';
import { ChunkMatrix } from './ChunkMatrix';
import { ViewfinderModal } from './ViewfinderModal';

const { Title, Text } = Typography;

export const ReceiverModule: React.FC = () => {
  // Transfer State
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [chunksMap, setChunksMap] = useState<Map<number, Uint8Array>>(new Map());
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  
  // Optical Performance Counters
  const [totalCameraScans, setTotalCameraScans] = useState<number>(0);

  // Scanner & Stream State
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);

  // Video Element Refs
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const inlineVideoRef = useRef<HTMLVideoElement | null>(null);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);

  // Instant Direct Stream Frame Processor [sid, seq, total, data]
  const handleDecodedPayload = useCallback((rawText: string) => {
    const parsed = parseQRFramePayload(rawText);
    if (!parsed) return;

    setTotalCameraScans((prev) => prev + 1);

    // If new session detected, reset state
    setSessionId((currentSid) => {
      if (currentSid && currentSid !== parsed.sid) {
        setChunksMap(new Map());
        setIsComplete(false);
      }
      return parsed.sid;
    });

    // Set total chunks directly from frame
    setTotalChunks(parsed.total);

    // Process chunk data frame
    const byteChunk = base64ToUint8Array(parsed.data);

    setChunksMap((prevMap) => {
      if (prevMap.has(parsed.seq)) return prevMap; // Ignore duplicate scans without state mutation
      const updatedMap = new Map(prevMap);
      updatedMap.set(parsed.seq, byteChunk);

      if (updatedMap.size === parsed.total && parsed.total > 0) {
        setIsComplete(true);
      }

      return updatedMap;
    });
  }, []);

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
          null, // Use default back camera device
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

  // Start camera when component mounts or until transfer complete
  useEffect(() => {
    if (!isComplete) {
      startBackgroundScanner();
    } else {
      stopBackgroundScanner(); // Stop camera when completed!
    }
    return () => {
      stopBackgroundScanner();
    };
  }, [isComplete]);

  const handleDownload = async () => {
    if (chunksMap.size === 0) return;
    setIsDownloading(true);
    try {
      const downloadName = `airgap_received_${sessionId || 'file'}.bin`;
      await downloadReassembledFile(chunksMap, downloadName);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleResetSession = () => {
    setSessionId(null);
    setTotalChunks(0);
    setChunksMap(new Map());
    setIsComplete(false);
    setTotalCameraScans(0);
    startBackgroundScanner();
  };

  const receivedCount = chunksMap.size;
  const percent = totalChunks > 0 ? Math.round((receivedCount / totalChunks) * 100) : 0;
  
  // Calculate total received byte volume
  let receivedBytes = 0;
  for (const chunk of chunksMap.values()) {
    receivedBytes += chunk.length;
  }

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 12px', boxSizing: 'border-box' }}>
      {/* Hidden fallback video element */}
      <video
        ref={bgVideoRef}
        muted
        playsInline
        style={{ width: 1, height: 1, opacity: 0, position: 'absolute', pointerEvents: 'none' }}
      />

      {/* Module Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <Title level={3} style={{ color: '#fff', margin: 0 }}>
            Receiver Module
          </Title>
          <Text style={{ color: '#94a3b8', fontSize: 13 }}>
            Instant optical QR stream receiver & dynamic chunk matrix
          </Text>
        </div>

        <Space wrap>
          {!isComplete && isScanning && (
            <Tag color="success" icon={<SyncOutlined spin />} style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13 }}>
              Camera Scanner Active
            </Tag>
          )}

          {isComplete && (
            <Tag color="green" icon={<CheckCircleOutlined />} style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13, fontWeight: 700 }}>
              Transfer Completed
            </Tag>
          )}

          {!isComplete && (
            <Button
              type="primary"
              icon={<CameraOutlined />}
              onClick={() => setIsModalOpen(true)}
              style={{ borderRadius: 10 }}
              id="btn-view-camera-viewfinder"
            >
              Viewfinder Modal
            </Button>
          )}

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

      {/* COMPLETION BANNER: When complete, Scanner hides and completion banner displays */}
      {isComplete ? (
        <Card className="glass-card pulse-badge" style={{ marginBottom: 20, textAlign: 'center', padding: 20, borderColor: '#10b981' }}>
          <Result
            status="success"
            title={<span style={{ color: '#fff', fontSize: 24, fontWeight: 800 }}>File Stream Complete & Verified!</span>}
            subTitle={
              <span style={{ color: '#94a3b8', fontSize: 14 }}>
                All {totalChunks} chunks ({formatBytes(receivedBytes)}) received cleanly. Click below to decompress and save file to device.
              </span>
            }
            extra={[
              <Button
                type="primary"
                size="large"
                key="download"
                icon={<DownloadOutlined />}
                loading={isDownloading}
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
                Decompress & Save File to Device
              </Button>
            ]}
          />
        </Card>
      ) : (
        /* ACTIVE SCANNER UI: Only displays while scanning (Hides on completion as requested!) */
        <Card className="glass-card" style={{ padding: 12, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
              <ScanOutlined style={{ marginRight: 6, color: '#1677ff' }} /> QR Scanner Camera Feed
            </Title>
            <Tag color="cyan" style={{ borderRadius: 8 }}>
              {sessionId ? `Receiving Session: ${sessionId}` : 'Point Camera at Sender QR'}
            </Tag>
          </div>

          <div
            style={{
              position: 'relative',
              width: '100%',
              height: 260,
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
      )}

      {/* Progress & Transfer Statistics */}
      {sessionId && (
        <Card className="glass-card" style={{ marginBottom: 20 }}>
          {/* Progress Bar */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={{ color: '#94a3b8', fontSize: 13 }}>
                Session: <code>{sessionId}</code>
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

          <Row gutter={[12, 12]}>
            <Col xs={24} sm={8}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Unique Acquired Chunks</span>}
                value={receivedCount}
                suffix={totalChunks > 0 ? `/ ${totalChunks}` : ''}
                prefix={<AppstoreOutlined style={{ color: '#1677ff' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 17 }}
              />
            </Col>
            <Col xs={24} sm={8}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Streamed Payload</span>}
                value={formatBytes(receivedBytes)}
                prefix={<FileTextOutlined style={{ color: '#06b6d4' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 17 }}
              />
            </Col>
            <Col xs={24} sm={8}>
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 11 }}>Camera Frame Scans</span>}
                value={totalCameraScans}
                prefix={<SyncOutlined style={{ color: '#10b981' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700, fontSize: 17 }}
              />
            </Col>
          </Row>
        </Card>
      )}

      {/* Dynamic Chunk Matrix (Chunk Bucketing UI below Scanner) */}
      <Card className="glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Title level={5} style={{ color: '#fff', margin: 0, fontSize: 15 }}>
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
    </div>
  );
};
