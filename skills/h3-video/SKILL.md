---
name: h3-video
description: Generate MiniMax H3 clips through OpenRouter, pin start and end images, and retrieve completed jobs for sprite extraction.
---

# Generate a MiniMax H3 clip

Use the [H3 model page](https://openrouter.ai/minimax/hailuo-3) and the
[OpenRouter video API guide](https://openrouter.ai/docs/guides/overview/multimodal/video-generation)
to check supported durations, frame pins, resolution and current price. Use an
existing local clip if one already meets the brief. Submit paid requests only
when the user requests generation and agrees to the batch size.

Write one shot per move. Describe the opening pose, the main action and the
ending pose in order, with approximate times. For sprite work, use a stationary
camera and a uniform key color. Pin the same idle still at both ends for moves
that return to idle. Use a distinct end frame for a move that finishes in a
different pose.

1. Submit `POST https://openrouter.ai/api/v1/videos` with the current H3 model
   ID (`minimax/hailuo-3`), `prompt`, and a supported `duration`. For each
   pinned image, add a `frame_images` entry with `type: "image_url"`,
   `image_url: { "url": "..." }`, and `frame_type: "first_frame"` or
   `"last_frame"`. Use the OpenRouter credential as a bearer token without
   echoing it in commands or logs.
2. Store the returned job ID with its move name. Poll the same job with
   `GET https://openrouter.ai/api/v1/videos/{id}` about every 30 seconds until
   it reports `completed`, `failed`, `cancelled` or `expired`. After an
   interruption, resume polling the saved IDs. For a batch, cap concurrent
   jobs and track each result independently.
3. Download a completed job with authenticated
   `GET https://openrouter.ai/api/v1/videos/{id}/content?index=0`. Save it
   as a local MP4 and pass it to `sprite_cut` for transparency and quality
   checks.
