import { CastEngine } from '@dablulite/rn-audio-stream';
jest.mock('react-native-track-player', () => ({}));

const mockEvents: Record<string, (...args: any[]) => any> = {};
const mockEnd = jest.fn();
jest.mock('react-native-google-cast', () => {
  const listen = (event: string) => (fn: (...args: any[]) => void) => {
    mockEvents[event] = fn;
    return { remove: jest.fn() };
  };
  return {
    onCastStateChanged: listen('state'),
    getSessionManager: () => ({
      onSessionStarted: listen('start'),
      onSessionResumed: listen('resume'),
      getCurrentCastSession: async () => null,
      onSessionEnded: listen('end'),
      onSessionStartFailed: listen('failed'),
      endCurrentSession: mockEnd,
    }),
  };
});

const loadMedia = jest.fn();
const session = {
  getCastDevice: async () => ({ deviceId: 'tv', friendlyName: 'Living room' }),
  client: {
    loadMedia,
    onMediaStatusUpdated: (cb: () => void) => {
      mockEvents.status = cb;
      return { remove: jest.fn() };
    },
  },
};

it('waits for the client and hands off only once', async () => {
  const onCastStateChange = jest.fn();
  const engine = new CastEngine({ onCastStateChange });
  mockEvents.state('connected');
  expect(onCastStateChange).not.toHaveBeenCalled();
  await mockEvents.start(session);
  mockEvents.state('connected');
  expect(onCastStateChange).toHaveBeenCalledTimes(1);
  expect(engine.connectedDevice?.name).toBe('Living room');
  engine.destroy();
});

it('loads receiver-readable queue items and retains the track identity', async () => {
  const engine = new CastEngine();
  await mockEvents.start(session);
  const url = 'https://server.example/rest/stream?id=2';
  await engine.loadQueue(
    [
      { id: '1', title: 'Local', url: 'file:///local.mp3' },
      {
        id: '2',
        title: 'Song',
        url: 'file:///download.mp3',
        metadata: { castUrl: url },
      },
    ],
    1,
    23,
    'all',
  );
  const { queueData } = loadMedia.mock.calls[0][0];
  expect(queueData).toMatchObject({
    name: 'Sonder',
    startIndex: 0,
    startTime: 23,
    repeatMode: 'all',
  });
  expect(queueData.items).toHaveLength(1);
  const { mediaInfo } = queueData.items[0];
  expect(mediaInfo).toMatchObject({
    contentId: url,
    contentUrl: url,
    metadata: { title: 'Song' },
    customData: { trackId: '2' },
  });
  engine.onTrackChange = jest.fn();
  mockEvents.status({ mediaInfo, playerState: 'playing' });
  expect(engine.onTrackChange).toHaveBeenCalledWith('2');
  engine.destroy();
});

it('waits for local queue restoration after stopping the receiver', async () => {
  let finish!: () => void;
  const restoring = new Promise<void>(resolve => {
    finish = resolve;
  });
  const engine = new CastEngine({
    onCastStateChange: state =>
      state === 'not_connected' ? restoring : undefined,
  });
  await mockEvents.start(session);
  const done = jest.fn();
  const ending = engine.endSession(true).then(done);
  expect(mockEnd).toHaveBeenCalledWith(true);
  mockEvents.end();
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  finish();
  await ending;
  expect(done).toHaveBeenCalled();
  engine.destroy();
});

it('reattaches a resumed session without starting the current song again', async () => {
  const onCastStateChange = jest.fn();
  const engine = new CastEngine({ onCastStateChange });
  await mockEvents.resume({ ...session, id: 'existing' });
  expect(onCastStateChange).toHaveBeenCalledWith(
    'connected',
    expect.objectContaining({ id: 'tv' }),
    true,
  );
  engine.destroy();
});
