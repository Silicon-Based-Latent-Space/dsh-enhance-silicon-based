import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import {
  apply, name, inject, ROUTE_PATH, TOKEN_GLOBAL, TOKEN_HEADER, LIMITS,
  buildTranscript, createTextCollector, finalizeSuggestion,
} from '../packages/composer-predict-silicon-based/index.js';

const user = (text) => ({ type: 'user/message', data: { content: [{ type: 'text', text }] } });
const assistant = (text) => ({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } });
const ROUTE = { provider: 'test-provider', model: 'test-model' };
const DEFAULT_EVENTS = [user('帮我实现登录功能'), assistant('登录功能已经完成。')];
const OWNER = { principal: { kind: 'owner' } };

async function drainRequest() {
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function createHost(options = {}) {
  const calls = [];
  const lookedUp = [];
  const preparations = [];
  const defaultPeer = options.legacy ? undefined : OWNER;
  const session = {
    id: 'session-1',
    snapshotEvents: () => (Object.hasOwn(options, 'events') ? options.events : DEFAULT_EVENTS),
    requestHeader: () => ({ config: Object.hasOwn(options, 'sessionRoute') ? options.sessionRoute : ROUTE }),
  };
  let handler;
  let token;
  let injectIndex;
  let routeRegistration;
  const cleanups = [];
  function stream(args) {
    calls.push(args);
    if (options.stream) return options.stream(args);
    return (async function* () {
      yield { type: 'text-delta', text: options.text ?? '请补充登录失败时的提示。' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  }
  const ctx = {
    agents: { get: (id) => {
      lookedUp.push(id);
      return id === 'session-1' && !options.sessionMissing ? { session } : undefined;
    } },
    get: (service) => (service === 'agentDefaultModel' ? { currentSelection: () => options.defaultRoute } : undefined),
    llm: {
      stream,
      ...(options.modelInfo === undefined ? {} : {
        async prepareCall({ provider, model, ...controls }, signal, configure) {
          const modelInfo = options.modelInfo;
          const selected = configure(controls, modelInfo);
          preparations.push({ provider, model, signal, selected });
          const config = { provider, model, ...selected };
          if (config.reasoningEffort === undefined && modelInfo.reasoning?.defaultEffort !== undefined) {
            config.reasoningEffort = modelInfo.reasoning.defaultEffort;
          }
          return { config, stream };
        },
      }),
    },
    inject: (services, activate) => {
      assert.deepEqual(services, ['webServer']);
      const scope = {
        effect(callback, label) {
          const dispose = callback();
          if (typeof dispose === 'function') cleanups.push(dispose);
          return dispose;
        },
        on(event, callback) {
          assert.equal(event, 'webserver/index-inject');
          injectIndex = callback;
          const table = indexFor(defaultPeer);
          assert.equal(table.length, 1);
          assert.equal(table[0].kind, 'global');
          assert.equal(table[0].name, TOKEN_GLOBAL);
          token = table[0].value;
        },
        webServer: {
          ...(options.legacy ? {
            collectIndexInjections() {},
          } : {
            authorize() {},
            collectIndexInjections(peer) {},
          }),
          register(registration) {
            routeRegistration = registration;
            handler = registration.handler;
            return () => {};
          },
        },
      };
      activate(scope);
    },
  };
  if (!options.noWebServer) apply(ctx);
  else ctx.inject = () => { throw new Error('should not inject when disabled'); };

  function indexFor(peer) {
    const table = [];
    injectIndex(table, peer);
    return table;
  }

  function begin(options = {}) {
    const { method = 'POST', auth = token, headers = {} } = options;
    const peer = Object.hasOwn(options, 'peer') ? options.peer : defaultPeer;
    const req = new PassThrough();
    req.method = method;
    req.headers = { [TOKEN_HEADER]: auth, ...headers };
    const res = new EventEmitter();
    Object.assign(res, { writableEnded: false, destroyed: false, headers: {}, writes: 0, statusCode: undefined });
    res.setHeader = (key, value) => { res.headers[key] = value; };
    res.end = (text) => {
      res.writes += 1;
      res.writableEnded = true;
      res.body = JSON.parse(text);
    };
    const done = handler(req, res, peer);
    return { req, res, done };
  }

  async function request(body = { sessionId: 'session-1' }, beginOptions) {
    const pending = begin(beginOptions);
    pending.req.end(typeof body === 'string' ? body : JSON.stringify(body));
    await pending.done;
    return pending.res;
  }

  return { request, begin, calls, preparations, lookedUp, indexFor, session, cleanups, getToken: () => token, getHandler: () => handler, getRegistration: () => routeRegistration, getOptions: () => options };
}

/* ------------------------------ activation ------------------------------- */

test('activation registers one exact route and publishes a fresh capability token', () => {
  assert.equal(name, 'composer-predict-silicon-based');
  assert.deepEqual(inject, ['llm', 'agents']);
  const host = createHost();
  const registration = host.getRegistration();
  assert.equal(registration.kind, 'exact');
  assert.equal(registration.path, ROUTE_PATH);
  assert.equal(registration.auth, 'required');
  assert.match(host.getToken(), /^[A-Za-z0-9_-]{43}$/);

  const second = createHost();
  assert.notEqual(second.getToken(), host.getToken(), 'each host start gets its own token');
});

test('Peer-aware hosts inject tokens and run predictions only for the owner', async () => {
  const host = createHost();
  for (const peer of [{ principal: { kind: 'restricted' } }, {}, undefined]) {
    assert.deepEqual(host.indexFor(peer), []);
    const denied = await host.request({ sessionId: 'session-1' }, { peer });
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body.error.code, 'forbidden');
  }
  assert.deepEqual(host.lookedUp, []);
  assert.deepEqual(host.calls, []);

  assert.equal(host.indexFor(OWNER)[0].value, host.getToken());
  assert.equal((await host.request()).statusCode, 200);
  assert.equal(host.calls.length, 1);
});

test('legacy single-owner hosts authorize their peerless carrier with the token', async () => {
  const host = createHost({ legacy: true });
  assert.equal(host.indexFor(undefined)[0].value, host.getToken());
  assert.equal((await host.request()).statusCode, 200);
  assert.equal((await host.request(undefined, { auth: 'wrong' })).statusCode, 401);
  assert.equal(host.calls.length, 1);
});

test('profiles without a web server leave the plugin dormant', () => {
  const host = createHost({ noWebServer: true });
  assert.equal(host.getHandler(), undefined);
  assert.deepEqual(host.calls, []);
});

/* ------------------------------ transport -------------------------------- */

test('rejects wrong methods and bad capability tokens before reading the session or calling the model', async () => {
  const host = createHost();
  const wrongMethod = await host.request({ sessionId: 'session-1' }, { method: 'GET' });
  assert.equal(wrongMethod.statusCode, 405);
  assert.equal(wrongMethod.headers.allow, 'POST');
  assert.equal(wrongMethod.body.error.code, 'method-not-allowed');

  for (const auth of ['', 'wrong-token', host.getToken() + 'x', null]) {
    const denied = await host.request({ sessionId: 'session-1' }, { auth });
    assert.equal(denied.statusCode, 401);
    assert.equal(denied.body.error.code, 'unauthorized');
  }
  assert.equal(host.calls.length, 0);
});

test('validates the JSON body: malformed, oversized, and missing sessionId', async () => {
  const host = createHost();
  const malformed = await host.request('{not json');
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.body.error.code, 'invalid-request');

  const missing = await host.request({});
  assert.equal(missing.statusCode, 400);
  assert.equal(missing.body.error.message, 'sessionId is required');

  const blank = await host.request({ sessionId: '   ' });
  assert.equal(blank.statusCode, 400);

  const oversized = await host.request(JSON.stringify({ sessionId: 'session-1', pad: 'x'.repeat(LIMITS.bodyBytes) }));
  assert.equal(oversized.statusCode, 413);
  assert.equal(oversized.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(oversized.headers['cache-control'], 'no-store');
  assert.equal(host.calls.length, 0);
});

test('returns 409 when the session is not live or has no usable model route', async () => {
  const missing = await createHost({ sessionMissing: true }).request();
  assert.equal(missing.statusCode, 409);
  assert.match(missing.body.error.message, /not live/);

  const routeless = await createHost({ sessionRoute: undefined, events: [user('hi'), { type: 'request/header', data: { header: { config: null } } }] }).request();
  assert.equal(routeless.statusCode, 409);
  assert.match(routeless.body.error.message, /No model route/);
});

test('stream failure becomes a 500 without leaking partial output', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', text: '半句' };
      throw new Error('socket closed');
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.error.code, 'prediction-failed');
  assert.match(response.body.error.message, /socket closed/);
  assert.equal('suggestion' in response.body, false);
});

test('a provider finish error is reported as a failed prediction', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', text: '部分' };
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'rate limited' } } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 500);
  assert.match(response.body.error.message, /rate limited/);
});

/* ------------------------------ request shape ----------------------------- */

test('calls the llm with the session model, bounded tokens, conversation prompt, and no durable side effects', async () => {
  const host = createHost();
  const response = await host.request();
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.suggestion, '请补充登录失败时的提示。');
  assert.deepEqual(response.body.model, ROUTE);

  assert.equal(host.calls.length, 1);
  const call = host.calls[0];
  assert.equal(call.provider, ROUTE.provider);
  assert.equal(call.model, ROUTE.model);
  assert.equal(call.maxTokens, LIMITS.outputTokens);
  assert.equal(Object.hasOwn(call, 'reasoningEffort'), false, 'older hosts can use their adapter defaults');
  assert.equal(call.sessionId, 'session-1');
  assert.ok(call.signal instanceof AbortSignal);
  assert.match(call.system, /Predict the single next message/i);
  assert.match(call.system, /conversation data/i);
  assert.equal(call.messages.length, 1);
  assert.equal(call.messages[0].role, 'user');
  assert.equal(call.messages[0].content[0].type, 'text');
  assert.match(call.messages[0].content[0].text, /帮我实现登录功能/);
  assert.match(call.messages[0].content[0].text, /登录功能已经完成/);
  assert.equal(response.body.debug.finishKind, 'stop');
  assert.deepEqual(response.body.debug.route, ROUTE);
});

for (const { description, effortIds, defaultEffort, override } of [
  { description: 'uses low even when the conversation uses high', effortIds: ['off', 'low', 'high'], defaultEffort: 'high', override: 'low' },
  { description: 'uses minimal when low is unavailable', effortIds: ['minimal', 'medium', 'high'], defaultEffort: 'high', override: 'minimal' },
  { description: 'keeps an adapter default of off', effortIds: ['off', 'low', 'high'], defaultEffort: 'off' },
  { description: 'keeps an adapter default of none', effortIds: ['none', 'low', 'high'], defaultEffort: 'none' },
  { description: 'keeps an adapter default of minimal', effortIds: ['minimal', 'low', 'high'], defaultEffort: 'minimal' },
  { description: 'uses the adapter default when lower levels are unavailable', effortIds: ['medium', 'high'], defaultEffort: 'medium' },
  { description: 'omits the effort for a model without reasoning controls' },
]) {
  test(`prediction ${description}`, async () => {
    const modelInfo = effortIds === undefined ? {} : {
      reasoning: { efforts: effortIds.map((id) => ({ id })), defaultEffort },
    };
    const host = createHost({ sessionRoute: { ...ROUTE, reasoningEffort: 'high' }, modelInfo });
    assert.equal((await host.request()).statusCode, 200);
    assert.equal(host.preparations.length, 1);
    assert.equal(host.calls.length, 1);
    const [{ provider, model, signal, selected }] = host.preparations;
    assert.deepEqual({ provider, model }, ROUTE);
    assert.deepEqual(selected, {
      maxTokens: LIMITS.outputTokens,
      ...(override === undefined ? {} : { reasoningEffort: override }),
    });
    assert.equal(host.calls[0].signal, signal);
    assert.equal(host.calls[0].reasoningEffort, override ?? defaultEffort);
  });
}

test('runtime context never enters the model prompt or displaces the latest user message', async () => {
  const events = [
    user('真实用户的问题'),
    { type: 'user/message', data: { content: 'runtime snapshot', source: { kind: 'runtime-context' } } },
    { type: 'user/message', data: { message: { content: 'runtime clear', source: { kind: 'runtime-context' } } } },
    ...Array.from({ length: 19 }, () => assistant('a'.repeat(2000))),
  ];
  const host = createHost({ events });
  assert.equal((await host.request()).statusCode, 200);
  const prompt = host.calls[0].messages[0].content[0].text;
  assert.match(prompt, /真实用户的问题/);
  assert.doesNotMatch(prompt, /runtime snapshot|runtime clear/);

  const contextOnly = createHost({ events: events.slice(1, 3) });
  assert.equal((await contextOnly.request()).body.reason, 'empty-thread');
  assert.deepEqual(contextOnly.calls, []);
});

test('a prediction override selects its own adapter without changing the session model', async () => {
  const host = createHost({ modelInfo: {} });
  const model = { provider: 'other', model: 'small' };
  const response = await host.request({ sessionId: 'session-1', model: { ...model, maxTokens: 1 } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.model, model);
  assert.equal(host.preparations[0].provider, model.provider);
  assert.equal(host.calls[0].model, model.model);
  assert.equal(host.calls[0].maxTokens, LIMITS.outputTokens);
  assert.deepEqual((await host.request()).body.model, ROUTE);
});

test('invalid or unavailable prediction models never retry with the session model', async () => {
  const host = createHost({ stream() { throw new Error('unavailable'); } });
  const sessionId = 'session-1';
  for (const model of [{ provider: 'other' }, { provider: ' ', model: 'small' }, 'small']) {
    assert.equal((await host.request({ sessionId, model })).statusCode, 400);
  }
  assert.equal(host.calls.length, 0);
  const model = { provider: 'other', model: 'small' };
  assert.equal((await host.request({ sessionId, model })).statusCode, 500);
  assert.equal(host.calls.length, 1);
  assert.equal(host.calls[0].provider, model.provider);
});

test('route precedence: session header, then latest valid request/header event, then default model', async () => {
  const direct = createHost({ sessionRoute: { provider: ' direct ', model: ' m1 ' }, events: [...DEFAULT_EVENTS, { type: 'request/header', data: { header: { config: { provider: 'event', model: 'm0' } } } }] });
  assert.equal((await direct.request()).statusCode, 200);
  assert.deepEqual({ provider: direct.calls[0].provider, model: direct.calls[0].model }, { provider: 'direct', model: 'm1' });

  const fromEvents = createHost({
    sessionRoute: null,
    events: [
      user('hi'),
      { type: 'request/header', data: { header: { config: { provider: 'old', model: 'm-old' } } } },
      { type: 'request/header', data: { header: { config: { provider: 'latest', model: 'm-new' } } } },
      { type: 'request/header', data: { header: { config: { provider: '', model: '' } } } },
      assistant('done'),
    ],
  });
  assert.equal((await fromEvents.request()).statusCode, 200);
  assert.deepEqual({ provider: fromEvents.calls[0].provider, model: fromEvents.calls[0].model }, { provider: 'latest', model: 'm-new' });

  const fromDefault = createHost({ sessionRoute: undefined, defaultRoute: { provider: 'default-provider', model: 'default-model' } });
  assert.equal((await fromDefault.request()).statusCode, 200);
  assert.deepEqual({ provider: fromDefault.calls[0].provider, model: fromDefault.calls[0].model }, { provider: 'default-provider', model: 'default-model' });
});

test('empty conversation returns no suggestion without calling the model', async () => {
  for (const events of [[], [{ type: 'assistant/message', data: { message: { content: [{ type: 'tool-call', id: 'x' }] } } }], [{ type: 'user/message', data: { content: '   ' } }]]) {
    const host = createHost({ events });
    const response = await host.request();
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.suggestion, null);
    assert.equal(response.body.reason, 'empty-thread');
    assert.equal(host.calls.length, 0);
  }
});

/* ------------------------------ transcript ------------------------------- */

test('transcript keeps only plain user and assistant text as JSON rows', () => {
  const events = [
    user('第一条问题'),
    { type: 'tool/call', data: { content: '工具输出不应出现' } },
    assistant('第一条回答'),
    { type: 'user/message', data: { content: [{ type: 'image', data: 'xxx' }, { type: 'text', text: '带图的追问' }] } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'reasoning', text: '思考过程' }, { type: 'text', text: '带推理的回答' }] } } },
    { type: 'assistant/message', data: { content: '纯字符串回答' } },
    { type: 'user/message', data: { message: { content: [{ type: 'text', text: '嵌套结构' }] } } },
  ];
  const rows = JSON.parse(buildTranscript(events));
  assert.deepEqual(rows, [
    { role: 'user', text: '第一条问题' },
    { role: 'assistant', text: '第一条回答' },
    { role: 'user', text: '带图的追问' },
    { role: 'assistant', text: '带推理的回答' },
    { role: 'assistant', text: '纯字符串回答' },
    { role: 'user', text: '嵌套结构' },
  ]);
  for (const excluded of ['工具输出不应出现', '思考过程', 'image']) {
    assert.equal(buildTranscript(events).includes(excluded), false);
  }
  assert.equal(buildTranscript([]), '');
  assert.equal(buildTranscript(null), '');
});

test('transcript keeps the latest user goal and at most 18 newest messages inside 12000 characters', () => {
  const events = [user('最初的目标：把登录和注册都做完并补充文档。')];
  for (let i = 0; i < 40; i += 1) {
    events.push(assistant(`第 ${i} 段很长的回答 ` + '甲'.repeat(900)));
  }
  events.push(assistant('最后一次回答'));
  const transcript = buildTranscript(events);
  assert.ok(transcript.length <= LIMITS.transcriptChars, `transcript is ${transcript.length} chars`);
  const rows = JSON.parse(transcript);
  assert.ok(rows.length <= LIMITS.messages);
  assert.equal(rows[0].role, 'user');
  assert.match(rows[0].text, /最初的目标/);
  assert.equal(rows.at(-1).text, '最后一次回答');
  // The retained rows remain in chronological order.
  const indices = rows.slice(1).map((row) => (row.text === '最后一次回答' ? 'last' : Number(row.text.match(/^第 (\d+) 段/)?.[1])));
  const numeric = indices.filter((value) => Number.isInteger(value));
  assert.deepEqual(numeric, [...numeric].sort((a, b) => a - b));
  assert.equal(indices.at(-1), 'last');
});

test('transcript bounds each message by its escaped JSON size and handles control characters', () => {
  const huge = '换行\n\t"quote"\\slash' + '😀'.repeat(5000);
  const events = [user(huge), assistant('好')];
  const transcript = buildTranscript(events);
  assert.ok(transcript.length <= LIMITS.transcriptChars);
  const rows = JSON.parse(transcript);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.ok(JSON.stringify(row).length <= LIMITS.messageChars, `row costs ${JSON.stringify(row).length}`);
  }
  assert.match(rows[0].text, /^换行\n\t"quote"\\slash/);
  assert.ok(rows[0].text.includes('… omitted …'));
  const escaped = buildTranscript([user('"'.repeat(3000)), assistant('ok')]);
  for (const row of JSON.parse(escaped)) assert.ok(JSON.stringify(row).length <= LIMITS.messageChars);
});

test('transcript budget accounts for JSON punctuation between rows', () => {
  const events = [];
  for (let i = 0; i < 18; i += 1) events.push(user('用户消息 ' + i + ' ' + '字'.repeat(1500)));
  const transcript = buildTranscript(events);
  assert.ok(transcript.length <= LIMITS.transcriptChars);
  const rows = JSON.parse(transcript);
  assert.ok(rows.length >= 2 && rows.length <= 18);
  assert.equal(rows.at(-1).role, 'user');
});

/* ------------------------------ stream output ----------------------------- */

test('collector: indexed deltas interleaved with authoritative completed blocks and non-text blocks', () => {
  const collector = createTextCollector();
  collector.push({ type: 'text-delta', index: 2, text: '再检查' });
  collector.push({ type: 'text-delta', index: 0, text: '先测试，' });
  collector.push({ type: 'block-end', index: 1, block: { type: 'reasoning', text: 'private' } });
  collector.push({ type: 'block-end', index: 0, block: { type: 'text', text: '先测试，' } });
  collector.push({ type: 'block-end', index: 2, block: { type: 'text', text: '再检查结果。' } });
  assert.equal(collector.text(), '先测试，再检查结果。');
  assert.equal(collector.deltaCount, 2);
});

test('collector: completed block replaces streamed deltas at the same index instead of duplicating', () => {
  const collector = createTextCollector();
  collector.push({ type: 'text-delta', index: 0, text: '你要我帮' });
  collector.push({ type: 'text-delta', index: 0, text: '你做什么？' });
  collector.push({ type: 'block-end', index: 0, block: { type: 'text', text: '你要我帮你做什么？' } });
  assert.equal(collector.text(), '你要我帮你做什么？');
});

test('collector: unindexed providers emit ordered blocks and indexed deltas feed unindexed block-end', () => {
  const plain = createTextCollector();
  plain.push({ type: 'block-end', block: { type: 'text', text: '请补充测试，' } });
  plain.push({ type: 'block-end', block: { type: 'text', text: '然后解释结果。' } });
  assert.equal(plain.text(), '请补充测试，然后解释结果。');

  const mixed = createTextCollector();
  mixed.push({ type: 'text-delta', text: '第一块' });
  mixed.push({ type: 'text-delta', text: '拼接' });
  mixed.push({ type: 'block-end', block: { type: 'text', text: '第一块拼接' } });
  mixed.push({ type: 'text-delta', text: '第二块' });
  mixed.push({ type: 'block-end', block: { type: 'text', text: '第二块' } });
  assert.equal(mixed.text(), '第一块拼接第二块');
});

test('finalizeSuggestion follows the output contract', () => {
  assert.equal(finalizeSuggestion('  ').suggestion, null);
  assert.equal(finalizeSuggestion('  ').reason, 'empty-output');
  for (const skip of ['SKIP', 'skip', 'Skip', '  SKIP\n']) {
    assert.deepEqual(finalizeSuggestion(skip).suggestion, null);
    assert.equal(finalizeSuggestion(skip).reason, 'skipped');
  }
  assert.equal(finalizeSuggestion('SKIP this thought')?.suggestion, 'SKIP this thought');
  assert.equal(finalizeSuggestion('  `npm test`  ')?.suggestion, '`npm test`', 'backticks preserved');
  assert.equal(finalizeSuggestion('"为什么？"')?.suggestion, '"为什么？"', 'quotes preserved');
  const max = '😀'.repeat(LIMITS.suggestionChars);
  assert.equal(finalizeSuggestion(max).suggestion, max, 'limit counts code points');
  assert.equal(finalizeSuggestion(max + 'x').reason, 'too-long');
  assert.equal(finalizeSuggestion('a'.repeat(LIMITS.suggestionChars + 1)).suggestion, null);
});

test('block-end-only streams are supported end to end', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'block-end', block: { type: 'text', text: '请补充测试，' } };
      yield { type: 'block-end', block: { type: 'text', text: '然后解释结果。' } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.body.suggestion, '请补充测试，然后解释结果。');
  assert.equal(response.body.debug.textDeltas, 0);
});

test('exhausted token budget reports incomplete even when the partial text looks short', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', index: 0, text: '请执行 `npm' };
      yield { type: 'finish', reason: { kind: 'max-tokens' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.suggestion, null);
  assert.equal(response.body.reason, 'incomplete');
});

test('runaway output is abandoned as soon as it passes the early-stop bound', async () => {
  let pulled = 0;
  let closed = false;
  const host = createHost({
    stream: () => (async function* () {
      try {
        for (;;) {
          pulled += 1;
          yield { type: 'text-delta', text: '很长'.repeat(100) };
        }
      } finally {
        closed = true;
      }
    })(),
  });
  const response = await host.request();
  assert.equal(response.body.suggestion, null);
  assert.equal(response.body.reason, 'too-long');
  assert.ok(pulled < 15, `stopped early after ${pulled} chunks`);
  assert.equal(closed, true, 'the provider stream is closed on early return');
});

test('provider-reported aborts return 499 cancelled', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', text: '部分' };
      yield { type: 'finish', reason: { kind: 'aborted' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 499);
  assert.equal(response.body.error.code, 'cancelled');
});

test('usage and finish metadata are reported in debug', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', index: 0, text: ' 再跑一次测试。 ' };
      yield { type: 'usage', usage: { inputTokens: 120, outputTokens: 8, reasoningTokens: 0 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.body.suggestion, '再跑一次测试。');
  assert.deepEqual(response.body.debug.usage, { inputTokens: 120, outputTokens: 8, reasoningTokens: 0 });
  assert.equal(response.body.debug.rawText, '再跑一次测试。');
  assert.equal(response.body.debug.textDeltas, 1);
});

/* ------------------------------ cancellation ------------------------------ */

test('a model stream that ignores cancellation is bounded by the 30 second deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let providerSignal;
  const host = createHost({
    stream: (args) => {
      providerSignal = args.signal;
      return (async function* () {
        yield { type: 'text-delta', text: '一直不结束' };
        await new Promise(() => {});
      })();
    },
  });
  const pending = host.begin();
  pending.req.end(JSON.stringify({ sessionId: 'session-1' }));
  await drainRequest();
  assert.ok(providerSignal instanceof AbortSignal, 'the model call started');
  t.mock.timers.tick(LIMITS.requestMs - 1);
  assert.equal(pending.res.writes, 0);
  t.mock.timers.tick(1);
  await pending.done;
  assert.equal(pending.res.statusCode, 504);
  assert.equal(pending.res.body.error.code, 'prediction-timeout');
  assert.equal(providerSignal.aborted, true);
});

test('a request body that never finishes is bounded by the same deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = createHost();
  const pending = host.begin();
  pending.req.write('{"sessionId":"session-1"');
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
  t.mock.timers.tick(LIMITS.requestMs);
  await pending.done;
  assert.equal(pending.res.statusCode, 504);
  assert.equal(host.calls.length, 0);
});

test('closing the response early cancels the prediction without writing to a dead response', async () => {
  let providerSignal;
  let release;
  const stalled = new Promise((resolve) => { release = resolve; });
  const host = createHost({
    stream: (args) => {
      providerSignal = args.signal;
      return (async function* () {
        yield { type: 'text-delta', text: '部分' };
        await stalled;
        yield { type: 'text-delta', text: '迟到' };
      })();
    },
  });
  const pending = host.begin();
  pending.req.end(JSON.stringify({ sessionId: 'session-1' }));
  await drainRequest();
  assert.ok(providerSignal instanceof AbortSignal, 'the model call started');
  pending.res.destroyed = true;
  pending.res.emit('close');
  await pending.done;
  release();
  assert.equal(providerSignal.aborted, true);
  assert.equal(pending.res.writes, 0, 'no response is written after the client went away');
});
