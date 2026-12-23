import { InputError } from './i18n.mjs';

const errors = {
  download: ['Qwen indirilemedi. İnternet bağlantısını kontrol edin.', 'Could not download Qwen. Check your internet connection.'],
  load: ['Qwen başlatılamadı. Güncel bir tarayıcı ve yeterli bellek gerekir.', 'Could not start Qwen. A current browser and sufficient memory are required.'],
  limit: ['Qwen için metin fazla uzun. Daha kısa bir bölüm seçin.', 'The text is too long for Qwen. Choose a shorter section.'],
  incomplete: ['Qwen yanıtı tamamlamadı. Daha kısa bir istek veya başka bir model deneyin.', 'Qwen did not complete the response. Try a shorter request or another model.'],
  generate: ['Qwen yanıt üretemedi. Daha kısa bir istek deneyin.', 'Qwen could not generate a response. Try a shorter prompt.'],
};

export function browserModel() {
  let worker;
  let pending;
  let ready = false;

  function close(reason = new DOMException('Model session closed.', 'AbortError')) {
    worker?.terminate();
    worker = undefined;
    ready = false;
    pending?.reject(reason);
  }

  function openWorker() {
    const instance = new Worker(new URL('./ai/qwen-worker.js', import.meta.url), { type: 'module', name: 'dizgi-qwen' });
    worker = instance;
    instance.onmessage = ({ data }) => {
      if (worker !== instance || !pending) return;
      if (data.type === 'progress' || data.type === 'initializing') pending.progress?.(data);
      else if (data.type === 'ready') {
        ready = true;
        pending.resolve();
      } else if (data.type === 'reply') pending.resolve(data.text);
      else if (data.type === 'error') {
        const error = new InputError(...(errors[data.code] ?? errors.load));
        if (data.code === 'limit' || data.code === 'incomplete') pending.reject(error);
        else close(error);
      }
    };
    instance.onerror = event => {
      event.preventDefault();
      if (worker === instance) close(new InputError(...errors.load));
    };
  }

  function send(message, signal, progress) {
    signal.throwIfAborted();
    if (pending) throw new Error('Dizgi browser model is already busy.');
    if (!worker) openWorker();
    return new Promise((resolve, reject) => {
      const onAbort = () => close(signal.reason);
      function finish(callback, value) {
        signal.removeEventListener('abort', onAbort);
        pending = undefined;
        callback(value);
      }
      pending = { resolve: value => finish(resolve, value), reject: error => finish(reject, error), progress };
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        worker.postMessage(message);
      } catch {
        close(new InputError(...errors.load));
      }
    });
  }

  return {
    get ready() { return ready; },
    close,
    load: (model, signal, progress) => send({ type: 'load', model }, signal, progress),
    generate: (messages, signal, task) => send({ type: 'generate', messages, task }, signal),
  };
}
