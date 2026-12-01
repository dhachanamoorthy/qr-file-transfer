import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Card, Button, Progress, Space, Typography, Row, Col,
  Tag, Statistic, Alert, Popconfirm, Result,
} from 'antd';
import {
  SyncOutlined, DownloadOutlined, DeleteOutlined, ScanOutlined, CheckCircleOutlined,
} from '@ant-design/icons';
import { useQrScanner } from '../hooks/useQrScanner';
import { acceptFrame, Session } from '../utils/receiver';
import { ReceivedFile, unpackPayload } from '../utils/protocol';
import { formatBytes } from '../utils/format';
import { ChunkMatrix } from './ChunkMatrix';

const { Title, Text } = Typography;

/** How often the screen is refreshed; decoding itself never waits for React */
const UI_REFRESH_MS = 200;
const DECODE_RATE_WINDOW_MS = 2000;

interface Stats {
  sessionId: number;
  received: number;
  total: number;
  percent: number;
  payloadLength: number;
  bytesPerSecond: number;
  decodesPerSecond: number;
  secondsLeft: number | null;
  elapsed: number;
  blocks: number[];
}

export const ReceiverModule: React.FC = () => {
  const [stats, setStats]     = useState<Stats | null>(null);
  const [file, setFile]       = useState<ReceivedFile | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const sessionRef  = useRef<Session | null>(null);
  const finishedRef = useRef<boolean>(false);
  const decodeTimes = useRef<number[]>([]);
  const generation  = useRef<number>(0); // discards verification results after a reset
  const stopRef     = useRef<() => void>(() => {});

  const snapshot = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;

    const now = performance.now();
    const times = decodeTimes.current;
    while (times.length && now - times[0] > DECODE_RATE_WINDOW_MS) times.shift();

    const { decoder } = session;
    const total = decoder.layout.totalSymbols;
    const elapsed = (now - session.startedAt) / 1000;
    const symbolsPerSecond = elapsed > 0.5 ? decoder.rank / elapsed : 0;

    setStats({
      sessionId: session.id,
      received: decoder.rank,
      total,
      percent: Math.floor((decoder.rank / total) * 100),
      payloadLength: decoder.payloadLength,
      bytesPerSecond: symbolsPerSecond * decoder.symbolSize,
      decodesPerSecond: times.length / (DECODE_RATE_WINDOW_MS / 1000),
      secondsLeft: symbolsPerSecond ? (total - decoder.rank) / symbolsPerSecond : null,
      elapsed,
      blocks: decoder.blockProgress(),
    });
  }, []);

  const handleBytes = useCallback((bytes: Uint8Array) => {
    if (finishedRef.current) return;
    const now = performance.now();
    decodeTimes.current.push(now);

    const session = acceptFrame(sessionRef.current, bytes, now);
    sessionRef.current = session;
    if (!session?.decoder.complete) return;

    finishedRef.current = true;
    snapshot();
    stopRef.current();

    const current = generation.current;
    unpackPayload(session.decoder.result()).then(
      (received) => { if (current === generation.current) setFile(received); },
      (err) => { if (current === generation.current) setFailure(err instanceof Error ? err.message : String(err)); },
    );
  }, [snapshot]);

  const { videoRef, isScanning, error, start, stop } = useQrScanner(handleBytes);
  stopRef.current = stop;

  useEffect(() => {
    start();
    return () => { generation.current++; };
  }, [start]);

  useEffect(() => {
    if (!isScanning) return;
    const timer = window.setInterval(snapshot, UI_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isScanning, snapshot]);

  const handleReset = () => {
    generation.current++;
    sessionRef.current = null;
    finishedRef.current = false;
    decodeTimes.current = [];
    setStats(null);
    setFile(null);
    setFailure(null);
    start();
  };

  const handleDownload = () => {
    if (!file) return;
    const url = URL.createObjectURL(new Blob([file.data as BlobPart], { type: file.type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15_000);
  };

  const isFinished = file !== null || failure !== null;
  const isVerifying = !isFinished && stats !== null && stats.received === stats.total;
  const label = (text: string) => <span style={{ color: '#94a3b8', fontSize: 11 }}>{text}</span>;
  const value = { color: '#fff', fontWeight: 700, fontSize: 16 };

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <Title level={3} style={{ color: '#fff', margin: 0 }}>Receiver Module</Title>
        <Space wrap>
          {file && (
            <Tag color="green" icon={<CheckCircleOutlined />} style={{ padding: '6px 14px', borderRadius: 20 }}>
              Transfer Complete
            </Tag>
          )}
          {isScanning && (
            <Tag color="processing" icon={<SyncOutlined spin />} style={{ padding: '6px 14px', borderRadius: 20 }}>
              Scanning
            </Tag>
          )}
          {stats && (
            <Popconfirm title="Reset session?" description="Discards everything received." onConfirm={handleReset} okText="Reset">
              <Button danger icon={<DeleteOutlined />}>Reset</Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      {error && !isFinished && (
        <Alert
          type="error" showIcon message="Camera Error" description={error}
          style={{ marginBottom: 16 }}
          action={<Button size="small" type="primary" onClick={start}>Retry</Button>}
        />
      )}

      {failure && (
        <Card className="glass-card" style={{ marginBottom: 20 }}>
          <Result
            status="error"
            title={<span style={{ color: '#fff' }}>{failure}</span>}
            extra={<Button type="primary" onClick={handleReset}>Scan again</Button>}
          />
        </Card>
      )}

      {file && stats && (
        <Card className="glass-card" style={{ marginBottom: 20, borderColor: '#10b981' }}>
          <Result
            status="success"
            title={<span style={{ color: '#fff', wordBreak: 'break-all' }}>{file.name}</span>}
            subTitle={
              <span style={{ color: '#94a3b8' }}>
                {formatBytes(file.data.length)} verified · {stats.elapsed.toFixed(1)} s ·{' '}
                {formatBytes(file.data.length / stats.elapsed)}/s
              </span>
            }
            extra={
              <Button type="primary" size="large" icon={<DownloadOutlined />} onClick={handleDownload}>
                Save file
              </Button>
            }
          />
        </Card>
      )}

      {/* Kept mounted so the camera can restart immediately after a reset */}
      <Card className="glass-card" style={{ marginBottom: 20, display: isFinished ? 'none' : undefined }}>
        <Title level={5} style={{ color: '#fff', margin: '0 0 10px', fontSize: 15 }}>
          <ScanOutlined style={{ marginRight: 6, color: '#1677ff' }} /> Fill the square with the sender's QR code
        </Title>
        {/* The square shown here is exactly the area that gets decoded */}
        <div style={{ width: '100%', maxWidth: 480, aspectRatio: '1', margin: '0 auto', background: '#000', borderRadius: 16, overflow: 'hidden' }}>
          <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      </Card>

      {stats && (
        <Card className="glass-card" style={{ marginBottom: 20 }}>
          <Text style={{ color: '#94a3b8', fontSize: 13 }}>
            {isVerifying ? 'Verifying…' : <>Session <code>{stats.sessionId.toString(16).padStart(8, '0')}</code></>}
          </Text>
          <Progress percent={stats.percent} status={failure ? 'exception' : file ? 'success' : 'active'} />
          <Row gutter={[12, 12]}>
            <Col xs={12} sm={6}>
              <Statistic title={label('Frames')} value={stats.received} suffix={`/ ${stats.total}`} valueStyle={value} />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic title={label('Speed')} value={`${formatBytes(stats.bytesPerSecond, 1)}/s`} valueStyle={value} />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic title={label('Decodes per second')} value={stats.decodesPerSecond.toFixed(1)} valueStyle={value} />
            </Col>
            <Col xs={12} sm={6}>
              <Statistic
                title={label('Time left')}
                value={stats.secondsLeft === null ? '–' : `${Math.ceil(stats.secondsLeft)} s`}
                valueStyle={value}
              />
            </Col>
          </Row>
        </Card>
      )}

      <Card className="glass-card">
        <Title level={5} style={{ color: '#fff', margin: '0 0 12px', fontSize: 15 }}>
          Progress by block{stats ? ` — ${stats.blocks.length}` : ''}
        </Title>
        <ChunkMatrix blocks={stats?.blocks ?? []} />
      </Card>
    </div>
  );
};
