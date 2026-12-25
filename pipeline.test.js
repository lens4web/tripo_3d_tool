const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./pipeline');

const image = { type: 'image/png', size: 1024 };
const webpImage = { type: 'image/webp', size: 2048 };
const base = { inputType: 'side', model: 'v3.1-20260211', format: 'fbx', faceLimit: '8000', bake: true, quad: false };

test('all five input modes validate the files they actually need including WebP', () => {
    assert.doesNotThrow(() => P.validateSettings({ ...base, inputType: 'object' }, { single: image }));
    assert.doesNotThrow(() => P.validateSettings(base, { single: image }));
    assert.doesNotThrow(() => P.validateSettings(base, { single: webpImage }));
    assert.doesNotThrow(() => P.validateSettings({ ...base, inputType: 'tpose' }, { single: image }));
    assert.doesNotThrow(() => P.validateSettings({ ...base, inputType: 'multiview' }, { front: image, back: image }));
    assert.doesNotThrow(() => P.validateSettings({ inputType: 'splat' }, { single: webpImage }));
    assert.throws(() => P.validateSettings({ ...base, inputType: 'multiview' }, { front: image }), /at least one more view/);
    assert.throws(() => P.validateSettings({ ...base, inputType: 'multiview' }, { back: image }), /Front image/);
    assert.throws(() => P.validateSettings(base, { single: { type: 'image/gif', size: 1024 } }), /JPEG, PNG, or WebP/);
    assert.throws(() => P.validateSettings(base, { single: { type: 'image/png', size: P.MAX_IMAGE_BYTES + 1 } }), /20 MB/);
});

test('retired H2.5 is rejected and H3.5 & P-series constraints are enforced', () => {
    assert.throws(() => P.validateSettings({ ...base, model: 'v2.5-20250123' }, { single: image }), /retired/);
    assert.throws(() => P.estimateCredits({ ...base, model: 'v2.5-20250123' }), /retired/);

    assert.deepEqual(P.faceRange({ model: 'v3.5-20261108' }), [1, 2000000]);
    assert.deepEqual(P.faceRange({ model: 'v3.5-20261108', geometryQuality: 'detailed' }), [1, 5000000]);
    assert.doesNotThrow(() => P.validateSettings({ ...base, model: 'v3.5-20261108', geometryQuality: 'detailed', faceLimit: '5000000', upscale: true }, { single: image }));
    assert.throws(() => P.validateSettings({ ...base, model: 'v3.5-20261108', geometryQuality: 'detailed', faceLimit: '5000001' }, { single: image }), /5000000/);
    assert.throws(() => P.validateSettings({ ...base, model: 'v3.5-20261108', quad: true }, { single: image }), /H3\.5 does not support quad/);
    assert.throws(() => P.validateSettings({ ...base, model: 'v3.1-20260211', upscale: true }, { single: image }), /only supported on H3\.5/);

    assert.throws(() => P.validateSettings({ ...base, model: 'P1-20260311', faceLimit: '49' }, { single: image }), /50/);
    assert.throws(() => P.validateSettings({ ...base, model: 'P2-20260801', faceLimit: '50001' }, { single: image }), /50000/);
    assert.throws(() => P.validateSettings({ ...base, faceLimit: '8000.5' }, { single: image }), /Face limit/);
    assert.throws(() => P.validateSettings({ ...base, format: 'obj', quad: true }, { single: image }), /requires FBX/);
    // P2 supports native quad in any format
    assert.doesNotThrow(() => P.validateSettings({ ...base, model: 'P2-20260801', format: 'gltf', quad: true }, { single: image }));
    // P-series does not support generate_parts
    assert.throws(() => P.validateSettings({ ...base, model: 'P2-20260801', generateParts: true }, { single: image }), /H-series/);
    assert.throws(() => P.validateSettings({ ...base, model: 'P1-20260311', generateParts: true }, { single: image }), /H-series/);

    assert.throws(() => P.validateSettings({ ...base, format: 'stl', bake: true }, { single: image }), /cannot contain baked textures/);
    assert.throws(() => P.validateSettings({ ...base, format: '3mf', bake: true }, { single: image }), /cannot contain baked textures/);
    assert.throws(() => P.validateSettings({ ...base, model: 'P2-20260801', smartLowPoly: true }, { single: image }), /Smart Low-Poly is only supported/);
    assert.throws(() => P.validateSettings({ ...base, forceSymmetry: true, quad: false }, { single: image }), /Force symmetry/);
    assert.throws(() => P.validateSettings({ ...base, textureQuality: 'super' }, { single: image }), /Unsupported texture quality/);
    assert.throws(() => P.validateSettings({ ...base, textureSize: '123' }, { single: image }), /Unsupported texture size/);
    assert.throws(() => P.validateSettings({ ...base, printCheck: true, printSize: '5' }, { single: image }), /10 and 2000 mm/);
    assert.doesNotThrow(() => P.validateSettings({ ...base, quad: true, forceSymmetry: true, textureQuality: 'detailed', textureSize: '2048' }, { single: image }));
    assert.doesNotThrow(() => P.validateSettings({ ...base, faceLimit: '' }, { single: image }));
});

test('V3 payloads cover H3.5 upscale, splat, retopology, print-autofix, rig, retarget, and task tags', () => {
    assert.deepEqual(P.viewInputs({ front: 'front-token', back: 'back-token' }), [
        { front: 'front-token' }, { back: 'back-token' }
    ]);
    assert.deepEqual(P.imageToModelPayload('obj-token', base), {
        input: 'obj-token', model: base.model, texture: true,
        pbr: true, texture_quality: 'standard', texture_version: 'v3.5-20260815',
        delight: true, face_limit: 8000
    });
    assert.deepEqual(P.imageToModelPayload('obj-token', { ...base, model: 'v3.5-20261108', upscale: true, faceLimit: '' }), {
        input: 'obj-token', model: 'v3.5-20261108', texture: true,
        pbr: true, texture_quality: 'standard', texture_version: 'v3.5-20260815',
        delight: true, upscale: true
    });
    // Ensure upscale cannot leak to non-H3.5 models even via customParams
    assert.equal(P.imageToModelPayload('obj-token', { ...base, customParams: { upscale: true } }).upscale, undefined);

    assert.deepEqual(P.modelPayload([{ task_id: 'mv-task' }], base), {
        inputs: [{ task_id: 'mv-task' }], model: base.model, texture: true,
        pbr: true, texture_quality: 'standard', texture_version: 'v3.5-20260815',
        delight: true, face_limit: 8000
    });
    assert.deepEqual(P.modelPayload([{ task_id: 'mv-task' }], { ...base, model: 'P2-20260801', quad: true }), {
        inputs: [{ task_id: 'mv-task' }], model: 'P2-20260801', texture: true,
        pbr: true, texture_quality: 'standard', texture_version: 'v3.5-20260815',
        delight: true, quad: true, face_limit: 8000
    });

    assert.deepEqual(P.splatPayload('img-tok', { modelSeed: 123, externalTaskId: 'ext-1' }), {
        input: 'img-tok', model_seed: 123, external_task_id: 'ext-1'
    });
    assert.deepEqual(P.retopologyPayload('m-task', { quad: true, faceLimit: '6000', texture: true }), {
        input: 'm-task', model: 'v4.0', smart_uv: true, bake: true, quad: true, face_limit: 6000
    });
    assert.equal(P.retopologyPayload('m-task', { quad: true, faceLimit: '25000' }).face_limit, 25000);
    assert.deepEqual(P.printAutofixPayload('m-task', { printRepair: true, printSize: 150 }), {
        input: 'm-task', model: 'default', autofix_3d_printer: true, max_size_3d_printer: 150
    });
    assert.deepEqual(P.rigPayload('m-task', { format: 'fbx', rigType: 'auto', rigSpec: 'vrm' }, 'quadruped'), {
        model: 'v3.0-20260909', rig_type: 'quadruped', input: 'm-task', out_format: 'fbx'
    });
    assert.deepEqual(P.rigPayload('m-task', { format: 'gltf', rigType: 'biped', rigSpec: 'unity' }), {
        model: 'v3.0-20260909', rig_type: 'biped', input: 'm-task', out_format: 'glb', spec: 'unity'
    });
    assert.deepEqual(P.retargetPayload('rig-task', { format: 'fbx', animation: 'preset:idle', animateInPlace: true }), {
        input: 'rig-task', animation: 'preset:idle', out_format: 'fbx', animate_in_place: true
    });

    // Convert payloads: 4096 default omitted; P2 native quad does not duplicate quad remesh unless forceSymmetry is on
    assert.deepEqual(P.convertPayload('model-task', { ...base, quad: true, bake: false }), {
        input: 'model-task', format: 'FBX', bake: false, quad: true, face_limit: 8000, fbx_preset: 'mixamo'
    });
    assert.deepEqual(P.convertPayload('model-task', { ...base, model: 'P2-20260801', quad: true, textureSize: 4096 }), {
        input: 'model-task', format: 'FBX', bake: true, fbx_preset: 'mixamo'
    });
    assert.deepEqual(P.convertPayload('model-task', { ...base, quad: true, forceSymmetry: true, bake: true, textureSize: 2048 }), {
        input: 'model-task', format: 'FBX', bake: true, texture_size: 2048, quad: true, force_symmetry: true, face_limit: 8000, fbx_preset: 'mixamo'
    });
    assert.deepEqual(P.convertPayload('model-task', { ...base, format: 'stl', bake: false }), {
        input: 'model-task', format: 'STL', bake: false
    });
    assert.deepEqual(P.convertPayload('model-task', { ...base, format: '3mf', bake: false, pivotToCenterBottom: true }), {
        input: 'model-task', format: '3MF', bake: false, pivot_to_center_bottom: true
    });
    assert.deepEqual(P.convertPayload('model-task', { ...base, format: 'usdz', bake: true, textureSize: 4096 }), {
        input: 'model-task', format: 'USDZ', bake: true
    });
    assert.deepEqual(P.convertPayload('model-task', { ...base, format: 'fbx', texturePackaging: 'zip', pivotToCenterBottom: true }), {
        input: 'model-task', format: 'FBX', bake: true, fbx_preset: 'mixamo', texture_packaging: 'zip', pivot_to_center_bottom: true
    });
    assert.deepEqual(P.segmentPayload('model-task'), {
        input: 'model-task'
    });
});

test('task URLs and cost estimates use current V3 pricing rules', () => {
    assert.equal(P.resultUrl({ model_url: 'https://cdn.tripo3d.ai/model.glb' }, 'model_url'), 'https://cdn.tripo3d.ai/model.glb');
    assert.equal(P.resultUrl({ seg_model_url: 'https://cdn.tripo3d.ai/seg.glb' }, 'model_url'), 'https://cdn.tripo3d.ai/seg.glb');
    assert.throws(() => P.resultUrl({ model: { url: 'https://cdn.tripo3d.ai/model.glb' } }, 'model_url'), /no model_url/);

    // H3.1 side mode with default 4096 textureSize => Basic Convert (5) => 5 + 10 + 30 + 5 = 50
    assert.equal(P.estimateCredits(base).total, 50);
    // Non-4096 textureSize triggers Advanced Convert (+5 -> 10)
    assert.equal(P.estimateCredits({ ...base, textureSize: 2048 }).total, 55);
    assert.equal(P.estimateCredits({ ...base, inputType: 'object' }).total, 35);
    assert.equal(P.estimateCredits({ ...base, inputType: 'object', texture: false }).total, 25);
    assert.equal(P.estimateCredits({ ...base, texture: false }).total, 40);
    assert.equal(P.estimateCredits({ ...base, inputType: 'object', autoRig: true }).total, 35);
    assert.equal(P.estimateCredits({ ...base, textureQuality: 'detailed' }).total, 60);
    assert.equal(P.estimateCredits({ ...base, segment: true }).total, 90);
    assert.equal(P.estimateCredits({ ...base, model: 'P1-20260311' }).total, 70);
    // P2 native quad in multiview with 4096 convert: 110 + 5 = 115
    assert.equal(P.estimateCredits({ ...base, model: 'P2-20260801', inputType: 'multiview', quad: true }).total, 115);
    // H3.1 quad adds +5 generation quad + 10 quad convert = 5+10+30+5+10 = 60
    assert.equal(P.estimateCredits({ ...base, quad: true }).total, 60);
    // H3.5 pricing: 40 base + 15 detailed geometry + 30 parts (no texture) = 30+15+30 = 75 + 5 convert + 15 side/mv = 95
    assert.equal(P.estimateCredits({ ...base, inputType: 'object', model: 'v3.5-20261108' }).total, 45);
    assert.equal(P.estimateCredits({ ...base, inputType: 'object', model: 'v3.5-20261108', geometryQuality: 'detailed' }).total, 60);
    assert.equal(P.estimateCredits({ ...base, inputType: 'object', model: 'v3.5-20261108', generateParts: true }).total, 65);
    // Splat fixed 30 credits
    assert.equal(P.estimateCredits({ inputType: 'splat' }).total, 30);
    // Auto-rig + retarget + retopology + printRepair
    assert.equal(P.estimateCredits({ ...base, autoRig: true, animation: 'preset:idle', retopology: true, printCheck: true, printRepair: true }).total, 130);
    assert.equal(P.MODEL_INFO['P2-20260801'].quad, true);
    assert.equal(P.MODEL_INFO['P1-20260311'].quad, false);
    assert.equal(P.MODEL_INFO['v3.1-20260211'].quad, true);
    assert.equal(P.MODEL_INFO['v3.5-20261108'].upscale, true);
});

test('task metadata and external_task_id validation enforces Tripo rules', () => {
    assert.doesNotThrow(() => P.validateTaskTags({ project_id: 'hero_1', env: 'prod' }, 'job-001.a:b'));
    assert.throws(() => P.validateTaskTags({ BadKey: 'x' }, ''), /metadata key/);
    assert.throws(() => P.validateTaskTags({ user_email: 'a@b.com' }, ''), /metadata value/);
    assert.throws(() => P.validateTaskTags({ empty_ws: '   ' }, ''), /metadata value/);
    assert.throws(() => P.validateTaskTags({}, 'bad id with spaces'), /external_task_id/);
});

test('texture toggles and clay geometry-only generation are supported', () => {
    const untextured = P.imageToModelPayload('input_tok', { ...base, texture: false });
    assert.equal(untextured.texture, false);
    assert.equal(untextured.pbr, false);
    assert.equal(untextured.texture_quality, undefined);
    assert.equal(untextured.texture_version, undefined);
    assert.equal(untextured.delight, undefined);

    const convertUntextured = P.convertPayload('model_task', { ...base, texture: false, bake: true, textureSize: 2048 });
    assert.equal(convertUntextured.bake, false);
    assert.equal(convertUntextured.texture_size, undefined);
});

test('JSON configuration parses snake_case and camelCase and exports cleanly', () => {
    const jsonStr = JSON.stringify({
        model: 'v3.5-20261108',
        geometry_quality: 'detailed',
        texture_quality: 'detailed',
        texture: false,
        out_format: 'glb',
        face_limit: 1500000,
        upscale: true,
        retopology: true,
        print_check: true,
        autofix_3d_printer: true,
        max_size_3d_printer: 120,
        rig_type: 'quadruped',
        animation: 'preset:quadruped:walk',
        animate_in_place: true,
        delight: true,
        enable_image_autofix: true,
        texture_packaging: 'zip',
        pivot_to_center_bottom: true,
        metadata: { batch: 'dec_01' },
        external_task_id: 'asset_42',
        custom_seed: 42
    });
    const parsed = P.parseJsonConfig(jsonStr);
    assert.equal(parsed.model, 'v3.5-20261108');
    assert.equal(parsed.upscale, true);
    assert.equal(parsed.retopology, true);
    assert.equal(parsed.printCheck, true);
    assert.equal(parsed.printRepair, true);
    assert.equal(parsed.printSize, 120);
    assert.equal(parsed.rigType, 'quadruped');
    assert.equal(parsed.animation, 'preset:quadruped:walk');
    assert.equal(parsed.animateInPlace, true);
    assert.deepEqual(parsed.metadata, { batch: 'dec_01' });
    assert.equal(parsed.externalTaskId, 'asset_42');
    assert.deepEqual(parsed.customParams, { custom_seed: 42 });

    const exported = JSON.parse(P.exportJsonConfig({ ...parsed, format: 'fbx', autoRig: true }));
    assert.equal(exported.model, 'v3.5-20261108');
    assert.equal(exported.upscale, true);
    assert.equal(exported.retopology, true);
    assert.equal(exported.printCheck, true);
    assert.equal(exported.printRepair, true);
    assert.equal(exported.printSize, 120);
    assert.equal(exported.rigType, 'quadruped');
    assert.equal(exported.animation, 'preset:quadruped:walk');
    assert.equal(exported.animateInPlace, true);
    assert.deepEqual(exported.metadata, { batch: 'dec_01' });
    assert.equal(exported.externalTaskId, 'asset_42');
    assert.equal(exported.custom_seed, 42);
});

test('P2 quad face ranges and rigging validations follow documented constraints', () => {
    assert.deepEqual(P.faceRange({ model: 'P2-20260801' }), [48, 50000]);
    assert.deepEqual(P.faceRange({ model: 'P2-20260801', quad: true }), [48, 25000]);
    assert.throws(() => P.validateSettings({ ...base, model: 'P1-20260311', quad: true }, { single: image }), /P1 does not support quad topology/);
    assert.throws(() => P.validateSettings({ ...base, format: 'obj', autoRig: true }, { single: image }), /Auto-rigging requires FBX or GLTF/);
    assert.throws(() => P.validateSettings({ ...base, model: 'P2-20260801', quad: true, faceLimit: '25001' }, { single: image }), /25000/);
    assert.doesNotThrow(() => P.validateSettings({ ...base, model: 'P2-20260801', quad: true, faceLimit: '25000' }, { single: image }));
});

test('multiview links support nested results and only approved Tripo hosts', () => {
    const url = 'https://tripo-data.rg1.data.tripo3d.com/view.jpeg?Signature=abc';
    assert.equal(P.resultUrl({ generate_multiview_image: { front_view_url: url } }, 'front_view_url'), url);
    assert.throws(() => P.resultUrl({ model_url: 'javascript:alert(1)' }, 'model_url'), /supported Tripo/);
    assert.throws(() => P.resultUrl({ model_url: 'https://evil.test/file.glb' }, 'model_url'), /supported Tripo/);
});

test('texture and image models follow the documented catalogue', () => {
    const textured = { ...base, textureModel: 'S-v1.0-20261209' };
    assert.equal(P.imageToModelPayload('t', textured).texture_version, 'S-v1.0-20261209');
    assert.doesNotThrow(() => P.validateSettings(textured, { single: image }));
    for (const textureQuality of ['fast', 'detailed', 'extreme']) {
        assert.throws(() => P.validateSettings({ ...textured, textureQuality }, { single: image }), /standard quality only/);
    }
    assert.doesNotThrow(() => P.validateSettings({ ...textured, texture: false, textureQuality: 'extreme' }, { single: image }));

    assert.deepEqual(P.posePayload('t'), { input: 't', template: 't_pose', model: 'seedream_v5' });
    assert.deepEqual(P.posePayload('t', { imageModel: 'banana' }), { input: 't', template: 't_pose', model: 'banana', size: '1024x1024' });
    assert.equal(P.estimateCredits({ ...base, imageModel: 'chat_image_2' }).image, 10);
    // The model is irrelevant when no T-pose is created
    assert.equal(P.estimateCredits({ ...base, inputType: 'tpose', imageModel: 'banana_pro' }).image, 0);
    assert.throws(() => P.validateSettings({ ...base, imageModel: 'chat_image_1' }, { single: image }), /Unsupported image model/);
    // enable_image_autofix exists only on image-to-model
    assert.equal(P.imageToModelPayload('t', { ...base, enableImageAutofix: true }).enable_image_autofix, true);
    assert.equal(P.modelPayload([], { ...base, enableImageAutofix: true }).enable_image_autofix, undefined);
});

test('auto-rig keeps generated models within 100,000 faces unless retopology follows', () => {
    const rigged = { ...base, model: 'v3.5-20261108', autoRig: true, faceLimit: '' };
    assert.deepEqual(P.faceRange(rigged), [1, 100000]);
    assert.equal(P.modelPayload([], rigged).face_limit, 100000);
    assert.throws(() => P.validateSettings({ ...rigged, faceLimit: '100001' }, { single: image }), /100000/);
    assert.deepEqual(P.faceRange({ ...rigged, retopology: true }), [1, 2000000]);
    assert.equal(P.modelPayload([], { ...rigged, retopology: true }).face_limit, undefined);
    // P-series and quad defaults are already below the limit; props are never rigged
    assert.equal(P.modelPayload([], { ...rigged, model: 'P2-20260801' }).face_limit, undefined);
    assert.equal(P.modelPayload([], { ...rigged, model: 'v3.1-20260211', quad: true }).face_limit, undefined);
    assert.deepEqual(P.faceRange({ ...rigged, inputType: 'object' }), [1, 2000000]);
});

test('animation presets are limited to their own skeleton type', () => {
    assert.deepEqual(P.animationsFor('quadruped'), ['preset:quadruped:walk']);
    assert.deepEqual(P.animationsFor('avian'), []);
    assert.equal(P.animationsFor('biped').includes('preset:quadruped:walk'), false);
    const rigged = { ...base, autoRig: true, rigType: 'quadruped', animation: 'preset:idle' };
    assert.throws(() => P.validateSettings(rigged, { single: image }), /does not match the rig type/);
    assert.doesNotThrow(() => P.validateSettings({ ...rigged, animation: 'preset:quadruped:walk' }, { single: image }));
});
