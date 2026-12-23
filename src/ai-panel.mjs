import {
  apiBase, boundedJson, BRIDGE_ORIGIN, endpointFor, IMAGE_ACTION, imageData, imageRequest,
  isApiKey, MAX_IMAGE_JSON, modelIds, PROVIDERS, replyText, requestBody, supportsAction,
} from './connection.mjs';
import { browserModel } from './browser-model.mjs';
import { attribute, InputError, language, text } from './i18n.mjs';

const browserProvider = 'browser-ai';
const browserContextError = [
  'Qwen için daha kısa bir metin veya belge bölümü seçin.',
  'Choose a shorter excerpt or prompt for Qwen.',
];

export function attachAssistant({ getDocument, getSelection, insertText, save }) {
  const byId = id => document.getElementById(id);
  const panel = byId('ai-panel');
  const form = byId('ai-form');
  const task = byId('ai-task');
  const provider = byId('provider');
  const endpoint = byId('endpoint');
  const key = byId('api-key');
  const viaBridge = byId('bridge');
  const model = byId('model');
  const models = byId('models');
  const prompt = byId('prompt');
  const targetLanguage = byId('target-language');
  const imageSize = byId('image-size');
  const includeSource = byId('include-source');
  const useSelection = byId('use-selection');
  const send = byId('send-ai');
  const cancel = byId('cancel-ai');
  const loadModel = byId('load-browser-model');
  const unloadModel = byId('unload-browser-model');
  const clearModel = byId('clear-browser-model');
  const localModel = browserModel();
  const listModels = byId('list-models');
  const status = byId('ai-status');
  const result = byId('ai-result');
  const reply = byId('reply');
  const imageResult = byId('image-result');
  const imagePreview = byId('image-preview');
  const profiles = new Map();
  const fields = [send, task, listModels, provider, viaBridge, endpoint, model, key, prompt, includeSource, targetLanguage, imageSize, useSelection];
  let active;
  let attachment;
  let priorTask = 'chat';

  function showStatus(state, tr, en) {
    status.dataset.state = state;
    text(status, tr, en);
  }

  function clearReply() {
    result.hidden = true;
    reply.textContent = '';
    imageResult.hidden = true;
    if (attachment) URL.revokeObjectURL(attachment.url);
    attachment = undefined;
    imagePreview.removeAttribute('src');
  }

  function isBrowserModel() {
    return provider.value === browserProvider;
  }

  function modelControls() {
    const local = isBrowserModel();
    loadModel.hidden = localModel.ready;
    loadModel.disabled = Boolean(active);
    unloadModel.hidden = !localModel.ready;
    send.disabled = Boolean(active) || (local && !localModel.ready);
    text(cancel, local ? 'Durdur' : 'İptal', local ? 'Stop' : 'Cancel');
  }

  function changeProvider(profile) {
    const local = isBrowserModel();
    const config = PROVIDERS[provider.value];
    endpoint.value = profile?.endpoint ?? config?.defaultUrl ?? '';
    const placeholder = config?.placeholder ?? '';
    attribute(endpoint, 'placeholder', placeholder, placeholder.replace('kaynak.', 'resource.'));
    const image = task.value === 'image';
    const cloud = provider.value === 'foundry-cloud';
    const stable = provider.value === 'stable-diffusion';
    const labelEn = { 'local-ai': 'Local AI', 'local-image': 'Local image API' }[provider.value] ?? config?.label;
    const azureImage = cloud && image;
    text(byId('provider-help'),
      azureImage ? 'Azure OpenAI kaynak adresini ve görsel üretim modeli dağıtım adını girin.' : config?.help ?? '',
      azureImage ? 'Enter the Azure OpenAI resource URL and an image model deployment name.' : config?.helpEn ?? '');
    byId('provider-help').hidden = local;
    byId('endpoint-field').hidden = byId('bridge-field').hidden = byId('model-field').hidden = local;
    byId('browser-model').hidden = !local;
    endpoint.required = !local;
    byId('key-field').hidden = !cloud;
    key.required = cloud;
    key.value = '';
    listModels.hidden = !supportsAction(provider.value, 'models') || image;
    model.required = !stable && !local;
    model.value = profile?.model ?? '';
    models.replaceChildren();
    viaBridge.checked = profile?.bridge ?? false;
    includeSource.checked = false;
    imageSize.options[0].disabled = cloud;
    if (cloud && imageSize.value === '512x512') imageSize.value = '1024x1024';
    text(byId('source-share-label'),
      local ? 'Etkin dosyayı tarayıcı içindeki modelin bağlamına ekle' : 'Etkin dosyanın kaynağını da seçilen sağlayıcıya gönder',
      local ? 'Include the active file in the in-browser model’s context' : 'Also send the active file’s source to the selected provider');
    text(byId('ai-privacy-hint'),
      local ? 'Qwen yanıtları bu cihazda üretir; sonuçları belgeye yalnız siz ekleyebilirsiniz.' : 'Sadece gönderdiğiniz içerik sağlayıcıya iletilir. AI yanıtı belgeye kendiliğinden eklenmez.',
      local ? 'Qwen runs on this device. Only you can apply its answers to the document.' : 'Only what you submit is sent to the provider. AI results are never applied automatically.');
    clearReply();
    if (local) {
      if (localModel.ready) showStatus('ok', 'Qwen hazır.', 'Qwen is ready.');
      else showStatus('idle', 'Qwen kapalı. Kullanmak için modeli yükleyin.', 'Qwen is off. Load the model to use it.');
    } else {
      showStatus('idle', `${config.label} · bağlantı bekleniyor`, `${labelEn} · waiting for a connection`);
    }
    modelControls();
  }

  function updateTask() {
    const selected = task.value;
    const image = selected === 'image';
    const wasImage = priorTask === 'image';
    if (image !== wasImage) {
      profiles.set(wasImage, {
        provider: provider.value, endpoint: endpoint.value, model: model.value, bridge: viaBridge.checked,
      });
    }
    for (const option of provider.options) {
      option.hidden = option.disabled = option.value === browserProvider
        ? image : !supportsAction(option.value, image ? IMAGE_ACTION : 'chat/completions');
    }
    if (image !== wasImage) {
      const profile = profiles.get(image);
      provider.value = profile?.provider ?? (image ? 'local-image' : 'foundry-local');
      changeProvider(profile);
    }
    const chat = selected === 'chat';
    const translate = selected === 'translate';
    useSelection.hidden = chat || image;
    byId('source-option').hidden = !chat;
    byId('image-settings').hidden = !image;
    byId('translate-settings').hidden = !translate;
    targetLanguage.required = translate;
    if (selected !== priorTask && (image || wasImage || chat || priorTask === 'chat')) prompt.value = '';
    text(byId('prompt-label'),
      image ? 'Görsel tarifi' : chat ? 'Ne yapmak istiyorsunuz?' : 'İşlenecek metin',
      image ? 'Image prompt' : chat ? 'What would you like to do?' : 'Text to process');
    attribute(prompt, 'placeholder',
      image ? 'Örn. Gün doğumunda bir dağ gölü.' : chat ? 'Örn. Bu belge için bir özet şablonu yaz.' : 'Metni yazın, yapıştırın veya editör seçimini alın.',
      image ? 'E.g. A mountain lake at sunrise.' : chat ? 'E.g. Draft an abstract for this document.' : 'Type, paste, or use your selection from the editor.');
    text(byId('send-label'), image ? 'Görsel üret' : 'Gönder', image ? 'Generate image' : 'Send');
    priorTask = selected;
    clearReply();
  }

  function beginRequest(controller) {
    active = controller;
    for (const field of fields) field.disabled = true;
    cancel.hidden = false;
    modelControls();
  }

  function finishRequest() {
    active = undefined;
    for (const field of fields) field.disabled = false;
    cancel.hidden = true;
    modelControls();
  }

  function showReply(value) {
    reply.textContent = value;
    result.hidden = false;
    showStatus('ok', 'Yanıt hazır.', 'Response ready.');
  }

  async function runBrowserModel(load) {
    if (active || (!load && !localModel.ready)) return;
    let payload;
    if (!load) {
      try {
        const source = task.value === 'chat' && includeSource.checked ? getDocument() : undefined;
        if (prompt.value.length + (source?.length ?? 0) > 8000) throw new InputError(...browserContextError);
        if (!prompt.value.trim()) throw new InputError('İşlenecek bir metin girin.', 'Enter some text.');
        payload = requestBody('qwen2.5-0.5b', prompt.value.trim(), source, task.value, targetLanguage.value, language);
      } catch (error) {
        showStatus('error', error.message, error.english);
        return;
      }
      clearReply();
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort('timeout'), load ? 600000 : 240000);
    beginRequest(controller);
    try {
      if (load) {
        showStatus('busy', 'Qwen indiriliyor…', 'Downloading Qwen…');
        await localModel.load(controller.signal, progress => {
          if (progress.type === 'initializing') showStatus('busy', 'Qwen belleğe yükleniyor…', 'Loading Qwen into memory…');
          else showStatus('busy', `Qwen indiriliyor · %${progress.percentage}`, `Downloading Qwen · ${progress.percentage}%`);
        });
        showStatus('ok', 'Qwen hazır.', 'Qwen is ready.');
      } else {
        showStatus('busy', 'Qwen bu cihazda yanıt üretiyor…', 'Qwen is generating a response on this device…');
        showReply(await localModel.generate(payload.messages, controller.signal));
      }
    } catch (error) {
      const { aborted, reason } = controller.signal;
      if (aborted && ['cleared', 'unloaded'].includes(reason)) return;
      if (aborted && reason === 'timeout') showStatus('error', 'Qwen zaman aşımına uğradı ve kapatıldı.', 'Qwen timed out and was turned off.');
      else if (aborted) showStatus('idle', 'Qwen durduruldu ve bellekten kaldırıldı.', 'Qwen was stopped and removed from memory.');
      else if (error instanceof InputError) showStatus('error', error.message, error.english);
      else showStatus('error', 'Qwen başlatılamadı. Tarayıcı desteğini kontrol edin.', 'Could not start Qwen. Check your browser’s support.');
    } finally {
      clearTimeout(timeout);
      finishRequest();
    }
  }

  async function showImage(data, signal) {
    const { base64, type, extension } = imageData(data);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type });
    attachment = { blob, url: URL.createObjectURL(blob), name: `dizgi-image.${extension}` };
    imagePreview.src = attachment.url;
    try {
      await imagePreview.decode();
      signal.throwIfAborted();
      imageResult.hidden = false;
    } catch (error) {
      clearReply();
      if (signal.aborted) throw error;
      throw new InputError('Görsel çözümlenemedi.', 'The image could not be decoded.');
    }
  }

  async function request(action) {
    if (active) return;
    const image = action === IMAGE_ACTION;
    const generate = image || action === 'chat/completions';
    const selected = provider.value;
    const cloud = selected === 'foundry-cloud';
    const usingBridge = viaBridge.checked;
    let url, headers, body;
    try {
      const base = apiBase(selected, endpoint.value);
      const auth = key.value.trim();
      if (cloud && !isApiKey(auth)) throw new InputError('Geçerli bir Microsoft Foundry API anahtarı girin.', 'Enter a valid Microsoft Foundry API key.');
      headers = { Accept: 'application/json' };
      if (usingBridge) {
        url = `${BRIDGE_ORIGIN}/${selected}/${action}`;
        headers['X-Dizgi-Bridge'] = '1';
        headers['X-Dizgi-Target'] = base;
      } else {
        url = endpointFor(base, selected, action, model.value.trim());
      }
      if (cloud) headers['api-key'] = auth;
      if (generate) {
        headers['Content-Type'] = 'application/json';
        if (image) {
          const input = { prompt: prompt.value.trim(), model: model.value.trim(), size: imageSize.value };
          const payload = imageRequest(selected, input);
          body = JSON.stringify(usingBridge ? input : payload);
        } else {
          const source = task.value === 'chat' && includeSource.checked ? getDocument() : undefined;
          if (source?.length > 32000) {
            throw new InputError(
              'AI bağlamı en fazla 32.000 karakter. Kaynak gönderimini kapatın veya ilgili bölümü isteğe ekleyin.',
              'AI context is limited to 32,000 characters. Turn off source sharing or paste the relevant section instead.',
            );
          }
          if (!model.value.trim() || !prompt.value.trim()) throw new InputError('Model ve istek metni gerekli.', 'A model and input text are required.');
          body = JSON.stringify(requestBody(model.value.trim(), prompt.value.trim(), source, task.value, targetLanguage.value, language));
        }
        clearReply();
      }
    } catch (error) {
      showStatus('error', error.message, error.english);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort('timeout'), image ? 310000 : 120000);
    beginRequest(controller);
    if (image) showStatus('busy', 'Görsel hazırlanıyor…', 'Generating the image…');
    else if (generate) showStatus('busy', 'Model yanıtı bekleniyor…', 'Waiting for the model…');
    else showStatus('busy', 'Modeller alınıyor…', 'Fetching models…');
    try {
      const response = await fetch(url, {
        headers, body, method: generate ? 'POST' : 'GET', signal: controller.signal,
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        ...(usingBridge || !cloud ? { targetAddressSpace: 'loopback' } : {}),
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new InputError('Erişim reddedildi. API anahtarını, hizmet izinlerini ve köprü site kökenini kontrol edin.', 'Access denied. Check the API key, service permissions, and bridge origin.');
        }
        if (response.status === 429) throw new InputError('Sağlayıcı veya köprü istek sınırına ulaştı.', 'The provider or bridge reached its request limit.');
        if (usingBridge && response.status === 400) {
          throw new InputError('API adresi, köprünün başlatıldığı adresle eşleşmiyor veya istek geçersiz.', 'The API URL does not match the bridge configuration, or the request is invalid.');
        }
        if (usingBridge && response.status === 404) throw new InputError('Bu sağlayıcı yerel köprüde yapılandırılmamış.', 'This provider is not configured in the local bridge.');
        if (image && [400, 404, 405, 422, 501].includes(response.status)) {
          throw new InputError(`Görsel isteği reddedildi (HTTP ${response.status}). Görsel modeli, adresi ve boyutu kontrol edin.`, `The image request was rejected (HTTP ${response.status}). Check the image model, URL, and size.`);
        }
        throw new InputError(`AI isteği tamamlanamadı (HTTP ${response.status}). Adresi ve modeli kontrol edin.`, `The AI request failed (HTTP ${response.status}). Check the URL and model.`);
      }
      const data = await boundedJson(response.body, image ? MAX_IMAGE_JSON : 2 * 1024 * 1024);
      controller.signal.throwIfAborted();
      if (image) {
        await showImage(data, controller.signal);
        showStatus('ok', 'Görsel hazır.', 'Image ready.');
      } else if (generate) {
        showReply(replyText(data));
      } else {
        const ids = modelIds(data);
        models.replaceChildren(...ids.map(id => new Option(id, id)));
        if (ids.length === 1) model.value = ids[0];
        if (ids.length) showStatus('ok', `${ids.length} model bulundu.`, `${ids.length} models found.`);
        else showStatus('idle', 'Model bulunamadı. Yerel sunucuda bir model yükleyin.', 'No models found. Load a model on the local server.');
      }
    } catch (error) {
      if (controller.signal.aborted) {
        if (controller.signal.reason === 'timeout') showStatus('error', 'AI isteği zaman aşımına uğradı.', 'The AI request timed out.');
        else showStatus('idle', 'AI isteği iptal edildi.', 'AI request cancelled.');
      } else if (error instanceof TypeError) {
        if (usingBridge) showStatus('error', 'Köprüye ulaşılamadı. Köprüyü çalıştırın ve tarayıcının yerel bağlantı iznini kontrol edin.', 'Could not reach the bridge. Start it and check the browser’s local network permission.');
        else showStatus('error', 'API bağlantısı kurulamadı. Adresi, CORS ve yerel bağlantı izinlerini kontrol edin; gerekirse köprüyü kullanın.', 'Could not connect to the API. Check the URL, CORS and local network permissions, or use the bridge.');
      } else if (error instanceof SyntaxError) {
        showStatus('error', 'Sağlayıcı JSON yerine geçersiz bir yanıt döndürdü.', 'The provider did not return valid JSON.');
      } else {
        showStatus('error', error.message, error.english);
      }
    } finally {
      clearTimeout(timeout);
      finishRequest();
    }
  }

  byId('open-ai').addEventListener('click', () => panel.showModal());
  byId('close-ai').addEventListener('click', () => panel.close());
  panel.addEventListener('close', () => active?.abort());
  task.addEventListener('change', updateTask);
  provider.addEventListener('change', () => changeProvider());
  endpoint.addEventListener('input', () => {
    key.value = '';
    models.replaceChildren();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (isBrowserModel()) void runBrowserModel(false);
    else void request(task.value === 'image' ? IMAGE_ACTION : 'chat/completions');
  });
  loadModel.addEventListener('click', () => void runBrowserModel(true));
  unloadModel.addEventListener('click', () => {
    active?.abort('unloaded');
    localModel.close();
    modelControls();
    showStatus('idle', 'Qwen kapatıldı ve bellek boşaltıldı.', 'Qwen was turned off and its memory was released.');
  });
  clearModel.addEventListener('click', () => {
    active?.abort('cleared');
    localModel.close();
    prompt.value = targetLanguage.value = '';
    includeSource.checked = false;
    clearReply();
    modelControls();
    showStatus('idle', 'Model oturumu silindi. Belgeniz değiştirilmedi.', 'Model session cleared. Your document was not changed.');
  });
  useSelection.addEventListener('click', () => {
    const selection = getSelection();
    if (!selection) {
      showStatus('idle', 'Önce editörde bir bölüm seçin.', 'Select some text in the editor first.');
      return;
    }
    prompt.value = selection.slice(0, prompt.maxLength);
    if (selection.length > prompt.maxLength) showStatus('idle', 'Seçimin ilk 6.000 karakteri alındı.', 'Used the first 6,000 characters of the selection.');
    prompt.focus();
  });
  listModels.addEventListener('click', () => void request('models'));
  cancel.addEventListener('click', () => active?.abort());
  byId('apply-ai').addEventListener('click', () => {
    const value = reply.textContent;
    if (!value) return;
    const fenced = /^```(?:latex|tex)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(value);
    panel.close();
    insertText(fenced?.[1] ?? value);
  });
  byId('download-image').addEventListener('click', () => {
    if (attachment) save(attachment.blob, attachment.name);
  });
  addEventListener('pagehide', () => {
    key.value = '';
    active?.abort();
    localModel.close();
    clearReply();
  });
  changeProvider();
  updateTask();
}
