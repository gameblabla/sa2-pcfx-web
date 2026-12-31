import { loadPyodide } from 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs';
import { buildTrack } from './engine.js';

onmessage = async ({ data: { bundle, rom } }) => {
  try {
    const progress = text => postMessage({ progress: String(text) });
    progress('Starting Python…');
    const py = await loadPyodide();
    const track = await buildTrack(py, bundle, rom, progress);
    postMessage({ track }, [track.buffer]);
  } catch (error) {
    // Python errors carry a traceback; its last line says what went wrong.
    postMessage({ error: String(error.message || error).trim().split('\n').pop() });
  }
};
