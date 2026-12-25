(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.TripoPipeline = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
    const RETIRED_MODELS = ['v2.5-20250123'];
    // Limits and prices: https://developers.tripo3d.ai/en/docs/models-and-versions and /en/pricing
    const MODEL_INFO = {
        'v3.5-20261108': {
            name: 'H3.5', credits: 40, faceMin: 1, faceMax: 2000000, detailedFaceMax: 5000000, recommendedFaceMin: 20000,
            quad: false, nativeQuad: false, quadCredits: 0, smartLowPoly: false,
            generateParts: true, partsCredits: 30, detailedGeometryCredits: 15, upscale: true
        },
        'v3.1-20260211': {
            name: 'H3.1', credits: 30, faceMin: 1, faceMax: 1500000, detailedFaceMax: 2000000, quadFaceMax: 150000, recommendedFaceMin: 20000,
            quad: true, nativeQuad: false, quadCredits: 5, smartLowPoly: true,
            generateParts: true, partsCredits: 20, detailedGeometryCredits: 20, upscale: false
        },
        'v3.0-20250812': {
            name: 'H3.0', credits: 30, faceMin: 1, faceMax: 1000000, detailedFaceMax: 2000000, quadFaceMax: 150000, recommendedFaceMin: 20000,
            quad: true, nativeQuad: false, quadCredits: 5, smartLowPoly: true,
            generateParts: true, partsCredits: 20, detailedGeometryCredits: 20, upscale: false
        },
        'P2-20260801': {
            name: 'P2', credits: 110, faceMin: 48, faceMax: 50000, quadFaceMax: 25000,
            quad: true, nativeQuad: true, quadCredits: 0, smartLowPoly: false,
            generateParts: false, partsCredits: 0, detailedGeometryCredits: 0, upscale: false
        },
        'P1-20260311': {
            name: 'P1', credits: 50, faceMin: 50, faceMax: 20000,
            quad: false, nativeQuad: false, quadCredits: 0, smartLowPoly: false,
            generateParts: false, partsCredits: 0, detailedGeometryCredits: 0, upscale: false
        }
    };
    const DEFAULT_MODEL = 'v3.5-20261108';
    const TEXTURE_QUALITIES = ['fast', 'standard', 'detailed', 'extreme'];
    const TEXTURE_MODELS = {
        'v3.5-20260815': { name: 'v3.5', qualities: TEXTURE_QUALITIES },
        'S-v1.0-20261209': { name: 'S-v1.0', qualities: ['standard'] }
    };
    const DEFAULT_TEXTURE_MODEL = 'v3.5-20260815';
    // image-to-image models for the T-pose step; credits are for the size and quality this app requests.
    const IMAGE_MODELS = {
        'seedream_v5': { credits: 5 },
        'banana': { credits: 5, size: '1024x1024' },
        'banana2': { credits: 10 },
        'banana_pro': { credits: 15 },
        'chat_image_2': { credits: 10 },
        'chat_image_2.5_flare': { credits: 10 },
        'chat_image_2.5_sunburst': { credits: 10 }
    };
    const DEFAULT_IMAGE_MODEL = 'seedream_v5';
    const RETOPOLOGY_MODEL = 'v4.0';
    const RIG_MODEL = 'v3.0-20260909';
    const RIG_MAX_FACES = 100000;
    const INPUT_TYPES = ['object', 'side', 'tpose', 'multiview', 'splat'];
    const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
    const FORMATS = ['fbx', 'gltf', 'obj', 'stl', 'usdz', '3mf'];
    const VIEWS = ['front', 'left', 'back', 'right'];
    const GEOMETRY_QUALITIES = ['standard', 'detailed'];
    const RIG_TYPES = ['auto', 'biped', 'quadruped', 'hexapod', 'octopod', 'avian', 'serpentine', 'aquatic', 'others'];
    const RIG_SPECS = ['mixamo', 'tripo', 'actorcore', 'unity', 'unreal', 'vrm'];
    const BIPED_ANIMATIONS = [
        'preset:idle', 'preset:walk', 'preset:run', 'preset:jump', 'preset:climb',
        'preset:dive', 'preset:slash', 'preset:shoot', 'preset:hurt', 'preset:fall', 'preset:turn'
    ];
    const CREATURE_ANIMATIONS = [
        'preset:quadruped:walk', 'preset:hexapod:walk', 'preset:octopod:walk',
        'preset:serpentine:march', 'preset:aquatic:march'
    ];
    const ANIMATION_PRESETS = [...BIPED_ANIMATIONS, ...CREATURE_ANIMATIONS];

    // Presets only work on the skeleton they were made for; "auto" is resolved after rig-check.
    function animationsFor(rigType) {
        if (!rigType || rigType === 'biped') return BIPED_ANIMATIONS;
        if (rigType === 'auto') return ANIMATION_PRESETS;
        return CREATURE_ANIMATIONS.filter(preset => preset.startsWith(`preset:${rigType}:`));
    }
    function isRigActive(settings) {
        return Boolean(settings.autoRig && !['object', 'splat'].includes(settings.inputType));
    }
    // Auto Rig rejects models above 100,000 faces. Retopology output is always below that.
    function needsRigFaceCap(settings) {
        return isRigActive(settings) && !settings.retopology;
    }

    function faceRange(settings) {
        const { model, quad = false, geometryQuality = 'standard', smartLowPoly = false } = settings;
        const info = MODEL_INFO[model];
        let max;
        if (smartLowPoly && info.smartLowPoly) return [500, quad ? 10000 : 20000];
        if (quad && info.quadFaceMax) max = info.quadFaceMax;
        else max = (geometryQuality === 'detailed' && info.detailedFaceMax) || info.faceMax;
        if (needsRigFaceCap(settings)) max = Math.min(max, RIG_MAX_FACES);
        return [info.faceMin, max];
    }

    function estimateCredits({
        inputType, model, format = 'fbx', quad = false, forceSymmetry = false,
        imageModel = DEFAULT_IMAGE_MODEL, autoRig = false, animation = '', bake = true, textureSize = 4096, textureFormat = '',
        pivotToCenterBottom = false, flattenBottom = false,
        textureQuality = 'standard', texture = true, segment = false,
        retopology = false, printCheck = false, printRepair = false,
        geometryQuality = 'standard', smartLowPoly = false, generateParts = false
    }) {
        if (inputType === 'splat') {
            return {
                image: 0, multiview: 0, model: 30, texture: 0, geometry: 0,
                quadAddon: 0, smartLowPolyAddon: 0, partsAddon: 0, segmentation: 0,
                retopology: 0, printRepair: 0, conversion: 0, rig: 0, retarget: 0, total: 30
            };
        }
        if (RETIRED_MODELS.includes(model)) {
            throw new Error('H2.5 (v2.5-20250123) has been retired by Tripo; choose H3.5 or H3.1');
        }
        if (!(model in MODEL_INFO)) throw new Error('Unsupported model version');
        const info = MODEL_INFO[model];
        if (inputType === 'side' && !(imageModel in IMAGE_MODELS)) throw new Error('Unsupported image model');
        const image = inputType === 'side' ? IMAGE_MODELS[imageModel].credits : 0;
        const multiview = ['side', 'tpose'].includes(inputType) ? 10 : 0;
        const hasTexture = texture !== false && !generateParts;
        const baseModel = hasTexture ? info.credits : Math.max(0, info.credits - 10);
        const textureAddon = hasTexture
            ? (textureQuality === 'detailed' ? 10 : (textureQuality === 'extreme' ? 20 : 0))
            : 0;
        const geometry = (geometryQuality === 'detailed' && info.detailedGeometryCredits > 0) ? info.detailedGeometryCredits : 0;
        const quadAddon = (quad && info.quad && info.quadCredits > 0) ? info.quadCredits : 0;
        const smartLowPolyAddon = (smartLowPoly && info.smartLowPoly) ? 10 : 0;
        const partsAddon = (generateParts && info.generateParts) ? info.partsCredits : 0;
        const segmentation = segment ? 40 : 0;
        const retopologyCost = retopology ? (quad ? 40 : 35) : 0;
        const printRepairCost = (printCheck && printRepair) ? 10 : 0;
        const rigActive = isRigActive({ autoRig, inputType });
        const rig = rigActive ? 25 : 0;
        const retarget = (rigActive && animation) ? 10 : 0;

        const isUntexturedFormat = ['stl', '3mf'].includes(format);
        const canBake = hasTexture && !isUntexturedFormat;
        const effectiveBake = canBake ? (bake !== false) : false;
        const usesConvertQuad = Boolean(
            quad && format === 'fbx' && (!info.nativeQuad || forceSymmetry) && (!rigActive || forceSymmetry)
        );
        const hasAdvancedConvert = usesConvertQuad ||
            Boolean(pivotToCenterBottom) ||
            Boolean(flattenBottom) ||
            Boolean(effectiveBake && textureSize && Number(textureSize) !== 4096) ||
            Boolean(effectiveBake && textureFormat && String(textureFormat).toUpperCase() !== 'JPEG');
        const conversion = hasAdvancedConvert ? 10 : 5;

        const total = image + multiview + baseModel + textureAddon + geometry +
            quadAddon + smartLowPolyAddon + partsAddon + segmentation +
            retopologyCost + printRepairCost + conversion + rig + retarget;

        return {
            image, multiview, model: baseModel, texture: textureAddon, geometry,
            quadAddon, smartLowPolyAddon, partsAddon, segmentation,
            retopology: retopologyCost, printRepair: printRepairCost, conversion, rig, retarget,
            total
        };
    }

    function validateImage(file, label) {
        if (!file) throw new Error(`${label} image is required`);
        if (!IMAGE_MIME_TYPES.includes(file.type)) {
            throw new Error(`${label} must be a JPEG, PNG, or WebP image`);
        }
        if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
            throw new Error(`${label} must be non-empty and at most 20 MB`);
        }
    }

    function validateTaskTags(metadata, externalTaskId) {
        if (externalTaskId !== undefined && externalTaskId !== '') {
            if (typeof externalTaskId !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(externalTaskId)) {
                throw new Error('external_task_id must be 1–64 characters of letters, digits, or _ . : -');
            }
        }
        if (metadata !== undefined && metadata !== null) {
            if (typeof metadata !== 'object' || Array.isArray(metadata)) {
                throw new Error('Invalid task metadata: must be a key-value object');
            }
            const entries = Object.entries(metadata);
            if (entries.length > 16) {
                throw new Error('Invalid task metadata: maximum 16 key-value pairs allowed');
            }
            for (const [key, value] of entries) {
                if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) {
                    throw new Error('Invalid task metadata key: use lowercase letters, digits, or underscores (max 40 chars)');
                }
                if (typeof value !== 'string' || value.length < 1 || value.length > 128 ||
                    value.includes('@') || /[\x00-\x1F\x7F]/.test(value) || value.trim().length === 0) {
                    throw new Error('Invalid task metadata value: must be 1–128 non-whitespace chars without @ or control characters');
                }
            }
        }
    }

    function validateSettings(settings, files) {
        if (!INPUT_TYPES.includes(settings.inputType)) throw new Error('Unknown input mode');
        if (settings.inputType === 'splat') {
            validateImage(files.single, 'Source');
            validateTaskTags(settings.metadata, settings.externalTaskId);
            return;
        }
        if (RETIRED_MODELS.includes(settings.model)) {
            throw new Error('H2.5 (v2.5-20250123) has been retired by Tripo; choose H3.5 or H3.1');
        }
        if (!(settings.model in MODEL_INFO)) throw new Error('Unsupported model version');
        if (!FORMATS.includes(settings.format)) throw new Error('Unsupported output format');
        const info = MODEL_INFO[settings.model];

        if (settings.quad) {
            if (settings.model === 'P1-20260311') throw new Error('P1 does not support quad topology; choose P2 or disable quad');
            if (settings.model === 'v3.5-20261108') throw new Error('H3.5 does not support quad topology');
            if (!info.quad) throw new Error('Selected model does not support quad topology');
            if (!info.nativeQuad && settings.format !== 'fbx') {
                throw new Error('Quad topology requires FBX output (or P2 native quad model)');
            }
        }
        if (settings.forceSymmetry && (!settings.quad || settings.format !== 'fbx')) {
            throw new Error('Force symmetry requires quad topology and FBX output');
        }
        if (settings.upscale && !info.upscale) {
            throw new Error('Input upscaling is only supported on H3.5');
        }
        if (settings.bake && ['stl', '3mf'].includes(settings.format)) {
            throw new Error(`${settings.format.toUpperCase()} cannot contain baked textures`);
        }
        if (isRigActive(settings) && !['fbx', 'gltf'].includes(settings.format)) {
            throw new Error('Auto-rigging requires FBX or GLTF output');
        }
        if (settings.inputType === 'side' && settings.imageModel && !(settings.imageModel in IMAGE_MODELS)) {
            throw new Error('Unsupported image model');
        }
        if (settings.rigType && !RIG_TYPES.includes(settings.rigType)) throw new Error('Unsupported rig type');
        if (settings.rigSpec && !RIG_SPECS.includes(settings.rigSpec)) throw new Error('Unsupported rig spec');
        if (settings.animation && !ANIMATION_PRESETS.includes(settings.animation)) throw new Error('Unsupported animation preset');
        if (isRigActive(settings) && settings.animation && !animationsFor(settings.rigType).includes(settings.animation)) {
            throw new Error('Animation preset does not match the rig type');
        }
        if (settings.printCheck && settings.printSize !== undefined && settings.printSize !== '') {
            const size = Number(settings.printSize);
            if (!Number.isFinite(size) || size < 10 || size > 2000) {
                throw new Error('Printer target size must be between 10 and 2000 mm');
            }
        }
        if (settings.textureQuality && !TEXTURE_QUALITIES.includes(settings.textureQuality)) throw new Error('Unsupported texture quality');
        const textureModel = settings.textureModel || DEFAULT_TEXTURE_MODEL;
        if (!(textureModel in TEXTURE_MODELS)) throw new Error('Unsupported texture model');
        if (settings.texture !== false && !TEXTURE_MODELS[textureModel].qualities.includes(settings.textureQuality || 'standard')) {
            throw new Error('Texture S-v1.0 supports standard quality only');
        }
        if (settings.geometryQuality && !GEOMETRY_QUALITIES.includes(settings.geometryQuality)) throw new Error('Unsupported geometry quality');
        if (settings.textureSize && ![1024, 2048, 4096].includes(Number(settings.textureSize))) throw new Error('Unsupported texture size');
        if (settings.faceLimit !== undefined && settings.faceLimit !== '') {
            const faceLimit = Number(settings.faceLimit);
            const [min, max] = faceRange(settings);
            if (!Number.isSafeInteger(faceLimit) || faceLimit < min || faceLimit > max) {
                throw new Error(`Face limit for ${settings.model}${settings.quad ? ' (quad)' : ''} must be ${min}–${max}, or left blank`);
            }
        }
        if (settings.generateParts) {
            if (!info.generateParts) throw new Error('Part generation is only supported on H-series models');
            if (settings.quad) throw new Error('Part generation does not support quad topology');
            if (settings.smartLowPoly) throw new Error('Part generation is incompatible with smart low-poly');
        }
        if (settings.smartLowPoly && !info.smartLowPoly) {
            throw new Error('Smart Low-Poly is only supported on H3.1 and H3.0');
        }
        validateTaskTags(settings.metadata, settings.externalTaskId);

        if (settings.inputType === 'multiview') {
            validateImage(files.front, 'Front');
            if (!VIEWS.slice(1).some(view => files[view])) {
                throw new Error('Provide at least one more view (left, back, or right)');
            }
            for (const view of VIEWS.slice(1)) if (files[view]) validateImage(files[view], view);
        } else {
            validateImage(files.single, 'Source');
        }
    }

    function applyTaskTags(payload, settings = {}) {
        if (settings.metadata && typeof settings.metadata === 'object' && !Array.isArray(settings.metadata) && Object.keys(settings.metadata).length > 0) {
            payload.metadata = settings.metadata;
        }
        if (settings.externalTaskId) {
            payload.external_task_id = String(settings.externalTaskId);
        }
        return payload;
    }

    function buildModelPayload(inputOrInputs, settings, isMultiview = false) {
        const info = MODEL_INFO[settings.model];
        const payload = isMultiview ? { inputs: inputOrInputs } : { input: inputOrInputs };
        payload.model = settings.model;
        const hasTexture = settings.texture !== false && !settings.generateParts;
        if (settings.generateParts) {
            payload.generate_parts = true;
            payload.texture = false;
            payload.pbr = false;
        } else if (!hasTexture) {
            payload.texture = false;
            payload.pbr = false;
        } else {
            payload.texture = true;
            payload.pbr = true;
            payload.texture_quality = settings.textureQuality || 'standard';
            payload.texture_version = settings.textureModel || DEFAULT_TEXTURE_MODEL;
            payload.delight = settings.delight !== false;
            if (settings.textureAlignment) payload.texture_alignment = settings.textureAlignment;
            if (settings.orientation) payload.orientation = settings.orientation;
            if (settings.textureSeed !== undefined && settings.textureSeed !== '') payload.texture_seed = Number(settings.textureSeed);
        }
        if (settings.quad && info?.quad) {
            payload.quad = true;
        }
        if (settings.geometryQuality && info?.detailedGeometryCredits > 0) {
            payload.geometry_quality = settings.geometryQuality;
        }
        if (settings.upscale && info?.upscale) {
            payload.upscale = true;
        }
        if (settings.smartLowPoly && info?.smartLowPoly) payload.smart_low_poly = true;
        // multiview-to-model has no enable_image_autofix parameter.
        if (settings.enableImageAutofix && !isMultiview) payload.enable_image_autofix = true;
        if (settings.faceLimit !== undefined && settings.faceLimit !== '') payload.face_limit = Number(settings.faceLimit);
        else if (needsRigFaceCap(settings) && !settings.quad && faceRange({ ...settings, autoRig: false })[1] > RIG_MAX_FACES) {
            payload.face_limit = RIG_MAX_FACES;
        }
        if (settings.modelSeed !== undefined && settings.modelSeed !== '') payload.model_seed = Number(settings.modelSeed);
        if (settings.autoSize) payload.auto_size = true;
        if (settings.compress) payload.compress = settings.compress;
        if (settings.customParams && typeof settings.customParams === 'object') {
            for (const [k, v] of Object.entries(settings.customParams)) {
                if (k === 'upscale' && !info?.upscale) continue;
                if (!(k in payload)) payload[k] = v;
            }
        }
        return applyTaskTags(payload, settings);
    }

    function imageToModelPayload(input, settings) {
        return buildModelPayload(input, settings, false);
    }

    function modelPayload(inputs, settings) {
        return buildModelPayload(inputs, settings, true);
    }

    function posePayload(input, settings = {}) {
        const model = settings.imageModel || DEFAULT_IMAGE_MODEL;
        const payload = { input, template: 't_pose', model };
        if (IMAGE_MODELS[model].size) payload.size = IMAGE_MODELS[model].size;
        return applyTaskTags(payload, settings);
    }

    function splatPayload(input, settings = {}) {
        const payload = { input };
        if (settings.modelSeed !== undefined && settings.modelSeed !== '') {
            payload.model_seed = Number(settings.modelSeed);
        }
        return applyTaskTags(payload, settings);
    }

    function viewInputs(tokens) {
        return VIEWS.filter(view => tokens[view]).map(view => ({ [view]: tokens[view] }));
    }

    function convertPayload(taskId, settings) {
        const info = MODEL_INFO[settings.model];
        const isUntexturedFormat = ['stl', '3mf'].includes(settings.format);
        const canBake = settings.texture !== false && !settings.generateParts && !isUntexturedFormat;
        const bake = canBake ? (settings.bake !== false) : false;
        const payload = { input: taskId, format: settings.format.toUpperCase(), bake };
        if (bake && settings.textureSize && Number(settings.textureSize) !== 4096) {
            payload.texture_size = Number(settings.textureSize);
        }
        if (settings.textureFormat && bake) {
            payload.texture_format = String(settings.textureFormat).toUpperCase();
        }
        if (settings.format === 'fbx') {
            payload.fbx_preset = settings.fbxPreset || 'mixamo';
            if (settings.texturePackaging) payload.texture_packaging = settings.texturePackaging;
        }
        const sendConvertQuad = Boolean(
            settings.quad && settings.format === 'fbx' &&
            (!info?.nativeQuad || settings.forceSymmetry) &&
            (!isRigActive(settings) || settings.forceSymmetry)
        );
        if (sendConvertQuad) {
            payload.quad = true;
            if (settings.forceSymmetry) payload.force_symmetry = true;
            if (settings.faceLimit !== undefined && settings.faceLimit !== '') payload.face_limit = Number(settings.faceLimit);
        }
        if (settings.pivotToCenterBottom) payload.pivot_to_center_bottom = true;
        if (settings.flattenBottom) payload.flatten_bottom = true;
        return applyTaskTags(payload, settings);
    }

    function segmentPayload(taskId, options = {}, settings = {}) {
        const payload = { input: taskId };
        if (options.model) payload.model = options.model;
        if (options.granularity) payload.segmentation_granularity = options.granularity;
        if (options.splitByConnectivity !== undefined) payload.split_by_connectivity = options.splitByConnectivity;
        return applyTaskTags(payload, settings);
    }

    function retopologyPayload(taskId, settings = {}) {
        const payload = {
            input: taskId,
            model: RETOPOLOGY_MODEL,
            smart_uv: true,
            bake: settings.texture !== false && !settings.generateParts
        };
        if (settings.quad) payload.quad = true;
        const maxDecimateFaces = settings.quad ? 25000 : 20000;
        if (settings.faceLimit !== undefined && settings.faceLimit !== '') {
            const limit = Number(settings.faceLimit);
            if (Number.isSafeInteger(limit) && limit >= 500 && limit <= maxDecimateFaces) {
                payload.face_limit = limit;
            }
        }
        return applyTaskTags(payload, settings);
    }

    function printAutofixPayload(taskId, settings = {}) {
        const size = Number(settings.printSize);
        const payload = {
            input: taskId,
            model: 'default',
            autofix_3d_printer: Boolean(settings.printRepair),
            max_size_3d_printer: Number.isFinite(size) && size > 0 ? size : 100
        };
        return applyTaskTags(payload, settings);
    }

    function resolveRigType(settings = {}, detected = null) {
        if (settings.rigType && settings.rigType !== 'auto') return settings.rigType;
        return detected && detected !== 'auto' && RIG_TYPES.includes(detected) ? detected : 'biped';
    }

    function rigPayload(taskId, settings = {}, detectedRigType = null) {
        const effectiveRigType = resolveRigType(settings, detectedRigType);
        const outFormat = settings.format === 'fbx' ? 'fbx' : 'glb';
        const payload = {
            model: RIG_MODEL,
            rig_type: effectiveRigType,
            input: taskId,
            out_format: outFormat
        };
        if (effectiveRigType === 'biped') {
            payload.spec = settings.rigSpec || 'mixamo';
        }
        return applyTaskTags(payload, settings);
    }

    function retargetPayload(taskId, settings = {}) {
        const outFormat = settings.format === 'fbx' ? 'fbx' : 'glb';
        const payload = {
            input: taskId,
            animation: settings.animation,
            out_format: outFormat
        };
        if (settings.animateInPlace) payload.animate_in_place = true;
        return applyTaskTags(payload, settings);
    }

    function parseJsonConfig(raw) {
        let parsed;
        if (typeof raw === 'string') {
            try {
                parsed = JSON.parse(raw);
            } catch (err) {
                throw new Error(`JSON parse error: ${err.message}`);
            }
        } else if (raw && typeof raw === 'object') {
            parsed = raw;
        } else {
            throw new Error('Expected JSON string or object');
        }

        const result = {};
        const known = {
            model: ['model', 'model_version', 'modelVersion'],
            inputType: ['inputType', 'input_type', 'type', 'starting_point', 'startingPoint'],
            format: ['format', 'output_format', 'outputFormat', 'out_format'],
            texture: ['texture', 'pbr', 'enableTexture', 'enable_texture'],
            faceLimit: ['faceLimit', 'face_limit'],
            quad: ['quad'],
            forceSymmetry: ['forceSymmetry', 'force_symmetry'],
            bake: ['bake'],
            textureSize: ['textureSize', 'texture_size'],
            textureQuality: ['textureQuality', 'texture_quality'],
            textureModel: ['textureModel', 'texture_model', 'texture_version', 'textureVersion'],
            imageModel: ['imageModel', 'image_model'],
            texturePackaging: ['texturePackaging', 'texture_packaging', 'packaging'],
            pivotToCenterBottom: ['pivotToCenterBottom', 'pivot_to_center_bottom', 'pivot'],
            flattenBottom: ['flattenBottom', 'flatten_bottom'],
            textureFormat: ['textureFormat', 'texture_format'],
            geometryQuality: ['geometryQuality', 'geometry_quality'],
            delight: ['delight'],
            upscale: ['upscale'],
            smartLowPoly: ['smartLowPoly', 'smart_low_poly'],
            generateParts: ['generateParts', 'generate_parts'],
            enableImageAutofix: ['enableImageAutofix', 'enable_image_autofix', 'autofix'],
            textureAlignment: ['textureAlignment', 'texture_alignment'],
            orientation: ['orientation'],
            retopology: ['retopology', 'decimate', 'smart_uv', 'smartUv'],
            printCheck: ['printCheck', 'print_check', 'checkPrint'],
            printRepair: ['printRepair', 'print_repair', 'autofix_3d_printer', 'autofix3dPrinter'],
            printSize: ['printSize', 'print_size', 'max_size_3d_printer', 'maxSize3dPrinter'],
            autoRig: ['autoRig', 'auto_rig', 'rig'],
            rigType: ['rigType', 'rig_type'],
            rigSpec: ['rigSpec', 'rig_spec', 'spec'],
            animation: ['animation', 'animationPreset', 'animation_preset'],
            animateInPlace: ['animateInPlace', 'animate_in_place'],
            segment: ['segment', 'segmentation'],
            metadata: ['metadata'],
            externalTaskId: ['externalTaskId', 'external_task_id']
        };

        const handledKeys = new Set();
        for (const [field, aliases] of Object.entries(known)) {
            for (const alias of aliases) {
                if (alias in parsed) {
                    result[field] = parsed[alias];
                    handledKeys.add(alias);
                    break;
                }
            }
        }

        if (typeof result.format === 'string') {
            result.format = result.format.toLowerCase();
            if (result.format === 'glb') result.format = 'gltf';
        }

        const customParams = {};
        for (const [key, value] of Object.entries(parsed)) {
            if (!handledKeys.has(key) && !['input', 'inputs', 'files', 'prompt'].includes(key)) {
                customParams[key] = value;
            }
        }
        if (Object.keys(customParams).length > 0) {
            result.customParams = customParams;
        }
        return result;
    }

    function exportJsonConfig(settings) {
        const hasTexture = settings.texture !== false && !settings.generateParts;
        const canBake = hasTexture && !['stl', '3mf'].includes(settings.format);
        const out = {
            model: settings.model || DEFAULT_MODEL,
            inputType: settings.inputType || 'side',
            format: settings.format || 'fbx',
            texture: hasTexture,
            faceLimit: settings.faceLimit !== undefined && settings.faceLimit !== '' ? Number(settings.faceLimit) : null,
            geometryQuality: settings.geometryQuality || 'standard',
            textureQuality: settings.textureQuality || 'standard',
            textureModel: settings.textureModel || DEFAULT_TEXTURE_MODEL,
            textureSize: settings.textureSize ? Number(settings.textureSize) : 4096,
            bake: canBake ? (settings.bake !== false) : false,
            quad: !!settings.quad,
            forceSymmetry: !!settings.forceSymmetry,
            delight: hasTexture && settings.delight !== false,
            autoRig: !!settings.autoRig && !['object', 'splat'].includes(settings.inputType),
            rigType: settings.rigType || 'biped',
            rigSpec: settings.rigSpec || 'mixamo',
            segment: !!settings.segment
        };
        if (out.inputType === 'side') out.imageModel = settings.imageModel || DEFAULT_IMAGE_MODEL;
        if (settings.upscale) out.upscale = true;
        if (settings.retopology) out.retopology = true;
        if (settings.printCheck) {
            out.printCheck = true;
            if (settings.printRepair) out.printRepair = true;
            if (settings.printSize) out.printSize = Number(settings.printSize);
        }
        if (out.autoRig && settings.animation) {
            out.animation = settings.animation;
            if (settings.animateInPlace) out.animateInPlace = true;
        }
        if (settings.format === 'fbx' && settings.texturePackaging) out.texturePackaging = settings.texturePackaging;
        if (settings.pivotToCenterBottom) out.pivotToCenterBottom = true;
        if (settings.flattenBottom) out.flattenBottom = true;
        if (settings.smartLowPoly) out.smartLowPoly = true;
        if (settings.generateParts) out.generateParts = true;
        if (settings.enableImageAutofix) out.enableImageAutofix = true;
        if (settings.textureAlignment) out.textureAlignment = settings.textureAlignment;
        if (settings.orientation) out.orientation = settings.orientation;
        if (settings.textureFormat) out.textureFormat = settings.textureFormat;
        if (settings.metadata && typeof settings.metadata === 'object' && Object.keys(settings.metadata).length > 0) {
            out.metadata = settings.metadata;
        }
        if (settings.externalTaskId) out.externalTaskId = settings.externalTaskId;
        if (settings.customParams) Object.assign(out, settings.customParams);
        return JSON.stringify(out, null, 2);
    }

    function allowedResultUrl(raw) {
        if (typeof raw !== 'string' || raw.length > 16384) return null;
        try {
            const parsed = new URL(raw);
            if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null;
            const host = parsed.hostname.toLowerCase();
            const isTripoAi = host === 'tripo3d.ai' || host.endsWith('.tripo3d.ai');
            const isTripoCom = host === 'tripo3d.com' || host.endsWith('.tripo3d.com');
            if (!isTripoAi && !isTripoCom) return null;
            return parsed;
        } catch { return null; }
    }

    function resultUrl(output, field) {
        let url = output && (output[field] || output.generate_multiview_image?.[field]);
        if (!url && field === 'model_url' && output) {
            url = output.seg_model_url || output.pbr_model || output.base_model;
        }
        if (typeof url !== 'string') throw new Error(`Task result has no ${field}`);
        const parsed = allowedResultUrl(url);
        if (!parsed) throw new Error(`Task result ${field} is not a supported Tripo file URL`);
        return parsed.href;
    }

    return {
        withTags: applyTaskTags,
        MAX_IMAGE_BYTES, RETIRED_MODELS, MODEL_INFO, DEFAULT_MODEL, TEXTURE_MODELS, IMAGE_MODELS, RIG_MAX_FACES,
        INPUT_TYPES, IMAGE_MIME_TYPES, FORMATS, VIEWS, TEXTURE_QUALITIES,
        GEOMETRY_QUALITIES, RIG_TYPES, RIG_SPECS, BIPED_ANIMATIONS, CREATURE_ANIMATIONS,
        ANIMATION_PRESETS, animationsFor, needsRigFaceCap, resolveRigType, faceRange, estimateCredits, validateImage, validateTaskTags,
        validateSettings, imageToModelPayload, modelPayload, posePayload, splatPayload, viewInputs,
        convertPayload, segmentPayload, retopologyPayload, printAutofixPayload,
        rigPayload, retargetPayload, parseJsonConfig, exportJsonConfig,
        resultUrl, allowedResultUrl
    };
});
