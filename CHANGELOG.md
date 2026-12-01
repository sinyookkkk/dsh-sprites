# Changelog

## 0.1.0

First release.

- Registers two skills (`h3-game-sprites`, `h3-video`) and three native tools
  (`sprite_cut`, `build_atlas`, `sprite_still`) for DeepSeek Harness.
- `sprite_cut` cuts chroma-keyed video into transparent frames and returns the
  report's quality metrics (`worst_bg_purity`, `loop_diff`, `baseline_drift_px`)
  together with absolute artifact paths.
- `build_atlas` scales every move against one reference, so a crouch stays
  shorter than an idle instead of being normalized frame by frame.
- `sprite_still` is the only paid path; without `OPENROUTER_API_KEY` it returns a
  readable error instead of attempting a request.
- The three Python scripts and the regression GIF come from
  `gary149/h3-game-sprites` at `d1295576` (MIT). The `h3-video` companion was
  written for this bundle from the OpenRouter documentation.
- CI runs on Linux and Windows and installs FFmpeg, Python 3.12, Pillow and
  NumPy before the local regression. The test needs no API key.
