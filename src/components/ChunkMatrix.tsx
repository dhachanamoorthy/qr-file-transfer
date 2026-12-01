import React, { useEffect, useRef } from 'react';

interface ChunkMatrixProps {
  /** Fraction solved of each block, 0..1 */
  blocks: number[];
  height?: number;
}

const GAP = 3;

/** One cell per block, filled from the bottom as the block is received. */
export const ChunkMatrix: React.FC<ChunkMatrixProps> = ({ blocks, height = 160 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const width = canvas.clientWidth;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext('2d')!;
      ctx.scale(dpr, dpr);
      if (!blocks.length) return;

      const columns = Math.min(blocks.length, Math.ceil(Math.sqrt((blocks.length * width) / height)));
      const rows = Math.ceil(blocks.length / columns);
      const cellW = (width - GAP * (columns - 1)) / columns;
      const cellH = (height - GAP * (rows - 1)) / rows;

      blocks.forEach((fraction, i) => {
        const x = (i % columns) * (cellW + GAP);
        const y = Math.floor(i / columns) * (cellH + GAP);
        ctx.fillStyle = '#334155';
        ctx.fillRect(x, y, cellW, cellH);
        ctx.fillStyle = fraction === 1 ? '#10b981' : '#1677ff';
        ctx.fillRect(x, y + cellH * (1 - fraction), cellW, cellH * fraction);
      });
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [blocks, height]);

  return <canvas ref={canvasRef} style={{ width: '100%', height, display: 'block' }} />;
};
