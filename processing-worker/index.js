import fs from 'node:fs/promises';
import path from 'node:path';
import { Kafka } from 'kafkajs';
import { connectDb, Video } from './db.js';
import { redis } from './cluster.js';
import { probe, planRenditions, encodeRendition, makeThumbnail } from './ffmpeg.js';
import { measureRendition, codecsFor, buildMasterPlaylist } from './hls.js';
import { downloadOriginal, storeFile, storePart, deleteChunks } from './storage.js';
import { SEGMENTS_PER_PART } from '../shared/settings.js';

const WORK_DIR = path.resolve(process.env.WORK_DIR || './work');
const WORKER_ID = process.env.WORKER_ID || 'worker-1';
const PART_SCHEME = process.env.PART_SCHEME || 'ec';
const log = (msg) => console.log(`[${WORKER_ID}] ${msg}`);

const kafka = new Kafka({ clientId: WORKER_ID, brokers: [process.env.KAFKA_BROKER] });
const producer = kafka.producer();

async function requestCheck(key) {
  const first = await redis.set(`check:${key}`, '1', { NX: true, EX: 60 }).catch(() => null);
  if (first) await producer.send({ topic: 'blob.check', messages: [{ key, value: JSON.stringify({ key }) }] }).catch(() => {});
}

const segmentNumber = (file) => Number(file.match(/\d+/)[0]);

async function processVideo({ cloudName, publicId }) {
  const video = await Video.findOneAndUpdate(
    { cloudName, publicId, status: { $in: ['UPLOADED', 'PROCESSING'] } },
    { status: 'PROCESSING', error: null },
    { new: true },
  );
  if (!video) return log(`skip ${publicId}: already READY or unknown`);

  const workDir = path.join(WORK_DIR, cloudName, publicId);
  await fs.rm(workDir, { recursive: true, force: true });
  await fs.mkdir(workDir, { recursive: true });

  try {
    const original = path.join(workDir, 'original');
    log(`${publicId}: downloading ${video.totalChunks} chunks`);
    await downloadOriginal(video, original);

    const source = await probe(original);
    const plan = planRenditions(source);
    log(`${publicId}: ${source.width}x${source.height}, ${source.duration.toFixed(1)} s → ${plan.map((q) => q.name).join(', ')}`);

    const renditions = [];
    for (const quality of plan) {
      const dir = path.join(workDir, 'hls', quality.name);
      await fs.mkdir(dir, { recursive: true });
      await encodeRendition(original, dir, quality, source);
      const measured = await measureRendition(dir);

      const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.ts'))
        .sort((a, b) => segmentNumber(a) - segmentNumber(b));
      for (let start = 0; start < files.length; start += SEGMENTS_PER_PART) {
        const group = files.slice(start, start + SEGMENTS_PER_PART);
        const segments = await Promise.all(group.map(async (name) => ({ name, data: await fs.readFile(path.join(dir, name)) })));
        await storePart(video, quality.name, start / SEGMENTS_PER_PART, segments, PART_SCHEME, requestCheck);
      }
      await storeFile(video, `hls/${quality.name}/index.m3u8`, await fs.readFile(path.join(dir, 'index.m3u8')), requestCheck);

      renditions.push({
        name: quality.name,
        width: Math.round((source.width * quality.height) / source.height / 2) * 2,
        height: quality.height,
        codecs: await codecsFor(dir, source.hasAudio),
        ...measured,
      });
      log(`${publicId}: ${quality.name} stored (${measured.segments} segments, ${PART_SCHEME})`);
    }

    await makeThumbnail(original, path.join(workDir, 'thumb.jpg'), source);
    await storeFile(video, 'thumb.jpg', await fs.readFile(path.join(workDir, 'thumb.jpg')), requestCheck);
    await storeFile(video, 'hls/master.m3u8', Buffer.from(buildMasterPlaylist(renditions)), requestCheck);

    const result = await Video.updateOne(
      { _id: video._id, status: 'PROCESSING' },
      { status: 'READY', source, renditions, readyAt: new Date() },
    );
    if (result.modifiedCount === 0) return log(`${publicId}: another worker already finished it`);
    log(`${publicId}: READY`);

    await deleteChunks(video);
  } catch (error) {
    log(`${publicId}: FAILED: ${error.message}`);
    await Video.updateOne({ _id: video._id, status: 'PROCESSING' }, { status: 'FAILED', error: error.message });
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

await connectDb();
await redis.connect();
await producer.connect();

const consumer = kafka.consumer({ groupId: 'processing-workers', sessionTimeout: 60000 });
await consumer.connect();
await consumer.subscribe({ topic: 'video.uploaded', fromBeginning: true });
log(`waiting for videos... (parts stored as: ${PART_SCHEME})`);

await consumer.run({
  eachMessage: async ({ message, heartbeat }) => {
    const job = JSON.parse(message.value.toString());
    const keepAlive = setInterval(() => heartbeat().catch(() => {}), 5000);
    try {
      await processVideo(job);
    } finally {
      clearInterval(keepAlive);
    }
  },
});