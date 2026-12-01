import QRCode from 'qrcode';

/** Blank border required around a QR code, in modules */
export const QUIET_ZONE = 4;

export interface QrImage {
  /** Width and height in pixels, one pixel per module, quiet zone included */
  size: number;
  version: number;
  rgba: Uint8ClampedArray;
}

export function renderQr(bytes: Uint8Array): QrImage {
  const { modules, version } = QRCode.create(
    [{ mode: 'byte', data: bytes }],
    { errorCorrectionLevel: 'L' },
  );

  const size = modules.size + QUIET_ZONE * 2;
  const rgba = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (!modules.data[row * modules.size + col]) continue;
      const i = ((row + QUIET_ZONE) * size + col + QUIET_ZONE) * 4;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
    }
  }
  return { size, version, rgba };
}
