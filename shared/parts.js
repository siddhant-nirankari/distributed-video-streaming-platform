import crypto from 'node:crypto';
import { encode } from './erasure.js';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export function buildReplicaPart(segments) {
  let offset = 0;
  const index = segments.map((s) => {
    const entry = { name: s.name, offset, length: s.data.length, sha256: sha256(s.data) };
    offset += s.data.length;
    return entry;
  });
  const data = Buffer.concat(segments.map((s) => s.data));
  return { data, sha256: sha256(data), segments: index };
}

export function buildEcPart(segments, k, m) {
  const total = segments.reduce((sum, s) => sum + s.data.length, 0);
  const target = total / k;

  const groups = Array.from({ length: k }, () => []);
  let g = 0;
  let filled = 0;
  for (const s of segments) {
    if (filled >= target && g < k - 1) { g++; filled = 0; }
    groups[g].push(s);
    filled += s.data.length;
  }

  const index = [];
  const raw = groups.map((group, pieceIndex) => {
    let offset = 0;
    for (const s of group) {
      index.push({ name: s.name, piece: pieceIndex, offset, length: s.data.length, sha256: sha256(s.data) });
      offset += s.data.length;
    }
    return Buffer.concat(group.map((s) => s.data));
  });

  const pieceSize = Math.max(1, ...raw.map((b) => b.length));
  const dataPieces = raw.map((b) => Buffer.concat([b, Buffer.alloc(pieceSize - b.length)]));
  const parityPieces = encode(dataPieces, m);
  const pieces = [...dataPieces, ...parityPieces];

  return {
    size: total,
    pieceSize,
    pieces: pieces.map((data, i) => ({ index: i, data, sha256: sha256(data) })),
    segments: index,
  };
}