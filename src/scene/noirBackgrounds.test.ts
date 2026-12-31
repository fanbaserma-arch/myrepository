import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getNoirRoomMeta,
  NOIR_ROOM_IDS,
  pickNoirRoomForBeat,
  shouldDesaturateBeat,
} from './noirBackgrounds';

test('pickNoirRoomForBeat maps every narrative context to all 7 architectural noir rooms', () => {
  assert.equal(NOIR_ROOM_IDS.length, 7);

  assert.equal(pickNoirRoomForBeat({ say: 'Scrolling on the couch at night', poses: ['scroll_phone'], beatIndex: 0 }), 'living_room_couch');
  assert.equal(pickNoirRoomForBeat({ say: 'Lying alone in bed staring at the window moon', beatIndex: 1 }), 'bedroom_night');
  assert.equal(pickNoirRoomForBeat({ say: 'Watching people leave through the gate', beatIndex: 2 }), 'courtyard_gate');
  assert.equal(pickNoirRoomForBeat({ say: 'We ignore dinner at the table with family', beatIndex: 3 }), 'dining_room');
  assert.equal(pickNoirRoomForBeat({ say: 'Laughing with friends on the patio', scenicAction: 'table_group', beatIndex: 4 }), 'cafe_patio');
  assert.equal(pickNoirRoomForBeat({ say: 'Chasing everyone who walked away down the alley', beatIndex: 5 }), 'night_alley');
  assert.equal(pickNoirRoomForBeat({ say: 'Share coffee with someone who stays beside you', beatIndex: 6 }), 'street_cafe');
});

test('pickNoirRoomForBeat preserves explicit roomSetting and avoids consecutive duplicate fallbacks', () => {
  for (const room of NOIR_ROOM_IDS) {
    assert.equal(pickNoirRoomForBeat({ roomSetting: room, say: 'unrelated text', beatIndex: 0 }), room);
  }

  let prev: (typeof NOIR_ROOM_IDS)[number] | null = null;
  for (let i = 0; i < 10; i++) {
    const next = pickNoirRoomForBeat({ say: 'abstract idea', beatIndex: i, prevRoom: prev });
    assert.notEqual(next, prev, `Fallback room must change on beat ${i}`);
    prev = next;
  }
});

test('shouldDesaturateBeat triggers only on late turning-point loss beats and never on opening or closing', () => {
  const total = 8;
  assert.equal(shouldDesaturateBeat('You end up losing the people still there', 'wrong', 0, total), false);
  assert.equal(shouldDesaturateBeat('You end up losing the people still there', 'wrong', 1, total), false);
  assert.equal(shouldDesaturateBeat('You end up losing the people still there', 'wrong', 5, total), true);
  assert.equal(shouldDesaturateBeat('You end up losing the people still there', 'none', 6, total), true);
  assert.equal(shouldDesaturateBeat('Stay close to those beside you', 'none', 6, total), false);
  assert.equal(shouldDesaturateBeat('You end up losing the people still there', 'wrong', 7, total), false);
});

test('getNoirRoomMeta exposes valid light anchors for every noir room in 9:16 and 16:9', () => {
  for (const room of NOIR_ROOM_IDS) {
    const vert = getNoirRoomMeta(room, 1080, 1920, 1460);
    assert.equal(vert.id, room);
    assert.ok(vert.lightAnchors.length >= 1);
    for (const a of vert.lightAnchors) {
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && a.radius > 0 && a.intensity > 0);
    }

    const horiz = getNoirRoomMeta(room, 1920, 1080, 840);
    assert.equal(horiz.id, room);
    assert.ok(horiz.lightAnchors.length >= 1);
  }
});
