import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Upload, Button, Slider, Space, Typography, Row, Col, Tag, Statistic, Segmented, Alert } from 'antd';
import {
  InboxOutlined, PlayCircleOutlined, PauseCircleOutlined, ReloadOutlined,
  FileOutlined, SettingOutlined, FullscreenOutlined,
} from '@ant-design/icons';
import { FountainEncoder } from '../utils/fountain';
import {
  DENSITY_PRESETS, Density, MAX_PAYLOAD_BYTES,
  encodeFrame, packPayload, randomSessionId,
} from '../utils/protocol';
import { renderQr } from '../utils/qr';
import { formatBytes } from '../utils/format';

const { Title, Text } = Typography;
const { Dragger } = Upload;

interface Prepared {
  file: File;
  payload: Uint8Array;
}

interface Stream {
  sessionId: number;
  payloadLength: number;
  encoder: FountainEncoder;
}

export const SenderModule: React.FC = () => {
  const [prepared, setPrepared]   = useState<Prepared | null>(null);
  const [stream, setStream]       = useState<Stream | null>(null);
  const [density, setDensity]     = useState<Density>('fast');
  const [fps, setFps]             = useState<number>(12);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isPreparing, setIsPreparing] = useState<boolean>(false);
  const [error, setError]         = useState<string | null>(null);
  const [framesSent, setFramesSent] = useState<number>(0);

  const stageRef  = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef  = useRef<number>(0);   // position in the endless symbol stream
  const requestRef = useRef<number>(0);  // discards results of superseded file picks

  // ── Prepare ───────────────────────────────────────────────────────────────
  const processFile = async (file: File) => {
    const request = ++requestRef.current;
    setError(null);
    setIsPreparing(true);
    try {
      if (file.size > MAX_PAYLOAD_BYTES - 1024) {
        throw new Error(`File is larger than ${formatBytes(MAX_PAYLOAD_BYTES)}.`);
      }
      const data = new Uint8Array(await file.arrayBuffer());
      const payload = await packPayload(file.name, file.type, data);
      if (request !== requestRef.current) return;
      setPrepared({ file, payload });
      setIsPlaying(true);
    } catch (err) {
      if (request === requestRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (request === requestRef.current) setIsPreparing(false);
    }
  };

  useEffect(() => () => { requestRef.current++; }, []);

  // A new session starts only when the file or the density changes
  useEffect(() => {
    frameRef.current = 0;
    setFramesSent(0);
    if (!prepared) { setStream(null); return; }
    const sessionId = randomSessionId();
    setStream({
      sessionId,
      payloadLength: prepared.payload.length,
      encoder: new FountainEncoder(prepared.payload, DENSITY_PRESETS[density], sessionId),
    });
  }, [prepared, density]);

  // ── Drawing ───────────────────────────────────────────────────────────────

  /** Size the canvas so every module covers a whole number of device pixels. */
  const fitCanvas = useCallback(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas || !canvas.width) return;

    const isFullscreen = document.fullscreenElement === stage;
    const available = isFullscreen
      ? Math.min(window.innerWidth, window.innerHeight)
      : Math.min(stage.clientWidth, window.innerHeight * 0.68);
    const dpr = window.devicePixelRatio || 1;
    const scale = Math.max(1, Math.floor((available * dpr) / canvas.width));
    const css = `${(scale * canvas.width) / dpr}px`;
    canvas.style.width = css;
    canvas.style.height = css;
  }, []);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !stream) return;

    const { encoder, sessionId, payloadLength } = stream;
    const { block, esi } = encoder.position(frameRef.current);
    const { size, rgba } = renderQr(encodeFrame({
      sessionId, payloadLength, symbolSize: encoder.symbolSize, block, esi,
      symbol: encoder.symbol(block, esi),
    }));

    if (canvas.width !== size) {
      canvas.width = size;
      canvas.height = size;
      fitCanvas();
    }
    canvas.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
  }, [stream, fitCanvas]);

  useEffect(() => {
    window.addEventListener('resize', fitCanvas);
    document.addEventListener('fullscreenchange', fitCanvas);
    return () => {
      window.removeEventListener('resize', fitCanvas);
      document.removeEventListener('fullscreenchange', fitCanvas);
    };
  }, [fitCanvas]);

  // ── Streaming clock ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!stream) return;
    drawFrame();
    fitCanvas();
    if (!isPlaying) return;

    const interval = 1000 / fps;
    let due = performance.now() + interval;
    let raf = requestAnimationFrame(function tick(now) {
      if (now >= due - 2) {
        // Keep the average rate, but don't burst after the tab was hidden
        due = Math.max(due + interval, now);
        frameRef.current++;
        drawFrame();
      }
      raf = requestAnimationFrame(tick);
    });
    const counter = window.setInterval(() => setFramesSent(frameRef.current + 1), 250);

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(counter);
    };
  }, [stream, fps, isPlaying, drawFrame, fitCanvas]);

  const handleReset = () => {
    requestRef.current++;
    setPrepared(null);
    setIsPreparing(false);
    setError(null);
  };

  const symbols = stream?.encoder.layout.totalSymbols ?? 0;
  const label = (text: string) => <span style={{ color: '#94a3b8', fontSize: 11 }}>{text}</span>;
  const value = { color: '#fff', fontSize: 14, fontWeight: 700 };

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '16px 12px' }}>
      <Title level={3} style={{ color: '#fff', marginBottom: 20, textAlign: 'center' }}>
        Sender Module
      </Title>

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

      {!prepared ? (
        <Card className="glass-card" style={{ padding: 16 }}>
          {isPreparing && (
            <div style={{ textAlign: 'center', marginBottom: 16, color: '#06b6d4' }}>
              Preparing file…
            </div>
          )}
          <div className="custom-dragger">
            <Dragger
              name="file"
              multiple={false}
              beforeUpload={(f) => { processFile(f); return false; }}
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
                Fountain-coded binary QR stream. Best for files up to a few MB.
              </p>
            </Dragger>
          </div>
        </Card>
      ) : (
        <Row gutter={[20, 20]}>
          <Col xs={24} lg={16}>
            <Card className="glass-card" styles={{ body: { padding: 12, textAlign: 'center' } }}>
              <div
                ref={stageRef}
                style={{
                  width: '100%', background: '#fff', borderRadius: 8,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <canvas ref={canvasRef} style={{ display: 'block', imageRendering: 'pixelated' }} />
              </div>

              <Space size="middle" wrap style={{ marginTop: 14, justifyContent: 'center' }}>
                <Button
                  type="primary" size="large"
                  icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                  onClick={() => setIsPlaying(!isPlaying)}
                >
                  {isPlaying ? 'Pause' : 'Resume'}
                </Button>
                {document.fullscreenEnabled && (
                  <Button
                    size="large"
                    icon={<FullscreenOutlined />}
                    onClick={() => stageRef.current?.requestFullscreen()}
                  >
                    Fullscreen
                  </Button>
                )}
                <Button danger size="large" icon={<ReloadOutlined />} onClick={handleReset}>
                  Change File
                </Button>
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
                  <Col span={12}>
                    <Statistic title={label('Original')} value={formatBytes(prepared.file.size)} valueStyle={value} />
                  </Col>
                  <Col span={12}>
                    <Statistic title={label('To transfer')} value={formatBytes(prepared.payload.length)} valueStyle={value} />
                  </Col>
                  <Col span={12}>
                    <Statistic title={label('Frames needed')} value={symbols} valueStyle={value} />
                  </Col>
                  <Col span={12}>
                    <Statistic title={label('Frames shown')} value={framesSent} valueStyle={value} />
                  </Col>
                  <Col span={24}>
                    <Statistic
                      title={label('Fastest possible time (no missed frames)')}
                      value={(symbols / fps).toFixed(1)}
                      suffix="s"
                      valueStyle={value}
                    />
                  </Col>
                </Row>
              </Card>

              <Card className="glass-card">
                <Title level={5} style={{ color: '#fff', marginTop: 0, marginBottom: 12, fontSize: 15 }}>
                  <SettingOutlined style={{ marginRight: 6, color: '#06b6d4' }} /> Controls
                </Title>

                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Text style={{ color: '#94a3b8', fontSize: 13 }}>Stream speed</Text>
                  <Tag color="cyan" style={{ fontWeight: 700, margin: 0 }}>{fps} FPS</Tag>
                </div>
                <Slider min={5} max={20} value={fps} onChange={setFps} marks={{ 5: '5', 12: '12', 20: '20' }} />

                <Text style={{ color: '#94a3b8', fontSize: 13, display: 'block', margin: '12px 0 6px' }}>
                  Code density
                </Text>
                <Segmented
                  block
                  value={density}
                  onChange={(v) => setDensity(v as Density)}
                  options={[
                    { label: 'Safe', value: 'safe' },
                    { label: 'Fast', value: 'fast' },
                    { label: 'Max', value: 'max' },
                  ]}
                />
                <Text style={{ color: '#64748b', fontSize: 11, display: 'block', marginTop: 6 }}>
                  {DENSITY_PRESETS[density]} bytes per frame. Changing density restarts the transfer.
                  If the receiver struggles, try Safe or a lower speed.
                </Text>
              </Card>
            </Space>
          </Col>
        </Row>
      )}
    </div>
  );
};
