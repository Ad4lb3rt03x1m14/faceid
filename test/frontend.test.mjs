import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const identified = { status: 'identified', name: 'ana', filename: 'ana.jpg', confidence: .95 };

// Exercita os eventos reais do frontend com câmera/rede controladas e relógio virtual.
function browserFixture(options = {}) {
  const ids = ['camera', 'capture', 'identify', 'file', 'clear', 'stop', 'interval', 'automatic',
    'auto-status', 'video', 'placeholder', 'preview', 'result'];
  const elements = Object.fromEntries(ids.map(id => [id, {
    disabled: false, hidden: false, value: id === 'interval' ? '20' : '', textContent: '',
    removeAttribute(attribute) { delete this[attribute]; }
  }]));
  elements.video.videoWidth = 640;
  elements.video.videoHeight = 480;
  elements.video.readyState = options.cameraDelayed ? 0 : 2;
  const videoEvents = new Map();
  elements.video.addEventListener = (event, handler) => {
    if (!videoEvents.has(event)) videoEvents.set(event, new Set());
    videoEvents.get(event).add(handler);
  };
  elements.video.removeEventListener = (event, handler) => videoEvents.get(event)?.delete(handler);
  elements.video.play = async () => {};
  const timers = new Map();
  const windowEvents = new Map();
  let timerId = 0, frame = 0, stopped = 0;
  const requests = [];
  const track = { stop() { stopped++; }, addEventListener() {} };
  const context = {
    document: {
      getElementById: id => elements[id],
      createElement: () => ({ getContext: () => ({ drawImage() {} }),
        toBlob(callback) { const bytes = new Uint8Array(1200); bytes[5] = ++frame;
          callback(new Blob([bytes], { type: 'image/jpeg' })); } })
    },
    navigator: { mediaDevices: { getUserMedia: async () => {
      if (options.cameraDenied) throw new Error('denied');
      return { getTracks: () => [track] };
    } } },
    URL: { createObjectURL: () => `blob:frame-${frame}`, revokeObjectURL() {} },
    window: { addEventListener: (name, handler) => windowEvents.set(name, handler) },
    AbortController, AbortSignal,
    setTimeout: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: async (_url, request) => {
      requests.push(request);
      return options.response ? options.response(requests.length, request) : Response.json(identified);
    }
  };
  vm.runInNewContext(source, context);
  return {
    elements, requests, timers, get stopped() { return stopped; },
    async click(id) { assert.equal(elements[id].disabled, false, `${id} deve estar habilitado`); return elements[id].onclick(); },
    async tick() {
      assert.equal(timers.size, 1, 'deve existir apenas um próximo ciclo');
      const [id, timer] = [...timers][0]; timers.delete(id); await timer.callback();
    },
    hide() { windowEvents.get('pagehide')(); },
    cameraReady() {
      elements.video.readyState = 2;
      for (const handler of [...(videoEvents.get('loadeddata') || [])]) handler();
    }
  };
}

test('automático executa ciclos com fotos novas, mantém câmera e permite parar/reiniciar', async () => {
  const browser = browserFixture();
  await browser.click('automatic');
  await browser.tick();
  await browser.tick();
  assert.equal(browser.requests.length, 3);
  assert.equal(new Set(browser.requests.map(request => request.body)).size, 3);
  assert.equal(browser.stopped, 0);
  assert.equal([...browser.timers.values()][0].delay, 20000);
  assert.match(browser.elements.result.textContent, /Comparação 3.*ana/);
  await browser.click('automatic');
  assert.equal(browser.timers.size, 0);
  await browser.click('automatic');
  assert.equal(browser.requests.length, 4);
  await browser.click('stop');
  assert.equal(browser.timers.size, 0);
  assert.equal(browser.stopped, 1);
});

test('não agenda outro ciclo durante requisição e parar impede reagendamento tardio', async () => {
  let resolveResponse;
  const browser = browserFixture({ response: () => new Promise(resolve => { resolveResponse = resolve; }) });
  const first = browser.click('automatic');
  await new Promise(setImmediate);
  assert.equal(browser.requests.length, 1);
  assert.equal(browser.timers.size, 0);
  assert.equal(browser.elements.identify.disabled, true);
  await browser.click('automatic'); // Parar deve funcionar mesmo com a rede pendente.
  resolveResponse(Response.json(identified));
  await first;
  assert.equal(browser.requests.length, 1);
  assert.equal(browser.timers.size, 0);
  assert.equal(browser.elements.identify.disabled, false);
});

test('429 pausa por 60 segundos e depois retoma o intervalo escolhido', async () => {
  const browser = browserFixture({ response: count => count === 1 ?
    Response.json({ error: { code: 'AZURE_429', message: 'Cota atingida' } }, { status: 429 }) : Response.json(identified) });
  await browser.click('automatic');
  assert.equal([...browser.timers.values()][0].delay, 60000);
  await browser.tick();
  assert.equal([...browser.timers.values()][0].delay, 20000);
  browser.hide();
});

test('ausência de rosto permite próximo ciclo; erro de configuração interrompe', async () => {
  const browser = browserFixture({ response: count => count === 1 ?
    Response.json({ error: { code: 'FACE_COUNT', message: 'Nenhum rosto' } }, { status: 422 }) :
    Response.json({ error: { code: 'AZURE_403', message: 'Acesso negado' } }, { status: 502 }) });
  await browser.click('automatic');
  assert.equal(browser.timers.size, 1);
  await browser.tick();
  assert.equal(browser.timers.size, 0);
  assert.match(browser.elements['auto-status'].textContent, /interrompido/);
  assert.equal(browser.elements.automatic.disabled, false);
  browser.hide();
});

test('comparações manuais consecutivas capturam fotos novas e recuperam após erro', async () => {
  const browser = browserFixture({ response: count => {
    if (count === 2) throw new Error('Falha de rede');
    return Response.json(identified);
  } });
  await browser.click('camera');
  await browser.click('capture');
  assert.equal(browser.stopped, 0);
  await browser.click('identify');
  await browser.click('identify');
  assert.match(browser.elements.result.textContent, /Falha de rede/);
  await browser.click('identify');
  assert.equal(browser.requests.length, 3);
  assert.equal(new Set(browser.requests.map(request => request.body)).size, 3);
  assert.match(browser.elements.result.textContent, /Pessoa identificada: ana/);
  assert.equal(browser.elements.capture.disabled, false);
  browser.hide();
});

test('câmera negada não inicia comparação nem temporizador', async () => {
  const browser = browserFixture({ cameraDenied: true });
  await browser.click('automatic');
  assert.equal(browser.requests.length, 0);
  assert.equal(browser.timers.size, 0);
  assert.equal(browser.elements.automatic.disabled, false);
  assert.match(browser.elements.result.textContent, /Não foi possível abrir/);
});

test('sair da página cancela os próximos ciclos e fecha a câmera', async () => {
  const browser = browserFixture();
  await browser.click('automatic');
  browser.hide();
  assert.equal(browser.timers.size, 0);
  assert.equal(browser.stopped, 1);
});

test('automático aguarda o primeiro frame real da câmera antes de enviar imagem', async () => {
  const browser = browserFixture({ cameraDelayed: true });
  const starting = browser.click('automatic');
  await new Promise(setImmediate);
  assert.equal(browser.requests.length, 0);
  browser.cameraReady();
  await starting;
  assert.equal(browser.requests.length, 1);
  assert.equal(browser.timers.size, 1);
  browser.hide();
});

test('timeout da câmera libera controles e permite tentar novamente', async () => {
  const browser = browserFixture({ cameraDelayed: true });
  const starting = browser.click('automatic');
  await new Promise(setImmediate);
  await browser.tick(); // Relógio virtual: timeout de 10 segundos para o primeiro frame.
  await starting;
  assert.equal(browser.requests.length, 0);
  assert.equal(browser.elements.automatic.disabled, false);
  assert.match(browser.elements.result.textContent, /10 segundos/);
  browser.cameraReady();
  await browser.click('automatic');
  assert.equal(browser.requests.length, 1);
  browser.hide();
});
