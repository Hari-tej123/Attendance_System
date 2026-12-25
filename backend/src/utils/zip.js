const zlib = require('node:zlib');

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;

/**
 * Throws unless the ZIP file unpacks to at most maxBytes. It really unpacks each part, with a limit,
 * because the sizes written in the file can be false. An .xlsx file is a ZIP file.
 */
function assertUnpacksWithin(buffer, maxBytes) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== END) end -= 1;
  if (end < 0) throw new Error('not a ZIP file');
  let left = maxBytes;
  let at = buffer.readUInt32LE(end + 16);
  for (let n = buffer.readUInt16LE(end + 10); n > 0; n -= 1) {
    if (buffer.readUInt32LE(at) !== ENTRY) throw new Error('damaged ZIP file');
    const method = buffer.readUInt16LE(at + 10);
    const packedSize = buffer.readUInt32LE(at + 20);
    const local = buffer.readUInt32LE(at + 42);
    if (buffer.readUInt32LE(local) !== LOCAL) throw new Error('damaged ZIP file');
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const packed = buffer.subarray(start, start + packedSize);
    if (method !== 0 && method !== 8) throw new Error('unknown ZIP method');
    left -= method === 0 ? packed.length : zlib.inflateRawSync(packed, { maxOutputLength: Math.max(left, 1) }).length;
    if (left < 0) throw new Error('unpacks to too much data');
    at += 46 + buffer.readUInt16LE(at + 28) + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
}

module.exports = { assertUnpacksWithin };
