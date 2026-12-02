import test from 'node:test';
import assert from 'node:assert/strict';
import { VENUE_SONGS, songFor } from '../src/date/venue-music.js';

test('each venue has a distinct, deterministic soundtrack profile', () => {
  for (const id of ['picnic', 'sushi', 'bistro', 'bar']) {
    const song = songFor(id);
    assert.equal(song, VENUE_SONGS[id]);
    assert.ok(song.tempo > 60 && song.tempo < 140);
    assert.ok(song.scale.length >= 5);
    assert.ok(song.progression.length >= 4);
    assert.ok(song.pattern.length === 16);
  }
  assert.notEqual(songFor('picnic').tempo, songFor('sushi').tempo);
  assert.notEqual(songFor('bistro').color, songFor('bar').color);
});

test('unknown venues fall back to the bistro song without throwing', () => {
  assert.equal(songFor('unknown'), VENUE_SONGS.bistro);
});
