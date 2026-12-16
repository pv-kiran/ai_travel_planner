import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '@google/genai';
import { BaseLlm, Runner } from '@google/adk';
import { flightSearchTool } from '../dist/src/tools/flight-search.tool.js';
import { ResearchErrorCapturePlugin } from '../dist/src/services/research-error-capture.plugin.js';
import {
  runFlightResearch,
  runFlightResearchDetailed,
} from '../dist/src/services/structured-research.js';

const input = { from: 'Kochi', to: 'Goa', maxStops: 0 };
const call = (name, args) => ({ functionCall: { name, args } });

class ScriptedModel extends BaseLlm {
  constructor(responses) { super({ model: 'scripted-error-classification' }); this.responses = [...responses]; }
  async *generateContentAsync() {
    const response = this.responses.shift();
    assert.ok(response, 'Scripted response exists.');
    if (response instanceof Error) throw response;
    yield { content: { role: 'model', parts: [response] }, turnComplete: true };
  }
  async connect() { throw new Error('No live connection in this test.'); }
}

test('actual Runner plugin captures original ApiError while public research contract stays unchanged', async () => {
  const model = new ScriptedModel([new ApiError({ status: 503, message: 'provider body must not escape' })]);
  const outcome = await runFlightResearchDetailed(input, { model });
  assert.deepEqual(outcome.result, {
    status: 'error',
    code: 'MODEL_EXECUTION_FAILED',
    message: 'Flight research could not be completed.',
  });
  assert.deepEqual(
    [outcome.classification.category, outcome.classification.code, outcome.classification.retryability, outcome.classification.httpStatus],
    ['PROVIDER', 'PROVIDER_HTTP_ERROR', 'retryable', 503],
  );
  assert.doesNotMatch(JSON.stringify(outcome), /provider body/);
});

test('ADK error event evidence is classified from its code, not its message', async () => {
  const { classifyAdkErrorEvent } = await import('../dist/src/services/research-error-classifier.js');
  const classification = classifyAdkErrorEvent({ errorCode: '429', errorMessage: 'message is not classifier evidence' });
  assert.deepEqual([classification.category, classification.retryability, classification.httpStatus], ['RATE_LIMIT', 'conditional', 429]);
});

test('tool exception is observed through the actual Runner and still uses ADK default tool response', async () => {
  const original = flightSearchTool.execute;
  flightSearchTool.execute = () => { throw new TypeError('private tool implementation detail'); };
  try {
    const model = new ScriptedModel([
      call('search_flights', input),
      call('set_model_response', { recordIds: [] }),
    ]);
    const outcome = await runFlightResearchDetailed(input, { model });
    assert.equal(outcome.result.status, 'error');
    assert.equal(outcome.result.code, 'TOOL_EXECUTION_FAILED');
    assert.deepEqual([outcome.classification.category, outcome.classification.code, outcome.classification.retryability], ['INTERNAL', 'INTERNAL_ERROR', 'non_retryable']);
    assert.equal(model.responses.length, 0, 'ADK continued after the default tool-error function response.');
  } finally {
    flightSearchTool.execute = original;
  }
});

test('generic tool exception falls back to known application tool-failure classification', async () => {
  const original = flightSearchTool.execute;
  flightSearchTool.execute = () => { throw new Error('unclassified tool message'); };
  try {
    const model = new ScriptedModel([call('search_flights', input), call('set_model_response', { recordIds: [] })]);
    const outcome = await runFlightResearchDetailed(input, { model });
    assert.equal(outcome.result.code, 'TOOL_EXECUTION_FAILED');
    assert.deepEqual([outcome.classification.category, outcome.classification.retryability], ['TOOL_EXECUTION', 'non_retryable']);
  } finally {
    flightSearchTool.execute = original;
  }
});

test('one detailed execution exposes classification even when debug diagnostics are off', async () => {
  const prior = process.env.TRAVEL_RESEARCH_DEBUG;
  const originalError = console.error;
  const logs = [];
  delete process.env.TRAVEL_RESEARCH_DEBUG;
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const outcome = await runFlightResearchDetailed(input, {
      model: new ScriptedModel([new ApiError({ status: 400, message: 'private' })]),
    });
    assert.equal(outcome.classification.httpStatus, 400);
    assert.equal(outcome.classification.retryability, 'non_retryable');
    assert.deepEqual(logs, []);
  } finally {
    console.error = originalError;
    if (prior === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
    else process.env.TRAVEL_RESEARCH_DEBUG = prior;
  }
});

test('per-execution plugin state is isolated across concurrent structured research calls', async () => {
  const [failed, successful] = await Promise.all([
    runFlightResearchDetailed(input, { model: new ScriptedModel([new ApiError({ status: 503, message: 'safe' })]) }),
    runFlightResearchDetailed(input, {
      model: new ScriptedModel([
        call('search_flights', input),
        call('set_model_response', { recordIds: ['FL-KOC-GOA-001', 'FL-KOC-GOA-002', 'FL-KOC-GOA-005'] }),
      ]),
    }),
  ]);
  assert.equal(failed.classification.httpStatus, 503);
  assert.equal(successful.result.status, 'success');
  assert.equal(successful.classification, undefined);
});

test('ambiguous multiple plugin errors cannot be reused as one event’s original cause', async () => {
  const plugin = new ResearchErrorCapturePlugin();
  const params = { callbackContext: { invocationId: 'same-invocation' }, llmRequest: {} };
  assert.equal(await plugin.onModelErrorCallback({ ...params, error: new ApiError({ status: 503, message: 'a' }) }), undefined);
  assert.equal(await plugin.onModelErrorCallback({ ...params, error: new ApiError({ status: 401, message: 'b' }) }), undefined);
  assert.equal(plugin.getModelFailure('same-invocation'), undefined);
});

test('plugin bookkeeping failure still returns undefined and cannot replace the original ADK failure', async () => {
  const plugin = new ResearchErrorCapturePlugin();
  const callbackContext = Object.defineProperty({}, 'invocationId', { get() { throw new Error('private context failure'); } });
  const result = await plugin.onModelErrorCallback({
    callbackContext,
    llmRequest: {},
    error: new ApiError({ status: 503, message: 'original provider failure' }),
  });
  assert.equal(result, undefined);
});

test('Runner close rejection still rejects and is not converted into a research result', async () => {
  const originalClose = Runner.prototype.close;
  Runner.prototype.close = async function close() { throw new Error('runner close failure'); };
  try {
    await assert.rejects(
      runFlightResearch(input, {
        model: new ScriptedModel([
          call('search_flights', input),
          call('set_model_response', { recordIds: ['FL-KOC-GOA-001', 'FL-KOC-GOA-002', 'FL-KOC-GOA-005'] }),
        ]),
      }),
      /runner close failure/,
    );
  } finally {
    Runner.prototype.close = originalClose;
  }
});
