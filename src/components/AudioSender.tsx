import React, { useState, useEffect, useRef } from 'react';
import { Card, Upload, Button, Space, Typography, Row, Col, Statistic, Segmented, Alert } from 'antd';
import {
  InboxOutlined, PlayCircleOutlined, PauseCircleOutlined, ReloadOutlined,
  FileOutlined, SettingOutlined, SoundOutlined,
} from '@ant-design/icons';
import { FountainEncoder } from '../utils/fountain';
import { packPayload, randomSessionId } from '../utils/protocol';
import {
  AUDIO_FRAME_SIZE, AUDIO_RECOMMENDED_BYTES, AUDIO_SYMBOL_SIZE, MAX_AUDIO_PAYLOAD_BYTES, audioFrameAt,
} from '../utils/audioProtocol';
import { AUDIO_PRESETS, AudioPreset, estimateFrameSeconds } from '../utils/ggwaveCodec';
import { AudioTransmitter } from '../utils/audioTransport';
import { formatBytes } from '../utils/format';

const { Title, Text } = Typography;
const { Dragger } = Upload;

interface Prepared { file: File; payload: Uint8Array }
interface Stream { sessionId: number; encoder: FountainEncoder }

function formatDuration(seconds: number): string {
  if (seconds < 90) return `${Math.ceil(seconds)} s`;
  const minutes = seconds / 60;
  return minutes < 90 ? `${Math.ceil(minutes)} min` : `${(minutes / 60).toFixed(1)} h`;
}

export const AudioSender: React.FC = () => {
  const [prepared, setPrepared]   = useState<Prepared | null>(null);
  const [stream, setStream]       = useState<Stream | null>(null);
  const [preset, setPreset]       = useState<AudioPreset>('balanced');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [error, setError]         = useState<string | null>(null);
  const [framesSent, setFramesSent] = useState(0);

  const frameRef   = useRef(0);   // position in the endless symbol stream
  const requestRef = useRef(0);   // discards results of superseded file picks

  const processFile = async (file: File) => {
    const request = ++requestRef.current;
    setError(null);
    setIsPreparing(true);
    try {
      if (file.size > MAX_AUDIO_PAYLOAD_BYTES - 1024) {
        throw new Error(`Sound transfer is limited to ${formatBytes(MAX_AUDIO_PAYLOAD_BYTES)}. Use the QR transport for larger files.`);
      }
      const data = new Uint8Array(await file.arrayBuffer());
      const payload = await packPayload(file.name, file.type, data);
      if (request !== requestRef.current) return;
      if (payload.length >= MAX_AUDIO_PAYLOAD_BYTES) throw new Error('File is too large for sound transfer.');
      setPrepared({ file, payload });
    } catch (err) {
      if (request === requestRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (request === requestRef.current) setIsPreparing(false);
    }
  };

  useEffect(() => () => { requestRef.current++; }, []);

  // A new session starts only when the file changes (the preset only changes the modulation)
  useEffect(() => {
    frameRef.current = 0;
    setFramesSent(0);
    setIsPlaying(false);
    if (!prepared) { setStream(null); return; }
    const sessionId = randomSessionId();
    setStream({ sessionId, encoder: new FountainEncoder(prepared.payload, AUDIO_SYMBOL_SIZE, sessionId) });
  }, [prepared]);

  // Broadcasting: a fresh transmitter per start / preset change, continuing from the same frame
  useEffect(() => {
    if (!stream || !isPlaying) return;
    const { encoder, sessionId } = stream;
    const payloadLength = prepared!.payload.length;
    const transmitter = new AudioTransmitter();
    transmitter.start({
      preset,
      startAt: frameRef.current,
      frameAt: (n) => audioFrameAt(encoder, sessionId, payloadLength, n),
      onFrame: (n) => { frameRef.current = n + 1; setFramesSent(n + 1); },
    }).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
      setIsPlaying(false);
    });
    return () => transmitter.stop();
  }, [stream, preset, isPlaying, prepared]);

  const handleReset = () => {
    requestRef.current++;
    setPrepared(null);
    setIsPreparing(false);
    setError(null);
  };

  const symbols = stream?.encoder.layout.totalSymbols ?? 0;
  const frameSeconds = estimateFrameSeconds(preset, AUDIO_FRAME_SIZE);
  // Fountain overhead: the receiver needs a few percent more than the source symbols
  const totalSeconds = symbols * 1.05 * frameSeconds;
  const label = (text: string) => <span style={{ color: '#94a3b8', fontSize: 11 }}>{text}</span>;
  const value = { color: '#fff', fontSize: 14, fontWeight: 700 };

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '16px 12px' }}>
      <Title level={3} style={{ color: '#fff', marginBottom: 20, textAlign: 'center' }}>
        Sender Module · Sound
      </Title>

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} closable onClose={() => setError(null)} />}

      {!prepared ? (
        <Card className="glass-card" style={{ padding: 16 }}>
          {isPreparing && <div style={{ textAlign: 'center', marginBottom: 16, color: '#06b6d4' }}>Preparing file…</div>}
          <div className="custom-dragger">
            <Dragger
              name="file"
              multiple={false}
              beforeUpload={(f) => { processFile(f); return false; }}
              showUploadList={false}
              id="audio-file-uploader-dragger"
            >
              <p className="ant-upload-drag-icon"><InboxOutlined style={{ fontSize: 48, color: '#1677ff' }} /></p>
              <p className="ant-upload-text" style={{ color: '#fff', fontSize: 16, fontWeight: 600 }}>
                Click or drag a file to send it as sound
              </p>
              <p className="ant-upload-hint" style={{ color: '#94a3b8', fontSize: 12 }}>
                About 10–30 bytes per second: best for small files such as notes, keys and links.
              </p>
            </Dragger>
          </div>
        </Card>
      ) : (
        <Row gutter={[20, 20]}>
          <Col xs={24} lg={16}>
            <Card className="glass-card" styles={{ body: { padding: 24, textAlign: 'center' } }}>
              {prepared.payload.length > AUDIO_RECOMMENDED_BYTES && (
                <Alert
                  type="warning" showIcon style={{ marginBottom: 16, textAlign: 'left' }}
                  message={`This will take about ${formatDuration(totalSeconds)} by sound`}
                  description="The QR transport is far faster for files of this size."
                />
              )}
              <div className={isPlaying ? 'audio-pulse' : undefined} style={{ fontSize: 72, color: isPlaying ? '#06b6d4' : '#475569', lineHeight: 1 }}>
                <SoundOutlined />
              </div>
              <div style={{ color: '#94a3b8', margin: '12px 0 20px', minHeight: 22 }}>
                {isPlaying
                  ? `Broadcasting frame ${framesSent}… keep the receiver's microphone close to this speaker`
                  : 'Ready. Raise the volume to about 70%, then start.'}
              </div>
              <Space size="middle" wrap style={{ justifyContent: 'center' }}>
                <Button
                  type="primary" size="large"
                  icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                  onClick={() => setIsPlaying(!isPlaying)}
                >
                  {isPlaying ? 'Pause' : framesSent > 0 ? 'Resume' : 'Start broadcasting'}
                </Button>
                <Button danger size="large" icon={<ReloadOutlined />} onClick={handleReset}>Change File</Button>
              </Space>
            </Card>
          </Col>

          <Col xs={24} lg={8}>
            <Space direction="vertical" size="middle" style={{ width: '100%' }}>
              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', margin: '0 0 12px', fontSize: 15 }}>
                  <FileOutlined style={{ marginRight: 6, color: '#1677ff' }} /> File &amp; Stream Info
                </Title>
                <div style={{ color: '#fff', fontWeight: 600, fontSize: 13, wordBreak: 'break-all', marginBottom: 12 }}>
                  {prepared.file.name}
                </div>
                <Row gutter={[12, 12]}>
                  <Col span={12}><Statistic title={label('Original')} value={formatBytes(prepared.file.size)} valueStyle={value} /></Col>
                  <Col span={12}><Statistic title={label('To transfer')} value={formatBytes(prepared.payload.length)} valueStyle={value} /></Col>
                  <Col span={12}><Statistic title={label('Frames needed')} value={symbols} valueStyle={value} /></Col>
                  <Col span={12}><Statistic title={label('Frames sent')} value={framesSent} valueStyle={value} /></Col>
                  <Col span={24}>
                    <Statistic title={label('Estimated time (no missed frames)')} value={formatDuration(totalSeconds)} valueStyle={value} />
                  </Col>
                </Row>
              </Card>

              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', marginTop: 0, marginBottom: 12, fontSize: 15 }}>
                  <SettingOutlined style={{ marginRight: 6, color: '#06b6d4' }} /> Sound mode
                </Title>
                <Segmented
                  block
                  value={preset}
                  onChange={(v) => setPreset(v as AudioPreset)}
                  options={(Object.keys(AUDIO_PRESETS) as AudioPreset[]).map((key) => ({
                    label: AUDIO_PRESETS[key].label, value: key,
                  }))}
                />
                <Text style={{ color: '#64748b', fontSize: 11, display: 'block', marginTop: 6 }}>
                  {AUDIO_PRESETS[preset].description} About {frameSeconds.toFixed(1)} s per frame.
                  The receiver detects the mode by itself, so it can be changed mid-transfer.
                </Text>
              </Card>
            </Space>
          </Col>
        </Row>
      )}
    </div>
  );
};
