import React, { useEffect, useRef } from 'react';
import { Modal, Tag } from 'antd';
import { CameraOutlined, ScanOutlined } from '@ant-design/icons';

interface ViewfinderModalProps {
  open: boolean;
  onClose: () => void;
  stream: MediaStream | null;
  cameraError: string | null;
}

export const ViewfinderModal: React.FC<ViewfinderModalProps> = ({
  open,
  onClose,
  stream,
  cameraError,
}) => {
  const modalVideoRef = useRef<HTMLVideoElement | null>(null);

  // Attach stream to modal video element when opened
  useEffect(() => {
    if (open && modalVideoRef.current && stream) {
      modalVideoRef.current.srcObject = stream;
      modalVideoRef.current.play().catch(() => {});
    }
  }, [open, stream]);

  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fff' }}>
          <CameraOutlined style={{ color: '#1677ff' }} />
          <span>Camera Viewfinder Overlay</span>
          <Tag color="processing" icon={<ScanOutlined spin />} style={{ borderRadius: 10, marginLeft: 8 }}>
            Live Feed
          </Tag>
        </div>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width={480}
      centered
      styles={{
        content: {
          background: 'rgba(15, 23, 42, 0.95)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          backdropFilter: 'blur(20px)',
          borderRadius: 20,
        },
        header: {
          background: 'transparent',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        },
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 340,
          background: '#000',
          borderRadius: 16,
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 12,
        }}
      >
        {cameraError ? (
          <div style={{ color: '#ef4444', textAlign: 'center', padding: 20 }}>
            <p style={{ fontWeight: 600 }}>Camera Stream Error</p>
            <p style={{ fontSize: 12, color: '#94a3b8' }}>{cameraError}</p>
          </div>
        ) : (
          <>
            <video
              ref={modalVideoRef}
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
          </>
        )}
      </div>
      <p style={{ color: '#94a3b8', fontSize: 12, textAlign: 'center', marginTop: 12, marginBottom: 0 }}>
        Point camera at the Sender's QR code stream. Closing this modal keeps background scanning active.
      </p>
    </Modal>
  );
};
