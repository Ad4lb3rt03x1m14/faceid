import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { openInEdge } from '../src/edge.mjs';

test('iniciador abre explicitamente o Edge com a URL local e sem shell', () => {
  let launched;
  const child = new EventEmitter();
  child.unref = () => {};
  const executable = openInEdge('http://127.0.0.1:3001', {
    env: { 'ProgramFiles(x86)': 'C:\\Program Files (x86)' }, exists: () => true,
    launch: (...args) => { launched = args; return child; }
  });
  assert.match(executable, /msedge\.exe$/);
  assert.deepEqual(launched[1], ['http://127.0.0.1:3001']);
  assert.equal(launched[2].shell, false);
  assert.equal(launched[2].windowsHide, false);
});
test('Edge indisponível gera orientação sem derrubar o servidor nem abrir navegador padrão', () => {
  const child = new EventEmitter();
  child.unref = () => {};
  let warning, selected;
  openInEdge('http://127.0.0.1:3001', {
    env: {}, exists: () => false,
    launch: executable => { selected = executable; return child; }, warn: text => { warning = text; }
  });
  child.emit('error', new Error('not found'));
  assert.equal(selected, 'msedge.exe');
  assert.match(warning, /Microsoft Edge/);
});
