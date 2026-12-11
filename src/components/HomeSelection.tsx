import React from 'react';
import { Card, Row, Col, Typography, Grid, Space, Tag } from 'antd';
import { SendOutlined, ScanOutlined, LockOutlined, ThunderboltOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { TransferMode } from '../types/transfer';

const { Title, Paragraph, Text } = Typography;
const { useBreakpoint } = Grid;

interface HomeSelectionProps {
  onSelectMode: (mode: TransferMode) => void;
}

export const HomeSelection: React.FC<HomeSelectionProps> = ({ onSelectMode }) => {
  const screens = useBreakpoint();
  
  // xs screen: 24 (stacked full width), sm/md and above: 12 (2-column grid)
  const colSpan = screens.xs ? 24 : 12;

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '40px 20px' }}>
      {/* Hero Welcome Section */}
      <div style={{ textAlign: 'center', marginBottom: 48 }}>
        <Tag color="processing" style={{ padding: '4px 12px', borderRadius: 20, fontSize: 13, marginBottom: 16 }}>
          <LockOutlined style={{ marginRight: 6 }} /> 100% Air-Gapped & Offline Security
        </Tag>
        <Title level={2} style={{ color: '#fff', fontSize: screens.xs ? 28 : 38, margin: '8px 0 16px', fontWeight: 800 }}>
          Visual Optical File Streaming
        </Title>
        <Paragraph style={{ color: '#94a3b8', fontSize: 16, maxWidth: 640, margin: '0 auto' }}>
          Transfer files securely across physical air-gaps using high-speed animated QR streams,
          or as sound when no camera is available. No Wi-Fi, Bluetooth, cellular data, or cable connection required.
        </Paragraph>
      </div>

      {/* Choice Cards Grid */}
      <Row gutter={[24, 24]}>
        {/* Send File Card */}
        <Col span={colSpan}>
          <Card
            className="glass-card glass-card-interactive"
            onClick={() => onSelectMode('send')}
            id="card-send-file"
            style={{ height: '100%', padding: '12px' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', justifyContent: 'space-between' }}>
              <div>
                <div style={{
                  width: 56,
                  height: 56,
                  borderRadius: 16,
                  background: 'linear-gradient(135deg, rgba(22, 119, 255, 0.2) 0%, rgba(6, 182, 212, 0.2) 100%)',
                  border: '1px solid rgba(22, 119, 255, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 20
                }}>
                  <SendOutlined style={{ fontSize: 28, color: '#1677ff' }} />
                </div>
                <Title level={4} style={{ color: '#fff', margin: '0 0 8px 0' }}>
                  Send File
                </Title>
                <Paragraph style={{ color: '#94a3b8', fontSize: 14, marginBottom: 20 }}>
                  Convert any binary file into low-density QR code frames and stream them via your screen at configurable frame rates (2–15 FPS).
                </Paragraph>
              </div>

              <Space direction="vertical" size="small" style={{ width: '100%' }}>
                <Text style={{ color: '#64748b', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircleOutlined style={{ color: '#10b981' }} /> Slices files into ~500 byte payloads
                </Text>
                <Text style={{ color: '#64748b', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircleOutlined style={{ color: '#10b981' }} /> Low error-correction QR (Version 8–12)
                </Text>
                <Text style={{ color: '#64748b', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ThunderboltOutlined style={{ color: '#06b6d4' }} /> Adjustable FPS Speed Control
                </Text>
              </Space>
            </div>
          </Card>
        </Col>

        {/* Receive File Card */}
        <Col span={colSpan}>
          <Card
            className="glass-card glass-card-interactive"
            onClick={() => onSelectMode('receive')}
            id="card-receive-file"
            style={{ height: '100%', padding: '12px' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', justifyContent: 'space-between' }}>
              <div>
                <div style={{
                  width: 56,
                  height: 56,
                  borderRadius: 16,
                  background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(6, 182, 212, 0.2) 100%)',
                  border: '1px solid rgba(16, 185, 129, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 20
                }}>
                  <ScanOutlined style={{ fontSize: 28, color: '#10b981' }} />
                </div>
                <Title level={4} style={{ color: '#fff', margin: '0 0 8px 0' }}>
                  Receive File
                </Title>
                <Paragraph style={{ color: '#94a3b8', fontSize: 14, marginBottom: 20 }}>
                  Scan incoming QR streams using your camera. Follow progress, speed and time left as the file arrives, then save the verified copy.
                </Paragraph>
              </div>

              <Space direction="vertical" size="small" style={{ width: '100%' }}>
                <Text style={{ color: '#64748b', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircleOutlined style={{ color: '#10b981' }} /> Continuous background camera engine
                </Text>
                <Text style={{ color: '#64748b', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircleOutlined style={{ color: '#10b981' }} /> No-scroll dynamic $N$-block matrix grid
                </Text>
                <Text style={{ color: '#64748b', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ThunderboltOutlined style={{ color: '#06b6d4' }} /> Automatic binary file reassembly
                </Text>
              </Space>
            </div>
          </Card>
        </Col>
      </Row>
    </div>
  );
};
