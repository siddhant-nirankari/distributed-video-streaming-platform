import { Blob } from './db.js';

export function startScrubber({ requestCheck, log }) {
  const everyMinutes = Number(process.env.SCRUB_EVERY_MINUTES || 10);
  const intervalMs = Number(process.env.SCRUB_INTERVAL_SECONDS || 5) * 1000;

  setInterval(async () => {
    const cutoff = new Date(Date.now() - everyMinutes * 60 * 1000);
    const blob = await Blob.findOne({ $or: [{ lastCheckedAt: null }, { lastCheckedAt: { $lt: cutoff } }] })
      .sort({ lastCheckedAt: 1 })
      .select('key')
      .lean();
    if (blob) {
      log(`scrubbing ${blob.key}`);
      await requestCheck(blob.key);
    }
  }, intervalMs);
}