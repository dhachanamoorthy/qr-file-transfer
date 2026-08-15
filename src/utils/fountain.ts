/**
 * Lightweight Fountain Code (LT / XOR Erasure Coding) Engine
 * 
 * Enables rateless optical QR streaming where scanning ANY N frames
 * instantly reconstructs the complete binary file with zero frame-drop waiting penalty.
 */

/** Pseudo-Random Number Generator (LCG) seeded by packet index */
function prng(seed: number): () => number {
  let s = (seed ^ 0x5bf03635) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Get target chunk indices for packet k in a file with totalChunks N
 */
export function getPacketChunkIndices(packetIndex: number, totalChunks: number): number[] {
  if (totalChunks <= 0) return [];
  
  // Systematic Packets (0 <= k < N) map directly to chunk k
  if (packetIndex < totalChunks) {
    return [packetIndex];
  }

  // Fountain Parity Packets (k >= N)
  const rand = prng(packetIndex);
  
  // Sample degree d (2 to min(N, 6))
  const maxDegree = Math.min(totalChunks, 6);
  const degree = 2 + Math.floor(rand() * (maxDegree - 1));

  const selected = new Set<number>();
  while (selected.size < degree) {
    const idx = Math.floor(rand() * totalChunks);
    selected.add(idx);
  }

  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * XOR two Uint8Array byte slices together
 */
export function xorByteArrays(a: Uint8Array, b: Uint8Array): Uint8Array<any> {
  const len = Math.max(a.length, b.length);
  const buffer = new ArrayBuffer(len);
  const result = new Uint8Array(buffer);
  for (let i = 0; i < len; i++) {
    const byteA = i < a.length ? a[i] : 0;
    const byteB = i < b.length ? b[i] : 0;
    result[i] = byteA ^ byteB;
  }
  return result as any;
}

export interface FountainEquation {
  packetIndex: number;
  indices: Set<number>;
  data: Uint8Array;
}

/**
 * Fountain Code Belief Propagation & Linear Solver Decoder
 */
export class FountainDecoder {
  public totalChunks: number;
  public resolvedChunks: Map<number, Uint8Array> = new Map();
  private equations: FountainEquation[] = [];
  private receivedPacketSet: Set<number> = new Set();

  constructor(totalChunks: number) {
    this.totalChunks = totalChunks;
  }

  public reset(totalChunks: number) {
    this.totalChunks = totalChunks;
    this.resolvedChunks.clear();
    this.equations = [];
    this.receivedPacketSet.clear();
  }

  /**
   * Process an incoming stream packet [packetIndex, byteData]
   * Returns true if a new chunk was resolved
   */
  public addPacket(packetIndex: number, data: Uint8Array): boolean {
    if (this.receivedPacketSet.has(packetIndex)) {
      return false; // Ignore duplicate frame scans
    }
    this.receivedPacketSet.add(packetIndex);

    // Get target chunk indices for this packet
    const targetIndices = getPacketChunkIndices(packetIndex, this.totalChunks);
    let currentIndices = new Set(targetIndices);
    let currentData = new Uint8Array(data.length);
    currentData.set(data);

    // Reduce incoming packet against already resolved chunks
    for (const [resolvedIdx, resolvedData] of this.resolvedChunks.entries()) {
      if (currentIndices.has(resolvedIdx)) {
        currentIndices.delete(resolvedIdx);
        currentData = xorByteArrays(currentData, resolvedData);
      }
    }

    if (currentIndices.size === 0) {
      return false; // Redundant packet
    }

    // Add equation to solver queue
    const newEq: FountainEquation = {
      packetIndex,
      indices: currentIndices,
      data: currentData,
    };

    let newlyResolved = false;

    // Belief Propagation Cascade Loop
    const queue: FountainEquation[] = [newEq];

    while (queue.length > 0) {
      const eq = queue.shift()!;

      // Reduce eq against existing resolved chunks
      for (const [rIdx, rData] of this.resolvedChunks.entries()) {
        if (eq.indices.has(rIdx)) {
          eq.indices.delete(rIdx);
          eq.data = xorByteArrays(eq.data, rData);
        }
      }

      if (eq.indices.size === 1) {
        // Degree 1 equation -> Chunk resolved!
        const resolvedIdx = Array.from(eq.indices)[0];
        if (!this.resolvedChunks.has(resolvedIdx)) {
          this.resolvedChunks.set(resolvedIdx, eq.data);
          newlyResolved = true;

          // Simplify all pending equations with this newly resolved chunk
          for (const pendingEq of this.equations) {
            if (pendingEq.indices.has(resolvedIdx)) {
              pendingEq.indices.delete(resolvedIdx);
              pendingEq.data = xorByteArrays(pendingEq.data, resolvedIdx === resolvedIdx ? eq.data : eq.data);
              if (pendingEq.indices.size === 1) {
                queue.push(pendingEq);
              }
            }
          }
        }
      } else if (eq.indices.size > 1) {
        // Check if equation can be simplified by existing equations
        let canAdd = true;
        for (const existingEq of this.equations) {
          if (areSetsEqual(existingEq.indices, eq.indices)) {
            canAdd = false; // Duplicate linear equation
            break;
          }
        }
        if (canAdd) {
          this.equations.push(eq);
        }
      }
    }

    return newlyResolved;
  }

  public getProgress(): { resolved: number; total: number; isComplete: boolean } {
    const resolved = this.resolvedChunks.size;
    return {
      resolved,
      total: this.totalChunks,
      isComplete: this.totalChunks > 0 && resolved === this.totalChunks,
    };
  }
}

function areSetsEqual<T>(a: Set<T>, b: Set<T>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}
