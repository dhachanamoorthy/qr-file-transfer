import React from 'react';
import { Segmented } from 'antd';
import { QrcodeOutlined, SoundOutlined } from '@ant-design/icons';
import { Transport } from '../types/transfer';
import { SenderModule } from './SenderModule';
import { ReceiverModule } from './ReceiverModule';
import { AudioSender } from './AudioSender';
import { AudioReceiver } from './AudioReceiver';

interface Props {
  role: 'send' | 'receive';
  transport: Transport;
  onChange: (transport: Transport) => void;
}

/** Picks the QR or the sound implementation of the sender / receiver. */
export const TransportSwitch: React.FC<Props> = ({ role, transport, onChange }) => (
  <>
    <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 16 }}>
      <Segmented
        value={transport}
        onChange={(v) => onChange(v as Transport)}
        options={[
          { label: 'QR codes (fast)', value: 'qr', icon: <QrcodeOutlined /> },
          { label: 'Sound (no camera)', value: 'audio', icon: <SoundOutlined /> },
        ]}
      />
    </div>
    {/* key: switching transport must tear the other one down (camera / microphone) */}
    {role === 'send'
      ? (transport === 'qr' ? <SenderModule key="qr" /> : <AudioSender key="audio" />)
      : (transport === 'qr' ? <ReceiverModule key="qr" /> : <AudioReceiver key="audio" />)}
  </>
);
