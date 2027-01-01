import {
  describeOutputs,
  describeSnapshot,
  type AudioOutput,
} from '../src/utils/audioOutputs';

const speaker: AudioOutput = { id: 1, kind: 'speaker', name: 'Pixel' };
const headphones = {
  name: 'Buds',
  address: 'AA:BB',
  connected: true,
  active: true,
};

it('prefers the selected media output over a connected Bluetooth profile', () => {
  const result = describeOutputs(
    [speaker, { id: 2, kind: 'usb', name: 'DAC', selected: true }],
    [headphones],
  );
  expect(result.current?.name).toBe('DAC');
});

it('merges the connected Bluetooth route with a same-name connected device', () => {
  const other = {
    ...headphones,
    address: 'CC:DD',
    active: true,
    connected: true,
  };
  const result = describeOutputs(
    [
      {
        id: 2,
        kind: 'bluetooth',
        name: 'Headset',
        address: 'aa:bb',
        selected: true,
      },
    ],
    [other, headphones],
  );
  expect(result.current?.name).toBe('Buds');
  expect(result.routes.map(route => route.address)).toEqual(['AA:BB', 'CC:DD']);
});

it('matches a connected device by name when Android redacts the address', () => {
  expect(
    describeOutputs(
      [
        {
          id: 3,
          kind: 'bluetooth',
          name: 'Buds',
          address: '02:00:00:00:00:00',
        },
      ],
      [headphones],
    ).routes,
  ).toHaveLength(1);
});

it('handles older systems without route selection information', () => {
  expect(describeOutputs([speaker], []).current?.name).toBe('This phone');
  expect(describeOutputs([speaker], [headphones]).current).toBeUndefined();
  expect(
    describeOutputs([{ ...speaker, selected: false }], [headphones]).current,
  ).toBeUndefined();
});

it('labels wired outputs even if Android reports the phone model', () => {
  expect(
    describeOutputs([{ ...speaker, kind: 'wired', selected: true }], []).current
      ?.name,
  ).toBe('Wired headphones');
});

it('keeps the active route from older Android snapshots', () => {
  expect(describeSnapshot([speaker])).toEqual(describeOutputs([speaker], []));
});

it('preserves connected devices in the current snapshot format', () => {
  expect(
    describeSnapshot({ outputs: [speaker], connected: [headphones] }),
  ).toEqual(describeOutputs([speaker], [headphones]));
});

it('handles missing snapshot lists', () => {
  expect(describeSnapshot({}).routes).toEqual([]);
});
