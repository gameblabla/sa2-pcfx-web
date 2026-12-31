// Runs web/py/build.py in Pyodide. Shared by the worker and the Node test.
export async function buildTrack(py, bundle, rom, progress) {
  progress('Loading numpy, SciPy and Pillow…');
  await py.loadPackage(['numpy', 'scipy', 'pillow', 'packaging']);
  py.FS.writeFile('/bundle.zip', bundle);
  py.FS.writeFile('/rom.gba', rom);
  py.globals.set('report', progress);
  await py.runPythonAsync(`
import sys, zipfile, io, contextlib
with zipfile.ZipFile('/bundle.zip') as z:
    z.extractall('/app', [n for n in z.namelist() if n.startswith('scripts/web/')])
sys.path.insert(0, '/app/scripts/web/py')
import build
with contextlib.redirect_stdout(io.StringIO()):
    build.build('/bundle.zip', '/rom.gba', '/work', report)
`);
  return py.FS.readFile('/work/track.iso');
}
