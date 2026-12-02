const $ = id => document.getElementById(id);
let stream, selected, previewUrl, autoTimer, activeRequest, cameraStartupAbort;
let busy = false;
let automatic = false;
let autoGeneration = 0;
let completed = 0;

function message(text) { $('result').textContent = text; }
function syncControls() {
  $('camera').disabled = busy || Boolean(stream) || automatic;
  $('capture').disabled = busy || !stream || automatic;
  $('identify').disabled = busy || !(selected || stream) || automatic;
  $('file').disabled = busy || automatic;
  $('clear').disabled = busy || automatic;
  $('stop').disabled = !stream;
  $('interval').disabled = busy || automatic;
  // Parar o automático continua disponível durante uma requisição.
  $('automatic').disabled = busy && !automatic;
  $('automatic').textContent = automatic ? 'Parar comparação automática' : 'Iniciar comparação automática';
}
function stopAutomatic() {
  automatic = false;
  autoGeneration++;
  clearTimeout(autoTimer);
  autoTimer = undefined;
  $('auto-status').textContent = busy ? 'Automático desativado. A comparação em andamento pode concluir.' : 'Automático desativado.';
  syncControls();
}
function stopCamera() {
  stopAutomatic();
  cameraStartupAbort?.abort();
  activeRequest?.abort();
  const previous = stream;
  stream = undefined;
  previous?.getTracks().forEach(track => track.stop());
  $('video').srcObject = null;
  $('video').hidden = true;
  $('placeholder').hidden = Boolean(selected);
  syncControls();
}
function waitForVideoFrame(video, signal) {
  const ready = () => video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
  if (signal.aborted) return Promise.reject(new Error('Abertura da câmera cancelada.'));
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const events = ['loadeddata', 'canplay', 'resize'];
    const cleanup = () => {
      clearTimeout(timer);
      events.forEach(event => video.removeEventListener(event, check));
      signal.removeEventListener('abort', cancel);
    };
    const check = () => { if (ready()) { cleanup(); resolve(); } };
    const cancel = () => { cleanup(); reject(new Error('Abertura da câmera cancelada.')); };
    const timer = setTimeout(() => {
      cleanup(); reject(new Error('A câmera não entregou imagens em 10 segundos. Confira o dispositivo no Edge.'));
    }, 10000);
    events.forEach(event => video.addEventListener(event, check));
    signal.addEventListener('abort', cancel, { once: true });
    check();
  });
}
function clearSelection() {
  selected = undefined;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
  $('preview').removeAttribute('src');
  $('preview').hidden = true;
  syncControls();
}
function selectImage(blob) {
  if (!blob || !['image/jpeg', 'image/png'].includes(blob.type) || blob.size < 1024 || blob.size > 6 * 1024 * 1024) {
    clearSelection();
    $('placeholder').hidden = Boolean(stream);
    throw new Error('Selecione JPEG ou PNG entre 1 KB e 6 MB.');
  }
  clearSelection();
  selected = blob;
  previewUrl = URL.createObjectURL(blob);
  $('preview').src = previewUrl;
  $('preview').hidden = false;
  $('placeholder').hidden = true;
  syncControls();
}
async function openCamera() {
  if (stream) return true;
  if (busy) return false;
  busy = true;
  clearSelection();
  $('file').value = '';
  syncControls();
  const startup = new AbortController();
  cameraStartupAbort = startup;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Câmera indisponível.');
    const acquired = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
    if (startup.signal.aborted) { acquired.getTracks().forEach(track => track.stop()); return false; }
    stream = acquired;
    const openedStream = stream;
    for (const track of stream.getTracks()) {
      track.addEventListener('ended', () => {
        if (stream === openedStream) {
          stopCamera();
          message('A câmera foi desconectada. Abra a câmera novamente para continuar.');
        }
      });
    }
    $('video').srcObject = stream;
    $('video').hidden = false;
    $('placeholder').hidden = true;
    syncControls();
    // play() isoladamente não garante dimensões nem um frame disponível em webcams USB.
    await Promise.all([$('video').play(), waitForVideoFrame($('video'), startup.signal)]);
    if (stream !== openedStream) return false;
    message('Câmera pronta. Identifique manualmente ou inicie a comparação automática.');
    return true;
  } catch (error) {
    stopCamera();
    const details = error.name === 'NotAllowedError' ? 'Permita o acesso à câmera no Edge e no Windows.' :
      error.name === 'NotFoundError' ? 'Nenhuma câmera foi encontrada na estação.' :
      error.name === 'NotReadableError' ? 'A câmera pode estar ocupada por outro aplicativo.' : error.message;
    message(`Não foi possível abrir a câmera. ${details}`);
    return false;
  } finally {
    if (cameraStartupAbort === startup) cameraStartupAbort = undefined;
    busy = false; syncControls();
  }
}
async function captureFrame() {
  const video = $('video');
  if (!stream || !video.videoWidth || !video.videoHeight) throw new Error('Aguarde a câmera ficar pronta.');
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!stream) throw new Error('A câmera foi fechada durante a captura.');
  selectImage(blob);
  // A câmera permanece aberta; o próximo ciclo captura outro frame.
}
async function compareCurrent() {
  if (busy) return { continue: false };
  busy = true;
  syncControls();
  try {
    if (stream) await captureFrame();
    if (!selected) throw new Error('Selecione uma imagem ou abra a câmera.');
    message(stream ? 'Comparando uma nova captura com as referências no Azure Face…' : 'Comparando a foto selecionada com as referências no Azure Face…');
    activeRequest = new AbortController();
    const response = await fetch('/api/identify', {
      method: 'POST', headers: { 'Content-Type': selected.type }, body: selected,
      signal: AbortSignal.any([activeRequest.signal, AbortSignal.timeout(100000)])
    });
    const result = await response.json();
    if (!response.ok) {
      message(`${result.error?.code ? `[${result.error.code}] ` : ''}${result.error?.message || 'Falha na identificação.'}`);
      if (response.status === 429) return { continue: true, delay: 60000, quota: true };
      // Ausência/múltiplos rostos pode ser transitória; configuração inválida deve parar.
      return { continue: result.error?.code === 'FACE_COUNT' };
    }
    completed++;
    const prefix = `Comparação ${completed}. `;
    if (result.status === 'identified') {
      message(`${prefix}Pessoa identificada: ${result.name}. Arquivo: ${result.filename}. Pontuação de similaridade: ${result.confidence.toFixed(3)} (não é probabilidade).`);
    } else if (result.status === 'ambiguous') {
      message(`${prefix}Resultado ambíguo. As referências são muito próximas; capture uma nova foto ou revise o cadastro.`);
    } else { message(`${prefix}Pessoa não identificada nas referências cadastradas.`); }
    return { continue: true };
  } catch (error) {
    message(error.name === 'AbortError' ? 'Comparação cancelada.' :
      error.name === 'TimeoutError' ? 'Tempo limite excedido. Aguarde e tente novamente.' : error.message);
    return { continue: false };
  } finally {
    activeRequest = undefined;
    busy = false;
    syncControls();
  }
}
async function runAutomatic(generation) {
  if (!automatic || generation !== autoGeneration) return;
  $('auto-status').textContent = 'Automático ativo: capturando e comparando…';
  const outcome = await compareCurrent();
  if (!automatic || generation !== autoGeneration) return;
  if (!outcome.continue || !stream) {
    stopAutomatic();
    $('auto-status').textContent = 'Automático interrompido. Confira a mensagem e inicie novamente após corrigir.';
    return;
  }
  const delay = outcome.delay ?? Number($('interval').value) * 1000;
  $('auto-status').textContent = outcome.quota ?
    'Cota do Azure atingida. Nova tentativa em 60 segundos; aumente o intervalo se necessário.' :
    `Automático ativo. Próxima captura em ${delay / 1000} segundos após esta comparação.`;
  // Agenda somente após a conclusão; não há chamadas sobrepostas ou fila acumulada.
  autoTimer = setTimeout(() => runAutomatic(generation), delay);
}
$('camera').onclick = openCamera;
$('capture').onclick = async () => {
  if (busy || automatic) return;
  busy = true; syncControls();
  try { await captureFrame(); message('Foto capturada. A câmera continua aberta para novas comparações.'); }
  catch (error) { message(error.message); }
  finally { busy = false; syncControls(); }
};
$('stop').onclick = () => { stopCamera(); message('Câmera fechada e comparação automática desativada.'); };
$('file').onchange = () => {
  if (busy || automatic) return;
  stopCamera();
  try { selectImage($('file').files[0]); message('Imagem pronta para identificação.'); }
  catch (error) { message(error.message); }
  $('file').value = ''; // Permite selecionar novamente o mesmo arquivo.
};
$('clear').onclick = () => {
  if (busy) return;
  stopCamera(); clearSelection(); $('file').value = ''; $('placeholder').hidden = false;
  message('Selecione ou capture uma imagem para começar.');
};
$('identify').onclick = () => { if (!automatic) return compareCurrent(); };
$('automatic').onclick = async () => {
  if (automatic) { stopAutomatic(); return; }
  if (busy) return;
  if (![10, 20, 30, 60].includes(Number($('interval').value))) return message('Selecione um intervalo válido.');
  if (!await openCamera()) return;
  automatic = true;
  const generation = ++autoGeneration;
  syncControls();
  return runAutomatic(generation);
};
window.addEventListener('pagehide', () => { stopCamera(); if (previewUrl) URL.revokeObjectURL(previewUrl); });
syncControls();
