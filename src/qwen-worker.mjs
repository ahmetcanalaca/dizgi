import { Wllama } from '@wllama/wllama';

const models = new Map([
  ['qwen3.5-2b', {
    url: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf',
    bytes: 1280835840,
  }],
  ['qwen2.5-0.5b', {
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_0.gguf',
    bytes: 428730208,
  }],
]);
const contextTokens = 2048;
const responseTokens = 256;
let engine;

async function download({ url, bytes }) {
  const response = await fetch(url, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (!response.ok || !response.body) throw new Error('Model download failed.');
  let length = 0;
  let percentage = -1;
  const stream = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      length += chunk.byteLength;
      if (length > bytes) throw new Error('Unexpected download size.');
      const next = Math.floor(100 * length / bytes);
      if (percentage !== next) {
        percentage = next;
        postMessage({ type: 'progress', percentage });
      }
      controller.enqueue(chunk);
    },
  }));
  const file = await new Response(stream).blob();
  if (file.size !== bytes || await file.slice(0, 4).text() !== 'GGUF') throw new Error('Invalid model file.');
  return file;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    const model = models.get(data.model);
    if (!model || engine) {
      postMessage({ type: 'error', code: 'load' });
      return;
    }
    let file;
    try {
      file = await download(model);
    } catch {
      postMessage({ type: 'error', code: 'download' });
      return;
    }
    postMessage({ type: 'initializing' });
    try {
      engine = new Wllama({
        default: new URL('./wllama.wasm', import.meta.url).href,
      }, { suppressNativeLog: true });
      // Use a bundled fallback rather than Wllama's default CDN on older browsers.
      engine.setCompat({ wasm: new URL('./wllama-compat.wasm', import.meta.url).href });
      await engine.loadModel([file], {
        n_threads: 1, n_gpu_layers: 0, n_parallel: 1, n_ctx: contextTokens, n_batch: 128,
        ctx_shift: false, n_ctx_checkpoints: 0, reasoning: false,
      });
      postMessage({ type: 'ready' });
    } catch {
      postMessage({ type: 'error', code: 'load' });
    }
  } else if (data.type === 'generate') {
    try {
      // Reserve space for the two message headers and the non-thinking assistant prefix.
      const tokens = await engine.tokenize(data.messages.map(message => message.content).join('\n'), { parseSpecial: false });
      if (tokens.length > contextTokens - responseTokens - 32) {
        postMessage({ type: 'error', code: 'limit' });
        return;
      }
      const response = await engine.createChatCompletion({
        messages: data.messages,
        chat_template_kwargs: { enable_thinking: false },
        max_tokens: responseTokens,
        cache_prompt: false,
        temperature: data.task === 'paraphrase' ? 0.3 : 0,
      });
      const choice = response.choices[0];
      const text = choice.message.content?.trim();
      if (choice.finish_reason !== 'stop' || !text || /<\/?think>/i.test(text)) {
        postMessage({ type: 'error', code: 'incomplete' });
        return;
      }
      postMessage({ type: 'reply', text });
    } catch {
      postMessage({ type: 'error', code: 'generate' });
    }
  }
};
