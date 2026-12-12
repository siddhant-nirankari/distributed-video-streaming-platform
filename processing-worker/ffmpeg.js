import { spawn } from 'node:child_process';

export function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (data) => { stdout += data; });
    child.stderr.on('data', (data) => { stderr = (stderr + data).slice(-4000); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} failed (exit ${code}): ${stderr.split('\n').slice(-5).join(' ')}`));
    });
  });
}

export async function probe(inputPath) {
  const output = await run('ffprobe', [
    '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', inputPath,
  ]);
  const info = JSON.parse(output);
  const video = info.streams.find((s) => s.codec_type === 'video');
  if (!video) throw new Error('This file has no video stream');

  const [num, den] = video.r_frame_rate.split('/').map(Number);
  return {
    width: video.width,
    height: video.height,
    fps: den ? num / den : 30,
    duration: Number(info.format.duration),
    codec: video.codec_name,
    hasAudio: info.streams.some((s) => s.codec_type === 'audio'),
  };
}

const LADDER = [
  { name: '1080p', height: 1080, bitrate: 5000, maxrate: 7000, audio: 128 },
  { name: '720p',  height: 720,  bitrate: 2500, maxrate: 3500, audio: 128 },
  { name: '360p',  height: 360,  bitrate: 800,  maxrate: 1200, audio: 96 },
];

export function planRenditions(source) {
  const plan = LADDER.filter((q) => q.height <= source.height);
  if (plan.length === 0) {
    const lowest = LADDER[LADDER.length - 1];
    plan.push({ ...lowest, name: `${source.height}p`, height: source.height });
  }
  return plan.reverse();
}

export async function encodeRendition(inputPath, outputDir, quality, source) {
  const keyframeEvery = Math.round(source.fps * 2);

  const args = [
    '-y', '-i', inputPath,
    '-vf', `scale=-2:${quality.height}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-pix_fmt', 'yuv420p',
    '-b:v', `${quality.bitrate}k`, '-maxrate', `${quality.maxrate}k`, '-bufsize', `${quality.maxrate * 2}k`,
    '-g', String(keyframeEvery), '-keyint_min', String(keyframeEvery), '-sc_threshold', '0',
  ];

  if (source.hasAudio) args.push('-c:a', 'aac', '-b:a', `${quality.audio}k`, '-ac', '2');
  else args.push('-an');

  args.push(
    '-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'vod',
    '-hls_segment_filename', `${outputDir}/seg%d.ts`,
    `${outputDir}/index.m3u8`,
  );

  await run('ffmpeg', args);
}

export async function makeThumbnail(inputPath, outputPath, source) {
  const at = Math.min(1, source.duration / 2);
  await run('ffmpeg', ['-y', '-ss', String(at), '-i', inputPath, '-frames:v', '1', '-vf', 'scale=-2:360', outputPath]);
}