import { Wllama } from '@wllama/wllama';

const modelUrl = 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_0.gguf';
const modelBytes = 428730208;
const contextTokens = 2048;
const responseTokens = 256;
let engine;

async function download() {
  const response = await fetch(modelUrl, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (!response.ok || !response.body) throw new Error('Model download failed.');
  let length = 0;
  let percentage = -1;
  const stream = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      length += chunk.byteLength;
      if (length > modelBytes) throw new Error('Unexpected download size.');
      const next = Math.floor(100 * length / modelBytes);
      if (percentage !== next) {
        percentage = next;
        postMessage({ type: 'progress', percentage });
      }
      controller.enqueue(chunk);
    },
  }));
  const file = await new Response(stream).blob();
  if (file.size !== modelBytes || await file.slice(0, 4).text() !== 'GGUF') throw new Error('Invalid model file.');
  return file;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    let file;
    try {
      file = await download();
    } catch {
      postMessage({ type: 'error', code: 'download' });
      return;
    }
    postMessage({ type: 'initializing' });
    try {
      engine = new Wllama({
        'single-thread/wllama.wasm': new URL('./wllama.wasm', import.meta.url).href,
      }, { suppressNativeLog: true });
      await engine.loadModel([file], { n_threads: 1, n_ctx: contextTokens, n_batch: 128 });
      postMessage({ type: 'ready' });
    } catch {
      postMessage({ type: 'error', code: 'load' });
    }
  } else if (data.type === 'generate') {
    try {
      const tokens = await engine.tokenize(data.messages.map(message => message.content).join('\n'), false);
      if (tokens.length > contextTokens - responseTokens - 64) {
        postMessage({ type: 'error', code: 'limit' });
        return;
      }
      const response = await engine.createChatCompletion(data.messages, {
        nPredict: responseTokens, useCache: false, sampling: { temp: 0.3, top_p: 0.9 },
      });
      const text = response.trim();
      if (!text) throw new Error('No response.');
      postMessage({ type: 'reply', text });
    } catch {
      postMessage({ type: 'error', code: 'generate' });
    }
  }
};
