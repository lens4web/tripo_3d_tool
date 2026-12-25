# Tripo V3 character & object pipeline

This public web app at https://tripo3d.lens4web.com (also available locally) turns images into 3D models or Gaussian Splats through the Tripo V3 API. Run `npm start`, then open `http://127.0.0.1:3000`. Run `npm test` for local contract, UI, i18n, and proxy tests. Live generation needs the user's Tripo API key and consumes credits; the tests do not call Tripo.

## Authoritative API documentation

- [V3 introduction](https://developers.tripo3d.ai/en/docs/introduction)
- [Models & versions](https://developers.tripo3d.ai/en/docs/models-and-versions) and [H3.5 Preview](https://developers.tripo3d.ai/en/docs/h35-model)
- [Image to image](https://developers.tripo3d.ai/en/docs/generation-image-to-image), [Image to multiview](https://developers.tripo3d.ai/en/docs/generation-image-to-multiview), [Image to splat](https://developers.tripo3d.ai/en/docs/generation-image-to-splat)
- [Image to model (H / P)](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard) and [Multiview to model (H / P)](https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/standard)
- [Retopology](https://developers.tripo3d.ai/en/docs/mesh-decimate), [3D Print Check & Repair](https://developers.tripo3d.ai/en/docs/mesh-print-autofix), [Segmentation](https://developers.tripo3d.ai/en/docs/mesh-segment)
- [Rig Check](https://developers.tripo3d.ai/en/docs/animations-rig-check), [Auto Rig](https://developers.tripo3d.ai/en/docs/animations-rig), [Animation Retarget](https://developers.tripo3d.ai/en/docs/animations-retarget)
- [Model conversion](https://developers.tripo3d.ai/en/docs/models-convert)
- [Task query](https://developers.tripo3d.ai/en/docs/task-query), [Task lifecycle](https://developers.tripo3d.ai/en/docs/task-lifecycle), [File upload](https://developers.tripo3d.ai/en/docs/files), [Billing](https://developers.tripo3d.ai/en/docs/billing), [Usage history](https://developers.tripo3d.ai/en/docs/account-usage-history)

## Project files

- `server.js`: Express 5 server with Helmet (strict CSP without inline styles), route/body/origin limits, controlled Node fetch proxy (forwarding rate-limit headers), and streamed downloads. Serves localized HTML, explicitly listed browser/brand assets, robots, sitemap, and healthz. Production requires `PUBLIC_ORIGIN` and uses a fixed Tripo upstream; `TRIPO_API_BASE` is for local tests only. Keys are submitted to `POST /api/session` and stored only in server memory, keyed by a random opaque HttpOnly cookie.
- `index.html`: interface with `data-i18n` attributes for English, Russian, Spanish, German, French, and Chinese, zero inline `style` attributes, Model Comparison modal, JSON Config modal, and Usage History modal. `app.js`: DOM interaction, client-side WebP-to-PNG upload transcoding, 429 backoff, live progress polling, and asynchronous pipeline. `pipeline.js`: shared validation, payload construction, and cost estimates. `pipeline.test.js`, `app.test.js`, `i18n.test.js`, `server.test.js`: offline tests.
- Keys are never retained in browser storage. Legacy `localStorage`/`sessionStorage` entries are deleted on load. Server sessions do not expire on a timer; Disconnect, key replacement, or process restart removes them.

## Pipeline and exact V3 fields

1. Upload JPEG/PNG (WebP is automatically transcoded to PNG in browser when supported) with `POST /v3/files`. Read `data.file_token`.
2. In `Gaussian Splat` mode, call `POST /v3/generation/image-to-splat` with `{input: file_token}` and download `.splat`.
3. In `Single object / prop` mode, call `POST /v3/generation/image-to-model` with `{input: file_token, model, texture, pbr, texture_quality, texture_version: "v3.5-20260815", delight, ...}`.
4. In `Any pose` mode, call `POST /v3/generation/image-to-image` with `{input: file_token, template: "t_pose", model: "seedream_v5"}`. Poll `GET /v3/tasks/{task_id}` for `output.generated_image_url` preview and pass `poseTask.task_id` directly to `POST /v3/generation/image-to-multiview`.
5. In `T-pose or A-pose` mode, call `POST /v3/generation/image-to-multiview` with `{input: file_token}`. Read `front_view_url`, `left_view_url`, `back_view_url`, `right_view_url` for display/download, and pass `inputs: [{task_id: mvTask.task_id}]` to `multiview-to-model`.
6. In `Separate views` mode, upload front + at least one more view (`inputs: [{front: token}, ...]`) and call `POST /v3/generation/multiview-to-model`.
7. Optional post-processing steps chain `modelTaskId`:
   - `POST /v3/mesh/segment` (defaults to `v2.0-20260430`; legacy `v1.0-20250506` retired 2026-12-01)
   - `POST /v3/mesh/decimate` (`model: "v3.0"`, `smart_uv: true`)
   - `POST /v3/mesh/print-autofix` (`model: "default"`, `autofix_3d_printer`, `max_size_3d_printer`; updates `modelTaskId` only when `output.model_url` is returned)
   - `POST /v3/animations/rig-check` + `POST /v3/animations/rig` (`model: "v3.0-20260909"`, `rig_type`, `spec` for `biped`) -> updates `modelTaskId = rigged.task_id`
   - `POST /v3/animations/retarget` (`animation`, `animate_in_place`) -> updates `modelTaskId = retargeted.task_id`
8. Final export via `POST /v3/models/convert` with `{input: modelTaskId, format: "FBX" | "GLTF" | "OBJ" | "STL" | "USDZ" | "3MF", bake, ...}`.
   - `texture_size` defaults to `4096` (Basic Convert 5 credits); non-4096 sizes, `pivot_to_center_bottom`, `flatten_bottom`, `quad`, or non-JPEG `texture_format` trigger Advanced Convert (10 credits).
   - For FBX set `fbx_preset: "mixamo"` and optional `texture_packaging: "zip"`.

## Models, billing, and retention rules (Dec 2026)

- Active models: `v3.5-20261108` (`H3.5 Preview`, up to 5M triangles, supports `upscale: true`, no `quad`/`smart_low_poly`), `v3.1-20260211` (`H3.1`), `v3.0-20250812` (`H3.0`), `P2-20260801` (`P2`, native quads in any format), `P1-20260311` (`P1`).
- Retired models: `v2.5-20250123` (`H2.5`) was retired on 2026-12-01 (`400 / 2015`) and is blocked by validation/UI.
- `generate_parts` is restricted to H-series models (`+20` on H3.1/H3.0, `+30` on H3.5 Preview).
- Tripo billing uses `1 credit = $0.01`, returning `balance_amount`, `frozen_amount`, and `cost_amount` alongside credit numbers.
- Generated task outputs expire after 7 days (`files_expired`, `files_expire_at`).
- Native V3 creation endpoints accept `metadata` and `external_task_id` (validated by `validateTaskTags`).

## Deployment

Use `deploy/ubuntu24/` (or `deploy/nginx.conf` + `deploy/tripo3d.service`). Run `npm run package` to generate `dist/tripo3d-deploy.zip`. See `DEPLOY_RU.md`, `DEPLOY_SERVER_RU.md`, `README.md`, and `SECURITY.md`.
