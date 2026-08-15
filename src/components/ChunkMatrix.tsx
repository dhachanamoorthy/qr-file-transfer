import React, { useRef, useState, useEffect } from 'react';
import { Tooltip } from 'antd';
import { calculateDynamicMatrix, MatrixGridConfig } from '../utils/matrixMath';

interface ChunkMatrixProps {
  totalChunks: number;
  acquiredChunks: Map<number, Uint8Array>;
  fixedHeight?: number;
}

export const ChunkMatrix: React.FC<ChunkMatrixProps> = ({
  totalChunks,
  acquiredChunks,
  fixedHeight = 250,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [gridConfig, setGridConfig] = useState<MatrixGridConfig>({
    columns: 1,
    rows: 1,
    cellWidth: 20,
    cellHeight: 20,
    gap: 2,
    containerWidth: 400,
    containerHeight: fixedHeight,
  });

  // Calculate layout dynamically when container resizes or totalChunks changes
  useEffect(() => {
    const updateLayout = () => {
      if (!containerRef.current) return;
      const width = containerRef.current.clientWidth - 24; // subtract container padding (12px * 2)
      const height = fixedHeight - 24;
      const config = calculateDynamicMatrix(totalChunks, width, height);
      setGridConfig(config);
    };

    updateLayout();

    const resizeObserver = new ResizeObserver(() => {
      updateLayout();
    });

    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    return () => resizeObserver.disconnect();
  }, [totalChunks, fixedHeight]);

  if (totalChunks <= 0) {
    return (
      <div className="chunk-matrix-wrapper" style={{ height: fixedHeight }}>
        <span style={{ color: '#64748b', fontSize: 14 }}>
          Awaiting stream scanning initialization...
        </span>
      </div>
    );
  }

  // Generate N blocks
  const blocks = [];
  for (let seq = 0; seq < totalChunks; seq++) {
    const isAcquired = acquiredChunks.has(seq);
    blocks.push(
      <Tooltip
        key={seq}
        title={`Chunk #${seq + 1} / ${totalChunks} (${isAcquired ? 'Acquired' : 'Pending'})`}
        mouseEnterDelay={0.2}
      >
        <div
          className={`chunk-matrix-cell ${isAcquired ? 'acquired' : 'pending'}`}
          style={{
            width: gridConfig.cellWidth,
            height: gridConfig.cellHeight,
          }}
        />
      </Tooltip>
    );
  }

  return (
    <div
      ref={containerRef}
      className="chunk-matrix-wrapper"
      style={{ height: fixedHeight }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${gridConfig.columns}, ${gridConfig.cellWidth}px)`,
          gridAutoRows: `${gridConfig.cellHeight}px`,
          gap: gridConfig.gap,
          justifyContent: 'center',
          alignContent: 'center',
          width: '100%',
          height: '100%',
          overflow: 'hidden', // Guarantee strictly NO scrollbars
        }}
      >
        {blocks}
      </div>
    </div>
  );
};
