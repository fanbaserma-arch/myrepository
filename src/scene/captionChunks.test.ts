import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBeatFallbackWords,
  findActiveCaptionChunk,
  groupCaptionChunks,
} from './captionChunks';
import { WhisperWord } from './types';

test('groupCaptionChunks caps chunks at 5 words and balances 6 words into 3+3', () => {
  const words: WhisperWord[] = [
    { word: "Don't", start: 0.0, end: 0.25 },
    { word: 'ever', start: 0.25, end: 0.45 },
    { word: 'back', start: 0.45, end: 0.7 },
    { word: 'down', start: 0.7, end: 0.95 },
    { word: 'right', start: 0.95, end: 1.15 },
    { word: 'now.', start: 1.15, end: 1.4 },
  ];
  const chunks = groupCaptionChunks(words);
  assert.equal(chunks.length, 2);
  assert.deepEqual(
    chunks[0].words.map((w) => w.word),
    ["Don't", 'ever', 'back'],
  );
  assert.deepEqual(
    chunks[1].words.map((w) => w.word),
    ['down', 'right', 'now.'],
  );
});

test('groupCaptionChunks breaks cleanly on punctuation and pauses while preserving negations', () => {
  const words: WhisperWord[] = [
    { word: 'Wait,', start: 0.0, end: 0.3 },
    { word: 'do', start: 0.3, end: 0.42 },
    { word: 'not', start: 0.42, end: 0.65 },
    { word: 'rush.', start: 0.65, end: 0.9 },
    { word: 'Never', start: 1.5, end: 1.8 },
    { word: 'beg.', start: 1.8, end: 2.1 },
  ];
  const chunks = groupCaptionChunks(words);
  assert.equal(chunks.length, 3);
  assert.deepEqual(chunks[0].words.map((w) => w.word), ['Wait,']);
  assert.deepEqual(chunks[1].words.map((w) => w.word), ['do', 'not', 'rush.']);
  assert.deepEqual(chunks[2].words.map((w) => w.word), ['Never', 'beg.']);
});

test('findActiveCaptionChunk switches active yellow word at the exact millisecond boundary', () => {
  const words: WhisperWord[] = [
    { word: "Don't", start: 0.1, end: 0.312 },
    { word: 'ever', start: 0.312, end: 0.504 },
    { word: 'back', start: 0.504, end: 0.72 },
    { word: 'down.', start: 0.72, end: 1.05 },
  ];

  // Just before word 2 starts -> word 1 active
  const s1 = findActiveCaptionChunk(words, 0.3119);
  assert.ok(s1);
  assert.equal(s1.activeWord, "Don't");
  assert.deepEqual(
    s1.words.map((w) => w.active),
    [true, false, false, false],
  );

  // Exact millisecond word 2 starts -> word 2 active immediately
  const s2 = findActiveCaptionChunk(words, 0.312);
  assert.ok(s2);
  assert.equal(s2.activeWord, 'ever');
  assert.deepEqual(
    s2.words.map((w) => w.active),
    [false, true, false, false],
  );

  // Word 4 active
  const s4 = findActiveCaptionChunk(words, 0.72);
  assert.ok(s4);
  assert.equal(s4.activeWord, 'down.');
  assert.deepEqual(
    s4.words.map((w) => w.active),
    [false, false, false, true],
  );

  // Hidden before start and after end
  assert.equal(findActiveCaptionChunk(words, 0.099), null);
  assert.equal(findActiveCaptionChunk(words, 1.25), null);
});

test('buildBeatFallbackWords preserves every word with monotonic exact coverage', () => {
  const words = buildBeatFallbackWords("I am not stepping back.", 2.0, 2.0);
  assert.equal(words.length, 5);
  assert.equal(words[0].start, 2.0);
  assert.equal(words[4].end, 4.0);
  assert.equal(words[2].word, 'not');
  for (let i = 1; i < words.length; i++) {
    assert.equal(words[i].start, words[i - 1].end);
  }
});
