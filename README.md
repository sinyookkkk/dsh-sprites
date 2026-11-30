# dsh-sprites

Cut chroma-keyed video into transparent game sprites and build an atlas at a
shared scale. The DSH bundle registers `h3-game-sprites`, `h3-video`,
`sprite_cut`, `build_atlas` and `sprite_still`.

Install the local directory through DSH's Plugins panel or
`plugin_manager install_bundle`. See [setup and tool examples](docs/DETAIL.md).

The sprite workflow, three Python scripts and regression GIF are adapted from
[gary149/h3-game-sprites](https://github.com/gary149/h3-game-sprites/tree/d1295576a3debe364d7d8a6023cfc7a9835e6522)
under the [upstream MIT license](UPSTREAM-LICENSE.md). The `h3-video` companion
was written for this bundle from the OpenRouter documentation.
