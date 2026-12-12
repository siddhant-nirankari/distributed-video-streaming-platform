import fs from 'node:fs';
import { PassThrough } from 'node:stream';

export const NODES = process.env.NODES_JSON
  ? JSON.parse(process.env.NODES_JSON)
  : JSON.parse(fs.readFileSync(new URL('./nodes.json', import.meta.url), 'utf8'));

export const zoneOf = (nodeId) => NODES.find((n) => n.id === nodeId)?.zone;

export function createCluster({ redis, internalToken }) {
  const nodeUrl = (nodeId) => NODES.find((n) => n.id === nodeId).url;
  const pieceUrl = (nodeId, key) => `${nodeUrl(nodeId)}/pieces/${key.split('/').map(encodeURIComponent).join('/')}`;

  async function aliveNodes() {
    const beats = await redis.mGet(NODES.map((n) => `node:${n.id}`));
    const dead = new Set(await redis.sMembers('nodes:dead'));
    return NODES
      .map((n, i) => (beats[i] && !dead.has(n.id) ? { ...n, ...JSON.parse(beats[i]) } : null))
      .filter(Boolean);
  }

  async function put(nodeId, key, body, size, sha256) {
    const response = await fetch(pieceUrl(nodeId, key), {
      method: 'PUT',
      body,
      duplex: 'half',
      headers: { 'content-length': String(size), 'x-checksum-sha256': sha256, 'x-internal-token': internalToken },
    });
    const result = await response.json().catch(() => ({}));
    if (response.status !== 201) {
      const error = new Error(result.error || `PUT ${key} on ${nodeId} failed (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return nodeId;
  }

  async function getBuffer(nodeId, key, range) {
    const headers = { 'x-internal-token': internalToken };
    if (range) headers.range = `bytes=${range[0]}-${range[1]}`;
    const response = await fetch(pieceUrl(nodeId, key), { headers, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`GET ${key} on ${nodeId}: ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }

  async function remove(nodeId, key) {
    await fetch(pieceUrl(nodeId, key), { method: 'DELETE', headers: { 'x-internal-token': internalToken } })
      .catch(() => {});
  }

  function streamToNodes(nodeIds, key, stream, size, sha256) {
    return nodeIds.map((nodeId) => {
      const copy = new PassThrough();
      stream.pipe(copy);
      return put(nodeId, key, copy, size, sha256).catch((error) => {
        stream.unpipe(copy);
        copy.resume();
        error.node = nodeId;
        throw error;
      });
    });
  }

  function bufferToNodes(nodeIds, key, buffer, sha256) {
    return nodeIds.map((nodeId) => put(nodeId, key, buffer, buffer.length, sha256).catch((error) => {
      error.node = nodeId;
      throw error;
    }));
  }

  return { pieceUrl, aliveNodes, put, getBuffer, remove, streamToNodes, bufferToNodes };
}

export function waitForQuorum(writes, need) {
  const all = Promise.allSettled(writes);
  return new Promise((resolve) => {
    const ok = [];
    const errors = [];
    let finished = false;
    const done = () => { if (!finished) { finished = true; resolve({ ok: [...ok], errors: [...errors], all }); } };

    writes.forEach((w) => w.then(
      (nodeId) => { ok.push(nodeId); if (ok.length >= need) done(); },
      (error) => { errors.push(error); if (errors.length > writes.length - need) done(); },
    ));
    if (writes.length === 0) done();
  });
}