import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COUNTER_SAMPLE,
  DELIVERY_SAMPLE,
  REEL_DURATION_FRAMES,
  REEL_FPS,
  SILOED_URL,
  STORY_SCENES,
  sceneIndexForFrame,
} from '../src/landing/story-data.ts';

test('STORY_SCENES covers the full Remotion timeline continuously', () => {
  assert.equal(REEL_FPS, 30);
  assert.equal(STORY_SCENES.length, 3);
  assert.equal(STORY_SCENES[0].startFrame, 0);
  const last = STORY_SCENES[STORY_SCENES.length - 1];
  assert.equal(last.startFrame + last.durationFrames, REEL_DURATION_FRAMES);
  STORY_SCENES.forEach((scene, index) => {
    assert.ok(
      scene.settledFrame > scene.startFrame && scene.settledFrame < scene.startFrame + scene.durationFrames,
      `Scene ${scene.id} settledFrame must fall inside its visible range`,
    );
    assert.equal(sceneIndexForFrame(scene.settledFrame), index);
  });
  for (let index = 1; index < STORY_SCENES.length; index += 1) {
    const prev = STORY_SCENES[index - 1];
    assert.equal(STORY_SCENES[index].startFrame, prev.startFrame + prev.durationFrames);
  }
});

test('sceneIndexForFrame maps boundary and out-of-range frames to the right scene', () => {
  assert.equal(sceneIndexForFrame(-10), 0);
  assert.equal(sceneIndexForFrame(0), 0);
  assert.equal(sceneIndexForFrame(STORY_SCENES[1].startFrame - 1), 0);
  assert.equal(sceneIndexForFrame(STORY_SCENES[1].startFrame), 1);
  assert.equal(sceneIndexForFrame(STORY_SCENES[2].startFrame), 2);
  assert.equal(sceneIndexForFrame(REEL_DURATION_FRAMES + 50), 2);
});

test('public story data links to Siloed and contains zero client names or tool jargon', () => {
  assert.equal(SILOED_URL, 'https://siloed-app.pages.dev');
  const serialized = JSON.stringify({ DELIVERY_SAMPLE, COUNTER_SAMPLE, STORY_SCENES });
  const forbidden = [
    /\bfung\b/i,
    /\bctg\b/i,
    /\bfg-\d/i,
    /\bthree\.?js\b/i,
    /\bremotion\b/i,
    /\bimpeccable\b/i,
    /\bwebgl\b/i,
    /\bpostgres/i,
    /\bvercel\b/i,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(serialized, pattern, `Public landing copy matched forbidden pattern ${pattern}`);
  }
});
