# Tripo 3D Tool

[![Node.js](https://img.shields.io/badge/Node.js-22%20%7C%2024%20LTS-68a063.svg?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Tripo API](https://img.shields.io/badge/Tripo%20API-V3-0070f3.svg)](https://developers.tripo3d.ai/)

A web app and API proxy that turns 2D images into 3D models, rigged characters or Gaussian Splats with the official **Tripo V3 REST API**. Users bring their own Tripo API key.

An independent project by [Lens4web](https://lens4web.com/). Live: **[tripo3d.lens4web.com](https://tripo3d.lens4web.com)**

## Pipeline

```mermaid
flowchart LR
    A["Image"] --> B{"Mode"}
    B -->|"Single object"| M["image-to-model"]
    B -->|"Any pose"| C["T-pose<br/>image-to-image"]
    B -->|"T-pose / A-pose"| D["4 views<br/>image-to-multiview"]
    B -->|"Separate views"| E["multiview-to-model"]
    B -->|"Gaussian Splat"| S[".splat file"]
    C --> D --> E
    M --> P["Optional: segmentation, retopology,<br/>print check, rig, animation"]
    E --> P
    P --> F["models/convert<br/>FBX, GLTF, OBJ, USDZ, STL, 3MF"]
```

Rigging and animation are available for the three character modes, not for single objects.

## Supported models

Checked against the [Tripo model catalogue](https://developers.tripo3d.ai/en/docs/models-and-versions) and [pricing](https://developers.tripo3d.ai/en/pricing) on 25 December 2026. 1 credit = $0.01.

### 3D generation

| Model | ID | Credits with / without texture | Triangles (Ultra) | Quads | Smart Low-Poly | Parts | Photo upscaling |
|---|---|---|---|---|---|---|---|
| **H3.5** (default) | `v3.5-20261108` | 40 / 30 | 2,000,000 (5,000,000) | – | – | yes | yes |
| H3.1 | `v3.1-20260211` | 30 / 20 | 1,500,000 (2,000,000) | 150,000 | yes | yes | – |
| H3.0 | `v3.0-20250812` | 30 / 20 | 1,000,000 (2,000,000) | 150,000 | yes | yes | – |
| P2 | `P2-20260801` | 110 / 100 | 50,000 | 25,000, native | – | – | – |
| P1 | `P1-20260311` | 50 / 40 | 20,000 | – | – | – | – |

Gaussian Splat generation (`image-to-splat`) costs 30 credits. H2.5 (`v2.5-20250123`) was retired by Tripo on 1 December 2026 and is rejected by the app.

### Other models

| Step | Models | Credits |
|---|---|---|
| Textures | `v3.5-20260815` (default, all quality levels), `S-v1.0-20261209` (standard quality only) | included; Detailed +10, 8K +20 |
| T-pose image | `seedream_v5` (default), `banana` | 5 |
| | `banana2`, `chat_image_2`, `chat_image_2.5_flare`, `chat_image_2.5_sunburst` | 10 |
| | `banana_pro` | 15 |
| Four views | `image-to-multiview` | 10 |
| Retopology | `v4.0` with Smart UV | 35, quads 40 |
| Segmentation | `v2.0-20260430` | 40 |
| Print check / repair | `default` | free / 10 |
| Rigging | `v3.0-20260909` | 25 |
| Animation | one preset per run | 10 |
| Conversion | basic / advanced | 5 / 10 |

Not offered on purpose: `chat_image_1` and `chat_image_1.5` (retired), Retopology v1.0–v3.0 (v4.0 has the same price as v3.0 and higher quad limits), Rig v2.5 (v3.0 covers everything it does) and Rig v1.0 (its 90+ presets need the old skeleton).

## What the app takes care of

- **Only valid options.** Options that the chosen model, mode or format does not support are hidden. Choices are kept when you switch back.
- **Cost before launch.** The estimate lists every paid step in credits and USD. The account balance and a 30-day usage history are available in the header.
- **Rigging limits.** Auto Rig rejects models above 100,000 faces, so the app caps the face count when a rig is requested without retopology. Animation presets are filtered by skeleton type.
- **Print preparation.** Checks watertightness, non-manifold geometry and walls thinner than 1 mm. The print size is used for this check only; the exported file is not resized.
- **Interrupted connections.** Polling survives short network failures, so a paid result is not lost.
- **JSON settings.** Current settings can be copied as JSON and applied again. Both Tripo field names (`face_limit`) and app names (`faceLimit`) are accepted. Values are checked before the form changes, and requested options that are unavailable are listed.
- **Six languages.** English, Russian, Spanish, German, French and Simplified Chinese, with light and dark themes.

Tripo deletes generated files after 7 days. Download the results you need.

## Security

- API keys are held only in server memory, never in browser storage, files or logs. The browser gets a random session ID in an `HttpOnly`, `SameSite=Strict` cookie.
- The proxy forwards only listed Tripo V3 endpoints and adds the key itself.
- Downloads are limited to HTTPS hosts under `tripo3d.ai` and `tripo3d.com`, with every redirect checked, and are always served as attachments.
- Strict CSP, same-origin checks and per-IP rate limits.

Details are in [SECURITY.md](SECURITY.md). Report a vulnerability through [Lens4web](https://lens4web.com/).

## Run locally

Requires [Node.js](https://nodejs.org/) 22+ and a [Tripo API key](https://developers.tripo3d.ai/en/keys).

```bash
git clone https://github.com/lens4web/tripo_3d_tool.git
cd tripo_3d_tool
npm ci
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000), apply your key, choose an image and a model, check the cost and start.

```bash
npm test                # offline tests, no credits used
npm audit --omit=dev    # dependency advisories
npm run package         # builds dist/tripo3d-deploy.zip
```

## Deploy

The app runs as an unprivileged systemd service on `127.0.0.1` behind nginx with HTTPS. Production needs these variables in `/etc/tripo3d.env`:

```env
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
PUBLIC_ORIGIN=https://tripo3d.lens4web.com
```

Do not put Tripo API keys there. Run a single Node process: sessions live in its memory and end on restart.

Templates are in `deploy/` and `deploy/ubuntu24/`. Step-by-step guides in Russian: [DEPLOY_RU.md](DEPLOY_RU.md) and [DEPLOY_SERVER_RU.md](DEPLOY_SERVER_RU.md) (Ubuntu 24.04, updates and rollback).

## Project structure

| Path | Purpose |
|---|---|
| `index.html`, `styles.css`, `app.js` | Interface and pipeline steps |
| `pipeline.js` | Model catalogue, limits, prices, validation and API payloads |
| `i18n.js`, `preferences.js`, `site.js` | Translations, language and theme, server-rendered SEO |
| `server.js` | Sessions, API proxy, downloads |
| `*.test.js` | Offline tests |
| `AI_CONTEXT.md` | Technical notes for maintainers and AI assistants |

## License

[MIT](LICENSE). You are free to use, change and sell this code. Tripo API usage follows Tripo's own terms.

Tripo is a trademark of its respective owner.
