import fs from 'node:fs/promises';
import path from 'node:path';
import { run } from './ffmpeg.js';

export async function measureRendition(dir) {
  const playlist = await fs.readFile(path.join(dir, 'index.m3u8'), 'utf8');
  const lines = playlist.split('\n');

  const segments = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('#EXTINF:')) {
      const duration = parseFloat(lines[i].slice('#EXTINF:'.length));
      const file = lines[i + 1].trim();
      const { size } = await fs.stat(path.join(dir, file));
      segments.push({ file, duration, size });
    }
  }

  const totalBytes = segments.reduce((sum, s) => sum + s.size, 0);
  const totalSeconds = segments.reduce((sum, s) => sum + s.duration, 0);
  const peak = Math.max(...segments.map((s) => (s.size * 8) / s.duration));

  return {
    segments: segments.length,
    totalBytes,
    averageBandwidth: Math.round((totalBytes * 8) / totalSeconds),
    peakBandwidth: Math.round(peak),
  };
}

export async function codecsFor(dir, hasAudio) {
  const output = await run('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=level', '-of', 'csv=p=0',
    path.join(dir, 'seg0.ts'),
  ]);
  const level = Number(output.trim()) || 31;
  const video = `avc1.4d40${level.toString(16).padStart(2, '0')}`;
  return hasAudio ? `${video},mp4a.40.2` : video;
}

export function buildMasterPlaylist(renditions) {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
  for (const r of renditions) {
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${r.peakBandwidth},AVERAGE-BANDWIDTH=${r.averageBandwidth},` +
      `RESOLUTION=${r.width}x${r.height},CODECS="${r.codecs}"`,
      `${r.name}/index.m3u8`,
    );
  }
  return lines.join('\n') + '\n';
}