import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractEdgeFunctionErrorMessage,
  formatDirectAnalysisBanner,
  isMissingEdgeFunctionError,
} from './youtubeAnalysisEdge';

test('isMissingEdgeFunctionError detects 404 and FunctionsFetchError without masking HTTP 400 config errors', () => {
  assert.equal(
    isMissingEdgeFunctionError({
      name: 'FunctionsFetchError',
      message: 'Failed to send a request to the Edge Function',
    }),
    true,
  );
  assert.equal(
    isMissingEdgeFunctionError({
      name: 'FunctionsHttpError',
      context: { status: 404 },
      message: 'Edge Function returned a non-2xx status code',
    }),
    true,
  );
  assert.equal(
    isMissingEdgeFunctionError({
      name: 'FunctionsHttpError',
      context: { status: 400 },
      message: 'Edge Function returned a non-2xx status code',
    }),
    false,
  );
});

test('extractEdgeFunctionErrorMessage reads JSON error from Response context or data payload', async () => {
  const fromContext = await extractEdgeFunctionErrorMessage({
    context: {
      json: async () => ({ error: 'YouTube secrets ontbreken.' }),
    },
    message: 'Fallback message',
  });
  assert.equal(fromContext, 'YouTube secrets ontbreken.');

  const fromData = await extractEdgeFunctionErrorMessage(null, { error: 'Direct error' });
  assert.equal(fromData, 'Direct error');
});

test('formatDirectAnalysisBanner produces crisp Dutch feedback', () => {
  assert.match(
    formatDirectAnalysisBanner({ count: 14, apvCount: 12, curveCount: 8 }),
    /14 Shorts \(12 met APV, 8 met retentiecurve\)/,
  );
  assert.match(
    formatDirectAnalysisBanner({ count: 3, apvCount: 0, curveCount: 0 }),
    /nog geen APV-cijfers klaar/,
  );
  assert.match(
    formatDirectAnalysisBanner({
      count: 7,
      apvCount: 0,
      curveCount: 0,
      analyticsWarning: 'YouTube Analytics HTTP 403: Insufficient Permission',
    }),
    /HTTP 403: Insufficient Permission/,
  );
});
