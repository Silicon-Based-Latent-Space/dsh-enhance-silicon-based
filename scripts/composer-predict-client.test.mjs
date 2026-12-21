import assert from 'node:assert/strict';
import test from 'node:test';
import { createClientEnv, findNode, TEST_KEYS } from './composer-predict-fixture.mjs';

function debugText(env) {
  return findNode(env.dock.tree, (node) => node.props?.['data-composer-predict'] === 'debug')?.props.children;
}

async function setup(t, options) {
  const env = await createClientEnv(options);
  t.after(() => env.disposeAll());
  return env;
}

async function ready(env, text = '接下来补齐测试用例。') {
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1, 'one prediction request after the turn ends');
  await env.resolve(0, { suggestion: text });
  assert.ok(env.ghostText()?.includes(text), 'ghost text is shown');
}

test('mounting an idle session requests nothing', async (t) => {
  const env = await setup(t);
  await env.advance(1000);
  assert.equal(env.requests.length, 0);
  assert.equal(env.ghost(), null);
  assert.equal(env.document.querySelector('[data-composer-card]').textContent.includes('接下来'), false);
});

test('a running -> idle transition predicts once after the settle delay', async (t) => {
  const env = await setup(t);
  await env.beginTurn();
  await env.advance(600);
  assert.equal(env.requests.length, 0, 'still running: no request');

  await env.update({ session: { running: false } });
  await env.advance(349);
  assert.equal(env.requests.length, 0, 'waits for the transcript to settle');
  await env.advance(1);
  assert.equal(env.requests.length, 1);

  const [request] = env.requests;
  assert.equal(request.url, '/composer-predict-silicon-based/predict');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.credentials, 'same-origin');
  assert.equal(request.init.headers['content-type'], 'application/json');
  assert.equal(request.init.headers['x-composer-predict-token'], 'test-token-123');
  assert.deepEqual(JSON.parse(request.init.body), { sessionId: 'session-a', generationTrigger: 'catch_up' });

  await env.resolve(0, { suggestion: '  请补充错误处理。  ', model: { provider: 'p', model: 'm' } });
  assert.match(env.ghostText(), /请补充错误处理。/);
  assert.match(env.ghostText(), /按 Tab 接受/);
  assert.ok(env.ghostHint());
  assert.equal(env.ghostHint().textContent, '  按 Tab 接受');
  assert.ok(env.placeholder.hasAttribute('data-composer-predict-hidden'));

  // A second finished turn asks again.
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  await env.resolve(1, { suggestion: '再检查一遍边界条件。' });
  assert.match(env.ghostText(), /再检查一遍边界条件。/);
});

test('an existing draft (including whitespace) suppresses prediction', async (t) => {
  const env = await setup(t);
  await env.update({ input: { draft: '用户已经写了一半' } });
  await env.finishTurn();
  await env.advance(500);
  assert.equal(env.requests.length, 0);

  await env.update({ input: { draft: '' } });
  await env.finishTurn();
  await env.update({ input: { draft: '   ' } });
  await env.advance(500);
  assert.equal(env.requests.length, 0);
  assert.equal(env.ghost(), null);
});

test('typing during the settle delay cancels the pending prediction', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(100);
  await env.event('beforeinput', { target: env.dom.editor });
  await env.advance(500);
  assert.equal(env.requests.length, 0);
  assert.equal(env.ghost(), null);
});

test('typing cancels an in-flight prediction and clearing the draft ignores the late response', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);

  await env.event('beforeinput', { inputType: 'insertText' });
  assert.equal(env.requests[0].aborted, true);
  await env.update({ input: { draft: '自己写的内容' } });
  await env.update({ input: { draft: '' } });
  await env.resolve(0, { suggestion: '迟到的建议' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('a non-empty live editor suppresses prediction even before the draft prop updates', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  env.dom.editor.textContent = '半句';
  await env.advance(500);
  assert.equal(env.requests.length, 0);
});

test('turning predictions off while loading aborts the request and ignores its late result', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.toggle();
  assert.equal(env.settings.store.getSnapshot().enabled, false);
  assert.equal(env.window.localStorage.getItem(TEST_KEYS.PREF_KEY), '0');
  assert.equal(env.requests[0].aborted, true);

  await env.resolve(0, { suggestion: '迟到的建议不应显示' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('disabling predictions clears a visible ghost and cached suggestions in inactive sessions', async (t) => {
  const env = await setup(t);
  await ready(env, '会话 A 的建议');
  assert.ok(env.ghost());
  await env.toggle();
  assert.equal(env.ghost(), null);
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
  await env.toggle();
  assert.equal(env.settings.store.getSnapshot().enabled, true);
  await env.advance(600);
  assert.equal(env.requests.length, 1, 're-enabling does not request by itself');
  assert.equal(env.ghost(), null);

  // A cached suggestion in another session is forgotten when turned off.
  await env.update({ sessionId: 'session-b' });
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  await env.resolve(1, { suggestion: '会话 B 的建议' });
  assert.ok(env.ghost());
  await env.toggle();
  await env.toggle();
  assert.equal(env.ghost(), null);
  await env.update({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null);
  assert.equal(env.ghost(), null);
});

test('disabling in another tab cancels requests and clears cached suggestions in this tab', async (t) => {
  const env = await setup(t);
  await ready(env);
  await env.update({ sessionId: 'session-b' });
  await env.finishTurn();
  await env.advance(350);
  await env.storageChange('unrelated-preference', '0');
  assert.equal(env.requests[1].aborted, false);

  await env.storageChange(TEST_KEYS.PREF_KEY, '0');
  assert.equal(env.settings.store.getSnapshot().enabled, false);
  assert.equal(env.requests[1].aborted, true);
  await env.resolve(1, { suggestion: '另一页停用后迟到的建议' });
  assert.equal(env.ghost(), null);

  await env.storageChange(TEST_KEYS.PREF_KEY, '1');
  assert.equal(env.settings.store.getSnapshot().enabled, true);
  await env.update({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 2);
});

test('empty, SKIP, or failed predictions render no ghost', async (t) => {
  for (const outcome of [{ suggestion: null, reason: 'skipped' }, { suggestion: '   ' }, {}]) {
    const env = await setup(t);
    await env.finishTurn();
    await env.advance(350);
    await env.resolve(0, outcome);
    assert.equal(env.ghost(), null);
  }

  const failed = await setup(t);
  await failed.finishTurn();
  await failed.advance(350);
  await failed.reject(0);
  assert.equal(failed.ghost(), null);
  assert.ok(failed.requests[0].aborted === false || failed.requests[0].aborted === true);
  await failed.finishTurn();
  await failed.advance(350);
  assert.equal(failed.requests.length, 2, 'a failed prediction does not break the next turn');
  await failed.resolve(1, { suggestion: '重试成功' });
  assert.match(failed.ghostText(), /重试成功/);

  const tokenless = await createClientEnv({ token: null });
  t.after(() => tokenless.disposeAll());
  await tokenless.finishTurn();
  await tokenless.advance(350);
  assert.equal(tokenless.requests.length, 0, 'missing capability token fails before fetch');
  assert.equal(tokenless.ghost(), null);
});

test('HTTP errors surface in state and leave no ghost', async (t) => {
  const env = await setup(t, { debug: true });
  await env.finishTurn();
  await env.advance(350);
  env.requests[0].respond(503, { error: { code: 'prediction-failed', message: 'provider overloaded' } });
  await env.flush();
  assert.equal(env.ghost(), null);
  assert.match(debugText(env), /error=provider overloaded/);
  assert.match(debugText(env), /status=idle/);
});

test('switching sessions hides the ghost and restores each cached suggestion without re-requesting', async (t) => {
  const env = await setup(t);
  await ready(env, '会话 A 的建议');
  await env.update({ sessionId: 'session-b' });
  assert.equal(env.ghost(), null);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  assert.deepEqual(JSON.parse(env.requests[1].init.body).sessionId, 'session-b');
  await env.resolve(1, { suggestion: '会话 B 的建议' });
  assert.match(env.ghostText(), /会话 B 的建议/);

  await env.update({ sessionId: 'session-a' });
  assert.match(env.ghostText(), /会话 A 的建议/);
  await env.update({ sessionId: 'session-b' });
  assert.match(env.ghostText(), /会话 B 的建议/);
  assert.equal(env.requests.length, 2);
});

test('ready suggestions survive unmount and remount', async (t) => {
  const env = await setup(t);
  await ready(env, '返回后仍然显示');
  await env.remount({ sessionId: 'session-b', session: { running: false }, input: { draft: '' } });
  assert.equal(env.ghost(), null);
  await env.remount({ sessionId: 'session-a' });
  assert.match(env.ghostText(), /返回后仍然显示/);
  assert.equal(env.requests.length, 1);
});

for (const action of ['Tab', 'running', 'submit']) {
  test(`a suggestion invalidated by ${action} is not resurrected after navigation`, async (t) => {
    const env = await setup(t);
    await ready(env);
    if (action === 'submit') await env.event('submit', { target: env.dom.editor });
    else if (action === 'running') await env.update({ session: { running: true } });
    else await env.event('keydown', { key: action });

    await env.update({ sessionId: 'session-b', session: { running: false }, input: { draft: '' } });
    await env.update({ sessionId: 'session-a', session: { running: false }, input: { draft: '' } });
    assert.equal(env.ghost(), null);
    assert.equal(env.requests.length, 1);
    if (action !== 'Tab') assert.equal(env.inputActions.inserted.length, 0);
  });
}

test('returning to a running session invalidates its cached suggestion', async (t) => {
  const env = await setup(t);
  await ready(env);
  await env.update({ sessionId: 'session-b' });
  await env.update({ sessionId: 'session-a', session: { running: true } });
  assert.equal(env.ghost(), null);
  await env.update({ sessionId: 'session-b', session: { running: false } });
  await env.update({ sessionId: 'session-a', session: { running: false } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('a cached suggestion remains hidden when returning to a session with a draft, then restores when cleared', async (t) => {
  const env = await setup(t);
  await ready(env, '返回会话后的建议');
  await env.update({ sessionId: 'session-b' });
  await env.update({ sessionId: 'session-a', input: { draft: '保留我的草稿' } });
  assert.equal(env.ghost(), null);
  await env.update({ input: { draft: '' } });
  assert.match(env.ghostText(), /返回会话后的建议/);
  assert.equal(env.requests.length, 1);
});

test('Tab inserts the suggestion through the editor input action and never sends', async (t) => {
  const env = await setup(t);
  await ready(env, '请解释这个错误的原因。');
  const event = await env.event('keydown', { key: 'Tab' });
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.propagationStopped, true);
  assert.deepEqual(env.inputActions.inserted, [{ text: '请解释这个错误的原因。', capture: { token: 'capture' } }]);
  assert.equal(env.ghost(), null);
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
  assert.equal(env.document.activeElement, env.dom.editor);

  // The accepted suggestion is gone from the cache too.
  await env.update({ input: { draft: '请解释这个错误的原因。' } });
  await env.update({ sessionId: 'session-b', session: { running: false }, input: { draft: '' } });
  await env.update({ sessionId: 'session-a', input: { draft: '' } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('two mounted composers keep requests, suggestions and editing events scoped to their session', async (t) => {
  const env = await setup(t);
  const other = env.dom.createComposer();
  // The first editor in document order belongs to the other session.
  env.document.body.appendChild(env.dom.seat);
  const inserted = [];
  const otherDock = env.mountDock({
    sessionId: 'session-b',
    inputActions: { insertText(text) { inserted.push(text); return true; } },
  }, other);
  await env.finishTurn();
  otherDock.render({ session: { running: true } });
  otherDock.render({ session: { running: false } });
  await env.advance(350);

  assert.deepEqual(env.requests.map(({ init }) => JSON.parse(init.body).sessionId), ['session-a', 'session-b']);
  assert.equal(env.requests[0].aborted, false);
  await env.resolve(0, { suggestion: '会话 A 的建议' });
  await env.resolve(1, { suggestion: '会话 B 的建议' });
  const ghost = (composer) => composer.grow.querySelector('[data-composer-predict="ghost"]');
  assert.match(ghost(env).textContent, /会话 A 的建议/);
  assert.match(ghost(other).textContent, /会话 B 的建议/);

  await env.event('beforeinput', { target: env.editor });
  assert.equal(ghost(env), null);
  assert.ok(ghost(other));
  other.editor.focus();
  assert.equal((await env.event('keydown', { key: 'Tab' })).defaultPrevented, true);
  assert.deepEqual(inserted, ['会话 B 的建议']);
  assert.deepEqual(env.inputActions.inserted, []);
});

test('Tab keeps native behaviour outside the editor, with modifiers, during IME, or when insertion is rejected', async (t) => {
  const env = await setup(t);
  await ready(env, '建议文本');

  const tryTab = async (init) => {
    const event = await env.event('keydown', { key: 'Tab', ...init });
    assert.equal(event.defaultPrevented, false);
  };

  env.document.activeElement = env.dom.button;
  await tryTab({ target: env.dom.button });
  env.document.activeElement = env.dom.editor;

  for (const mod of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    await tryTab(mod);
  }
  env.inputActions.rejectInsert = true;
  const rejected = await env.event('keydown', { key: 'Tab' });
  assert.equal(rejected.defaultPrevented, false, 'native Tab proceeds when the editor rejects insertion');
  env.inputActions.rejectInsert = false;

  assert.equal(env.inputActions.inserted.length, 0);
  assert.ok(env.ghost(), 'ghost stays visible after non-accepted Tab presses');
  assert.equal(env.requests.length, 1);
});

test('a non-empty live editor blocks acceptance even while the draft prop still says empty', async (t) => {
  const env = await setup(t);
  await ready(env, '不应被插入');
  env.dom.editor.textContent = '用户正在输入';
  const event = await env.event('keydown', { key: 'Tab' });
  assert.equal(event.defaultPrevented, false);
  assert.equal(env.inputActions.inserted.length, 0);
  await env.advance(20);
  assert.equal(env.ghost(), null, 'the DOM change hides the ghost on the next frame');
  env.editor.textContent = '';
  await env.flush();
  await env.advance(20);
  assert.match(env.ghostText(), /不应被插入/);
  assert.equal(env.requests.length, 1);
});

test('erasing an unsent draft restores the original suggestion and Tab accepts it', async (t) => {
  const env = await setup(t);
  await ready(env, '同一条输入预测');
  await env.event('beforeinput', { inputType: 'insertText' });
  env.editor.textContent = '我另写了几句';
  await env.event('input', { inputType: 'insertText' });
  await env.update({ input: { draft: env.editor.textContent } });
  assert.equal(env.ghost(), null);
  assert.equal((await env.event('keydown', { key: 'Tab' })).defaultPrevented, false);
  const newline = await env.event('keydown', { key: 'Enter', shiftKey: true });
  assert.equal(newline.defaultPrevented, false);

  await env.event('beforeinput', { inputType: 'deleteContentBackward' });
  env.editor.textContent = '我';
  await env.event('input', { inputType: 'deleteContentBackward' });
  await env.update({ input: { draft: '我' } });
  assert.equal(env.ghost(), null);
  env.editor.textContent = '';
  await env.event('input', { inputType: 'deleteContentBackward' });
  assert.equal(env.ghost(), null, 'waits for the draft snapshot to catch up');
  await env.update({ input: { draft: '' } });
  assert.match(env.ghostText(), /同一条输入预测/);
  assert.equal(env.requests.length, 1);

  assert.equal((await env.event('keydown', { key: 'Tab' })).defaultPrevented, true);
  assert.deepEqual(env.inputActions.inserted, [{ text: '同一条输入预测', capture: { token: 'capture' } }]);
  assert.equal(env.ghost(), null);
});

test('cancelling IME composition restores the suggestion even without an editor DOM change', async (t) => {
  const env = await setup(t);
  await ready(env, '输入法取消后恢复');
  await env.event('compositionstart');
  await env.advance(20);
  assert.equal(env.ghost(), null);
  await env.event('compositionend');
  await env.advance(20);
  assert.match(env.ghostText(), /输入法取消后恢复/);
  assert.equal(env.requests.length, 1);
});

test('submitting a draft clears its hidden suggestion before the editor empties', async (t) => {
  const env = await setup(t);
  await ready(env);
  env.editor.textContent = '要发送的新消息';
  await env.update({ input: { draft: env.editor.textContent } });
  await env.event('submit');
  env.editor.textContent = '';
  await env.update({ input: { draft: '' } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('DSH sending clears a hidden suggestion before the next turn starts', async (t) => {
  const env = await setup(t);
  await ready(env);
  await env.update({ input: { draft: '从工具栏发送' } });
  await env.update({ input: { draft: '', phase: 'sending' } });
  assert.equal(env.ghost(), null);
  await env.update({ input: { draft: '', phase: 'plain' } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('Escape reaches other plugins without cancelling or dismissing a prediction', async (t) => {
  const env = await setup(t);
  let received = 0;
  env.document.addEventListener('keydown', event => {
    if (event.key === 'Escape') received++;
  });
  async function pressEscape() {
    const event = await env.event('keydown', { key: 'Escape' });
    assert.equal(event.defaultPrevented, false);
    assert.equal(event.propagationStopped, false);
  }

  await env.finishTurn();
  await pressEscape();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await pressEscape();
  assert.equal(env.requests[0].init.signal.aborted, false);
  await env.resolve(0, { suggestion: '建议一' });
  await pressEscape();
  assert.equal(received, 3);
  assert.match(env.ghostText(), /建议一/);
  assert.equal(env.inputActions.inserted.length, 0);
});

test('Enter dismisses without swallowing submit', async (t) => {
  const enterEnv = await setup(t);
  await ready(enterEnv, '建议二');
  const enter = await enterEnv.event('keydown', { key: 'Enter' });
  assert.equal(enter.defaultPrevented, false);
  assert.equal(enterEnv.ghost(), null);
  assert.equal(enterEnv.inputActions.inserted.length, 0);
});

for (const type of ['beforeinput', 'input', 'paste', 'drop', 'compositionstart']) {
  test(`${type} inside the editor hides a visible ghost immediately`, async (t) => {
    const env = await setup(t);
    await ready(env);
    await env.event(type, { target: env.dom.editor });
    assert.equal(env.ghost(), null);
    assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
    assert.equal(env.inputActions.inserted.length, 0);
  });
}

test('leaving a session aborts its in-flight request; a late answer is ignored and not cached', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.update({ sessionId: 'session-b' });
  assert.equal(env.requests[0].aborted, true);
  await env.resolve(0, { suggestion: '迟到的 A 建议' });
  assert.equal(env.ghost(), null);
  await env.update({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('a new turn in the same session supersedes a pending prediction', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.beginTurn();
  assert.equal(env.requests[0].aborted, true);
  await env.update({ session: { running: false } });
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  await env.resolve(0, { suggestion: '旧请求的建议' });
  assert.equal(env.ghost(), null);
  await env.resolve(1, { suggestion: '新请求的建议' });
  assert.match(env.ghostText(), /新请求的建议/);
});

test('a request that outlives the client deadline is aborted and cannot publish late output', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.advance(34999);
  assert.equal(env.requests[0].aborted, false);
  await env.advance(1);
  assert.equal(env.requests[0].aborted, true);
  await env.resolve(0, { suggestion: '超时后的建议' });
  assert.equal(env.ghost(), null);

  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2, 'the next turn can predict again after a timeout');
});

test('unmount aborts a pending request and removes a visible ghost', async (t) => {
  const env = await setup(t);
  await ready(env, '可见建议');
  assert.ok(env.ghost());
  await env.unmount();
  assert.equal(env.ghost(), null);
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);

  const other = await setup(t);
  await other.finishTurn();
  await other.advance(350);
  assert.equal(other.requests.length, 1);
  await other.unmount();
  assert.equal(other.requests[0].aborted, true);
  await other.resolve(0, { suggestion: '卸载后的建议' });
  assert.equal(other.ghost(), null);
});

test('ghost text copies editor metrics, grows for wrapped lines, shrinks back, and restores styles', async (t) => {
  const env = await setup(t);
  await ready(env, '这是一条很长很长的预测建议，用来验证自动换行时的排版。');
  const editor = env.dom.editor;
  const grow = env.dom.grow;
  const box = env.ghostTextBox();

  assert.equal(box.style.left, '21px');
  assert.equal(box.style.top, '14px');
  assert.equal(box.style.width, '484px');
  assert.equal(box.style.fontFamily, 'Inter, sans-serif');
  assert.equal(box.style.fontSize, '14px');
  assert.equal(box.style.fontWeight, '400');
  assert.equal(box.style.fontStyle, 'normal');
  assert.equal(box.style.lineHeight, '20px');
  assert.equal(box.style.letterSpacing, '0.2px');
  assert.equal(box.style.textAlign, 'start');
  assert.equal(box.style.direction, 'ltr');
  assert.equal(grow.style.position, 'relative');
  assert.equal(editor.style.minHeight, '38px', 'base 28px vs ghost 24px + 14px chrome');

  box.rectHeight = 60;
  await env.deliverResize(editor);
  assert.equal(editor.style.minHeight, '74px', 'grows to fit wrapped ghost text');

  box.rectHeight = 10;
  await env.deliverResize(grow);
  assert.equal(editor.style.minHeight, '28px', 'shrinks again against the original minimum');

  await env.event('keydown', { key: 'Enter' });
  assert.equal(env.ghost(), null);
  assert.equal(editor.style.minHeight, '', 'inline min-height restored');
  assert.equal(grow.style.position, '', 'container position restored');
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
});

test('pre-existing inline editor height and container position are restored exactly', async (t) => {
  const env = await setup(t);
  const { editor, grow } = env.dom;
  editor.style.minHeight = '40px';
  grow.style.position = 'absolute';
  await ready(env);
  assert.equal(grow.style.position, 'absolute', 'non-static container is left alone');
  assert.equal(editor.style.minHeight, '38px');
  await env.event('keydown', { key: 'Enter' });
  assert.equal(editor.style.minHeight, '40px');
  assert.equal(grow.style.position, 'absolute');
});

test('a suggestion survives a gap between editor removal and replacement', async (t) => {
  const env = await setup(t);
  await ready(env, '重挂载后继续显示');
  const { grow, placeholder, document } = env.dom;
  const oldEditor = env.dom.editor;
  assert.equal(oldEditor.style.minHeight, '38px');

  const replacement = document.createElement('div');
  replacement.setAttribute('data-composer-input', 'true');
  replacement.setAttribute('contenteditable', 'true');
  oldEditor.remove();
  await env.flush();
  await env.advance(20);
  assert.equal(env.ghost(), null);
  assert.equal(placeholder.hasAttribute('data-composer-predict-hidden'), false);

  grow.appendChild(replacement);
  await env.flush();
  await env.advance(20);

  const ghost = env.ghost();
  assert.ok(ghost);
  assert.equal(ghost.parentElement, grow);
  assert.match(env.ghostText(), /重挂载后继续显示/);
  assert.ok(placeholder.hasAttribute('data-composer-predict-hidden'));
  assert.equal(oldEditor.style.minHeight, '', 'detached editor gets its own style back');
  assert.equal(replacement.style.minHeight, '38px', 'replacement editor is measured again');
  assert.equal(env.requests.length, 1);

  document.activeElement = replacement;
  const event = await env.event('keydown', { key: 'Tab' });
  assert.equal(event.defaultPrevented, true);
  assert.equal(env.inputActions.inserted.length, 1);
  assert.equal(env.ghost(), null);
  assert.equal(replacement.style.minHeight, '');
});

test('predictions work without the optional settings plugin and respect a saved opt-out', async (t) => {
  const env = await setup(t, { standalone: true });
  assert.equal(env.settings, undefined);
  await ready(env);
  const disabled = await setup(t, { standalone: true, enabled: false });
  await disabled.finishTurn();
  await disabled.advance(500);
  assert.equal(disabled.requests.length, 0);
});

test('the prediction model persists independently and can return to following the session', async (t) => {
  const env = await setup(t);
  const row = env.settings.rows.find(row => row.field === 'model');
  const key = 'dsh.silicon-based.composer-predict.model';
  const model = { provider: 'other', model: 'small' };
  assert.equal(row.control, 'model');
  assert.equal(env.settings.store.getSnapshot().model, null);
  assert.equal(row.onChange({ provider: 'other', model: ' ' }), false);
  assert.equal(row.onChange(model), true);
  const saved = env.window.localStorage.getItem(key);
  assert.deepEqual(JSON.parse(saved), model);
  const restored = await setup(t, { standalone: true, storage: { [key]: saved } });
  await ready(restored);
  assert.deepEqual(JSON.parse(restored.requests[0].init.body).model, model);

  await ready(env);
  assert.equal(row.onChange(null), true);
  assert.equal(env.ghost(), null);
  assert.equal(env.window.localStorage.getItem(key), null);
  await env.finishTurn();
  await env.advance(350);
  assert.equal('model' in JSON.parse(env.requests[1].init.body), false);
});

test('changing the prediction model in another window aborts the old request', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  const model = { provider: 'other', model: 'small' };
  await env.storageChange('dsh.silicon-based.composer-predict.model', JSON.stringify(model));
  assert.equal(env.requests[0].signal.aborted, true);
  await env.finishTurn();
  await env.advance(350);
  assert.deepEqual(JSON.parse(env.requests[1].init.body).model, model);
});

test('settings switch reflects and persists the preference', async (t) => {
  const env = await setup(t);
  assert.equal(env.settings.store.getSnapshot().enabled, true);
  assert.equal(env.settings.rows[0].field, 'enabled');
  assert.equal(env.settings.title(), '输入预测');
  assert.equal(env.settings.store.getSnapshot(), env.settings.store.getSnapshot());
  await env.toggle();
  assert.equal(env.settings.store.getSnapshot().enabled, false);
  assert.equal(env.window.localStorage.getItem(TEST_KEYS.PREF_KEY), '0');
  await env.finishTurn();
  await env.advance(500);
  assert.equal(env.requests.length, 0, 'disabled preference suppresses prediction');
  assert.equal(env.ghost(), null);

  const disabled = await setup(t, { enabled: false });
  assert.equal(disabled.settings.store.getSnapshot().enabled, false);
  await disabled.finishTurn();
  await disabled.advance(500);
  assert.equal(disabled.requests.length, 0);
  await disabled.toggle();
  assert.equal(disabled.settings.store.getSnapshot().enabled, true);
  assert.equal(disabled.window.localStorage.getItem(TEST_KEYS.PREF_KEY), '1');
});

test('the cache keeps the 100 most recently used suggestions', async (t) => {
  const env = await setup(t);
  for (let i = 0; i < 101; i += 1) {
    if (i === 100) {
      await env.update({ sessionId: 's-0' });
      assert.match(env.ghostText(), /建议 0/);
    }
    await env.update({ sessionId: `s-${i}`, session: { running: false }, input: { draft: '' } });
    await env.finishTurn();
    await env.advance(350);
    assert.equal(env.requests.length, i + 1);
    await env.resolve(i, { suggestion: `建议 ${i}` });
    assert.ok(env.ghostText()?.includes(`建议 ${i}`));
  }
  await env.update({ sessionId: 's-0' });
  assert.match(env.ghostText(), /建议 0/, 'recently visited suggestion stays cached');
  await env.update({ sessionId: 's-1' });
  assert.equal(env.ghost(), null, 'least recently visited suggestion was evicted');
  await env.update({ sessionId: 's-100' });
  assert.match(env.ghostText(), /建议 100/);
  assert.equal(env.requests.length, 101);
});

test('debug overlay reports state without replacing the ghost', async (t) => {
  const env = await setup(t, { debug: true });
  await ready(env, '调试建议');
  const text = debugText(env);
  assert.match(text, /running=false/);
  assert.match(text, /status=ready/);
  assert.match(text, /text="调试建议"/);
  assert.match(text, /sessionId=session-a/);
  assert.ok(env.ghost(), 'DOM ghost layer is still attached in debug mode');
});
