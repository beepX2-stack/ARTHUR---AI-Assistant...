import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAssistantProfile,
  parseAssistantAction,
  requiresActionConfirmation,
} from './assistantProfile';

test('normalizes incomplete assistant profiles to safe bounded defaults', () => {
  const profile = normalizeAssistantProfile({
    name: '  Nova  ',
    role: 'Research partner',
    systemInstructions: '  Be clear.  ',
    reasoningDepth: 'deep',
    avatarStyle: 'nebula',
    accent: 'violet',
  });

  assert.deepEqual(profile, {
    name: 'Nova',
    role: 'Research partner',
    systemInstructions: 'Be clear.',
    reasoningDepth: 'deep',
    avatarStyle: 'nebula',
    accent: 'violet',
  });
  assert.equal(normalizeAssistantProfile(null).name, 'Arthur');
});

test('parses app_action payloads into allowlisted actions and validates required fields', () => {
  assert.deepEqual(
    parseAssistantAction('call-1', 'app_action', {
      action: 'navigate',
      destination: 'research',
    }),
    { callId: 'call-1', action: 'navigate', destination: 'research' }
  );
  assert.deepEqual(
    parseAssistantAction('call-map', 'app_action', {
      action: 'navigate',
      destination: 'maps',
    }),
    { callId: 'call-map', action: 'navigate', destination: 'maps' }
  );
  assert.equal(
    parseAssistantAction('call-2', 'app_action', {
      action: 'navigate',
      destination: 'unknown',
    }),
    null
  );
  assert.deepEqual(
    parseAssistantAction('call-3', 'app_action', {
      action: 'delete_chat',
      title: '  Project Notes  ',
    }),
    { callId: 'call-3', action: 'delete_chat', title: 'Project Notes' }
  );
});

test('requires confirmation for costly or destructive actions', () => {
  const research = parseAssistantAction('call-1', 'app_action', {
    action: 'start_research',
    topic: 'Compare renewable energy storage',
  });
  const navigation = parseAssistantAction('call-2', 'app_action', {
    action: 'navigate',
    destination: 'images',
  });

  assert.ok(research);
  assert.equal(requiresActionConfirmation(research), true);
  assert.ok(navigation);
  assert.equal(requiresActionConfirmation(navigation), false);
});
