import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AppError, AzureFace, chooseMatch, identify, imageType, loadConfig, loadReferences } from '../src/face.mjs';
import { createApp } from '../src/server.mjs';

// Bytes sintéticos apenas para testes de transporte; não representam uma foto real.
const jpeg = Buffer.alloc(1200);
jpeg.set([255, 216, 255]);
const config = { endpoint: 'https://test.cognitiveservices.azure.com', key: 'test-secret', threshold: .7, margin: .1 };
const candidate = (name, confidence, isIdentical = true) => ({ name, filename: `${name}.jpg`, confidence, isIdentical });

test('retorna o melhor nome e arquivo independentemente da ordem', () => {
  assert.deepEqual(chooseMatch([candidate('bruno', .6), candidate('ana', .9)], .7, .1), {
    status: 'identified', name: 'ana', filename: 'ana.jpg', confidence: .9
  });
});
test('sem correspondência não devolve nome', () => {
  for (const rows of [[], [candidate('ana', .69)], [candidate('ana', .9, false)]]) {
    assert.deepEqual(chooseMatch(rows, .7, .1), { status: 'not_found' });
  }
});
test('não escolhe a primeira referência quando duas são próximas', () => {
  assert.deepEqual(chooseMatch([candidate('ana', .9), candidate('bruno', .85)], .7, .1), { status: 'ambiguous' });
});
test('rejeita imagem vazia, grande ou com assinatura incompatível', () => {
  for (const bytes of [Buffer.alloc(0), Buffer.alloc(7 * 1024 * 1024), Buffer.alloc(1200)]) {
    assert.throws(() => imageType(bytes), AppError);
  }
  assert.equal(imageType(jpeg), 'image/jpeg');
});
test('configuração não aceita segredo ausente, HTTP ou limiar inválido', () => {
  const env = { AZURE_FACE_ENDPOINT: config.endpoint, AZURE_FACE_KEY: config.key };
  assert.equal(loadConfig(env).port, 3001);
  for (const override of [
    { AZURE_FACE_KEY: '' }, { AZURE_FACE_ENDPOINT: 'http://example.com' },
    { AZURE_FACE_ENDPOINT: `${config.endpoint}/face/v1.2` },
    { FACE_CONFIDENCE_THRESHOLD: 'NaN' }, { FACE_CONFIDENCE_THRESHOLD: '.2' }, { FACE_AMBIGUITY_MARGIN: '0' }
  ]) assert.throws(() => loadConfig({ ...env, ...override }));
});

async function referencesFixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'azure-face-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
test('pasta privada gera identidade pelo nome e ignora documentação', async t => {
  const directory = await referencesFixture(t);
  await writeFile(path.join(directory, 'ana.jpg'), jpeg);
  await writeFile(path.join(directory, 'LEIA-ME.txt'), 'instruções');
  const refs = await loadReferences(directory);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].name, 'ana');
  assert.equal(refs[0].filename, 'ana.jpg');
});
test('pasta vazia é recusada; fotos com mesmo nome e nomes acentuados são aceitos', async t => {
  const directory = await referencesFixture(t);
  await assert.rejects(loadReferences(directory), { code: 'REFERENCES_COUNT' });
  await writeFile(path.join(directory, 'ana.jpg'), jpeg);
  await writeFile(path.join(directory, 'ana.jpeg'), jpeg);
  await writeFile(path.join(directory, 'João.jpeg'), jpeg);
  const references = await loadReferences(directory);
  assert.equal(references.length, 3);
  assert.ok(references.some(reference => reference.name === 'João'));
});
test('referência inválida interrompe antes das chamadas Azure', async t => {
  const directory = await referencesFixture(t);
  await writeFile(path.join(directory, 'ana.jpg'), Buffer.alloc(1200));
  await assert.rejects(loadReferences(directory), { code: 'REFERENCE_IMAGE' });
});

test('REST usa bytes no Detect, mesmo modelo e dois faceIds no Verify', async () => {
  const calls = [];
  const client = new AzureFace(config, async (url, options) => {
    calls.push({ url: new URL(url), ...options });
    return Response.json(calls.length < 3 ? [{ faceId: `face-${calls.length}` }] : { isIdentical: true, confidence: .93 });
  });
  const result = await identify(jpeg, [{ name: 'ana', filename: 'ana.jpg', bytes: jpeg }], client, config);
  assert.equal(result.name, 'ana');
  assert.equal(calls.length, 3);
  for (const call of calls.slice(0, 2)) {
    assert.equal(call.url.pathname, '/face/v1.2/detect');
    assert.equal(call.url.searchParams.get('recognitionModel'), 'recognition_04');
    assert.equal(call.url.searchParams.get('faceIdTimeToLive'), '300');
    assert.equal(call.headers['Ocp-Apim-Subscription-Key'], config.key);
    assert.equal(call.body, jpeg);
    assert.equal(call.redirect, 'error');
  }
  assert.equal(calls[2].url.pathname, '/face/v1.2/verify');
  assert.deepEqual(JSON.parse(calls[2].body), { faceId1: 'face-1', faceId2: 'face-2' });
});
test('zero ou múltiplos rostos e faceId ausente são erros explícitos', async () => {
  for (const faces of [[], [{ faceId: '1' }, { faceId: '2' }], [{}]]) {
    const client = new AzureFace(config, async () => Response.json(faces));
    await assert.rejects(client.detect(jpeg, 'Captura', new AbortController().signal), AppError);
  }
});
test('falhas e timeout do Azure não vazam o corpo do provedor', async () => {
  for (const status of [400, 401, 403, 429, 500]) {
    const client = new AzureFace(config, async () => new Response('segredo-do-provedor', { status }));
    await assert.rejects(client.detect(jpeg, 'Captura', new AbortController().signal), error =>
      error.code === `AZURE_${status}` && !error.message.includes('segredo-do-provedor'));
  }
  const client = new AzureFace(config, async () => { throw new Error('detalhes internos'); });
  await assert.rejects(client.detect(jpeg, 'Captura', new AbortController().signal), { code: 'AZURE_CONNECTION' });
});
test('falha em referência posterior não retorna vencedor parcial', async () => {
  const azure = { detect: async (_bytes, label) => {
    if (label.includes('bruno')) throw new AppError(422, 'FACE_COUNT', 'Referência inválida');
    return 'id';
  }, verify: async () => ({ isIdentical: true, confidence: .99 }) };
  await assert.rejects(identify(jpeg, [
    { name: 'ana', filename: 'ana.jpg', bytes: jpeg }, { name: 'bruno', filename: 'bruno.jpg', bytes: jpeg }
  ], azure, config), { code: 'REFERENCE_FACE_COUNT' });
});

test('HTTP integra identificação e mantém imagens/segredos privados', async t => {
  const directory = await referencesFixture(t);
  await writeFile(path.join(directory, 'ana.jpg'), jpeg);
  const localConfig = { ...config, referencesDir: directory, port: 0 };
  let detects = 0;
  const server = createApp(localConfig, {
    detect: async () => { detects++; return 'face-id'; },
    verify: async () => ({ isIdentical: true, confidence: .95 })
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  localConfig.port = server.address().port;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${localConfig.port}`;
  const post = (headers, body = jpeg) => fetch(`${origin}/api/identify`, { method: 'POST', headers, body });
  const headers = { Origin: origin, 'Content-Type': 'image/jpeg' };
  const response = await post(headers);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).filename, 'ana.jpg');
  assert.equal(detects, 2);
  assert.equal((await post({ ...headers, Origin: 'https://other.example' })).status, 403);
  assert.equal((await post({ ...headers, 'Content-Type': 'application/json' })).status, 415);
  assert.equal((await post(headers, Buffer.alloc(7 * 1024 * 1024))).status, 413);
  assert.equal((await post(headers, Buffer.alloc(1200))).status, 400);
  for (const route of ['/data/referencias/ana.jpg', '/.env', '/src/face.mjs', '/%2e%2e/.env']) {
    assert.equal((await fetch(`${origin}${route}`)).status, 404);
  }
  const page = await fetch(origin);
  assert.match(await page.text(), /Quem está na imagem/);
  assert.ok(page.headers.get('content-security-policy'));
  const health = await (await fetch(`${origin}/api/health`)).json();
  assert.equal(health.status, 'ok');
  assert.equal(health.app, 'azure-face-demo');
  assert.match(health.version, /^\d+\.\d+\.\d+$/);
  assert.equal(health.database, false);
});

test('duas fotos da mesma pessoa não causam ambiguidade e devolvem o arquivo mais próximo', () => {
  const result = chooseMatch([
    { ...candidate('ana', .96), filename: 'ana.png' },
    { ...candidate('Ana', .95), filename: 'Ana.jpg' },
    candidate('João', .5)
  ], .7, .1);
  assert.equal(result.status, 'identified');
  assert.equal(result.filename, 'ana.png');
});

test('HTTP libera novas comparações após sucesso, concorrência recusada e falha do Azure', async t => {
  const directory = await referencesFixture(t);
  await writeFile(path.join(directory, 'ana.jpg'), jpeg);
  const localConfig = { ...config, referencesDir: directory, port: 0 };
  let finishFirst, enteredFirst;
  const entered = new Promise(resolve => { enteredFirst = resolve; });
  let calls = 0;
  const server = createApp(localConfig, {
    detect: async () => 'id',
    verify: async () => {
      calls++;
      if (calls === 1) { enteredFirst(); await new Promise(resolve => { finishFirst = resolve; }); }
      if (calls === 2) throw new AppError(429, 'AZURE_429', 'Cota atingida');
      return { isIdentical: true, confidence: .95 };
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  localConfig.port = server.address().port;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${localConfig.port}`;
  const post = () => fetch(`${origin}/api/identify`, { method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'image/jpeg' }, body: jpeg });
  const first = post();
  await entered;
  assert.equal((await post()).status, 429);
  finishFirst();
  assert.equal((await first).status, 200);
  assert.equal((await post()).status, 429);
  const recovered = await post();
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).name, 'ana');
});
