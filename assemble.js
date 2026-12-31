// Turns a ROM into the disc's ZIP. run(kind, args) does a job on some worker;
// the converter, the downloads and the decoding all overlap.
import { Zip } from './disc.js';

export async function assemble({ site, region, rom, run, write, ahead, say, progress }) {
  const converted = run('build', { region, rom });
  let frame = 150; // Absolute disc address, after the lead-in.
  const plan = site.tracks.map(entry => {
    const track = { entry, frame };
    frame += entry.bytes / 2352;
    return track;
  });
  const start = ({ entry, frame }) => {
    const result = entry.data
      ? converted.then(({ data }) => run('track', { entry, data, frame }))
      : run('track', { entry, frame });
    result.catch(() => {}); // Reported when its turn to be written comes.
    return result;
  };
  converted.catch(() => {});
  const zip = new Zip(write), queue = [];
  const cue = new TextEncoder().encode(site.cue);
  await zip.add('sa2fx.cue', cue, crc32(cue));
  // A few tracks are kept in flight, so memory stays bounded.
  let next = 0;
  for (let i = 0; i < plan.length; i++) {
    while (next < plan.length && next < i + ahead) queue.push(start(plan[next++]));
    const { data, crc } = await queue.shift();
    say(`Writing track ${i + 1} of ${plan.length}…`);
    await zip.add(plan[i].entry.file, data, crc);
    progress((i + 1) / plan.length);
  }
  await zip.finish();
}

// Only for the cue sheet; the tracks' CRCs come from the workers.
function crc32(data) {
  let c = 0xffffffff;
  for (const byte of data) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}
