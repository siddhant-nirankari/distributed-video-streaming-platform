import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export async function saveFile(req, destPath, tmpDir) {
  const expectedSha = req.headers['x-checksum-sha256'];
  const expectedSize = Number(req.headers['content-length']);
  if (!expectedSha || !Number.isFinite(expectedSize)) {
    throw new Error('Missing content-length or x-checksum-sha256');
  }

  const tmpPath = path.join(tmpDir, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`);
  const hash = crypto.createHash('sha256');
  let actualSize = 0;

  const fh = await fsp.open(tmpPath, 'w');
  try {
    for await (const chunk of req) {
      actualSize += chunk.length;
      hash.update(chunk);
      await fh.write(chunk);
    }
    await fh.sync();
  } catch (err) {
    await fh.close().catch(() => {});
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
  await fh.close();

  const actualSha = hash.digest('hex');
  if (actualSize !== expectedSize || actualSha !== expectedSha) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw new Error(`Checksum/size mismatch (got ${actualSize} bytes)`);
  }

  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  await fsp.rename(tmpPath, destPath);
  return { size: actualSize, sha256: actualSha };
}