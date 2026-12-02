import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function imageType(bytes) {
  if (bytes.length < 1024 || bytes.length > MAX_IMAGE_BYTES) {
    throw new AppError(400, 'IMAGE_SIZE', 'Use uma imagem entre 1 KB e 6 MB.');
  }
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  throw new AppError(400, 'IMAGE_FORMAT', 'Use uma imagem JPEG ou PNG válida.');
}

export function loadConfig(env = process.env) {
  let endpoint;
  try { endpoint = new URL(env.AZURE_FACE_ENDPOINT); } catch { /* Validado abaixo. */ }
  if (!endpoint || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || endpoint.pathname !== '/') {
    throw new Error('AZURE_FACE_ENDPOINT deve ser a origem HTTPS do recurso, sem caminho.');
  }
  if (!env.AZURE_FACE_KEY || env.AZURE_FACE_KEY === 'preencha-localmente') {
    throw new Error('Configure AZURE_FACE_KEY no ambiente do backend.');
  }
  const threshold = Number(env.FACE_CONFIDENCE_THRESHOLD ?? '0.70');
  const margin = Number(env.FACE_AMBIGUITY_MARGIN ?? '0.10');
  const port = Number(env.PORT ?? '3001');
  if (!Number.isFinite(threshold) || threshold < 0.5 || threshold > 1 ||
      !Number.isFinite(margin) || margin <= 0 || margin > 1 ||
      !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Configuração inválida: limiar 0.5–1, margem >0–1, porta 1–65535.');
  }
  return { endpoint: endpoint.origin, key: env.AZURE_FACE_KEY, threshold, margin, port,
    referencesDir: path.resolve(env.FACE_REFERENCES_DIR || './data/referencias') };
}

export async function loadReferences(directory) {
  let root, entries;
  try {
    root = await realpath(directory);
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    throw new AppError(422, 'REFERENCES_DIR', 'A pasta privada de referências não está disponível.');
  }
  const files = entries.filter(entry => /\.(jpe?g|png)$/i.test(entry.name));
  if (!files.length || files.length > 10) {
    throw new AppError(422, 'REFERENCES_COUNT', 'Cadastre entre 1 e 10 imagens na pasta de referências.');
  }
  const references = [];
  for (const entry of files.sort((a, b) => a.name.localeCompare(b.name))) {
    const name = path.parse(entry.name).name.normalize('NFC');
    if (!entry.isFile() || !/^[\p{L}][\p{L}\p{M}\p{N}_ -]{0,49}$/u.test(name) || name !== name.trim()) {
      throw new AppError(422, 'REFERENCE_NAME', `Nome inválido em ${entry.name}. Use letras, números, espaços internos, hífen ou sublinhado; comece por letra.`);
    }
    const filename = path.join(root, entry.name);
    if (path.dirname(await realpath(filename)) !== root || (await stat(filename)).size > MAX_IMAGE_BYTES) {
      throw new AppError(422, 'REFERENCE_FILE', 'Referência inválida ou maior que 6 MB.');
    }
    const bytes = await readFile(filename);
    try {
      const type = imageType(bytes);
      const expected = /\.png$/i.test(entry.name) ? 'image/png' : 'image/jpeg';
      if (type !== expected) throw new Error('Extensão incompatível.');
    } catch {
      throw new AppError(422, 'REFERENCE_IMAGE', `A referência ${entry.name} deve ser JPEG/PNG válido entre 1 KB e 6 MB.`);
    }
    references.push({ name, filename: entry.name, bytes });
  }
  return references;
}

export class AzureFace {
  constructor(config, fetchImpl = fetch) {
    this.config = config;
    this.fetch = fetchImpl;
  }
  async post(operation, body, contentType, signal) {
    let response;
    try {
      response = await this.fetch(`${this.config.endpoint}/face/v1.2/${operation}`, {
        method: 'POST', redirect: 'error',
        headers: { 'Ocp-Apim-Subscription-Key': this.config.key, 'Content-Type': contentType },
        body, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
      });
    } catch {
      throw new AppError(504, 'AZURE_CONNECTION', 'Falha de conexão ou tempo limite no Azure Face.');
    }
    if (!response.ok) {
      const messages = {
        400: 'O Azure recusou a imagem ou os identificadores temporários. Confira as referências e tente novamente.',
        401: 'Credencial ou endpoint Azure inválido. Confira a configuração no backend.',
        403: 'Acesso negado. Confira habilitação de reconhecimento facial, permissões e rede do recurso.',
        429: 'Limite de chamadas do Azure atingido. Aguarde antes de tentar novamente.'
      };
      // Não devolver o corpo do provedor: pode conter detalhes internos.
      throw new AppError(response.status === 429 ? 429 : 502, `AZURE_${response.status}`,
        messages[response.status] || 'O serviço Azure Face não concluiu a operação.');
    }
    try { return await response.json(); } catch {
      throw new AppError(502, 'AZURE_RESPONSE', 'Resposta inválida do Azure Face.');
    }
  }
  async detect(bytes, label, signal) {
    const query = new URLSearchParams({ detectionModel: 'detection_03', recognitionModel: 'recognition_04',
      returnFaceId: 'true', faceIdTimeToLive: '300' });
    const faces = await this.post(`detect?${query}`, bytes, 'application/octet-stream', signal);
    if (!Array.isArray(faces)) throw new AppError(502, 'AZURE_RESPONSE', 'Resposta inválida do Azure Face.');
    if (faces.length !== 1) {
      throw new AppError(422, 'FACE_COUNT', `${label}: é necessário exatamente um rosto; encontrados ${faces.length}.`);
    }
    if (typeof faces[0].faceId !== 'string' || !faces[0].faceId) {
      throw new AppError(502, 'FACE_ID_MISSING', 'O Azure não retornou faceId. Confira a habilitação de reconhecimento facial.');
    }
    return faces[0].faceId;
  }
  async verify(faceId1, faceId2, signal) {
    const result = await this.post('verify', JSON.stringify({ faceId1, faceId2 }), 'application/json', signal);
    if (typeof result?.isIdentical !== 'boolean' || !Number.isFinite(result.confidence) ||
        result.confidence < 0 || result.confidence > 1) {
      throw new AppError(502, 'AZURE_RESPONSE', 'Resposta de comparação inválida do Azure Face.');
    }
    return result;
  }
}

export function chooseMatch(candidates, threshold, margin) {
  // Várias fotos com o mesmo nome representam uma pessoa; não devem competir entre si.
  const people = new Map();
  for (const candidate of candidates) {
    const key = candidate.name.normalize('NFC').toLocaleLowerCase('pt-BR');
    if (!people.has(key) || people.get(key).confidence < candidate.confidence) people.set(key, candidate);
  }
  const sorted = [...people.values()].sort((a, b) => b.confidence - a.confidence);
  const [best, second] = sorted;
  if (!best || !best.isIdentical || best.confidence < threshold) return { status: 'not_found' };
  if (second && best.confidence - second.confidence < margin) return { status: 'ambiguous' };
  return { status: 'identified', name: best.name, filename: best.filename, confidence: best.confidence };
}

export async function identify(bytes, references, azure, config, signal = AbortSignal.timeout(90000)) {
  imageType(bytes);
  const captureId = await azure.detect(bytes, 'Imagem enviada', signal);
  const candidates = [];
  // Sequencial e sem cache persistente: mudanças na pasta valem na próxima tentativa.
  for (const reference of references) {
    let referenceId;
    try { referenceId = await azure.detect(reference.bytes, `Referência ${reference.filename}`, signal); }
    catch (error) {
      if (error.code === 'FACE_COUNT') throw new AppError(422, 'REFERENCE_FACE_COUNT', error.message);
      throw error;
    }
    const result = await azure.verify(captureId, referenceId, signal);
    candidates.push({ name: reference.name, filename: reference.filename, ...result });
  }
  // Só decide depois de comparar todas as referências; uma falha nunca vira identificação parcial.
  return chooseMatch(candidates, config.threshold, config.margin);
}
