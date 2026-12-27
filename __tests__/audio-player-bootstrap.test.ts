import { createAudioPlayer } from '@dablulite/rn-audio-stream';
import { getOrCreatePlayer } from '../src/contexts/audio-player-bootstrap';

jest.mock('@dablulite/rn-audio-stream', () => ({
  createAudioPlayer: jest.fn().mockResolvedValue({}),
}));

it('disables the package cache so Sonder downloads are accepted during offline playback', async () => {
  await getOrCreatePlayer();

  expect(createAudioPlayer).toHaveBeenCalledWith(
    expect.objectContaining({ cache: { enabled: false } }),
    expect.anything(),
  );
});
