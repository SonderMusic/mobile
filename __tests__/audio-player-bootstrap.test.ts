import { saveEnhancementSettings } from '../src/utils/audioEnhancement';
import { createAudioPlayer } from '@dablulite/rn-audio-stream';
import { getOrCreatePlayer } from '../src/contexts/audio-player-bootstrap';

jest.mock('@dablulite/rn-audio-stream', () => ({
  isAudioEnhancementAvailable: () => true,
  createAudioPlayer: jest.fn().mockResolvedValue({}),
}));

it('disables the package cache so Sonder downloads are accepted during offline playback', async () => {
  await getOrCreatePlayer();

  expect(createAudioPlayer).toHaveBeenCalledWith(
    expect.objectContaining({ cache: { enabled: false } }),
    expect.anything(),
  );
});


it('restores the saved mode and bit-perfect bypass before playback starts', async () => {
  delete (globalThis as any).__SONDER_AUDIO_PLAYER_STORE__;
  saveEnhancementSettings({
    enhancementEnabled: true,
    enhancementMode: 'subtle',
    bitPerfectEnabled: true,
  });
  await getOrCreatePlayer();
  expect(createAudioPlayer).toHaveBeenLastCalledWith(
    expect.objectContaining({
      audioEnhancement: { enabled: true, mode: 'subtle', lossyOnly: true, bitPerfect: true },
    }),
    expect.anything(),
  );
});
