import type {Job} from './engine.ts';
import type {View} from './types.ts';

function createWorker() {
  return new Worker(new URL('./worker.ts', import.meta.url), {type: 'module'});
}

let editor: Worker | undefined;

// Short edits and the gallery reuse a worker and its compiled Wasm module.
// Searches get their own thread so Stop can interrupt even a busy optimizer.
export async function request(action: Job['action'], data: Job['data'], signal?: AbortSignal) {
  signal?.throwIfAborted();
  const search = action === 'optimize';
  const worker = search ? createWorker() : (editor ??= createWorker());
  const {port1, port2} = new MessageChannel();
  const cleanup = () => {
    port1.close();
    worker.removeEventListener('error', crashed);
    signal?.removeEventListener('abort', abort);
    if (search) worker.terminate();
  };
  const abort = () => fail(signal?.reason);
  const crashed = () => {
    if (editor === worker) editor = undefined;
    worker.terminate();
    fail(new Error('The browser engine stopped. Reload FlowPortals and try again.'));
  };
  let fail: (reason: unknown) => void;
  const output = new Promise<View | Response>((resolve, reject) => {
    if (search) {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          fail = reason => { cleanup(); controller.error(reason); };
          port1.onmessage = ({data}: MessageEvent<Uint8Array | {error: string} | null>) => {
            if (data === null) { cleanup(); controller.close(); }
            else if ('error' in data) fail(new Error(data.error));
            else controller.enqueue(data);
          };
        },
        cancel: cleanup,
      });
      resolve(new Response(stream, {headers: {'Content-Type': 'application/x-ndjson'}}));
    } else {
      fail = reason => { cleanup(); reject(reason); };
      port1.onmessage = ({data}: MessageEvent<View | {error: string}>) => {
        if ('error' in data) fail(new Error(data.error));
        else { cleanup(); resolve(data); }
      };
    }
  });
  worker.addEventListener('error', crashed);
  signal?.addEventListener('abort', abort, {once: true});
  worker.postMessage({action, data}, [port2]);
  return output;
}
