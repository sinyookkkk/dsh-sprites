# dsh-sprites setup and tools

## Prerequisites

- DSH 0.2.3-alpha.2 and a writable session workspace.
- Python 3 with Pillow and NumPy. DSH uses `python` on Windows and `python3`
  elsewhere. Install into that interpreter or put a configured virtual
  environment outside the session workspace first on the DSH host's PATH.
  Executables are resolved from absolute PATH entries outside the workspace.
  To check on Windows, run
  `python -I -c "import PIL, numpy"`, then `ffmpeg -version`.
- `sprite_cut` needs FFmpeg on the DSH host's PATH. On Windows, install with
  `winget install --id Gyan.FFmpeg --exact` and restart DSH to pick up PATH
  changes. Local verification used FFmpeg 9.1, Python 3.12.10, Pillow 13.0.0
  and NumPy 2.5.5.
- Only paid generation needs OpenRouter. Set `OPENROUTER_API_KEY` in DSH
  credentials for `sprite_still`. The bundle forwards it only to that
  script and makes one generation request per call.

## Local workflow

Use paths within the session workspace. Create parent directories before calling
a tool. Each cut uses a new directory so stale frames from an older clip cannot
enter the atlas. If a cut fails after extraction starts, any partial files stay
in that directory for inspection. Retry in a fresh directory.

1. Call `sprite_cut` with
   `{"video":"clips/idle.mp4","out":"sprites/idle","frames":12}`.
   The response includes absolute paths and the quality summary. The motion
   sampler may return fewer unique poses than requested on some inputs.
2. Cut the remaining clips. Use `loop: true` for a repeating walk cycle.
3. Call `build_atlas` with
   `{"spritesDir":"sprites","outJson":"atlas.json","moves":["idle","crouch"],"ref":"idle","height":340}`.
   The response includes the atlas path and each move's height range.
4. Open the strip and representative atlas frames with `read_image` to check
   the silhouettes and transparency. The inherited `worst_bg_purity` equals
   1 for the binary key mask and cannot detect fringe artifacts.

For a paid still, call `sprite_still` with
`{"prompt":"Side-view original character, full body, flat magenta background","out":"idle-still"}`.
The output stem defaults to `sprite-still`. The script chooses the extension
from the returned bytes.

Run `npm test` from this bundle's directory to exercise the upstream example GIF
as MP4 and verify the atlas scale with synthetic idle and crouch clips. The
test uses local Python and FFmpeg and needs no API key.
