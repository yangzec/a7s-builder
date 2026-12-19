---
type: feat
bump: minor
---

Builders can send standard Commerce text generation to a self-hosted Sub2API deployment through its OpenAI-compatible chat endpoint.

Set `media.textProvider` to `sub2api`, plus `media.sub2apiModel` and `media.sub2apiBaseUrl`, and supply `SUB2API_API_KEY`. Owner Studio and paid acceptance mode still require BF16.ai. Image, video, and speech stay on the existing multimodal provider.
