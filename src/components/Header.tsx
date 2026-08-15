import React from 'react';
import { Button, Tag, Space, Grid } from 'antd';
import { QrcodeOutlined, SendOutlined, ScanOutlined, HomeOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { TransferMode } from '../types/transfer';

const { useBreakpoint } = Grid;

interface HeaderProps {
  mode: TransferMode;
  onSelectMode: (mode: TransferMode) => void;
}

export const Header: React.FC<HeaderProps> = ({ mode, onSelectMode }) => {
  const screens = useBreakpoint();
  const isMobile = !screens.sm;

  return (
    <header style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: isMobile ? '12px 16px' : '16px 24px',
      borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
      background: 'rgba(15, 23, 42, 0.8)',
      backdropFilter: 'blur(12px)',
      position: 'sticky',
      top: 0,
      zIndex: 100,
      maxWidth: '100vw',
      boxSizing: 'border-box',
      overflow: 'hidden'
    }}>
      {/* Brand & Logo */}
      <Space size={isMobile ? 'small' : 'middle'} style={{ cursor: 'pointer' }} onClick={() => onSelectMode('home')}>
        <div style={{
          width: isMobile ? 32 : 40,
          height: isMobile ? 32 : 40,
          borderRadius: 10,
          background: 'linear-gradient(135deg, #1677ff 0%, #06b6d4 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 4px 12px rgba(22, 119, 255, 0.4)',
          flexShrink: 0
        }}>
          <QrcodeOutlined style={{ fontSize: isMobile ? 18 : 24, color: '#fff' }} />
        </div>
        <div>
          <h1 style={{
            margin: 0,
            fontSize: isMobile ? 15 : 18,
            fontWeight: 800,
            color: '#fff',
            letterSpacing: '-0.5px',
            display: 'flex',
            alignItems: 'center',
            gap: 6
          }}>
            AirGap QR Stream
            {!isMobile && (
              <Tag color="cyan" icon={<SafetyCertificateOutlined />} style={{ borderRadius: 8, margin: 0 }}>
                Visual Optical
              </Tag>
            )}
          </h1>
          {!isMobile && (
            <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>
              Zero-Network Secure Optical File Transfer
            </p>
          )}
        </div>
      </Space>

      {/* Navigation Buttons */}
      <Space size={isMobile ? 2 : 'small'}>
        <Button
          type={mode === 'home' ? 'primary' : 'text'}
          icon={<HomeOutlined />}
          onClick={() => onSelectMode('home')}
          style={{
            borderRadius: 8,
            color: mode === 'home' ? '#fff' : '#94a3b8',
            padding: isMobile ? '4px 8px' : undefined,
            fontSize: isMobile ? 12 : undefined,
          }}
          id="nav-home-btn"
        >
          {!isMobile && 'Home'}
        </Button>
        <Button
          type={mode === 'send' ? 'primary' : 'text'}
          icon={<SendOutlined />}
          onClick={() => onSelectMode('send')}
          style={{
            borderRadius: 8,
            color: mode === 'send' ? '#fff' : '#94a3b8',
            padding: isMobile ? '4px 8px' : undefined,
            fontSize: isMobile ? 12 : undefined,
          }}
          id="nav-send-btn"
        >
          {isMobile ? 'Send' : 'Send File'}
        </Button>
        <Button
          type={mode === 'receive' ? 'primary' : 'text'}
          icon={<ScanOutlined />}
          onClick={() => onSelectMode('receive')}
          style={{
            borderRadius: 8,
            color: mode === 'receive' ? '#fff' : '#94a3b8',
            padding: isMobile ? '4px 8px' : undefined,
            fontSize: isMobile ? 12 : undefined,
          }}
          id="nav-receive-btn"
        >
          {isMobile ? 'Receive' : 'Receive File'}
        </Button>
      </Space>
    </header>
  );
};
