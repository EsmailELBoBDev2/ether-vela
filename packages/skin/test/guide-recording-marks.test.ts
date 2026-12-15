import { expect, test } from 'bun:test';
import type { RecordingMark } from '@vela/core';
import { recordingMarkSelection } from '../src/widgets/guide/recording-marks';

test('recording marks update only the row that contains the programme', () => {
  const firstRow = recordingMarkSelection([{ id: 'first' }]);
  const secondRow = recordingMarkSelection([{ id: 'second' }]);
  const marks = new Map<string, RecordingMark>([['first', 'scheduled']]);
  const first = firstRow(marks);
  expect(first?.get('first')).toBe('scheduled');
  expect(secondRow(marks)).toBeUndefined();

  const another = new Map<string, RecordingMark>([...marks, ['second', 'recording']]);
  expect(firstRow(another)).toBe(first);
  const second = secondRow(another);
  expect(second?.get('second')).toBe('recording');

  const cancelled = new Map<string, RecordingMark>([['second', 'recording']]);
  expect(firstRow(cancelled)).toBeUndefined();
  expect(secondRow(cancelled)).toBe(second);
  expect(secondRow(new Map())).toBeUndefined();
});
