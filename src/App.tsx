import React, { useState } from 'react';
import { ConfigProvider, theme } from 'antd';
import { TransferMode, Transport } from './types/transfer';
import { Header } from './components/Header';
import { HomeSelection } from './components/HomeSelection';
import { TransportSwitch } from './components/TransportSwitch';

export const App: React.FC = () => {
  const [mode, setMode] = useState<TransferMode>('home');
  // Shared by both roles, so the two devices are easy to keep on the same transport
  const [transport, setTransport] = useState<Transport>('qr');

  return (
    <ConfigProvider
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#1677ff',
          colorBgContainer: '#0f172a',
          colorBgElevated: '#1e293b',
          borderRadius: 12,
          fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif",
        },
      }}
    >
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        {/* Navigation Header */}
        <Header mode={mode} onSelectMode={(newMode) => setMode(newMode)} />

        {/* Main Content Area */}
        <main style={{ flex: 1, paddingBottom: 40 }}>
          {mode === 'home' && <HomeSelection onSelectMode={(newMode) => setMode(newMode)} />}
          {(mode === 'send' || mode === 'receive') && (
            <TransportSwitch role={mode} transport={transport} onChange={setTransport} />
          )}
        </main>

        {/* Footer */}
        <footer style={{
          textAlign: 'center',
          padding: '20px 16px',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          color: '#64748b',
          fontSize: 13
        }}>
          Air-Gap Optical &amp; Acoustic File Transfer Protocol • Client-Side Only (No Server / Network Uploads)
        </footer>
      </div>
    </ConfigProvider>
  );
};

export default App;
