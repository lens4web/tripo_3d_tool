const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const P = require('./pipeline');
const I = require('./i18n');

class Element {
    constructor() {
        this.children = [];
        this.listeners = {};
        this.hidden = false;
        this.disabled = false;
        this.checked = false;
        this.open = false;
        this.value = '';
        this.files = [];
        this.dataset = {};
        this.options = [];
    }
    closest() { return this.box ??= new Element(); }
    get textContent() { return this._text ?? this.children.map(child => typeof child === 'string' ? child : child.textContent).join(''); }
    set textContent(value) { this._text = String(value); this.children = []; }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    appendChild(child) { this.children.push(child); return child; }
    append(...children) { children.forEach(child => this.appendChild(child)); }
    replaceChildren(...children) { this.children = [...children]; }
    remove() {}
    click() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
}

function browser(mode, taskOverrides = {}) {
    const ids = [...fs.readFileSync(require.resolve('./index.html'), 'utf8').matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
    const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
    elements.inputType.value = mode;
    elements.paramModelVersion.value = 'v3.1-20260211';
    elements.paramFaceLimit.value = '8000';
    elements.paramFormat.value = 'fbx';
    elements.paramTexture.checked = true;
    elements.paramBake.checked = true;
    elements.paramDelight.checked = true;
    elements.paramTextureQuality.value = 'standard';
    elements.paramTextureModel.value = 'v3.5-20260815';
    elements.paramImageModel.value = 'seedream_v5';
    elements.paramTextureSize.value = '4096';
    elements.paramGeometryQuality.value = 'standard';
    elements.paramRigType.value = 'biped';
    elements.paramRigSpec.value = 'mixamo';
    elements.paramPrintSize.value = '100';
    const picture = new File(['png'], 'character.png', { type: 'image/png' });
    if (mode === 'multiview') {
        elements.frontFile.files = [picture];
        elements.backFile.files = [picture];
    } else elements.imageFile.files = [picture];
    const calls = [];
    let uploads = 0;
    let connected = true;
    let lastSessionBody;
    const tasks = {
        pose: { task_id: 'pose', status: 'success', output: { generated_image_url: 'https://cdn.tripo3d.ai/pose.png' }, credits_consumed: 5, cost_amount: '0.05' },
        views: { task_id: 'views', status: 'success', output: Object.fromEntries(P.VIEWS.map(view => [`${view}_view_url`, `https://cdn.tripo3d.ai/${view}.png`])) },
        model: { task_id: 'model', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model.glb' } },
        splat: { task_id: 'splat', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/scene.splat' }, credits_consumed: 30, cost_amount: '0.30', files_expire_at: '2026-12-15T00:00:00Z' },
        segment: { task_id: 'segment', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model_segmented.glb' }, credits_consumed: 40 },
        decimate: { task_id: 'decimate', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model_decimated.glb' }, credits_consumed: 35 },
        print: { task_id: 'print', status: 'success', output: { printable: { watertight: true, non_manifold: 0, thinwall_ratio: 0 } } },
        check: { task_id: 'check', status: 'success', output: { riggable: true, rig_type: 'biped' } },
        rig: { task_id: 'rig', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model_rigged.fbx' }, credits_consumed: 25 },
        retarget: { task_id: 'retarget', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model_animated.fbx' }, credits_consumed: 10 },
        converted: { task_id: 'converted', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model.fbx' }, credits_consumed: 5, cost_amount: '0.05', files_expire_at: '2026-12-15T00:00:00Z' },
        ...taskOverrides
    };
    const json = data => new Response(JSON.stringify({ code: 0, data }), { headers: { 'Content-Type': 'application/json' } });
    async function fetchMock(url, options = {}) {
        if (url === '/api/session') {
            if (options.method === 'POST') { lastSessionBody = JSON.parse(options.body); connected = true; }
            if (options.method === 'DELETE') connected = false;
            return json({ connected });
        }
        if (url.startsWith('/api/download?')) return new Response(new Blob(['model data']));
        if (url === '/api/v3/account/balance') return json({ balance: 120.5, balance_amount: '1.21', frozen: 25, frozen_amount: '0.25' });
        if (url.startsWith('/api/v3/account/usage/history?')) {
            return json({ items: [{ task_id: 't-1', type: 'image_to_model', model_version: 'v3.5-20261108', credits_consumed: 40, cost_amount: '0.40', created_at: '2026-12-06T12:00:00Z' }], has_more: false });
        }
        if (url.startsWith('/api/v3/tasks/')) {
            const task = tasks[url.split('/').pop()];
            return json(typeof task === 'function' ? task() : task);
        }
        if (url === '/api/v3/files') return json({ file_token: `file_${++uploads}` });
        assert.equal(options.headers['X-Tripo-Key'], undefined);
        assert.equal(options.headers.Authorization, undefined);
        calls.push({ url, payload: JSON.parse(options.body) });
        if (url.endsWith('image-to-image')) return json({ task_id: 'pose' });
        if (url.endsWith('image-to-multiview')) return json({ task_id: 'views' });
        if (url.endsWith('image-to-model')) return json({ task_id: 'model' });
        if (url.endsWith('multiview-to-model')) return json({ task_id: 'model' });
        if (url.endsWith('image-to-splat')) return json({ task_id: 'splat' });
        if (url.endsWith('mesh/segment')) return json({ task_id: 'segment' });
        if (url.endsWith('mesh/decimate')) return json({ task_id: 'decimate' });
        if (url.endsWith('mesh/print-autofix')) return json({ task_id: 'print' });
        if (url.endsWith('rig-check')) return json({ task_id: 'check' });
        if (url.endsWith('animations/rig')) return json({ task_id: 'rig' });
        if (url.endsWith('animations/retarget')) return json({ task_id: 'retarget' });
        if (url.endsWith('models/convert')) return json({ task_id: 'converted' });
        throw new Error(`Unexpected URL: ${url}`);
    }
    const storage = new Map([['tripo_api_key', 'test-key']]);
    const persistent = new Map([['tripo_api_key', 'old-persistent-key']]);
    const fakeURL = class extends URL {};
    fakeURL.createObjectURL = () => 'blob:mock';
    fakeURL.revokeObjectURL = () => {};
    const context = {
        TripoPipeline: P, TripoI18n: I, document: {
            documentElement: { lang: 'en' },
            addEventListener: () => {},
            getElementById: id => elements[id],
            createElement: () => new Element(),
            createTextNode: text => text,
            body: new Element()
        },
        localStorage: { removeItem: key => persistent.delete(key) },
        sessionStorage: {
            getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
            removeItem: key => storage.delete(key)
        },
        fetch: fetchMock, FormData, AbortSignal, URL: fakeURL, Response, Blob,
        Date, setTimeout: callback => { setImmediate(callback); return 1; }, encodeURIComponent, console,
        alert: message => { throw new Error(`Unexpected alert: ${message}`); }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('./app.js'), 'utf8'), context);
    return { elements, calls, storage, persistent, sessionBody: () => lastSessionBody, ready: vm.runInNewContext('sessionReady', context), uploads: () => uploads };
}

for (const mode of ['side', 'tpose', 'multiview']) {
    test(`browser pipeline sends documented V3 payloads in ${mode} mode`, async () => {
        const { elements, calls, uploads } = browser(mode);
        await elements.runBtn.listeners.click();
        assert.equal(elements.runBtn.disabled, false);
        assert.equal(elements.resultContainer.hidden, false);
        assert.equal(calls.at(-1).url, '/api/v3/models/convert');
        assert.equal(calls.at(-1).payload.input, 'model');
        assert.equal(calls.at(-1).payload.format, 'FBX');
        assert.equal(calls.find(call => call.url.endsWith('rig-check')).payload.input, 'model');
        const modelCall = calls.find(call => call.url.endsWith('multiview-to-model'));
        assert.ok(modelCall);
        assert.equal(modelCall.payload.model, 'v3.1-20260211');
        assert.equal('files' in modelCall.payload, false);
        assert.equal('original_task_id' in modelCall.payload, false);
        if (mode === 'multiview') {
            assert.equal(uploads(), 2);
            assert.equal(JSON.stringify(modelCall.payload.inputs), JSON.stringify([{ front: 'file_1' }, { back: 'file_2' }]));
            assert.equal(elements.intermediateSection.hidden, true);
        } else {
            assert.equal(uploads(), 1);
            assert.equal(JSON.stringify(modelCall.payload.inputs), JSON.stringify([{ task_id: 'views' }]));
            assert.equal(elements.intermediateSection.hidden, false);
            assert.equal(elements.intermediateResults.children.length, mode === 'side' ? 5 : 4);
            const multiviewCall = calls.find(call => call.url.endsWith('image-to-multiview'));
            // side mode chains pose task_id directly into image-to-multiview
            assert.equal(multiviewCall.payload.input, mode === 'side' ? 'pose' : 'file_1');
        }
        assert.equal(elements.logs.children.some(row => row.textContent.includes('Pipeline stopped')), false);
        assert.equal(elements.resultContainer.children.some(node => node.className === 'retention-note'), true);
    });
}

test('changing output format switches off incompatible quad and rig settings', () => {
    const { elements } = browser('tpose');
    elements.paramQuad.checked = true;
    elements.paramRig.checked = true;
    elements.paramFormat.value = 'obj';
    elements.paramFormat.listeners.change();
    assert.equal(elements.paramQuad.disabled, true);
    assert.equal(elements.paramRig.disabled, true);
    assert.match(elements.creditTotal.textContent, /45 credits/);

    elements.paramBake.checked = true;
    elements.paramFormat.value = 'stl';
    elements.paramFormat.listeners.change();
    assert.equal(elements.paramBake.disabled, true);

    // GLTF supports auto-rigging, and P2 allows native quad even on GLTF
    elements.paramFormat.value = 'gltf';
    elements.paramFormat.listeners.change();
    assert.equal(elements.paramRig.disabled, false);
    assert.equal(elements.paramQuad.disabled, true);

    elements.paramModelVersion.value = 'P2-20260801';
    elements.paramModelVersion.listeners.change();
    assert.equal(elements.paramQuad.disabled, false);
    assert.equal(elements.paramGenerateParts.disabled, true);

    // P1 model prohibits quad even when format is FBX
    elements.paramFormat.value = 'fbx';
    elements.paramModelVersion.value = 'P1-20260311';
    elements.paramModelVersion.listeners.change();
    assert.equal(elements.paramQuad.disabled, true);
    assert.equal(elements.paramGenerateParts.disabled, true);
});

test('browser pipeline chains Rig v3.0 and Animation Retargeting into models/convert', async () => {
    const { elements, calls } = browser('tpose');
    elements.paramRig.checked = true;
    elements.paramFormat.value = 'fbx';
    elements.paramFormat.listeners.change();
    elements.paramAnimation.value = 'preset:walk';
    elements.paramAnimateInPlace.checked = true;
    elements.paramAnimation.listeners.change();
    assert.match(elements.creditTotal.textContent, /80 credits/);

    await elements.runBtn.listeners.click();
    const rigCall = calls.find(call => call.url.endsWith('animations/rig'));
    assert.ok(rigCall, 'animations/rig was called');
    assert.equal(rigCall.payload.model, 'v3.0-20260909');
    assert.equal(rigCall.payload.spec, 'mixamo');
    assert.equal(rigCall.payload.out_format, 'fbx');
    assert.equal(rigCall.payload.input, 'model');

    const retargetCall = calls.find(call => call.url.endsWith('animations/retarget'));
    assert.ok(retargetCall, 'animations/retarget was called');
    assert.equal(retargetCall.payload.input, 'rig');
    assert.equal(retargetCall.payload.animation, 'preset:walk');
    assert.equal(retargetCall.payload.animate_in_place, true);

    // Convert receives the retargeted task id (preserving skeleton + animation)
    assert.equal(calls.at(-1).url, '/api/v3/models/convert');
    assert.equal(calls.at(-1).payload.input, 'retarget');
    assert.equal(elements.logs.children.some(row => row.textContent.includes('Rig v3.0')), true);
});

test('STL skips rig check and sends bake false', async () => {
    const { elements, calls } = browser('multiview');
    elements.paramFormat.value = 'stl';
    elements.paramFormat.listeners.change();
    await elements.runBtn.listeners.click();
    assert.equal(calls.some(call => call.url.endsWith('rig-check')), false);
    assert.equal(calls.some(call => call.url.endsWith('animations/rig')), false);
    assert.equal(calls.at(-1).payload.bake, false);
    assert.equal(calls.at(-1).payload.format, 'STL');
    assert.equal(calls.at(-1).payload.quad, undefined);
});

test('an out-of-range face limit blocks submission until corrected', () => {
    const { elements } = browser('tpose');
    elements.paramModelVersion.value = 'P1-20260311';
    elements.paramFaceLimit.value = '20001';
    elements.paramModelVersion.listeners.change();
    assert.equal(elements.runBtn.disabled, true);
    assert.match(elements.faceHint.textContent, /Invalid/);
    elements.paramFaceLimit.value = '20000';
    elements.paramFaceLimit.listeners.input();
    assert.equal(elements.runBtn.disabled, false);
});

test('API key goes only to the session endpoint and browser storage is cleared', async () => {
    const { elements, storage, persistent, ready, sessionBody } = browser('tpose');
    await ready;
    assert.equal(persistent.has('tripo_api_key'), false);
    assert.equal(storage.has('tripo_api_key'), false);
    assert.equal(elements.apiKey.value, '');
    await elements.changeKeyBtn.listeners.click();
    assert.equal(elements.pipelineCard.hidden, true);
    assert.equal(elements.connectionStatus.className, 'connection-pill disconnected');
    elements.apiKey.value = 'new-server-key';
    await elements.applyKeyBtn.listeners.click();
    assert.equal(sessionBody().apiKey, 'new-server-key');
    assert.equal(storage.has('tripo_api_key'), false);
    assert.equal(elements.apiKey.value, '');
    assert.equal(elements.pipelineCard.hidden, false);
    assert.equal(elements.connectionStatus.className, 'connection-pill connected');
});

test('browser pipeline supports H3.5, upscale, retopology, and 3D print check/repair', async () => {
    const { elements, calls } = browser('object', {
        print: {
            task_id: 'print_repaired',
            status: 'success',
            output: {
                printable: { watertight: true, non_manifold: 0, thinwall_ratio: 0 },
                model_url: 'https://cdn.tripo3d.ai/repaired.glb'
            },
            credits_consumed: 10
        }
    });
    elements.paramModelVersion.value = 'v3.5-20261108';
    elements.paramModelVersion.listeners.change();
    assert.equal(elements.paramUpscale.disabled, false);
    assert.equal(elements.paramQuad.disabled, true);
    assert.equal(elements.paramSmartLowPoly.disabled, true);
    elements.paramUpscale.checked = true;
    elements.paramRetopology.checked = true;
    elements.paramPrintCheck.checked = true;
    elements.paramPrintCheck.listeners.change();
    assert.equal(elements.printOptionsGroup.hidden, false);
    elements.paramPrintRepair.checked = true;
    elements.paramPrintSize.value = '120';
    elements.paramPrintRepair.listeners.change();

    await elements.runBtn.listeners.click();
    const imgModelCall = calls.find(call => call.url.endsWith('image-to-model'));
    assert.equal(imgModelCall.payload.model, 'v3.5-20261108');
    assert.equal(imgModelCall.payload.upscale, true);

    const decimateCall = calls.find(call => call.url.endsWith('mesh/decimate'));
    assert.equal(decimateCall.payload.model, 'v4.0');
    assert.equal(decimateCall.payload.smart_uv, true);
    assert.equal(decimateCall.payload.input, 'model');

    const printCall = calls.find(call => call.url.endsWith('mesh/print-autofix'));
    assert.equal(printCall.payload.input, 'decimate');
    assert.equal(printCall.payload.autofix_3d_printer, true);
    assert.equal(printCall.payload.max_size_3d_printer, 120);

    // Repaired model_url updated modelTaskId for final conversion
    assert.equal(calls.at(-1).url, '/api/v3/models/convert');
    assert.equal(calls.at(-1).payload.input, 'print_repaired');
});

test('print check without model_url keeps previous modelTaskId for conversion', async () => {
    const { elements, calls } = browser('object');
    elements.paramPrintCheck.checked = true;
    elements.paramPrintCheck.listeners.change();
    await elements.runBtn.listeners.click();
    const printCall = calls.find(call => call.url.endsWith('mesh/print-autofix'));
    assert.equal(printCall.payload.autofix_3d_printer, false);
    assert.equal(calls.at(-1).payload.input, 'model');
});

test('Gaussian Splat mode sends image-to-splat without convert or rig', async () => {
    const { elements, calls } = browser('splat');
    assert.match(elements.creditTotal.textContent, /30 credits/);
    assert.equal(elements.modelSection.hidden, true);
    assert.equal(elements.optionGroups.hidden, true);
    await elements.runBtn.listeners.click();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/v3/generation/image-to-splat');
    assert.equal(calls[0].payload.input, 'file_1');
    assert.equal(elements.resultContainer.hidden, false);
});

test('model guide modal opens and closes and modelSummaryHint reacts to model change', () => {
    const { elements } = browser('object');
    assert.match(elements.modelSummaryHint.textContent, /H3\.1/);
    elements.paramModelVersion.value = 'v3.5-20261108';
    elements.paramModelVersion.listeners.change();
    assert.match(elements.modelSummaryHint.textContent, /H3\.5/);
    elements.paramModelVersion.value = 'P2-20260801';
    elements.paramModelVersion.listeners.change();
    assert.match(elements.modelSummaryHint.textContent, /P2/);
    elements.paramModelVersion.value = 'P1-20260311';
    elements.paramModelVersion.listeners.change();
    assert.match(elements.modelSummaryHint.textContent, /P1/);

    elements.modelInfoBtn.listeners.click();
    assert.equal(elements.modelModal.open, true);
    assert.equal(elements.modelTableBody.children.length, Object.keys(P.MODEL_INFO).length);
    elements.closeModalBtn.listeners.click();
    assert.equal(elements.modelModal.open, false);
});

test('browser pipeline supports force symmetry, detailed texture, and mesh segmentation', async () => {
    const { elements, calls } = browser('object');
    assert.equal(elements.rigGroup.hidden, true);

    elements.paramForceSymmetry.checked = true;
    elements.paramFormat.value = 'gltf';
    elements.paramFormat.listeners.change();
    assert.equal(elements.paramQuad.disabled, true);
    assert.equal(elements.paramForceSymmetry.disabled, true);

    elements.paramFormat.value = 'fbx';
    elements.paramFormat.listeners.change();
    elements.paramQuad.checked = true;
    elements.paramQuad.listeners.change();
    assert.equal(elements.paramForceSymmetry.disabled, false);
    elements.paramForceSymmetry.checked = true;
    elements.paramForceSymmetry.listeners.change();

    elements.paramTextureQuality.value = 'detailed';
    elements.paramTextureQuality.listeners.change();
    elements.paramTextureSize.value = '1024';
    elements.paramTextureSize.listeners.change();
    elements.paramSegment.checked = true;
    elements.paramSegment.listeners.change();

    // Base object (35) + quad gen (5) + quad convert diff (5) + detailed texture (10) + segmentation (40) = 95
    assert.match(elements.creditTotal.textContent, /95 credits/);

    await elements.runBtn.listeners.click();

    const imageToModelCall = calls.find(call => call.url.endsWith('image-to-model'));
    assert.ok(imageToModelCall);
    assert.equal(imageToModelCall.payload.texture_quality, 'detailed');

    const segmentCall = calls.find(call => call.url.endsWith('mesh/segment'));
    assert.ok(segmentCall, 'mesh/segment was called');
    assert.equal(segmentCall.payload.input, 'model');

    const convertCall = calls.find(call => call.url.endsWith('models/convert'));
    assert.ok(convertCall);
    assert.equal(convertCall.payload.input, 'segment');
    assert.equal(convertCall.payload.quad, true);
    assert.equal(convertCall.payload.force_symmetry, true);
    assert.equal(convertCall.payload.texture_size, 1024);
});

test('JSON configuration modal rejects retired H2.5 and applies metadata & external_task_id', async () => {
    const { elements, calls } = browser('object');
    elements.jsonConfigBtn.listeners.click();
    elements.jsonConfigText.value = JSON.stringify({ model: 'v2.5-20250123' });
    elements.applyJsonBtn.listeners.click();
    assert.equal(elements.jsonError.hidden, false);

    elements.jsonConfigText.value = JSON.stringify({
        model: 'P2-20260801',
        format: 'fbx',
        face_limit: 20000,
        quad: true,
        texture_quality: 'extreme',
        metadata: { project: 'alpha' },
        external_task_id: 'job_99'
    });
    elements.applyJsonBtn.listeners.click();
    assert.equal(elements.jsonSuccess.hidden, false);
    assert.equal(elements.paramModelVersion.value, 'P2-20260801');
    assert.equal(elements.paramQuad.checked, true);

    await elements.runBtn.listeners.click();
    assert.deepEqual(calls[0].payload.metadata, { project: 'alpha' });
    assert.equal(calls[0].payload.external_task_id, 'job_99');
});

test('disabling texture turns off bake, delight, texture size and discounts cost', async () => {
    const { elements, calls } = browser('object');
    assert.match(elements.creditTotal.textContent, /35 credits/);
    elements.paramTexture.checked = false;
    elements.paramTexture.listeners.change();

    assert.equal(elements.paramBake.disabled, true);
    assert.equal(elements.paramDelight.disabled, true);
    assert.equal(elements.textureModelField.hidden, true);
    assert.equal(elements.textureQualityField.hidden, true);
    assert.equal(elements.textureSizeField.hidden, true);
    assert.match(elements.creditTotal.textContent, /25 credits/);

    await elements.runBtn.listeners.click();
    const imageToModelCall = calls.find(call => call.url.endsWith('image-to-model'));
    assert.equal(imageToModelCall.payload.texture, false);
    assert.equal(imageToModelCall.payload.pbr, false);
    assert.equal(calls.at(-1).payload.bake, false);
});

test('USD balance with frozen amount, usage history modal, and expired files error work cleanly', async () => {
    const { elements, ready } = browser('object', {
        model: { task_id: 'model', status: 'success', files_expired: true }
    });
    await ready;
    assert.match(elements.accountBalanceBadge.textContent, /120\.5/);
    assert.match(elements.accountBalanceBadge.textContent, /\$1\.21/);
    assert.match(elements.accountBalanceBadge.textContent, /25/);
    assert.match(elements.accountBalanceBadge.textContent, /\$0\.25/);

    await elements.usageHistoryBtn.listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.historyModal.open, true);
    assert.equal(elements.historyList.children.length, 1);

    await elements.runBtn.listeners.click();
    assert.equal(elements.logs.children.some(row => row.textContent.includes('7-day')), true);
});

test('input modes show only the controls and hints they need', () => {
    const { elements } = browser('object');
    assert.equal(elements.inputDescription.textContent, I.translate('en', 'singleObjectHint'));
    assert.equal(elements.imageModelField.hidden, true);
    assert.equal(elements.paramAutofix.disabled, false);

    elements.inputType.value = 'side';
    elements.inputType.listeners.change();
    assert.equal(elements.inputDescription.textContent, I.translate('en', 'characterHint'));
    assert.equal(elements.imageModelField.hidden, false);
    assert.equal(elements.rigGroup.hidden, false);
    // multiview-to-model does not accept enable_image_autofix
    assert.equal(elements.paramAutofix.disabled, true);
});

test('a temporary format change does not lose texture settings', async () => {
    const { elements, calls } = browser('object');
    elements.paramFormat.value = 'stl';
    elements.paramFormat.listeners.change();
    elements.paramTexture.checked = false;
    elements.paramTexture.listeners.change();
    elements.paramTexture.checked = true;
    elements.paramTexture.listeners.change();
    elements.paramFormat.value = 'fbx';
    elements.paramFormat.listeners.change();
    await elements.runBtn.listeners.click();
    assert.equal(calls[0].payload.delight, true);
    assert.equal(calls.at(-1).payload.bake, true);
});

test('S-v1.0 textures and the chosen T-pose image model reach the API and the estimate', async () => {
    const { elements, calls } = browser('side');
    elements.paramTextureQuality.value = 'extreme';
    elements.paramTextureModel.value = 'S-v1.0-20261209';
    elements.paramTextureModel.listeners.change();
    assert.equal(elements.paramTextureQuality.value, 'standard');
    elements.paramImageModel.value = 'banana_pro';
    elements.paramImageModel.listeners.change();
    // T-pose 15 + views 10 + H3.1 30 + convert 5
    assert.match(elements.creditTotal.textContent, /60 credits/);
    await elements.runBtn.listeners.click();
    assert.equal(calls[0].payload.model, 'banana_pro');
    const model = calls.find(call => call.url.endsWith('multiview-to-model')).payload;
    assert.equal(model.texture_version, 'S-v1.0-20261209');
    assert.equal(model.texture_quality, 'standard');
});

test('an animation that does not fit the detected skeleton is skipped, not fatal', async () => {
    const { elements, calls } = browser('tpose', { check: { task_id: 'check', status: 'success', output: { riggable: true, rig_type: 'quadruped' } } });
    elements.paramRig.checked = true;
    elements.paramRigType.value = 'auto';
    elements.paramAnimation.value = 'preset:idle';
    elements.paramRig.listeners.change();
    await elements.runBtn.listeners.click();
    assert.equal(calls.find(call => call.url.endsWith('animations/rig')).payload.rig_type, 'quadruped');
    assert.equal(calls.some(call => call.url.endsWith('animations/retarget')), false);
    assert.equal(calls.at(-1).url, '/api/v3/models/convert');
    assert.equal(calls.at(-1).payload.input, 'rig');

    elements.paramRigType.value = 'avian';
    elements.paramRigType.listeners.change();
    assert.equal(elements.animationField.hidden, true);
    assert.equal(elements.paramAnimation.value, '');
});

test('JSON settings are checked before they change the form and JSON-only fields are kept', async () => {
    const { elements, calls } = browser('object');
    const apply = config => {
        elements.jsonConfigText.value = JSON.stringify(config);
        elements.applyJsonBtn.listeners.click();
    };
    apply({ model: 'P2-20260801', format: 'dwg' });
    assert.match(elements.jsonError.textContent, /format: dwg/);
    assert.equal(elements.paramModelVersion.value, 'v3.1-20260211');

    apply({ model: 'v3.5-20261108', quad: true, texture_alignment: 'geometry', face_limit: null });
    assert.match(elements.jsonSuccess.textContent, /quad/);
    await elements.runBtn.listeners.click();
    assert.equal(calls[0].payload.quad, undefined);
    assert.equal(calls[0].payload.texture_alignment, 'geometry');
});

test('enabling parts generation disables texture and quad options', () => {
    const { elements } = browser('object');
    elements.paramGenerateParts.checked = true;
    elements.paramGenerateParts.listeners.change();

    assert.equal(elements.paramTexture.disabled, true);
    assert.equal(elements.paramQuad.disabled, true);
});

test('FBX texture packaging, pivot placement, USDZ and 3MF are supported', async () => {
    const { elements, calls } = browser('object');
    elements.paramFormat.value = 'fbx';
    elements.paramFormat.listeners.change();
    assert.equal(elements.paramTexturePackaging.closest().hidden, false);
    assert.equal(elements.paramTexturePackaging.disabled, false);

    elements.paramTexturePackaging.checked = true;
    elements.paramPivot.checked = true;
    elements.paramTexturePackaging.listeners.change();
    elements.paramPivot.listeners.change();

    await elements.runBtn.listeners.click();
    const convertCall = calls.find(call => call.url.endsWith('models/convert'));
    assert.equal(convertCall.payload.texture_packaging, 'zip');
    assert.equal(convertCall.payload.pivot_to_center_bottom, true);

    elements.paramFormat.value = 'usdz';
    elements.paramFormat.listeners.change();
    assert.equal(elements.paramTexturePackaging.closest().hidden, true);
    assert.equal(elements.paramBake.disabled, false);

    elements.paramFormat.value = '3mf';
    elements.paramFormat.listeners.change();
    assert.equal(elements.paramTexturePackaging.closest().hidden, true);
    assert.equal(elements.paramBake.disabled, true);
});

test('polling survives dropped connections and unknown statuses', async () => {
    let requests = 0;
    const { elements, calls } = browser('object', {
        model: () => {
            requests++;
            if (requests === 1) throw new TypeError('fetch failed');
            if (requests === 2) return { task_id: 'model', status: 'unknown' };
            return { task_id: 'model', status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model.glb' } };
        }
    });
    await elements.runBtn.listeners.click();
    assert.equal(requests, 3);
    assert.equal(calls.at(-1).url, '/api/v3/models/convert');
    assert.equal(elements.pipelineStatus.className, 'status-pill complete');

    const failing = browser('object', { model: () => { throw new TypeError('fetch failed'); } });
    await failing.elements.runBtn.listeners.click();
    assert.equal(failing.elements.pipelineStatus.className, 'status-pill failed');
});

test('the page offers exactly the models and options the catalogue supports', () => {
    const html = fs.readFileSync(require.resolve('./index.html'), 'utf8');
    const select = id => html.match(new RegExp(`<select id="${id}"[\\s\\S]*?</select>`))[0];
    const values = id => [...select(id).matchAll(/<option value="([^"]*)"/g)].map(match => match[1]).sort();
    assert.deepEqual(values('paramModelVersion'), Object.keys(P.MODEL_INFO).sort());
    assert.match(select('paramModelVersion'), new RegExp(`value="${P.DEFAULT_MODEL}" selected`));
    assert.deepEqual(values('paramTextureModel'), Object.keys(P.TEXTURE_MODELS).sort());
    assert.deepEqual(values('paramImageModel'), Object.keys(P.IMAGE_MODELS).sort());
    for (const [id, { credits }] of Object.entries(P.IMAGE_MODELS)) {
        assert.ok(select('paramImageModel').split('\n').some(line => line.includes(`value="${id}"`) && line.includes(`"count":${credits}}`)), id);
    }
    assert.deepEqual(values('inputType'), [...P.INPUT_TYPES].sort());
    assert.deepEqual(values('paramFormat'), [...P.FORMATS].sort());
    assert.deepEqual(values('paramTextureQuality'), [...P.TEXTURE_QUALITIES].sort());
    assert.deepEqual(values('paramRigType'), [...P.RIG_TYPES].sort());
    assert.deepEqual(values('paramRigSpec'), [...P.RIG_SPECS].sort());
    assert.deepEqual(values('paramAnimation'), ['', ...P.ANIMATION_PRESETS].sort());
});
