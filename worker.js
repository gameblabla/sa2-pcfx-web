// One job at a time: convert the ROM, wrap the data track, or decode a music
// track. Each answers with the bytes.
import { load, gunzip, sha1 } from './engine.js';

let engine;
const progress = text => postMessage({ progress: text });

async function get(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`Could not download ${url} (HTTP ${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

const jobs = {
  async build({ region, rom }) {
    const [common, part] = await Promise.all(['common', region].map(async n => gunzip(await get(`${n}.bin.gz`))));
    return { data: engine.build(common, part, rom) };
  },
  async track({ entry, data, frame }) {
    const out = entry.data ? engine.mode1(data, frame) : engine.flac(await get(entry.flac), entry.bytes);
    if (await sha1(out) !== entry.sha1) throw Error(`${entry.file} failed its checksum.`);
    return { data: out, crc: engine.crc32(out) };
  },
};

onmessage = async ({ data: { wasm, kind, args } }) => {
  try {
    engine ??= await load(wasm, progress);
    const result = await jobs[kind](args);
    postMessage(result, [result.data.buffer]);
  } catch (error) {
    postMessage({ error: String(error.message || error) });
  }
};
