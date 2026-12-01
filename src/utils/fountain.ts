/**
 * Systematic random linear fountain code over GF(2).
 *
 * The payload is cut into N symbols of `symbolSize` bytes, grouped into blocks
 * of at most MAX_BLOCK_SYMBOLS. For a block with K source symbols:
 *   esi <  K : source symbol `esi`, unchanged
 *   esi >= K : repair symbol, the XOR of a pseudo-random subset of the sources
 *
 * Any set of symbols with K linearly independent members rebuilds the block,
 * typically K + 2, so the receiver never has to wait for one particular frame.
 * Across many interleaved blocks the overall overhead is higher (around 5-10%
 * with heavy frame loss) because the unluckiest block finishes last.
 */

export const MAX_BLOCK_SYMBOLS = 256;

export interface BlockLayout {
  totalSymbols: number;
  /** Number of source symbols in each block */
  sizes: number[];
  /** Index of each block's first source symbol */
  starts: number[];
}

export function blockLayout(payloadLength: number, symbolSize: number): BlockLayout {
  const totalSymbols = Math.max(1, Math.ceil(payloadLength / symbolSize));
  const blocks = Math.ceil(totalSymbols / MAX_BLOCK_SYMBOLS);
  const base = Math.floor(totalSymbols / blocks);
  const extra = totalSymbols % blocks;

  const sizes: number[] = [];
  const starts: number[] = [];
  let start = 0;
  for (let b = 0; b < blocks; b++) {
    const k = base + (b < extra ? 1 : 0);
    sizes.push(k);
    starts.push(start);
    start += k;
  }
  return { totalSymbols, sizes, starts };
}

/** Bitmask of the source symbols XORed together to form a symbol. */
function coefficients(seed: number, block: number, esi: number, k: number): Uint32Array {
  const mask = new Uint32Array(Math.ceil(k / 32));
  if (esi < k) {
    mask[esi >>> 5] = 1 << (esi & 31);
    return mask;
  }

  // splitmix32: sender and receiver must generate identical bits
  let state = (seed ^ Math.imul(block + 1, 0x9e3779b1) ^ Math.imul(esi + 1, 0x85ebca6b)) >>> 0;
  const next = () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };

  for (let w = 0; w < mask.length; w++) mask[w] = next();
  if (k % 32) mask[mask.length - 1] &= (1 << (k % 32)) - 1;
  if (mask.every((word) => word === 0)) mask[0] = 1;
  return mask;
}

function hasBit(mask: Uint32Array, i: number): boolean {
  return (mask[i >>> 5] & (1 << (i & 31))) !== 0;
}

function xorInto(target: Uint32Array, source: Uint32Array): void {
  for (let i = 0; i < target.length; i++) target[i] ^= source[i];
}

// ── Encoder ──────────────────────────────────────────────────────────────────

export class FountainEncoder {
  readonly layout: BlockLayout;
  private readonly symbols: Uint32Array[] = [];
  readonly symbolSize: number;
  private readonly seed: number;

  constructor(payload: Uint8Array, symbolSize: number, seed: number) {
    this.symbolSize = symbolSize;
    this.seed = seed;
    this.layout = blockLayout(payload.length, symbolSize);

    const words = Math.ceil(symbolSize / 4);
    for (let i = 0; i < this.layout.totalSymbols; i++) {
      const symbol = new Uint32Array(words);
      new Uint8Array(symbol.buffer).set(payload.subarray(i * symbolSize, (i + 1) * symbolSize));
      this.symbols.push(symbol);
    }
  }

  /** The n-th symbol of the endless stream; blocks are interleaved. */
  position(n: number): { block: number; esi: number } {
    const blocks = this.layout.sizes.length;
    return { block: n % blocks, esi: Math.floor(n / blocks) };
  }

  symbol(block: number, esi: number): Uint8Array {
    const k = this.layout.sizes[block];
    const start = this.layout.starts[block];
    const mask = coefficients(this.seed, block, esi, k);

    const out = new Uint32Array(Math.ceil(this.symbolSize / 4));
    for (let i = 0; i < k; i++) {
      if (hasBit(mask, i)) xorInto(out, this.symbols[start + i]);
    }
    return new Uint8Array(out.buffer, 0, this.symbolSize);
  }
}

// ── Decoder ──────────────────────────────────────────────────────────────────

interface Row {
  mask: Uint32Array;
  data: Uint32Array;
}

/** Incremental Gaussian elimination for one block. */
class BlockDecoder {
  rank = 0;
  /** rows[i], when present, has its lowest set bit at i */
  private rows: (Row | undefined)[];
  readonly k: number;

  constructor(k: number) {
    this.k = k;
    this.rows = new Array(k);
  }

  get complete(): boolean {
    return this.rank === this.k;
  }

  /** Returns true if the row added new information. */
  add(row: Row): boolean {
    for (let i = 0; i < this.k; i++) {
      if (!hasBit(row.mask, i)) continue;
      const pivot = this.rows[i];
      if (!pivot) {
        this.rows[i] = row;
        this.rank++;
        if (this.complete) this.backSubstitute();
        return true;
      }
      xorInto(row.mask, pivot.mask);
      xorInto(row.data, pivot.data);
    }
    return false;
  }

  /** After this, source(i) is the i-th source symbol. */
  private backSubstitute(): void {
    for (let i = this.k - 2; i >= 0; i--) {
      const row = this.rows[i]!;
      for (let j = i + 1; j < this.k; j++) {
        if (hasBit(row.mask, j)) xorInto(row.data, this.rows[j]!.data);
      }
    }
  }

  source(i: number): Uint32Array {
    return this.rows[i]!.data;
  }
}

export class FountainDecoder {
  readonly layout: BlockLayout;
  private readonly blocks: BlockDecoder[];
  readonly payloadLength: number;
  readonly symbolSize: number;
  private readonly seed: number;
  /** Count of symbols that added information */
  rank = 0;

  constructor(payloadLength: number, symbolSize: number, seed: number) {
    this.payloadLength = payloadLength;
    this.symbolSize = symbolSize;
    this.seed = seed;
    this.layout = blockLayout(payloadLength, symbolSize);
    this.blocks = this.layout.sizes.map((k) => new BlockDecoder(k));
  }

  get complete(): boolean {
    return this.rank === this.layout.totalSymbols;
  }

  /** Fraction solved of each block, 0..1 */
  blockProgress(): number[] {
    return this.blocks.map((b) => b.rank / b.k);
  }

  /** Returns true if the symbol added new information. */
  add(block: number, esi: number, bytes: Uint8Array): boolean {
    const decoder = this.blocks[block];
    if (!decoder || decoder.complete || bytes.length !== this.symbolSize) return false;

    const data = new Uint32Array(Math.ceil(this.symbolSize / 4));
    new Uint8Array(data.buffer).set(bytes);

    const added = decoder.add({ mask: coefficients(this.seed, block, esi, decoder.k), data });
    if (added) this.rank++;
    return added;
  }

  result(): Uint8Array {
    if (!this.complete) throw new Error('Transfer is not complete');

    const out = new Uint8Array(this.payloadLength);
    let offset = 0;
    for (const block of this.blocks) {
      for (let i = 0; i < block.k; i++) {
        const take = Math.min(this.symbolSize, this.payloadLength - offset);
        if (take <= 0) break;
        out.set(new Uint8Array(block.source(i).buffer, 0, take), offset);
        offset += take;
      }
    }
    return out;
  }
}
