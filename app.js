import { assemble } from './assemble.js';
import { sha1 } from './engine.js';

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

// Workers that take one job at a time, the converter's first in line.
function pool(size, wasm) {
  const idle = [], waiting = [], all = [];
  const give = () => {
    while (waiting.length && (idle.length || all.length < size)) {
      const worker = idle.pop() ?? new Worker('worker.js', { type: 'module' });
      if (!all.includes(worker)) all.push(worker);
      const { kind, args, resolve, reject } = waiting.shift();
      const done = () => { idle.push(worker); give(); };
      worker.onmessage = ({ data }) => {
        if (data.progress) return say(data.progress);
        done();
        data.error ? reject(Error(data.error)) : resolve(data);
      };
      worker.onerror = event => { done(); reject(Error(event.message || 'A worker failed to start.')); };
      worker.postMessage({ wasm, kind, args });
    }
  };
  return {
    run: (kind, args) => new Promise((resolve, reject) => {
      const job = { kind, args, resolve, reject };
      // The data track goes ahead of queued music: everything waits on it.
      args.data ? waiting.unshift(job) : waiting.push(job);
      give();
    }),
    close: () => all.forEach(worker => worker.terminate()),
  };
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
  let out, workers;
  $('go').disabled = true;
  try {
    const rom = new Uint8Array(await file.arrayBuffer());
    const site = JSON.parse(new TextDecoder().decode(await get('site.json')));
    const region = site.roms[await sha1(rom)];
    if (!region)
      throw Error('This is not a supported ROM. Use a clean USA, Europe or Japan dump of Sonic Advance 2.');
    out = await output('sa2fx.zip');  // Ask while the click still counts.
    $('bar').hidden = false;
    $('bar').removeAttribute('value');
    say('Downloading the builder…');
    const size = Math.max(2, Math.min(6, navigator.hardwareConcurrency || 4));
    workers = pool(size, await get('convert.wasm'));
    await assemble({ site, region, rom, run: workers.run, write: out.write, ahead: size + 2, say,
      progress: value => { $('bar').value = value; } });
    await out.close();
    $('bar').value = 1;
    say('Done. Your disc image is ready.');
  } catch (error) {
    await out?.abort();
    $('bar').hidden = true;
    say(error.name === 'AbortError' ? 'Cancelled.' : error.message);
    console.error(error);
  } finally {
    workers?.close();
    $('go').disabled = !file;
  }
};
