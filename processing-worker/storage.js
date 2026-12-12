import fs from 'node:fs';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { Blob } from './db.js';
import { cluster } from './cluster.js';
import { waitForQuorum } from '../shared/cluster.js';
import { pickReplicaNodes, pickEcNodes } from '../shared/placement.js';
import { buildReplicaPart, buildEcPart } from '../shared/parts.js';
import { WRITE_QUORUM, EC_DATA, EC_PARITY } from '../shared/settings.js';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export async function downloadOriginal(video, toPath) {
  const out = fs.createWriteStream(toPath);
  for (let n = 0; n < video.totalChunks; n++) {
    const blob = await Blob.findOne({ key: `${video.cloudName}/${video.publicId}/chunk_${n}` });
    if (!blob) throw new Error(`No record of chunk_${n}`);

    let data = null;
    for (const node of blob.nodes) {
      try {
        const bytes = await cluster.getBuffer(node, blob.key);
        if (sha256(bytes) === blob.sha256) { data = bytes; break; }
      } catch {}
    }
    if (!data) throw new Error(`No healthy copy of chunk_${n}`);
    if (!out.write(data)) await once(out, 'drain');
  }
  out.end();
  await once(out, 'finish');
}

export async function storeFile(video, path, buffer, onProblem) {
  const key = `${video.cloudName}/${video.publicId}/${path}`;
  const sum = sha256(buffer);
  const targets = pickReplicaNodes(await cluster.aliveNodes());
  const { ok, all } = await waitForQuorum(cluster.bufferToNodes(targets.map((t) => t.id), key, buffer, sum), WRITE_QUORUM);
  if (ok.length < WRITE_QUORUM) throw new Error(`Could not store enough copies of ${path}`);

  await Blob.updateOne(
    { key },
    { $set: { cloudName: video.cloudName, publicId: video.publicId, kind: 'file', scheme: 'replica', size: buffer.length, sha256: sum, nodes: ok } },
    { upsert: true },
  );
  followUp(key, ok, targets.length, all, onProblem);
}

export async function storePart(video, quality, partIndex, segments, scheme, onProblem) {
  const key = `${video.cloudName}/${video.publicId}/hls/${quality}/part_${partIndex}`;
  const alive = await cluster.aliveNodes();
  const base = { cloudName: video.cloudName, publicId: video.publicId, kind: 'part' };

  if (scheme === 'replica') {
    const part = buildReplicaPart(segments);
    const targets = pickReplicaNodes(alive);
    const { ok, all } = await waitForQuorum(cluster.bufferToNodes(targets.map((t) => t.id), key, part.data, part.sha256), WRITE_QUORUM);
    if (ok.length < WRITE_QUORUM) throw new Error(`Could not store enough copies of ${key}`);

    await Blob.updateOne({ key }, {
      $set: { ...base, scheme: 'replica', size: part.data.length, sha256: part.sha256, nodes: ok, segments: part.segments },
      $unset: { pieces: 1, pieceSize: 1 },
    }, { upsert: true });
    followUp(key, ok, targets.length, all, onProblem);
    return;
  }

  const part = buildEcPart(segments, EC_DATA, EC_PARITY);
  const targets = pickEcNodes(alive, part.pieces.length);
  const results = await Promise.allSettled(
    part.pieces.map((p, i) => cluster.put(targets[i].id, `${key}/p${i}`, p.data, p.data.length, p.sha256)),
  );
  const stored = results.filter((r) => r.status === 'fulfilled').length;
  if (stored < part.pieces.length - 1) {
    throw new Error(`Only ${stored} of ${part.pieces.length} pieces of ${key} were stored`);
  }

  await Blob.updateOne({ key }, {
    $set: {
      ...base,
      scheme: 'ec',
      size: part.size,
      pieceSize: part.pieceSize,
      pieces: part.pieces.map((p, i) => ({
        index: i,
        node: results[i].status === 'fulfilled' ? targets[i].id : null,
        sha256: p.sha256,
      })),
      segments: part.segments,
    },
    $unset: { nodes: 1, sha256: 1 },
  }, { upsert: true });
  if (stored < part.pieces.length) onProblem(key);
}

function followUp(key, ok, targetCount, all, onProblem) {
  all.then(async (results) => {
    const late = results.filter((r) => r.status === 'fulfilled' && !ok.includes(r.value)).map((r) => r.value);
    if (late.length) await Blob.updateOne({ key }, { $addToSet: { nodes: { $each: late } } });
    if (results.some((r) => r.status === 'rejected') || targetCount < 3) onProblem(key);
  }).catch(() => {});
}

export async function deleteChunks(video) {
  const chunks = await Blob.find({ cloudName: video.cloudName, publicId: video.publicId, kind: 'chunk' });
  for (const blob of chunks) {
    for (const node of blob.nodes) await cluster.remove(node, blob.key);
  }
  await Blob.deleteMany({ cloudName: video.cloudName, publicId: video.publicId, kind: 'chunk' });
}