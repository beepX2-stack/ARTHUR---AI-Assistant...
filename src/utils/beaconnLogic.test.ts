import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendOrMergeVoiceTurn,
  buildEngineeredImagePrompt,
  buildPermissionSummary,
  calculateDistanceKm,
  clampDeltaTime,
  cosineSimilarity,
  deriveChatTitle,
  extractDeepResearchOutput,
  filterLogs,
  formatVoiceTranscriptText,
  getArcadeWave,
  getAspectDimensions,
  getResolutionConstraints,
  getStylePreset,
  normalizePermissionValue,
  rankBySimilarity,
  resolveDocumentMimeType,
  sanitizeSvgMarkup,
  swapTranslationState,
  validateAuthInput,
} from './beaconnLogic';
import type { ResponseLogEntry } from '../types';

test('validateAuthInput validates login and registration rules', () => {
  assert.equal(validateAuthInput('login', 'bad-email', '123456').valid, false);
  assert.equal(validateAuthInput('login', 'user@example.com', '123').valid, false);
  assert.equal(validateAuthInput('login', 'user@example.com', 'secret12').valid, true);
  assert.equal(validateAuthInput('register', 'user@example.com', 'secret12', 'A').valid, false);
  assert.equal(validateAuthInput('register', 'user@example.com', 'secret12', 'Alex').valid, true);
});

test('deriveChatTitle trims whitespace and truncates long prompts', () => {
  assert.equal(deriveChatTitle('   '), 'New conversation');
  assert.equal(deriveChatTitle('Short prompt'), 'Short prompt');
  const long = 'Build a full stack AI application with maps and voice companion';
  const title = deriveChatTitle(long);
  assert.equal(title.endsWith('...'), true);
  assert.equal(title.length <= 42, true);
});

test('normalizePermissionValue and buildPermissionSummary compute counts', () => {
  assert.equal(normalizePermissionValue('granted'), 'granted');
  assert.equal(normalizePermissionValue('unknown'), 'pending');

  const summary = buildPermissionSummary({
    camera: 'granted',
    microphone: 'granted',
    completedAt: '2026-11-30T10:00:00.000Z',
  });
  assert.equal(summary.grantedCount, 2);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.summaryText, '2 of 2 permissions active');
});

test('filterLogs filters by category and search query', () => {
  const sampleLogs: ResponseLogEntry[] = [
    {
      id: '1',
      userId: 'u1',
      userName: 'Alex',
      userEmail: 'alex@beaconn.edu',
      category: 'chat',
      action: 'Chat Completion',
      status: 'ok',
      detail: 'Generated roadmap response',
      model: 'gemini-4-hydrogen',
      latencyMs: 420,
      timestamp: '2026-11-30T10:00:00.000Z',
    },
    {
      id: '2',
      userId: 'u1',
      userName: 'Alex',
      userEmail: 'alex@beaconn.edu',
      category: 'gps',
      action: 'Location Update',
      status: 'ok',
      detail: 'Captured San Francisco coordinates',
      timestamp: '2026-11-30T10:01:00.000Z',
    },
  ];

  assert.equal(filterLogs(sampleLogs, 'all', '').length, 2);
  assert.equal(filterLogs(sampleLogs, 'chat', '').length, 1);
  assert.equal(filterLogs(sampleLogs, 'all', 'francisco').length, 1);
  assert.equal(filterLogs(sampleLogs, 'gps', 'hydrogen').length, 0);
});

test('calculateDistanceKm calculates accurate Haversine distance', () => {
  const sf = { lat: 37.7749, lng: -122.4194 };
  const oakland = { lat: 37.8044, lng: -122.2712 };
  const dist = calculateDistanceKm(sf, oakland);
  assert.ok(dist > 12 && dist < 15);
  assert.equal(calculateDistanceKm(sf, sf), 0);
});

test('getAspectDimensions and sanitizeSvgMarkup safely normalize SVG output', () => {
  assert.deepEqual(getAspectDimensions('16:9'), { width: 960, height: 540 });
  assert.deepEqual(getAspectDimensions('1:1'), { width: 800, height: 800 });

  const dirty = '```svg\n<svg viewBox="0 0 100 100" onload="alert(1)"><script>bad()</script><rect width="100" height="100" onclick="x()"/></svg>\n```';
  const clean = sanitizeSvgMarkup(dirty);
  assert.ok(clean);
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onload'), false);
  assert.equal(clean.includes('onclick'), false);
  assert.equal(clean.includes('xmlns="http://www.w3.org/2000/svg"'), true);
});

test('cosineSimilarity and rankBySimilarity score and sort vectors accurately', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 1000), 1000);
  assert.equal(Math.round(cosineSimilarity([1, 0], [0, 1]) * 1000), 0);
  assert.equal(cosineSimilarity([], [1, 0]), 0);

  const ranked = rankBySimilarity(
    [1, 0, 0],
    [
      { item: 'orthogonal', embedding: [0, 1, 0] },
      { item: 'identical', embedding: [1, 0, 0] },
      { item: 'close', embedding: [0.8, 0.2, 0] },
    ]
  );
  assert.equal(ranked[0].item, 'identical');
  assert.equal(ranked[1].item, 'close');
  assert.equal(ranked[2].item, 'orthogonal');
  assert.ok(ranked[0].score > ranked[1].score && ranked[1].score > ranked[2].score);
});

test('getResolutionConstraints and buildEngineeredImagePrompt compute style descriptors and exact pixel constraints', () => {
  const hdWide = getResolutionConstraints('16:9', '1536px');
  assert.deepEqual(hdWide, {
    tier: '1536px',
    label: '1920×1080',
    width: 1920,
    height: 1080,
  });

  const uhdSquare = getResolutionConstraints('1:1', '2048px');
  assert.equal(uhdSquare.width, 2048);
  assert.equal(uhdSquare.height, 2048);

  const preset = getStylePreset('3D Isometric Diorama');
  assert.ok(preset.descriptor.includes('30-degree'));

  const engineered = buildEngineeredImagePrompt({
    prompt: 'Solar powered campus observatory',
    style: '3D Isometric Diorama',
    aspectRatio: '16:9',
    resolutionTier: '1536px',
  });
  assert.equal(engineered.styleName, '3D Isometric Diorama');
  assert.equal(engineered.resolution.label, '1920×1080');
  assert.equal(engineered.engineeredPrompt.includes('Solar powered campus observatory'), true);
  assert.equal(engineered.engineeredPrompt.includes('viewBox="0 0 1920 1080"'), true);
  assert.equal(engineered.engineeredPrompt.includes('30-degree orthographic isometric'), true);
});

test('appendOrMergeVoiceTurn merges streaming fragments and formats full transcript cleanly', () => {
  let turns = appendOrMergeVoiceTurn([], 'user', 'Hello', {
    timestamp: '2026-12-05T10:00:00.000Z',
    id: 'u1',
  });
  turns = appendOrMergeVoiceTurn(turns, 'user', ' Beaconn', {
    timestamp: '2026-12-05T10:00:01.000Z',
  });
  assert.equal(turns.length, 1);
  assert.equal(turns[0].text, 'Hello Beaconn');

  turns = appendOrMergeVoiceTurn(turns, 'assistant', 'Hi there!', {
    timestamp: '2026-12-05T10:00:02.000Z',
    id: 'a1',
  });
  turns = appendOrMergeVoiceTurn(turns, 'user', 'New question', {
    mergeWithLast: false,
    timestamp: '2026-12-05T10:00:05.000Z',
    id: 'u2',
  });
  assert.equal(turns.length, 3);

  const formatted = formatVoiceTranscriptText(turns);
  assert.equal(formatted.includes('[10:00:00] You: Hello Beaconn'), true);
  assert.equal(
    formatted.includes('[10:00:02] Arthur-Personal AI Assistant: Hi there!'),
    true
  );
  assert.equal(formatted.includes('[10:00:05] You: New question'), true);
});

test('swapTranslationState swaps explicit and auto-detected language pairs cleanly', () => {
  const swapped = swapTranslationState({
    sourceLang: 'sv',
    targetLang: 'en',
    sourceText: 'Hej världen',
    translatedText: 'Hello world',
  });
  assert.deepEqual(swapped, {
    sourceLang: 'en',
    targetLang: 'sv',
    sourceText: 'Hello world',
    translatedText: 'Hej världen',
  });

  const fromAuto = swapTranslationState({
    sourceLang: 'auto',
    targetLang: 'en',
    sourceText: 'Bonjour',
    translatedText: 'Hello',
    detectedLang: 'French',
  });
  assert.equal(fromAuto.sourceLang, 'en');
  assert.equal(fromAuto.targetLang, 'fr');
  assert.equal(fromAuto.sourceText, 'Hello');
});

test('resolveDocumentMimeType maps office and text extensions reliably when browser omits type', () => {
  assert.equal(
    resolveDocumentMimeType('quarterly-report.docx', ''),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(
    resolveDocumentMimeType('metrics.xlsx', 'application/octet-stream'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.equal(resolveDocumentMimeType('notes.csv', ''), 'text/csv');
  assert.equal(
    resolveDocumentMimeType('deck.pptx', ''),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
  assert.equal(resolveDocumentMimeType('paper.pdf', 'application/pdf'), 'application/pdf');
});

test('extractDeepResearchOutput aggregates all model_output steps, thoughts, queries, and citations', () => {
  const parsed = extractDeepResearchOutput([
    {
      type: 'thought',
      summary: [{ type: 'text', text: 'Planning TPU timeline comparison' }],
    },
    {
      type: 'google_search_call',
      arguments: { queries: ['Google TPU v5p specs', 'TPU Ironwood architecture'] },
    },
    {
      type: 'model_output',
      content: [
        {
          type: 'text',
          text: '# Executive Summary\n\nSection 1 from [TPU Docs](https://cloud.google.com/tpu).\n\n',
        },
      ],
    },
    {
      type: 'model_output',
      content: [{ type: 'text', text: '## Findings\n\nSection 2 details.' }],
    },
  ]);

  assert.equal(parsed.thoughts.length, 1);
  assert.equal(parsed.thoughts[0], 'Planning TPU timeline comparison');
  assert.deepEqual(parsed.searches, ['Google TPU v5p specs', 'TPU Ironwood architecture']);
  assert.equal(parsed.reportText.includes('Section 1'), true);
  assert.equal(parsed.reportText.includes('Section 2 details.'), true);
  assert.deepEqual(parsed.urls, [{ title: 'TPU Docs', url: 'https://cloud.google.com/tpu' }]);
});

test('clampDeltaTime and getArcadeWave keep simulation timing bounded and wave progression deterministic', () => {
  assert.equal(clampDeltaTime(0.016), 0.016);
  assert.equal(clampDeltaTime(1.4), 0.05);
  assert.equal(clampDeltaTime(-0.5), 0);
  assert.equal(getArcadeWave(0), 1);
  assert.equal(getArcadeWave(799), 1);
  assert.equal(getArcadeWave(800), 2);
  assert.equal(getArcadeWave(2400), 4);
});

import {
  FRIEND_PROFILE_TEXT,
  MENTOR_PROFILE_TEXT,
  OWNER_PROFILE_LINES,
  PERSONAL_OWNER_CONTEXT,
  computeRetryDelayMs,
  isFriendInfoTopic,
  isMentorInfoTopic,
  isPersonalInfoTopic,
} from './beaconnLogic';

test('isPersonalInfoTopic matches owner, location, designation, and email related prompts', () => {
  assert.equal(isPersonalInfoTopic('Who is your owner?'), true);
  assert.equal(isPersonalInfoTopic('Tell me about Akshay Lohani'), true);
  assert.equal(isPersonalInfoTopic('What is the owner location in Raj Nagar?'), true);
  assert.equal(isPersonalInfoTopic('What is your designation?'), true);
  assert.equal(isPersonalInfoTopic('What is your email address?'), true);
  assert.equal(isPersonalInfoTopic('Explain binary search trees in TypeScript'), false);
  assert.equal(OWNER_PROFILE_LINES.length, 4);
  assert.equal(OWNER_PROFILE_LINES[0], '1. Owner-Akshay Lohani');
  assert.equal(OWNER_PROFILE_LINES[1], '2. Location-Raj Nagar, Palam Colony');
  assert.equal(OWNER_PROFILE_LINES[2], '3. E-Mail-lohaniakshay003@gmail.com');
  assert.equal(OWNER_PROFILE_LINES[3], '4. Designation-Student Developer');
});

test('isMentorInfoTopic matches Ved Vrutt and robotics teacher prompts in context', () => {
  assert.equal(isMentorInfoTopic('Tell me about Ved Vrutt'), true);
  assert.equal(isMentorInfoTopic('Who is the robotics teacher?'), true);
  assert.equal(isMentorInfoTopic('Who is the mentor guiding the class?'), true);
  assert.equal(isMentorInfoTopic('Explain how a rocket works'), false);
  assert.equal(isMentorInfoTopic('Calculate the area of a circle'), false);
  assert.equal(MENTOR_PROFILE_TEXT, 'Ved Vrutt is Akshay Lohani’s mentor. His designation is Robotics Teacher.');
  assert.equal(PERSONAL_OWNER_CONTEXT.includes(MENTOR_PROFILE_TEXT), true);
});

test("isFriendInfoTopic matches owner's friend and Master Reyansh prompts and includes full bio in context", () => {
  assert.equal(isFriendInfoTopic("Who is the owner's friend?"), true);
  assert.equal(isFriendInfoTopic('Tell me about Master Reyansh'), true);
  assert.equal(isFriendInfoTopic('Who helped Akshay with the robot AI project?'), true);
  assert.equal(isFriendInfoTopic('Write a haiku about autumn'), false);
  assert.equal(FRIEND_PROFILE_TEXT.startsWith('Master Reyansh-Akshay’s dependable friend'), true);
  assert.equal(
    FRIEND_PROFILE_TEXT.endsWith('smoothly calibrate the robot’s physical sensors.'),
    true
  );
  assert.equal(PERSONAL_OWNER_CONTEXT.includes(FRIEND_PROFILE_TEXT), true);
});

test('computeRetryDelayMs produces bounded exponential backoff delays', () => {
  assert.equal(computeRetryDelayMs(0, 500), 500);
  assert.equal(computeRetryDelayMs(1, 500), 1000);
  assert.equal(computeRetryDelayMs(2, 500), 2000);
  assert.equal(computeRetryDelayMs(10, 500), 8000);
});
