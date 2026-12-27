Implement transcoding discovery and quality selection.

Discovery:
- Prefer Navidrome GET /api/transcoding only when Navidrome native authorization
  is available. Parse targetFormat and defaultBitRate; never display, execute,
  or send the server's FFmpeg command to the UI.
- Otherwise call getOpenSubsonicExtensions and require the "transcoding"
  extension before probing getTranscodeDecision.
- Fetch a sample song, then probe opus, mp3, aac, ogg, and flac16. Accept a
  codec only when canTranscode is true and transcodeStream.container matches.
- Record reported bitrate and server-default information. Discovery is
  server/account scoped and refreshable.
- Represent checking, ready-with-profiles, no-compatible-profiles, and
  unsupported/unavailable distinctly. A positive probe does not guarantee
  every track can be transcoded.

Quality UI:
- Always offer Original, described as “plays the source as stored; may be lossy.”
- Offer CD FLAC only when flac16 is discovered; describe it as stereo 16-bit,
  44.1 kHz.
- Render only discovered lossy profiles and mark the server default.
- Recommend Opus 96 kbps for mobile/data-conscious use only if the server and
  playback stack support it. Otherwise use the discovered server default.
- Don’t hardcode the desktop’s internal quality keys. Store a stable
  format/rate profile identifier per server/account.

Playback:
- Use the normal authenticated Subsonic stream endpoint with song id and the
  selected format/maxBitRate parameters.
- Check the response status and MIME type; handle per-track transcode failures
  with a clear retry/fallback path.
- Keep original playback available when transcoding discovery fails.
- Key offline cache entries by account, song, and selected profile so
  different transcodes cannot overwrite each other.

Test Navidrome native discovery, OpenSubsonic extension discovery, servers
without the extension, no compatible profiles, redacted Navidrome profile
commands, bitrate-variable profiles, profile refresh/removal, and a track whose
transcode fails after successful discovery.
