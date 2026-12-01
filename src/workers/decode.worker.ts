import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
// Bundled with the app: the library would otherwise fetch it from a CDN
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

export interface DecodeResponse {
  bytes: Uint8Array | null;
  error?: string;
}

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith('.wasm') ? wasmUrl : prefix + path,
  },
});

// The DOM lib types `self` as a Window; this is the part of the worker scope we use
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<ImageData>) => void) | null;
  postMessage(message: DecodeResponse): void;
};

scope.onmessage = async (event) => {
  try {
    const [result] = await readBarcodes(event.data, {
      formats: ['QRCode'],
      maxNumberOfSymbols: 1,
      tryRotate: false,
      tryInvert: false,
    });
    scope.postMessage({ bytes: result?.bytes ?? null });
  } catch (err) {
    scope.postMessage({ bytes: null, error: err instanceof Error ? err.message : String(err) });
  }
};
