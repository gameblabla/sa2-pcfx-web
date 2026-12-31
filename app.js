import { mode1, Zip } from './disc.js';

const $ = id => document.getElementById(id);
const say = text => { $('status').textContent = text; };
let file = null;

function choose(chosen) {
  file = chosen || null;
  $('go').disabled = !file;
  $('drop').classList.toggle('ready', !!file);
}
$('rom').onchange = event => choose(event.target.files[0]);
$('drop').ondragover = event => event.preventDefault();
$('drop').ondrop = event => { event.preventDefault(); choose(event.dataTransfer.files[0]); };

async function get(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`Could not download ${url} (HTTP ${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

async function sha1(data) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', data))]
    .map(b => b.toString(16).padStart(2, '0')).join('');
}

function runWorker(bundle, rom) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.progress) return say(data.progress);
      worker.terminate();
      data.error ? reject(Error(data.error)) : resolve(data.track);
    };
    worker.onerror = event => { worker.terminate(); reject(Error(event.message || 'The build worker failed to start.')); };
    worker.postMessage({ bundle, rom });
  });
}

// FLAC is lossless, but browsers scale its 16-bit samples to floats two ways:
// all by 32768 (Firefox), or positive ones by 32767 (Chromium). The track's
// checksum says which one this browser used.
async function samples(flac, expected) {
  const context = new OfflineAudioContext(2, 1, 44100);
  const audio = await context.decodeAudioData(flac.buffer);
  const out = new Int16Array(audio.length * 2), bytes = new Uint8Array(out.buffer);
  for (const positive of [32767, 32768]) {
    for (let channel = 0; channel < 2; channel++) {
      const input = audio.getChannelData(channel);
      for (let i = 0; i < input.length; i++)
        out[2 * i + channel] = Math.round(input[i] * (input[i] < 0 ? 32768 : positive));
    }
    if (await sha1(bytes) === expected) break;
  }
  return bytes;
}

// Writes to a file on disk where the browser can, else collects Blob parts.
async function output(name) {
  if (window.showSaveFilePicker) {
    const handle = await window.showSaveFilePicker({ suggestedName: name });
    const stream = await handle.createWritable();
    return { write: data => stream.write(data), close: () => stream.close(), abort: () => stream.abort() };
  }
  const parts = [];
  return {
    write: data => { parts.push(new Blob([data])); },
    close: () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(parts, { type: 'application/zip' }));
      link.download = name;
      link.textContent = `Save ${name}`;
      link.click();
      $('status').after(link);
    },
    abort: () => {},
  };
}

$('go').onclick = async () => {
  let out;
  $('go').disabled = true;
  try {
    const rom = new Uint8Array(await file.arrayBuffer());
    const site = JSON.parse(new TextDecoder().decode(await get('site.json')));
    if (!site.roms[await sha1(rom)])
      throw Error('This is not a supported ROM. Use a clean USA, Europe or Japan dump of Sonic Advance 2.');
    out = await output('sa2fx.zip');  // Ask while the click still counts.
    $('bar').hidden = false;
    $('bar').removeAttribute('value');
    say('Downloading the builder…');
    const track = await runWorker(await get('bundle.zip'), rom);
    const zip = new Zip(out.write);
    await zip.add('sa2fx.cue', new TextEncoder().encode(site.cue));
    let frame = 150;  // Absolute disc address, after the lead-in.
    for (const [i, entry] of site.tracks.entries()) {
      $('bar').value = i / site.tracks.length;
      say(`Writing track ${i + 1} of ${site.tracks.length}…`);
      let data;
      if (entry.data) {
        data = mode1(track, frame);
      } else {
        data = await samples(await get(entry.flac), entry.sha1);
      }
      if (await sha1(data) !== entry.sha1) throw Error(`Track ${i + 1} failed its checksum.`);
      await zip.add(entry.file, data);
      frame += data.length / 2352;
    }
    await zip.finish();
    await out.close();
    $('bar').value = 1;
    say('Done. Your disc image is ready.');
  } catch (error) {
    await out?.abort();
    $('bar').hidden = true;
    say(error.name === 'AbortError' ? 'Cancelled.' : error.message);
    console.error(error);
  } finally {
    $('go').disabled = !file;
  }
};
