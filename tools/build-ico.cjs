const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
const out = process.argv[3];
if (!dir || !out) {
  console.error('usage: node tools/build-ico.cjs <png-dir> <output.ico>');
  process.exit(1);
}

const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map((size) => {
  const file = path.join(dir, `icon-${size}.png`);
  const data = fs.readFileSync(file);
  if (data[0] !== 0x89 || data.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error(`not a PNG: ${file}`);
  }
  return { size, data };
});

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);

const entries = [];
let offset = 6 + images.length * 16;
for (const { size, data } of images) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size >= 256 ? 0 : size, 0);
  entry.writeUInt8(size >= 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(data.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  offset += data.length;
}

fs.writeFileSync(out, Buffer.concat([header, ...entries, ...images.map((i) => i.data)]));
console.log(`wrote ${out} (${offset} bytes, ${images.length} frames)`);
