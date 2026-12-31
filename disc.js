// CD-ROM MODE1/2352 sectors and a streaming, uncompressed ZIP.
const eccF = new Uint8Array(256), eccB = new Uint8Array(256), edcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  const j = (i << 1) ^ (i & 0x80 ? 0x11d : 0);
  eccF[i] = j;
  eccB[i ^ j] = i;
  let c = i;
  for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xd8018001 : 0);
  edcTable[i] = c >>> 0;
}

function parity(s, majors, minors, majorStep, minorStep, out) {
  const size = majors * minors;
  for (let major = 0; major < majors; major++) {
    let at = (major >> 1) * majorStep + (major & 1), a = 0, b = 0;
    for (let minor = 0; minor < minors; minor++) {
      const v = s[12 + at];
      at += minorStep;
      if (at >= size) at -= size;
      a = eccF[a ^ v];
      b ^= v;
    }
    a = eccB[eccF[a] ^ b];
    s[out + major] = a;
    s[out + major + majors] = a ^ b;
  }
}

const bcd = v => (v / 10 | 0) << 4 | v % 10;

// data: 2048 bytes per sector. first: the absolute frame of the first one.
export function mode1(data, first) {
  const count = data.length / 2048, image = new Uint8Array(count * 2352);
  for (let n = 0; n < count; n++) {
    const s = image.subarray(n * 2352, (n + 1) * 2352), at = first + n;
    s.fill(0xff, 1, 11);
    s[12] = bcd(at / 4500 | 0);
    s[13] = bcd((at / 75 | 0) % 60);
    s[14] = bcd(at % 75);
    s[15] = 1;
    s.set(data.subarray(n * 2048, (n + 1) * 2048), 16);
    let edc = 0;
    for (let i = 0; i < 2064; i++) edc = (edc >>> 8) ^ edcTable[(edc ^ s[i]) & 255];
    for (let i = 0; i < 4; i++) s[2064 + i] = edc >>> (8 * i);
    parity(s, 86, 24, 2, 86, 2076);
    parity(s, 52, 43, 86, 88, 2248);
  }
  return image;
}

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[i] = c >>> 0;
}
function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function record(signature, size, fields, name) {
  const out = new Uint8Array(size + name.length), view = new DataView(out.buffer);
  view.setUint32(0, signature, true);
  for (const [at, value, width] of fields)
    width === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true);
  out.set(name, size);
  return out;
}

// write(bytes) is awaited, so the archive never has to be in memory at once.
export class Zip {
  constructor(write) { this.write = write; this.entries = []; this.offset = 0; }
  async add(name, data) {
    const encoded = new TextEncoder().encode(name), crc = crc32(data), offset = this.offset;
    const head = record(0x04034b50, 30, [[4, 20, 2], [12, 0x21, 2], [14, crc, 4],
      [18, data.length, 4], [22, data.length, 4], [26, encoded.length, 2]], encoded);
    await this.write(head);
    await this.write(data);
    this.offset += head.length + data.length;
    this.entries.push({ encoded, crc, size: data.length, offset });
  }
  async finish() {
    let size = 0;
    for (const e of this.entries) {
      const head = record(0x02014b50, 46, [[4, 20, 2], [6, 20, 2], [14, 0x21, 2], [16, e.crc, 4],
        [20, e.size, 4], [24, e.size, 4], [28, e.encoded.length, 2], [42, e.offset, 4]], e.encoded);
      await this.write(head);
      size += head.length;
    }
    const n = this.entries.length;
    await this.write(record(0x06054b50, 22, [[8, n, 2], [10, n, 2], [12, size, 4], [16, this.offset, 4]], []));
  }
}
