import {
  apiBase, boundedJson, BRIDGE_ORIGIN, endpointFor, IMAGE_ACTION, imageData, imageRequest,
  isApiKey, MAX_IMAGE_JSON, modelIds, PROVIDERS, replyText, requestBody, supportsAction,
} from './connection.mjs';
import { browserModel } from './browser-model.mjs';
import { attribute, InputError, language, t, text } from './i18n.mjs';
import { isTex } from './project.mjs';
import { checkTranslation, previewTranslation, translationIntent, translationRequest, translationUnits } from './tex-translation.mjs';

const browserProvider = 'browser-ai';
const browserContextError = [
  'Qwen için daha kısa bir metin veya belge bölümü seçin.',
  'Choose a shorter excerpt or prompt for Qwen.',
];

export function attachAssistant({ getFiles, getReference, isCurrentReference, gotoSource, applyTranslation, insertText, save }) {
  const byId = id => document.getElementById(id);
  const form = byId('ai-form');
  const task = byId('ai-task');
  const provider = byId('provider');
  const endpoint = byId('endpoint');
  const key = byId('api-key');
  const viaBridge = byId('bridge');
  const model = byId('model');
  const models = byId('models');
  const prompt = byId('prompt');
  const sourceLanguage = byId('source-language');
  const targetLanguage = byId('target-language');
  const imageSize = byId('image-size');
  const includeSource = byId('include-source');
  const sourceScope = byId('source-scope');
  const sourceFile = byId('source-file');
  const sourceFirst = byId('source-first');
  const sourceLast = byId('source-last');
  const jumpSource = byId('jump-source');
  const jumpResult = byId('jump-result-source');
  const useSelection = byId('use-selection');
  const translateFile = byId('translate-file');
  const send = byId('send-ai');
  const cancel = byId('cancel-ai');
  const checkpoint = byId('qwen-model');
  const loadModel = byId('load-browser-model');
  const unloadModel = byId('unload-browser-model');
  const clearModel = byId('clear-browser-model');
  const localModel = browserModel();
  const listModels = byId('list-models');
  const status = byId('ai-status');
  const result = byId('ai-result');
  const reply = byId('reply');
  const apply = byId('apply-ai');
  const original = byId('original-source');
  const summary = byId('translation-summary');
  const imageResult = byId('image-result');
  const imagePreview = byId('image-preview');
  const profiles = new Map();
  const fields = [task, listModels, provider, viaBridge, endpoint, model, key, prompt, includeSource, sourceLanguage, targetLanguage, imageSize,
    useSelection, translateFile, sourceScope, sourceFile, sourceFirst, sourceLast];
  let active;
  let attachment;
  let priorTask = 'chat';
  let fileChoice;
  let reference;
  let copiedReference;
  let resultReference;
  let translation;

  const isFileTranslation = () => task.value === 'translate-file';
  const hasSourceControls = () => task.value === 'chat' || isFileTranslation();
  const refText = ref => ref.doc.sliceString(ref.from, ref.to);
  const changedSource = [
    'Kaynak dosya değişti. Uygulamak için yeni bir önizleme oluşturun.',
    'The source file changed. Generate a new preview before applying.',
  ];

  function showStatus(state, tr, en) {
    status.dataset.state = state;
    text(status, tr, en);
  }

  function clearReply() {
    result.hidden = true;
    reply.textContent = '';
    original.textContent = '';
    summary.hidden = byId('translation-original').hidden = jumpResult.hidden = true;
    byId('translation-original').open = false;
    resultReference = translation = undefined;
    imageResult.hidden = true;
    if (attachment) URL.revokeObjectURL(attachment.url);
    attachment = undefined;
    imagePreview.removeAttribute('src');
  }

  function isBrowserModel() {
    return provider.value === browserProvider;
  }

  function referenceLabel(ref) {
    const lines = ref.first === ref.last ? `${ref.first}` : `${ref.first}–${ref.last}`;
    return [`${ref.path} · satır ${lines}`, `${ref.path} · line${ref.first === ref.last ? '' : 's'} ${lines}`];
  }

  function updateApply() {
    const stale = translation && !isCurrentReference(resultReference);
    if (stale && !translation.stale) {
      translation.stale = true;
      showStatus('error', ...changedSource);
    }
    apply.disabled = Boolean(active || stale);
  }

  function refreshReference() {
    const scope = hasSourceControls() ? sourceScope.value : 'none';
    const wantsSource = scope !== 'none';
    byId('source-file-field').hidden = scope !== 'file' && scope !== 'lines';
    byId('source-line-fields').hidden = scope !== 'lines';
    const ref = wantsSource
      ? getReference(scope, sourceFile.value, sourceFirst.valueAsNumber, sourceLast.valueAsNumber)
      : copiedReference;
    const next = ref && (!isFileTranslation() || isTex(ref.path)) ? ref : undefined;
    if (next?.version !== reference?.version || next?.scope !== reference?.scope || next?.from !== reference?.from ||
        next?.to !== reference?.to || next?.first !== reference?.first || next?.last !== reference?.last) includeSource.checked = false;
    reference = next;
    const invalid = scope === 'selection'
      ? ['Editörde bir metin bölümü seçin.', 'Select a text excerpt in the editor.']
      : scope === 'lines' ? ['Dosyayı ve geçerli bir satır aralığını seçin.', 'Choose a file and a valid line range.']
        : ['Bir kaynak dosya seçin.', 'Choose a source file.'];
    const description = reference ? referenceLabel(reference) : invalid;
    byId('source-reference').hidden = !wantsSource && !copiedReference;
    jumpSource.hidden = !reference;
    text(byId('source-description'), ...description);
    byId('source-option').hidden = isBrowserModel() || !reference;
    updateApply();
  }

  function refreshFiles() {
    const { paths, active: currentFile, main } = getFiles();
    const choices = isFileTranslation() ? paths.filter(isTex) : paths;
    const selected = fileChoice ?? (choices.includes(currentFile) ? currentFile : main);
    sourceFile.replaceChildren(new Option(t('Dosya seçin', 'Choose a file'), ''), ...choices.map(path => new Option(path, path)));
    sourceFile.value = choices.includes(selected) ? selected : '';
    refreshReference();
  }

  function requestReference() {
    if ((isFileTranslation() || (hasSourceControls() && sourceScope.value !== 'none')) && !reference) throw new InputError(
      'Göndermeden önce geçerli bir dosya, seçim veya satır aralığı belirtin.',
      'Choose a valid file, selection, or line range before sending.',
    );
    if (reference && !isBrowserModel() && !includeSource.checked) throw new InputError(
      'Proje kaynağını bu sağlayıcıya göndermek için önce izin kutusunu işaretleyin.',
      'Check the consent box before sending project source to this provider.',
    );
    return reference;
  }

  function chatSource(ref) {
    return ref && { path: ref.path, first: ref.first, last: ref.last, text: refText(ref) };
  }

  function modelControls() {
    const local = isBrowserModel();
    checkpoint.disabled = Boolean(active) || localModel.ready;
    loadModel.hidden = localModel.ready;
    loadModel.disabled = Boolean(active);
    byId('qwen-translation-hint').hidden = !isFileTranslation();
    unloadModel.hidden = !localModel.ready;
    send.disabled = Boolean(active) || (local && !localModel.ready);
    text(cancel, local ? 'Durdur' : 'İptal', local ? 'Stop' : 'Cancel');
    updateApply();
  }

  function showProviderStatus() {
    if (isBrowserModel()) {
      if (localModel.ready) showStatus('ok', 'Qwen hazır.', 'Qwen is ready.');
      else showStatus('idle', 'Qwen kapalı. Kullanmak için modeli yükleyin.', 'Qwen is off. Load the model to use it.');
    } else {
      const { label } = PROVIDERS[provider.value];
      const labelEn = { 'local-ai': 'Local AI', 'local-image': 'Local image API' }[provider.value] ?? label;
      showStatus('idle', `${label} · bağlantı bekleniyor`, `${labelEn} · waiting for a connection`);
    }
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
    text(byId('ai-privacy-hint'),
      local ? 'Qwen yanıtları bu cihazda üretir; sonuçları belgeye yalnız siz ekleyebilirsiniz.' : 'Sadece gönderdiğiniz içerik sağlayıcıya iletilir. AI yanıtı belgeye kendiliğinden eklenmez.',
      local ? 'Qwen runs on this device. Only you can apply its answers to the document.' : 'Only what you submit is sent to the provider. AI results are never applied automatically.');
    clearReply();
    showProviderStatus();
    modelControls();
    refreshReference();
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
    const file = isFileTranslation();
    const translate = selected === 'translate' || file;
    useSelection.hidden = chat || image || file;
    translateFile.hidden = !chat;
    byId('prompt-field').hidden = file;
    prompt.required = !file;
    byId('source-settings').hidden = !hasSourceControls();
    sourceScope.options[0].disabled = sourceScope.options[0].hidden = file;
    byId('translation-hint').hidden = !file;
    byId('image-settings').hidden = !image;
    byId('translate-settings').hidden = !translate;
    byId('source-language-field').hidden = !file;
    targetLanguage.required = translate;
    if (selected !== priorTask) {
      includeSource.checked = false;
      fileChoice = undefined;
      sourceScope.value = file ? 'file' : 'none';
      sourceFirst.value = sourceLast.value = '';
      if (image || wasImage || chat || priorTask === 'chat' || file || priorTask === 'translate-file') {
        prompt.value = '';
        copiedReference = undefined;
      }
    }
    text(byId('prompt-label'),
      image ? 'Görsel tarifi' : chat ? 'Ne yapmak istiyorsunuz?' : 'İşlenecek metin',
      image ? 'Image prompt' : chat ? 'What would you like to do?' : 'Text to process');
    attribute(prompt, 'placeholder',
      image ? 'Örn. Gün doğumunda bir dağ gölü.' : chat ? 'Örn. Bu belge için bir özet şablonu yaz.' : 'Metni yazın, yapıştırın veya editör seçimini alın.',
      image ? 'E.g. A mountain lake at sunrise.' : chat ? 'E.g. Draft an abstract for this document.' : 'Type, paste, or use your selection from the editor.');
    text(byId('send-label'), image ? 'Görsel üret' : file ? 'Çeviri önizlemesi oluştur' : 'Gönder',
      image ? 'Generate image' : file ? 'Preview translation' : 'Send');
    priorTask = selected;
    clearReply();
    modelControls();
    refreshFiles();
  }

  function prepareTranslation(intent) {
    task.value = 'translate-file';
    updateTask();
    if (intent) {
      fileChoice = intent.path ?? (intent.needsFile ? '' : intent.main ? getFiles().main : undefined);
      sourceLanguage.value = intent.source;
      targetLanguage.value = intent.target;
      refreshFiles();
      if (intent.needsFile) showStatus('idle', 'Belirtilen dosya bulunamadı veya birden fazla eşleşme var. Kaynak dosyayı seçin.',
        'The named file was not found or was ambiguous. Choose the source file.');
      else showStatus('idle', 'Dosyayı ve hedef dili doğrulayın, sonra çeviri önizlemesi oluşturun.',
        'Review the file and target language, then preview the translation.');
    }
    (intent?.needsFile ? sourceFile : targetLanguage).focus();
  }

  function beginRequest(controller) {
    active = controller;
    for (const field of fields) field.disabled = true;
    includeSource.checked = false;
    cancel.hidden = false;
    modelControls();
  }

  function finishRequest() {
    active = undefined;
    for (const field of fields) field.disabled = false;
    cancel.hidden = true;
    modelControls();
  }

  function showReply(value, ref) {
    resultReference = ref;
    jumpResult.hidden = !ref;
    if (ref) text(jumpResult, ...referenceLabel(ref));
    text(byId('reply-heading'), 'Model yanıtı', 'Model response');
    text(apply, 'İmleç konumuna ekle', 'Insert at cursor');
    reply.textContent = value;
    result.hidden = false;
    showStatus('ok', 'Yanıt hazır.', 'Response ready.');
  }

  async function runBrowserModel(load) {
    if (active || (load ? localModel.ready : !localModel.ready)) return;
    let payload, ref;
    if (!load) {
      try {
        ref = requestReference();
        const source = task.value === 'chat' ? chatSource(ref) : undefined;
        if (prompt.value.length + (source?.text.length ?? 0) > 8000) throw new InputError(...browserContextError);
        if (!prompt.value.trim()) throw new InputError('İşlenecek bir metin girin.', 'Enter some text.');
        payload = requestBody(checkpoint.value, prompt.value.trim(), source, task.value, targetLanguage.value, language);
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
        await localModel.load(checkpoint.value, controller.signal, progress => {
          if (progress.type === 'initializing') showStatus('busy', 'Qwen belleğe yükleniyor…', 'Loading Qwen into memory…');
          else showStatus('busy', `Qwen indiriliyor · %${progress.percentage}`, `Downloading Qwen · ${progress.percentage}%`);
        });
        showStatus('ok', 'Qwen hazır.', 'Qwen is ready.');
      } else {
        showStatus('busy', 'Qwen bu cihazda yanıt üretiyor…', 'Qwen is generating a response on this device…');
        const value = await localModel.generate(payload.messages, controller.signal, task.value);
        controller.signal.throwIfAborted();
        showReply(value, ref);
      }
    } catch (error) {
      requestError(error, controller.signal, true);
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

  function connection(action) {
    const selected = provider.value;
    const cloud = selected === 'foundry-cloud';
    const usingBridge = viaBridge.checked;
    const modelName = model.value.trim();
    const base = apiBase(selected, endpoint.value);
    const auth = key.value.trim();
    const headers = { Accept: 'application/json' };
    if (cloud) {
      if (!isApiKey(auth)) throw new InputError('Geçerli bir Microsoft Foundry API anahtarı girin.', 'Enter a valid Microsoft Foundry API key.');
      headers['api-key'] = auth;
    }
    if (action === 'chat/completions' && !modelName) throw new InputError('Model adını girin.', 'Enter a model name.');
    const url = usingBridge ? `${BRIDGE_ORIGIN}/${selected}/${action}` : endpointFor(base, selected, action, modelName);
    if (usingBridge) {
      headers['X-Dizgi-Bridge'] = '1';
      headers['X-Dizgi-Target'] = base;
    }
    return { selected, cloud, usingBridge, modelName, url, headers };
  }

  async function callProvider({ url, headers, usingBridge, cloud }, body, signal, image = false) {
    const response = await fetch(url, {
      headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), method: body === undefined ? 'GET' : 'POST', signal,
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
    signal.throwIfAborted();
    return data;
  }

  function requestError(error, signal, local, usingBridge) {
    if (signal.aborted) {
      if (['cleared', 'unloaded', 'project-changed'].includes(signal.reason)) return;
      if (signal.reason === 'timeout') {
        if (local) showStatus('error', 'Qwen zaman aşımına uğradı ve kapatıldı.', 'Qwen timed out and was turned off.');
        else showStatus('error', 'AI isteği zaman aşımına uğradı.', 'The AI request timed out.');
      } else if (local) showStatus('idle', 'Qwen durduruldu ve bellekten kaldırıldı.', 'Qwen was stopped and removed from memory.');
      else showStatus('idle', 'AI isteği iptal edildi.', 'AI request cancelled.');
    } else if (error instanceof InputError) showStatus('error', error.message, error.english);
    else if (local) showStatus('error', 'Qwen başlatılamadı. Tarayıcı desteğini kontrol edin.', 'Could not start Qwen. Check your browser’s support.');
    else if (error instanceof TypeError) {
      if (usingBridge) showStatus('error', 'Köprüye ulaşılamadı. Köprüyü çalıştırın ve tarayıcının yerel bağlantı iznini kontrol edin.', 'Could not reach the bridge. Start it and check the browser’s local network permission.');
      else showStatus('error', 'API bağlantısı kurulamadı. Adresi, CORS ve yerel bağlantı izinlerini kontrol edin; gerekirse köprüyü kullanın.', 'Could not connect to the API. Check the URL, CORS and local network permissions, or use the bridge.');
    } else if (error instanceof SyntaxError) {
      showStatus('error', 'Sağlayıcı JSON yerine geçersiz bir yanıt döndürdü.', 'The provider did not return valid JSON.');
    } else showStatus('error', error.message, error.english);
  }

  async function request(action) {
    if (active) return;
    const image = action === IMAGE_ACTION;
    const generate = image || action === 'chat/completions';
    let remote, body, ref;
    try {
      remote = connection(action);
      if (image) {
        const input = { prompt: prompt.value.trim(), model: remote.modelName, size: imageSize.value };
        const payload = imageRequest(remote.selected, input);
        body = remote.usingBridge ? input : payload;
      } else if (generate) {
        ref = requestReference();
        const source = task.value === 'chat' ? chatSource(ref) : undefined;
        if (source?.text.length > 32000) throw new InputError(
          'AI bağlamı en fazla 32.000 karakter. Daha kısa bir kaynak aralığı seçin.',
          'AI context is limited to 32,000 characters. Select a shorter source range.',
        );
        if (!prompt.value.trim()) throw new InputError('İşlenecek bir metin girin.', 'Enter some text.');
        body = requestBody(remote.modelName, prompt.value.trim(), source, task.value, targetLanguage.value, language);
      }
    } catch (error) {
      showStatus('error', error.message, error.english);
      return;
    }
    if (generate) clearReply();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort('timeout'), image ? 310000 : 120000);
    beginRequest(controller);
    if (image) showStatus('busy', 'Görsel hazırlanıyor…', 'Generating the image…');
    else if (generate) showStatus('busy', 'Model yanıtı bekleniyor…', 'Waiting for the model…');
    else showStatus('busy', 'Modeller alınıyor…', 'Fetching models…');
    try {
      const data = await callProvider(remote, body, controller.signal, image);
      if (image) {
        await showImage(data, controller.signal);
        showStatus('ok', 'Görsel hazır.', 'Image ready.');
      } else if (generate) {
        showReply(replyText(data), ref);
      } else {
        const ids = modelIds(data);
        models.replaceChildren(...ids.map(id => new Option(id, id)));
        if (ids.length === 1) model.value = ids[0];
        if (ids.length) showStatus('ok', `${ids.length} model bulundu.`, `${ids.length} models found.`);
        else showStatus('idle', 'Model bulunamadı. Yerel sunucuda bir model yükleyin.', 'No models found. Load a model on the local server.');
      }
    } catch (error) {
      requestError(error, controller.signal, false, remote.usingBridge);
    } finally {
      clearTimeout(timeout);
      finishRequest();
    }
  }

  async function runTranslation() {
    const local = isBrowserModel();
    if (active || (local && !localModel.ready)) return;
    const target = targetLanguage.value.trim();
    let ref, remote, units, requests, source;
    try {
      ref = requestReference();
      source = ref.doc.toString();
      units = translationUnits(source, ref.from, ref.to);
      if (!units.length) throw new InputError(
        'Bu aralıkta çevrilebilen LaTeX metni yok.', 'This range has no supported LaTeX prose to translate.',
      );
      if (!local) remote = connection('chat/completions');
      requests = units.map(unit => translationRequest(remote?.modelName ?? checkpoint.value, target, unit.prose,
        { source: sourceLanguage.value, local }));
    } catch (error) {
      clearReply();
      updateApply();
      showStatus('error', error.message, error.english);
      return;
    }
    clearReply();
    const controller = new AbortController();
    const { signal } = controller;
    beginRequest(controller);
    try {
      const replacements = [];
      const seen = new Map();
      for (const [i, unit] of units.entries()) {
        const progress = `${i + 1}/${units.length}`;
        showStatus('busy', `Metin çevriliyor · ${progress}`, `Translating prose · ${progress}`);
        const payload = requests[i];
        const timeout = setTimeout(() => controller.abort('timeout'), local ? 240000 : 120000);
        try {
          let value;
          if (local) value = await localModel.generate(payload.messages, signal, task.value);
          else {
            const data = await callProvider(remote, payload, signal);
            if (['length', 'content_filter'].includes(data?.choices?.[0]?.finish_reason)) throw new InputError(
              'Sağlayıcı çeviriyi tamamlamadı. Dosya değiştirilmedi.', 'The provider did not complete the translation. The file was not changed.',
            );
            value = replyText(data);
          }
          signal.throwIfAborted();
          const insert = checkTranslation(unit.prose, value, seen);
          if (insert !== unit.prose) replacements.push({ from: unit.from, to: unit.to, insert });
        } catch (error) {
          if (!(error instanceof InputError)) throw error;
          const location = `${ref.path}:${ref.doc.lineAt(unit.from).number}`;
          throw new InputError(`${location} · ${error.message}`, `${location} · ${error.english}`);
        } finally {
          clearTimeout(timeout);
        }
      }
      if (!replacements.length) throw new InputError(
        'Model metni değiştirmedi. Dosya değiştirilmedi.', 'The model returned the original text. The file was not changed.',
      );
      resultReference = ref;
      translation = { replacements };
      text(jumpResult, ...referenceLabel(ref));
      jumpResult.hidden = false;
      text(byId('reply-heading'), 'Çeviri önizlemesi', 'Translation preview');
      text(apply, 'Çeviriyi uygula', 'Apply translation');
      original.textContent = refText(ref);
      byId('translation-original').hidden = false;
      const counts = `${replacements.length}/${units.length}`;
      text(summary, `${target} · ${counts} metin bölümü değişti. Uygulamadan önce kontrol edin.`,
        `${target} · ${counts} prose sections changed. Review before applying.`);
      summary.hidden = false;
      reply.textContent = previewTranslation(source, ref.from, ref.to, replacements);
      result.hidden = false;
      showStatus('ok', 'Çeviri önizlemesi hazır. Dosya henüz değiştirilmedi.', 'Translation preview is ready. The file has not been changed.');
    } catch (error) {
      requestError(error, signal, local, remote?.usingBridge);
    } finally {
      finishRequest();
    }
  }

  task.addEventListener('change', updateTask);
  provider.addEventListener('change', () => changeProvider());
  endpoint.addEventListener('input', () => {
    key.value = '';
    includeSource.checked = false;
    models.replaceChildren();
  });
  for (const field of [model, viaBridge]) field.addEventListener('change', () => { includeSource.checked = false; });
  for (const field of [sourceLanguage, targetLanguage]) field.addEventListener('input', () => { includeSource.checked = false; });
  sourceScope.addEventListener('change', refreshReference);
  sourceFile.addEventListener('change', () => {
    fileChoice = sourceFile.value;
    refreshReference();
  });
  for (const field of [sourceFirst, sourceLast]) field.addEventListener('input', refreshReference);
  prompt.addEventListener('input', () => {
    if (!prompt.value && copiedReference) {
      copiedReference = undefined;
      refreshReference();
    }
    includeSource.checked = false;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (active) return;
    const intent = task.value === 'chat' && translationIntent(prompt.value, getFiles().paths.filter(isTex));
    if (intent) prepareTranslation(intent);
    else if (isFileTranslation()) void runTranslation();
    else if (isBrowserModel()) void runBrowserModel(false);
    else void request(task.value === 'image' ? IMAGE_ACTION : 'chat/completions');
  });
  translateFile.addEventListener('click', () => prepareTranslation());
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
    prompt.value = sourceLanguage.value = targetLanguage.value = '';
    copiedReference = undefined;
    includeSource.checked = false;
    clearReply();
    refreshReference();
    modelControls();
    showStatus('idle', 'Model oturumu silindi. Belgeniz değiştirilmedi.', 'Model session cleared. Your document was not changed.');
  });
  useSelection.addEventListener('click', () => {
    const selection = getReference('selection');
    if (!selection || !refText(selection).trim()) {
      showStatus('idle', 'Önce editörde bir bölüm seçin.', 'Select some text in the editor first.');
      return;
    }
    if (selection.to - selection.from > prompt.maxLength) {
      showStatus('error', 'En fazla 6.000 karakter seçin.', 'Select at most 6,000 characters.');
      return;
    }
    copiedReference = selection;
    prompt.value = refText(selection);
    refreshReference();
    prompt.focus();
  });
  listModels.addEventListener('click', () => void request('models'));
  cancel.addEventListener('click', () => active?.abort());
  function jump(ref) {
    try {
      gotoSource(ref);
    } catch (error) {
      showStatus('error', error.message, error.english);
    }
  }
  jumpSource.addEventListener('click', () => jump(reference));
  jumpResult.addEventListener('click', () => jump(resultReference));
  apply.addEventListener('click', () => {
    if (active) return;
    const value = reply.textContent;
    if (!value) return;
    try {
      if (translation) {
        applyTranslation(resultReference, translation.replacements);
        clearReply();
        showStatus('ok', 'Çeviri dosyaya uygulandı.', 'Translation applied to the file.');
      } else {
        const fenced = /^```(?:latex|tex)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(value);
        insertText(fenced?.[1] ?? value);
      }
    } catch (error) {
      showStatus('error', error.message, error.english);
    }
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
  return {
    refreshFiles, refreshReference,
    cancel() {
      includeSource.checked = false;
      active?.abort();
    },
    resetProject() {
      active?.abort('project-changed');
      clearReply();
      fileChoice = copiedReference = undefined;
      includeSource.checked = false;
      sourceScope.value = isFileTranslation() ? 'file' : 'none';
      sourceFirst.value = sourceLast.value = prompt.value = '';
      refreshFiles();
      if (active) showStatus('idle', 'Proje değişti; istek iptal edildi.', 'The project changed; the request was cancelled.');
      else showProviderStatus();
    },
  };
}
