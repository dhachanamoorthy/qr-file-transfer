export interface MatrixGridConfig {
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  gap: number;
  containerWidth: number;
  containerHeight: number;
}

/**
 * Calculate dynamic matrix layout to fit N blocks into a fixed box without scrollbars
 */
export function calculateDynamicMatrix(
  totalChunks: number,
  containerWidth: number,
  containerHeight: number = 250
): MatrixGridConfig {
  if (totalChunks <= 0 || containerWidth <= 0) {
    return {
      columns: 1,
      rows: 1,
      cellWidth: 20,
      cellHeight: 20,
      gap: 2,
      containerWidth: Math.max(containerWidth, 100),
      containerHeight,
    };
  }

  // Choose gap based on density
  let gap = 3;
  if (totalChunks > 200) gap = 2;
  if (totalChunks > 600) gap = 1;
  if (totalChunks > 1500) gap = 0.5;

  const aspectRatio = containerWidth / containerHeight;
  
  // Calculate ideal columns and rows using aspect ratio
  let columns = Math.ceil(Math.sqrt(totalChunks * aspectRatio));
  columns = Math.max(1, columns);
  let rows = Math.ceil(totalChunks / columns);

  // Fine-tune columns and rows to optimize cell squareness while fitting height
  while (rows * (containerWidth / columns) > containerHeight * 1.5 && columns < totalChunks) {
    columns++;
    rows = Math.ceil(totalChunks / columns);
  }

  // Compute available space per cell
  const totalHorizontalGap = (columns - 1) * gap;
  const totalVerticalGap = (rows - 1) * gap;

  let cellWidth = Math.max(1, (containerWidth - totalHorizontalGap) / columns);
  let cellHeight = Math.max(1, (containerHeight - totalVerticalGap) / rows);

  // Cap maximum cell size for small N to avoid oversized blocks
  const maxCellSize = 36;
  if (cellWidth > maxCellSize && cellHeight > maxCellSize) {
    cellWidth = maxCellSize;
    cellHeight = maxCellSize;
  }

  return {
    columns,
    rows,
    cellWidth,
    cellHeight,
    gap,
    containerWidth,
    containerHeight,
  };
}
