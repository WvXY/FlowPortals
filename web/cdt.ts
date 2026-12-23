import type {Triangulate} from './types.ts';

interface Binding extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  pointBuffer(): number;
  wallBuffer(): number;
  faceBuffer(): number;
  triangulate(pointCount: number, wallCount: number): number;
}

// The C++ runtime imports standard I/O even though CDT needs no filesystem.
// WASI errno 8 = bad file descriptor. No files or other host APIs are exposed.
const noFile = () => 8;
const imports = {wasi_snapshot_preview1: {fd_close: noFile, fd_seek: noFile, fd_write: noFile}};

export function createTriangulator(module: WebAssembly.Module): Triangulate {
  return (points, walls) => {
    if (points.length > 256 || walls.length > 128) throw new Error('Too many wall segments.');
    // Reuse the compiled code, not native state. Even a failed triangulation
    // cannot leave a partially updated mesh or allocator in the next edit.
    const cdt = new WebAssembly.Instance(module, imports).exports as Binding;
    cdt._initialize();
    new Float64Array(cdt.memory.buffer, cdt.pointBuffer(), points.length * 2).set(points.flat());
    new Uint32Array(cdt.memory.buffer, cdt.wallBuffer(), walls.length * 2).set(walls.flat());
    let count: number;
    try {
      count = cdt.triangulate(points.length, walls.length);
    } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error;
      count = -1;
    }
    if (count < 0) throw new Error('Check the boundary for overlapping walls or gaps.');
    // A call can grow Wasm memory; acquire a fresh view after triangulation.
    const ids = new Uint32Array(cdt.memory.buffer, cdt.faceBuffer(), count * 3);
    return Array.from({length: count}, (_, i) => [ids[i*3], ids[i*3+1], ids[i*3+2]]);
  };
}
