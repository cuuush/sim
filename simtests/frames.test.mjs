import test from 'node:test';
import assert from 'node:assert/strict';
import { ackFrame, dataFrame, MAX_FRAME_BYTES, positionFrame, textFrame } from '../web/frames.mjs';
import { modem } from '../web/rf.mjs';
import { defaults } from '../web/scene.mjs';

// Frozen mesh_pb2.Data.SerializeToString() fixtures from meshtastic 2.7.11.
// The 16-byte radio header is external to Data. Keep the Node suite usable
// on a machine without the Python package or firmware checkout.
const frame = (hex) => 16 + Buffer.from(hex, 'hex').length;

test('plain and direct messages use the UTF-8 length and the encoded Data envelope', () => {
  assert.equal(textFrame(''), frame('08014801'));
  assert.equal(textFrame('A'), frame('08011201414801'));
  const message = '🌲 See you at Ranch!';
  const plain = frame('08011216f09f8cb22053656520796f752061742052616e6368214801');
  assert.equal(textFrame(message), plain);
  assert.equal(textFrame(message, true), plain + 12);
  assert.equal(textFrame('x'.repeat(38)), 60);
  assert.equal(textFrame('x'.repeat(38), true), 72);
  assert.equal(textFrame('x'.repeat(127)), 149);
  assert.equal(textFrame('x'.repeat(128)), 151);
});

test('oversized drafts stay measurable across the 255-byte LoRa frame boundary', () => {
  assert.equal(MAX_FRAME_BYTES, 255);
  for (const dm of [false, true]) {
    const fits = '🌲'.repeat(dm ? 55 : 58);
    assert.equal(textFrame(fits, dm), MAX_FRAME_BYTES);
    assert.equal(textFrame(fits + '!', dm), MAX_FRAME_BYTES + 1);
  }
});

test('an explicit zero bitfield still occupies its tag and value', () => {
  assert.equal(dataFrame(1, { bitfield: null }), frame('0801120141'));
  assert.equal(dataFrame(1, { bitfield: 0 }), frame('08011201414800'));
  assert.equal(dataFrame(1, { bitfield: 128 }), frame('0801120141488001'));
  assert.throws(() => dataFrame(-1), RangeError);
  assert.throws(() => dataFrame(1, { bitfield: Infinity }), RangeError);
});

test('GNSS field selection changes both frame size and MediumFast airtime', () => {
  // Position with altitude 220, valid time, internal GPS, 10 satellites
  // and precision 19. Full adds PDOP=150, ground_speed=4, ground_track=9000000.
  const compact = frame('0803121a0d6019ef1915808286cc18dc012540095868280298010ab801134801');
  const full = frame(
    '080312250d6019ef1915808286cc18dc012540095868280258960178048001c0a8a50498010ab801134801',
  );
  assert.equal(positionFrame(), 48);
  assert.equal(positionFrame('compact'), compact);
  assert.equal(positionFrame('full'), full);
  assert.equal(full, 59);
  assert.throws(() => positionFrame('unknown'), RangeError);
  const m = modem({ ...defaults, preset: 'MediumFast' });
  assert.equal(Math.round(m.air(compact) * 1e6), 170496);
  assert.equal(Math.round(m.air(full) * 1e6), 201216);
});

test('a proof and the optional fallback envelope have separate byte costs', () => {
  // Routing(error_reason=0) serializes to 1800. Meshtastic 2.7.11 predates
  // EF27's field 4, so the second fixture appends tag 22, length 08 and
  // eight placeholder bytes to Routing before serializing Data.
  const plain = frame('08051202180035010000004801');
  const proved = frame('0805120c18002208787878787878787835010000004801');
  assert.equal(ackFrame(false), plain);
  assert.equal(ackFrame(), proved);
  assert.equal(ackFrame(false, true), plain + 12);
  assert.equal(ackFrame(true, true), proved + 12);
  assert.deepEqual([plain, proved], [29, 39]);
});
