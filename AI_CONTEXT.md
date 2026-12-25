# Tripo V3 image-to-3D tool: maintainer notes

Public web app at https://tripo3d.lens4web.com that turns images into 3D models or Gaussian Splats through the Tripo V3 API. `npm start` serves http://127.0.0.1:3000, `npm test` runs offline tests. Live generation needs a user's Tripo key and spends credits; tests never call Tripo. For a manual UI check without credits, point `TRIPO_API_BASE` at a local mock (ignored in production).

## Tripo documentation

Every page is available as Markdown by adding `.md`, and https://developers.tripo3d.ai/llms.txt lists them all. Last full check: 2026-12-25.

- [Changelog](https://developers.tripo3d.ai/en/docs/changelog.md): read first when updating models
- [Models and versions](https://developers.tripo3d.ai/en/docs/models-and-versions.md), [Pricing](https://developers.tripo3d.ai/en/pricing.md), [Rate limits](https://developers.tripo3d.ai/en/docs/rate-limits.md)
- Image to model: [H series](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard.md), [P series](https://developers.tripo3d.ai/en/docs/generation-image-to-model/p.md). Multiview to model: [H](https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/standard.md), [P](https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/p.md)
- [Image to image](https://developers.tripo3d.ai/en/docs/generation-image-to-image.md), [Image to multiview](https://developers.tripo3d.ai/en/docs/generation-image-to-multiview.md), [Image to splat](https://developers.tripo3d.ai/en/docs/generation-image-to-splat.md)
- [Retopology](https://developers.tripo3d.ai/en/docs/mesh-decimate.md), [Print check](https://developers.tripo3d.ai/en/docs/mesh-print-autofix.md), [Segmentation](https://developers.tripo3d.ai/en/docs/mesh-segment.md), [Convert](https://developers.tripo3d.ai/en/docs/models-convert.md)
- [Rig check](https://developers.tripo3d.ai/en/docs/animations-rig-check.md), [Rig](https://developers.tripo3d.ai/en/docs/animations-rig.md), [Retarget](https://developers.tripo3d.ai/en/docs/animations-retarget.md)
- [Task lifecycle](https://developers.tripo3d.ai/en/docs/task-lifecycle.md), [Billing](https://developers.tripo3d.ai/en/docs/billing.md), [Usage history](https://developers.tripo3d.ai/en/docs/account-usage-history.md)

## Files

- `pipeline.js`: single source of truth for models (`MODEL_INFO`, `TEXTURE_MODELS`, `IMAGE_MODELS`, `RETOPOLOGY_MODEL`, `RIG_MODEL`), limits, prices, validation, payload builders and JSON import/export. Shared by browser and Node tests.
- `app.js`: DOM only. `syncOptions()` decides what is shown; `runModel()` and `runSplat()` run the steps. The comparison table is rendered from `MODEL_INFO`.
- `index.html`: markup with `data-i18n` keys and no inline `style` (CSP). `i18n.js`: six languages per key. `site.js`: server-rendered translations and SEO. `preferences.js`: language and theme.
- `server.js`: Express 5 with Helmet, in-memory sessions, endpoint allowlist, streamed downloads. Production requires `PUBLIC_ORIGIN` and always uses the real Tripo host.

## Adding or retiring a model

1. Update the catalogue in `pipeline.js`; for a 3D model also add its role in `MODEL_ROLES` (`app.js`).
2. Add or remove the `<option>` in `index.html` and the role text in `i18n.js`.
3. Move a retired 3D model to `RETIRED_MODELS`.
4. Update tests and the tables in `README.md`.

## Pipeline

1. Upload with `POST /v3/files` (WebP is converted to PNG in the browser when possible) and use `data.file_token`.
2. By mode (`inputType`):
   - `splat`: `image-to-splat`, then stop. There is nothing to convert.
   - `object`: `image-to-model`.
   - `side` (any pose): `image-to-image` with `template: "t_pose"` and the chosen image model, then its `task_id` goes to `image-to-multiview`.
   - `tpose`: `image-to-multiview`, then `multiview-to-model` with `inputs: [{task_id}]`.
   - `multiview`: `multiview-to-model` with `inputs: [{front: token}, ...]`; front plus at least one more view.
3. Optional steps, each passing its `task_id` on: `mesh/segment`, `mesh/decimate`, `mesh/print-autofix` (only if it returns `model_url`), `animations/rig-check`, `animations/rig`, `animations/retarget`.
4. `models/convert`. Any of quad, non-4096 texture size, non-JPEG texture format, bottom pivot or flat bottom makes it Advanced (10 credits instead of 5).

## Rules that are easy to miss

- H3.5 rejects `quad` and `smart_low_poly`. `upscale` works only on H3.5. P-series has no `generate_parts` or `geometry_quality`.
- `generate_parts` needs `texture: false` and `pbr: false`, and excludes quads and low-poly.
- `S-v1.0-20261209` accepts only `texture_quality: "standard"`. The app always sends `texture_version`, because omitting it changes the `delight` default.
- `enable_image_autofix` exists on `image-to-model` but not on `multiview-to-model`.
- Auto Rig accepts at most 100,000 faces. With rig on and retopology off, the limit is capped and an empty field sends `face_limit: 100000` for H models.
- Humanoid presets work only on a biped skeleton and creature presets only on their own type; avian and others have none. With automatic detection a mismatch skips the animation instead of failing.
- `banana` accepts only fixed sizes, so the app sends `1024x1024`.
- H-series quads and quad retopology return FBX. GLTF, STL and 3MF can store only triangles. `format: "GLTF"` may return a `.glb`, so file names follow the result URL.
- Unknown task statuses mean "keep polling". Polling also retries network errors, 429 and 5xx up to five times in a row.
- `print-autofix` uses the size only to measure walls and never rescales the model.
- Results expire after 7 days (`files_expired`, `files_expire_at`). `metadata` and `external_task_id` are checked by `validateTaskTags`.

## Interface conventions

- An option is hidden when the model, mode or format does not support it and disabled when it conflicts with another option. Its checkbox keeps the user's choice; `isOn()` decides whether it applies.
- During a run the form is `inert`; settings are captured once at the start.
- Text is at least 12px. The cost, run button and progress stay visible while the form scrolls.

## Deployment

`npm run package` builds `dist/tripo3d-deploy.zip`. The systemd templates run the app from `/var/www/tripo3d`. See `DEPLOY_RU.md`, `DEPLOY_SERVER_RU.md` and `SECURITY.md`.
