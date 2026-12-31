// Loads convert.wasm and moves bytes in and out. Shared by the worker and the
// Node test.
export async function load(wasm, say = () => {}) {
  let exports, failure = null;
  const text = (at, n) => new TextDecoder().decode(new Uint8Array(exports.memory.buffer, at, n));
  const { instance } = await WebAssembly.instantiate(wasm, {
    env: { say: (at, n) => say(text(at, n)), fail: (at, n) => { failure = text(at, n); } },
  });
  exports = instance.exports;
  const guard = run => {
    try { return run(); }
    catch (error) { throw failure ? Error(failure) : error; }
  };
  const view = (at, n) => new Uint8Array(exports.memory.buffer, at >>> 0, n);
  const copyIn = data => {
    const at = exports.alloc(data.length) >>> 0;
    view(at, data.length).set(data);
    return at;
  };
  // Frees what a disc job allocated. The converters are never released.
  const job = run => guard(() => {
    const mark = exports.mark();
    try { return run(); }
    finally { exports.release(mark); }
  });

  return {
    // The data track's 2048 byte sectors.
    build(common, region, rom) {
      return guard(() => {
        const a = copyIn(common), b = copyIn(region), c = copyIn(rom);
        const at = exports.build(a, common.length, b, region.length, c, rom.length);
        return view(at, exports.build_bytes()).slice();
      });
    },
    // MODE1/2352 sectors; first is the absolute frame of the first one.
    mode1(data, first) {
      return job(() => {
        const bytes = data.length / 2048 * 2352, from = copyIn(data), to = exports.alloc(bytes);
        exports.mode1(from, data.length / 2048, first, to);
        return view(to, bytes).slice();
      });
    },
    flac(data, bytes) {
      return job(() => {
        const from = copyIn(data), to = exports.alloc(bytes);
        const n = exports.flac_decode(from, data.length, to, bytes);
        return view(to, n).slice();
      });
    },
    crc32(data) {
      return job(() => exports.crc32(copyIn(data), data.length) >>> 0);
    },
  };
}

// The bundle files are gzip, unless the server already undid that.
export async function gunzip(data) {
  if (data[0] !== 0x1f || data[1] !== 0x8b) return data;
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function sha1(data) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', data))]
    .map(b => b.toString(16).padStart(2, '0')).join('');
}
