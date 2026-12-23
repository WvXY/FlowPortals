import {createTriangulator} from './cdt.ts';
import {study, type Job} from './engine.ts';

async function loadCDT() {
  const response = await fetch('/cdt.wasm');
  if (!response.ok) throw new Error('The triangulation module could not be loaded.');
  return createTriangulator(await WebAssembly.compile(await response.arrayBuffer()));
}

let ready: ReturnType<typeof loadCDT> | undefined;
// A dedicated reply port keeps simultaneous gallery requests independent.
self.onmessage = async ({data, ports}: MessageEvent<Job>) => {
  const port = ports[0];
  try {
    ready ??= loadCDT().catch(error => { ready = undefined; throw error; });
    const triangulate = await ready;
    const encoder = new TextEncoder();
    for (const record of study(data, triangulate)) {
      if (data.action === 'optimize') {
        // Keep the existing NDJSON playback protocol. Encode on this thread.
        const line = encoder.encode(JSON.stringify(record) + '\n');
        port.postMessage(line, [line.buffer]);
      } else {
        port.postMessage(record);
      }
    }
    if (data.action === 'optimize') port.postMessage(null);
  } catch (error) {
    port.postMessage({error: error instanceof Error ? error.message : 'Unable to evaluate this plan.'});
  } finally {
    port.close();
  }
};
