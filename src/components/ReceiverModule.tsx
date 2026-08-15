import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Button, Progress, Space, Typography, Row, Col, Tag, Statistic, Alert, Popconfirm, Result } from 'antd';
import {
  SyncOutlined,
  CameraOutlined,
  DownloadOutlined,
  DeleteOutlined,
  FileTextOutlined,
  AppstoreOutlined,
  ExclamationCircleOutlined
} from '@ant-design/icons';
import { BrowserMultiFormatReader } from '@zxing/library';
import { parseQRFramePayload, base64ToUint8Array, downloadReassembledFile, formatBytes } from '../utils/chunker';
import { ChunkMatrix } from './ChunkMatrix';
import { ViewfinderModal } from './ViewfinderModal';

const { Title, Text } = Typography;

export const ReceiverModule: React.FC = () => {
  // Transfer State
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [totalSize, setTotalSize] = useState<number>(0);
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [chunksMap, setChunksMap] = useState<Map<number, Uint8Array>>(new Map());
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [scannedFrameCount, setScannedFrameCount] = useState<number>(0);

  // Scanner & Stream State
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);

  // Video Element Ref for background continuous scanning
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);

  // Process decoded QR payload string (Handles both Meta & Data Compact Array payloads)
  const handleDecodedPayload = useCallback((rawText: string) => {
    const parsed = parseQRFramePayload(rawText);
    if (!parsed) return;

    setScannedFrameCount((prev) => prev + 1);

    // If new session detected, reset or initialize
    setSessionId((currentSid) => {
      if (currentSid && currentSid !== parsed.sid) {
        // Different session scanned - reset receiver state
        setChunksMap(new Map());
        setIsComplete(false);
        setFileName('');
        setTotalSize(0);
        setTotalChunks(0);
      }
      return parsed.sid;
    });

    if (parsed.type === 'meta') {
      // Received Metadata Frame [sid, -1, fn, size, total]
      setFileName(parsed.fn);
      setTotalSize(parsed.size);
      setTotalChunks(parsed.total);

      setChunksMap((prevMap) => {
        if (prevMap.size > 0 && prevMap.size === parsed.total) {
          setIsComplete(true);
        }
        return prevMap;
      });

    } else if (parsed.type === 'data') {
      // Received Data Frame [sid, seq, data]
      const byteChunk = base64ToUint8Array(parsed.data);

      setChunksMap((prevMap) => {
        if (prevMap.has(parsed.seq)) return prevMap; // already collected
        const updatedMap = new Map(prevMap);
        updatedMap.set(parsed.seq, byteChunk);

        setTotalChunks((tot) => {
          if (tot > 0 && updatedMap.size === tot) {
            setIsComplete(true);
          }
          return tot;
        });

        return updatedMap;
      });
    }
  }, []);

  // Continuous background decoding using ZXing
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

      if (bgVideoRef.current) {
        await reader.decodeFromVideoDevice(
          null, // Use default/back camera device
          bgVideoRef.current,
          (result, err) => {
            if (result && result.getText()) {
              handleDecodedPayload(result.getText());
            }
          }
        );

        if (bgVideoRef.current.srcObject instanceof MediaStream) {
          setMediaStream(bgVideoRef.current.srcObject);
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
    setSessionId(null);
    setFileName('');
    setTotalSize(0);
    setTotalChunks(0);
    setChunksMap(new Map());
    setIsComplete(false);
    setScannedFrameCount(0);
  };

  const receivedCount = chunksMap.size;
  const percent = totalChunks > 0 ? Math.round((receivedCount / totalChunks) * 100) : 0;
  const receivedBytes = Math.round((totalSize * receivedCount) / (totalChunks || 1));

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>
      {/* Background video element for continuous ZXing decoding */}
      <video
        ref={bgVideoRef}
        muted
        playsInline
        style={{ width: 1, height: 1, opacity: 0, position: 'absolute', pointerEvents: 'none' }}
      />

      {/* Header & Scanning Status */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <Title level={3} style={{ color: '#fff', margin: 0 }}>
            Receiver Module
          </Title>
          <Text style={{ color: '#94a3b8', fontSize: 13 }}>
            Continuous background QR scanner & non-scrolling matrix visualization
          </Text>
        </div>

        <Space wrap>
          {isScanning ? (
            <Tag color="success" icon={<SyncOutlined spin />} style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13 }}>
              Background Scanning Active
            </Tag>
          ) : (
            <Tag color="error" icon={<ExclamationCircleOutlined />} style={{ padding: '6px 14px', borderRadius: 20, fontSize: 13 }}>
              Scanner Inactive
            </Tag>
          )}

          <Button
            type="primary"
            icon={<CameraOutlined />}
            onClick={() => setIsModalOpen(true)}
            style={{ borderRadius: 10 }}
            id="btn-view-camera-viewfinder"
          >
            View Camera Viewfinder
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
                Clear Session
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

      {/* Completion Banner */}
      {isComplete ? (
        <Card className="glass-card pulse-badge" style={{ marginBottom: 24, textAlign: 'center', padding: 24, borderColor: '#10b981' }}>
          <Result
            status="success"
            title={<span style={{ color: '#fff', fontSize: 24, fontWeight: 800 }}>File Reconstruction Complete!</span>}
            subTitle={
              <span style={{ color: '#94a3b8', fontSize: 15 }}>
                All {totalChunks} chunks ({formatBytes(totalSize)}) verified and assembled cleanly for <strong>{fileName || 'Target File'}</strong>.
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
      ) : (
        /* Progress & Statistics Cards */
        <Row gutter={[20, 20]} style={{ marginBottom: 24 }}>
          <Col xs={24} sm={8}>
            <Card className="glass-card" size="small">
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Received Chunks</span>}
                value={receivedCount}
                suffix={totalChunks > 0 ? `/ ${totalChunks}` : ''}
                prefix={<AppstoreOutlined style={{ color: '#1677ff' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700 }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={8}>
            <Card className="glass-card" size="small">
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Received Bytes</span>}
                value={formatBytes(receivedBytes)}
                suffix={totalSize > 0 ? `of ${formatBytes(totalSize)}` : ''}
                prefix={<FileTextOutlined style={{ color: '#06b6d4' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700 }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={8}>
            <Card className="glass-card" size="small">
              <Statistic
                title={<span style={{ color: '#94a3b8', fontSize: 12 }}>Total Stream Scans</span>}
                value={scannedFrameCount}
                prefix={<SyncOutlined style={{ color: '#10b981' }} />}
                valueStyle={{ color: '#fff', fontWeight: 700 }}
              />
            </Card>
          </Col>
        </Row>
      )}

      {/* Progress Bar */}
      {sessionId && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <Text style={{ color: '#94a3b8', fontSize: 13 }}>
              Target File: <strong>{fileName || 'Awaiting Meta Frame...'}</strong> (Session: <code>{sessionId}</code>)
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
      )}

      {/* No-Scroll Dynamic Chunk Matrix Section */}
      <Card className="glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Title level={5} style={{ color: '#fff', margin: 0 }}>
            No-Scroll Dynamic Chunk Matrix ($N$ = {totalChunks || receivedCount || 0})
          </Title>
          <Tag color="blue" style={{ borderRadius: 8 }}>
            Fixed 250px Container
          </Tag>
        </div>

        {/* Matrix Visualization */}
        <ChunkMatrix
          totalChunks={totalChunks || receivedCount}
          acquiredChunks={chunksMap}
          fixedHeight={250}
        />
      </Card>
    </div>
  );
};
