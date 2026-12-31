// A streaming, uncompressed ZIP. write(bytes) is awaited, so the archive never
// has to be in memory at once.
function record(signature, size, fields, name) {
  const out = new Uint8Array(size + name.length), view = new DataView(out.buffer);
  view.setUint32(0, signature, true);
  for (const [at, value, width] of fields)
    width === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true);
  out.set(name, size);
  return out;
}

export class Zip {
  constructor(write) { this.write = write; this.entries = []; this.offset = 0; }
  async add(name, data, crc) {
    const encoded = new TextEncoder().encode(name), offset = this.offset, size = data.length;
    const head = record(0x04034b50, 30, [[4, 20, 2], [12, 0x21, 2], [14, crc, 4],
      [18, size, 4], [22, size, 4], [26, encoded.length, 2]], encoded);
    await this.write(head);
    await this.write(data);
    this.offset += head.length + size;
    this.entries.push({ encoded, crc, size, offset });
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
