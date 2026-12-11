import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Card, Button, Progress, Space, Typography, Row, Col, Tag, Statistic, Alert, Popconfirm, Result,
} from 'antd';
import {
  SyncOutlined, DownloadOutlined, DeleteOutlined, AudioOutlined, CheckCircleOutlined,
} from '@ant-design/icons';
import { AudioListener } from '../utils/audioTransport';
import { decodeAudioFrame } from '../utils/audioProtocol';
import { acceptDecoded, Session } from '../utils/receiver';
import { ReceivedFile, unpackPayload } from '../utils/protocol';
import { downloadFile } from '../utils/download';
import { formatBytes } from '../utils/format';
import { ChunkMatrix } from './ChunkMatrix';

const { Title, Text } = Typography;
const UI_REFRESH_MS = 250;

interface Stats {
  sessionId: number;
  received: number;
  total: number;
  percent: number;
  bytesPerSecond: number;
  secondsLeft: number | null;
  elapsed: number;
  blocks: number[];
}

export const AudioReceiver: React.FC = () => {
  const [stats, setStats]         = useState<Stats | null>(null);
  const [file, setFile]           = useState<ReceivedFile | null>(null);
  const [failure, setFailure]     = useState<string | null>(null);
  const [error, setError]         = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [level, setLevel]         = useState(0);
  const [heard, setHeard]         = useState(0);

  const listenerRef = useRef<AudioListener | null>(null);
  const sessionRef  = useRef<Session | null>(null);
  const finishedRef = useRef(false);
  const heardRef    = useRef(0);
  const generation  = useRef(0); // discards verification results after a reset

  const snapshot = useCallback(() => {
    setHeard(heardRef.current);
    const session = sessionRef.current;
    if (!session) return;
    const { decoder } = session;
    const total = decoder.layout.totalSymbols;
    const elapsed = (performance.now() - session.startedAt) / 1000;
    const symbolsPerSecond = elapsed > 0.5 ? decoder.rank / elapsed : 0;
    setStats({
      sessionId: session.id,
      received: decoder.rank,
      total,
      percent: Math.floor((decoder.rank / total) * 100),
      bytesPerSecond: symbolsPerSecond * decoder.symbolSize,
      secondsLeft: symbolsPerSecond ? (total - decoder.rank) / symbolsPerSecond : null,
      elapsed,
      blocks: decoder.blockProgress(),
    });
  }, []);

  const stop = useCallback(() => {
    listenerRef.current?.stop();
    listenerRef.current = null;
    setIsListening(false);
    setLevel(0);
  }, []);

  const handleBytes = useCallback((bytes: Uint8Array) => {
    if (finishedRef.current) return;
    const frame = decodeAudioFrame(bytes);
    if (!frame) return; // damaged or from some other ggwave user
    heardRef.current++;

    const session = acceptDecoded(sessionRef.current, frame, performance.now());
    sessionRef.current = session;
    if (!session?.decoder.complete) return;

    finishedRef.current = true;
    snapshot();
    stop();
    const current = generation.current;
    unpackPayload(session.decoder.result()).then(
      (received) => { if (current === generation.current) setFile(received); },
      (err) => { if (current === generation.current) setFailure(err instanceof Error ? err.message : String(err)); },
    );
  }, [snapshot, stop]);

  const start = useCallback(async () => {
    setError(null);
    const listener = new AudioListener();
    listenerRef.current = listener;
    try {
      await listener.start(handleBytes, setLevel);
      if (listenerRef.current !== listener) { listener.stop(); return; }
      setIsListening(true);
    } catch (err) {
      listener.stop();
      if (listenerRef.current === listener) listenerRef.current = null;
      const denied = err instanceof DOMException && err.name === 'NotAllowedError';
      setError(denied ? 'Microphone permission was denied. Allow it in the browser and try again.'
        : err instanceof Error ? err.message : String(err));
    }
  }, [handleBytes]);

  useEffect(() => () => { generation.current++; listenerRef.current?.stop(); }, []);

  useEffect(() => {
    if (!isListening) return;
    const timer = window.setInterval(snapshot, UI_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isListening, snapshot]);

  const handleReset = () => {
    generation.current++;
    stop();
    sessionRef.current = null;
    finishedRef.current = false;
    heardRef.current = 0;
    setStats(null); setFile(null); setFailure(null); setHeard(0);
  };

  const isFinished = file !== null || failure !== null;
  const label = (text: string) => <span style={{ color: '#94a3b8', fontSize: 11 }}>{text}</span>;
  const value = { color: '#fff', fontWeight: 700, fontSize: 16 };

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <Title level={3} style={{ color: '#fff', margin: 0 }}>Receiver Module · Sound</Title>
        <Space wrap>
          {file && <Tag color="green" icon={<CheckCircleOutlined />} style={{ padding: '6px 14px', borderRadius: 20 }}>Transfer Complete</Tag>}
          {isListening && <Tag color="processing" icon={<SyncOutlined spin />} style={{ padding: '6px 14px', borderRadius: 20 }}>Listening</Tag>}
          {(stats || heard > 0) && (
            <Popconfirm title="Reset session?" description="Discards everything received." onConfirm={handleReset} okText="Reset">
              <Button danger icon={<DeleteOutlined />}>Reset</Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      {error && <Alert type="error" showIcon message="Microphone Error" description={error} style={{ marginBottom: 16 }} />}

      {failure && (
        <Card className="glass-card" style={{ marginBottom: 20 }}>
          <Result
            status="error"
            title={<span style={{ color: '#fff' }}>{failure}</span>}
            extra={<Button type="primary" onClick={handleReset}>Listen again</Button>}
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
                {formatBytes(file.data.length)} verified · {stats.elapsed.toFixed(0)} s
              </span>
            }
            extra={<Button type="primary" size="large" icon={<DownloadOutlined />} onClick={() => downloadFile(file)}>Save file</Button>}
          />
        </Card>
      )}

      {!isFinished && (
        <Card className="glass-card" style={{ marginBottom: 20, textAlign: 'center' }}>
          <Title level={5} style={{ color: '#fff', margin: '0 0 10px', fontSize: 15 }}>
            <AudioOutlined style={{ marginRight: 6, color: '#1677ff' }} /> Hold this device's microphone near the sender's speaker
          </Title>
          {isListening ? (
            <>
              <div style={{ maxWidth: 360, margin: '16px auto 4px' }}>
                <Progress percent={Math.round(level * 100)} showInfo={false} strokeColor="#06b6d4" />
              </div>
              <Text style={{ color: '#94a3b8', fontSize: 12 }}>
                Input level · {heard} valid frame{heard === 1 ? '' : 's'} heard
                {heard === 0 && level < 0.02 ? ' · nothing audible yet, check the sender volume' : ''}
              </Text>
              <div style={{ marginTop: 12 }}>
                <Button onClick={stop}>Stop listening</Button>
              </div>
            </>
          ) : (
            <Button type="primary" size="large" icon={<AudioOutlined />} onClick={start} style={{ marginTop: 8 }}>
              {heard > 0 ? 'Resume listening' : 'Start listening'}
            </Button>
          )}
          <Text style={{ color: '#64748b', fontSize: 11, display: 'block', marginTop: 12 }}>
            Works best in a quiet room with devices under a metre apart. Music, speech and fans reduce speed.
          </Text>
        </Card>
      )}

      {stats && (
        <Card className="glass-card" style={{ marginBottom: 20 }}>
          <Text style={{ color: '#94a3b8', fontSize: 13 }}>
            Session <code>{stats.sessionId.toString(16).padStart(8, '0')}</code>
          </Text>
          <Progress percent={stats.percent} status={failure ? 'exception' : file ? 'success' : 'active'} />
          <Row gutter={[12, 12]}>
            <Col xs={12} sm={8}><Statistic title={label('Frames')} value={stats.received} suffix={`/ ${stats.total}`} valueStyle={value} /></Col>
            <Col xs={12} sm={8}><Statistic title={label('Speed')} value={`${stats.bytesPerSecond.toFixed(1)} B/s`} valueStyle={value} /></Col>
            <Col xs={12} sm={8}>
              <Statistic
                title={label('Time left')}
                value={stats.secondsLeft === null ? '–' : stats.secondsLeft > 90 ? `${Math.ceil(stats.secondsLeft / 60)} min` : `${Math.ceil(stats.secondsLeft)} s`}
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
