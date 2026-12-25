'use strict';

const P = TripoPipeline;
const I = TripoI18n;
const t = (key, values) => I.translate(document.documentElement.lang, key, values);
const errorText = error => I.localizeError(document.documentElement.lang, error.message);
const el = id => document.getElementById(id);
const apiKeyInput = el('apiKey');
const pipelineCard = el('pipelineCard');
const apiKeyCard = el('apiKeyCard');
const runBtn = el('runBtn');
const logBox = el('logs');
// Remove legacy keys once. New keys never go into browser storage.
try { localStorage.removeItem('tripo_api_key'); } catch {}
try { sessionStorage.removeItem('tripo_api_key'); } catch {}
let sessionApplied = false;
let running = false;
apiKeyInput.value = '';

function translatedNode(node, key, values = {}) {
    node.dataset.i18n = key;
    node.dataset.i18nValues = JSON.stringify(values);
    const resolved = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value && typeof value === 'object' && value.key ? t(value.key) : value]));
    node.textContent = t(key, resolved);
}
function setStatus(key, kind = '', values = {}) {
    translatedNode(el('pipelineStatus'), key, values);
    el('pipelineStatus').className = `status-pill ${kind}`;
}
function showKeyState() {
    apiKeyCard.hidden = sessionApplied;
    pipelineCard.hidden = !sessionApplied;
    translatedNode(el('connectionStatus'), sessionApplied ? 'keyApplied' : 'keyNotApplied');
    el('connectionStatus').className = `connection-pill ${sessionApplied ? 'connected' : 'disconnected'}`;
    el('keyStateDot').className = `api-state-dot${sessionApplied ? ' connected' : ''}`;
    return fetchBalance();
}
async function fetchBalance() {
    const badge = el('accountBalanceBadge');
    if (!badge) return;
    if (!sessionApplied) {
        badge.hidden = true;
        badge.textContent = '';
        return;
    }
    try {
        const response = await fetch('/api/v3/account/balance', { signal: AbortSignal.timeout(8000) });
        if (response.ok) {
            const json = await response.json();
            const data = json.data || {};
            const balance = data.balance;
            if (typeof balance === 'number') {
                const usd = typeof data.balance_amount === 'string' ? data.balance_amount : (balance * 0.01).toFixed(2);
                if (typeof data.frozen === 'number' && data.frozen > 0) {
                    const frozenUsd = typeof data.frozen_amount === 'string' ? data.frozen_amount : (data.frozen * 0.01).toFixed(2);
                    badge.textContent = t('accountBalanceFrozen', {
                        credits: balance.toLocaleString(document.documentElement.lang),
                        usd,
                        frozen: data.frozen.toLocaleString(document.documentElement.lang),
                        frozenUsd
                    });
                } else {
                    badge.textContent = t('accountBalance', { credits: balance.toLocaleString(document.documentElement.lang), usd });
                }
                badge.hidden = false;
            }
        }
    } catch {}
}
showKeyState();
async function sessionRequest(method, body) {
    const response = await fetch('/api/session', {
        method, credentials: 'same-origin', signal: AbortSignal.timeout(15000),
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
    return readApiResponse(response);
}
const sessionReady = sessionRequest('GET').then(async response => {
    sessionApplied = response.data.connected === true;
    await showKeyState();
}).catch(async () => { sessionApplied = false; await showKeyState(); });
el('applyKeyBtn').addEventListener('click', async () => {
    await sessionReady;
    const value = apiKeyInput.value.trim();
    if (!value) {
        el('keyError').hidden = false;
        translatedNode(el('keyError'), 'enterKey');
        return;
    }
    el('applyKeyBtn').disabled = true;
    apiKeyInput.value = '';
    try {
        await sessionRequest('POST', { apiKey: value });
        sessionApplied = true;
        el('keyError').hidden = true;
        showKeyState();
    } catch (error) {
        el('keyError').hidden = false;
        translatedNode(el('keyError'), 'keyFailure', { error: errorText(error) });
    } finally { el('applyKeyBtn').disabled = false; }
});
el('changeKeyBtn').addEventListener('click', async () => {
    el('changeKeyBtn').disabled = true;
    try {
        await sessionRequest('DELETE');
        sessionApplied = false;
        showKeyState();
    } catch (error) { log('disconnectFailure', { error: errorText(error) }, 'error'); }
    finally { el('changeKeyBtn').disabled = false; }
});
apiKeyInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') el('applyKeyBtn').click();
});

const modelModal = el('modelModal');
const modelInfoBtn = el('modelInfoBtn');
const closeModalBtn = el('closeModalBtn');
const closeModalFooterBtn = el('closeModalFooterBtn');
if (modelInfoBtn && modelModal) {
    modelInfoBtn.addEventListener('click', () => {
        if (typeof modelModal.showModal === 'function') modelModal.showModal();
        else modelModal.hidden = false;
    });
}
const closeModal = () => {
    if (modelModal) {
        if (typeof modelModal.close === 'function') modelModal.close();
        else modelModal.hidden = true;
    }
};
if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);
if (closeModalFooterBtn) closeModalFooterBtn.addEventListener('click', closeModal);
if (modelModal) {
    modelModal.addEventListener('click', event => {
        if (event.target === modelModal) closeModal();
    });
}

let previewUrl;
let customTripoParams = {};
let customTaskMetadata;
let customExternalTaskId = '';
el('imageFile').addEventListener('change', () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const file = el('imageFile').files[0];
    el('sourcePreview').hidden = true;
    el('sourceFileInfo').textContent = file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(2)} MB` : t('noImage');
    if (file && P.IMAGE_MIME_TYPES.includes(file.type) && file.size <= P.MAX_IMAGE_BYTES) {
        previewUrl = URL.createObjectURL(file);
        el('sourcePreview').src = previewUrl;
        el('sourcePreview').hidden = false;
    }
});

function settings() {
    return {
        inputType: el('inputType').value,
        model: el('paramModelVersion').value,
        faceLimit: el('paramFaceLimit').value.trim(),
        format: el('paramFormat').value,
        texture: el('paramTexture') ? el('paramTexture').checked : true,
        bake: el('paramBake').checked,
        texturePackaging: el('paramTexturePackaging')?.checked ? 'zip' : 'embedded',
        pivotToCenterBottom: el('paramPivot') ? el('paramPivot').checked : false,
        textureSize: el('paramTextureSize') ? Number(el('paramTextureSize').value) : 4096,
        textureQuality: el('paramTextureQuality') ? el('paramTextureQuality').value : 'standard',
        geometryQuality: el('paramGeometryQuality') ? el('paramGeometryQuality').value : 'standard',
        quad: el('paramQuad').checked,
        forceSymmetry: el('paramForceSymmetry') ? el('paramForceSymmetry').checked : false,
        delight: el('paramDelight') ? el('paramDelight').checked : true,
        upscale: el('paramUpscale') ? el('paramUpscale').checked : false,
        enableImageAutofix: el('paramAutofix') ? el('paramAutofix').checked : false,
        smartLowPoly: el('paramSmartLowPoly') ? el('paramSmartLowPoly').checked : false,
        generateParts: el('paramGenerateParts') ? el('paramGenerateParts').checked : false,
        segment: el('paramSegment') ? el('paramSegment').checked : false,
        retopology: el('paramRetopology') ? el('paramRetopology').checked : false,
        printCheck: el('paramPrintCheck') ? el('paramPrintCheck').checked : false,
        printRepair: el('paramPrintRepair') ? el('paramPrintRepair').checked : false,
        printSize: el('paramPrintSize') ? Number(el('paramPrintSize').value || 100) : 100,
        autoRig: el('paramRig') ? el('paramRig').checked : false,
        rigType: el('paramRigType') ? el('paramRigType').value : 'biped',
        rigSpec: el('paramRigSpec') ? el('paramRigSpec').value : 'mixamo',
        animation: el('paramAnimation') ? el('paramAnimation').value : '',
        animateInPlace: el('paramAnimateInPlace') ? el('paramAnimateInPlace').checked : false,
        metadata: customTaskMetadata,
        externalTaskId: customExternalTaskId,
        customParams: customTripoParams
    };
}
function syncOptions() {
    el('validationError').hidden = true;
    const inputMode = el('inputType').value;
    const isMultiview = inputMode === 'multiview';
    const isObject = inputMode === 'object';
    const isSplat = inputMode === 'splat';
    const descKey = isSplat ? 'splatHint' : (isObject ? 'singleObjectHint' : (isMultiview ? 'separateImages' : 'simpleBackground'));
    el('inputDescription').textContent = t(descKey);
    el('singleInput').hidden = isMultiview;
    el('viewInputs').hidden = !isMultiview;

    const uploadHeading = el('uploadHeading');
    if (uploadHeading) translatedNode(uploadHeading, (isObject || isSplat) ? 'addObject' : 'addCharacter');
    const chooseImageLabel = el('chooseImageLabel');
    if (chooseImageLabel) translatedNode(chooseImageLabel, (isObject || isSplat) ? 'chooseObjectImage' : 'chooseImage');
    if (!running) translatedNode(runBtn, (isObject || isSplat) ? 'generateModel' : 'generate');

    const modelHints = {
        'v3.5-20261108': 'modelHintH35',
        'v3.1-20260211': 'modelHintH31',
        'P2-20260801': 'modelHintP2',
        'P1-20260311': 'modelHintP1',
        'v3.0-20250812': 'modelHintH30'
    };
    const model = el('paramModelVersion').value;
    const info = P.MODEL_INFO[model] || {};
    const hintKey = modelHints[model];
    const modelHintNode = el('modelSummaryHint');
    if (modelHintNode && hintKey) {
        translatedNode(modelHintNode, hintKey);
    }

    const format = el('paramFormat').value;
    const isUntexturedFormat = ['stl', '3mf'].includes(format);

    ['paramModelVersion', 'paramFormat', 'paramFaceLimit', 'paramTextureQuality'].forEach(id => {
        if (el(id)) el(id).disabled = isSplat;
    });

    const smartLowPolyNode = el('paramSmartLowPoly');
    if (smartLowPolyNode) {
        if (isSplat || !info.smartLowPoly) smartLowPolyNode.checked = false;
        smartLowPolyNode.disabled = isSplat || !info.smartLowPoly;
    }
    const smartLowPoly = Boolean(smartLowPolyNode?.checked);

    const upscaleNode = el('paramUpscale');
    if (upscaleNode) {
        if (isSplat || !info.upscale) upscaleNode.checked = false;
        upscaleNode.disabled = isSplat || !info.upscale;
    }

    const quad = el('paramQuad');
    const generateParts = el('paramGenerateParts');
    const canParts = Boolean(!isSplat && info.generateParts && !quad.checked && !smartLowPoly);
    if (generateParts) {
        if (!canParts) generateParts.checked = false;
        generateParts.disabled = !canParts;
    }
    const hasParts = Boolean(generateParts?.checked);

    const textureToggle = el('paramTexture');
    if (textureToggle) {
        if (isSplat || hasParts) {
            if (hasParts) textureToggle.checked = false;
            textureToggle.disabled = true;
        } else {
            textureToggle.disabled = false;
        }
    }
    const hasTexture = !isSplat && (textureToggle ? (textureToggle.checked && !hasParts) : !hasParts);

    const canQuad = Boolean(!isSplat && info.quad && !hasParts && (info.nativeQuad || format === 'fbx'));
    if (!canQuad) quad.checked = false;
    quad.disabled = !canQuad;

    const packagingOption = el('packagingOption');
    const texturePackaging = el('paramTexturePackaging');
    const canPackage = !isSplat && format === 'fbx' && hasTexture;
    if (packagingOption) packagingOption.hidden = isSplat || format !== 'fbx';
    if (texturePackaging) {
        if (!canPackage) texturePackaging.checked = false;
        texturePackaging.disabled = !canPackage;
    }

    const geomQuality = el('paramGeometryQuality');
    const geomQualityField = el('geometryQualityField');
    const supportsGeomQuality = !isSplat && Boolean(info.detailedGeometryCredits > 0);
    if (geomQuality) {
        geomQuality.disabled = !supportsGeomQuality;
        if (!supportsGeomQuality) geomQuality.value = 'standard';
    }
    if (geomQualityField) geomQualityField.hidden = !supportsGeomQuality;

    const textureQuality = el('paramTextureQuality');
    if (textureQuality) {
        textureQuality.disabled = isSplat || !hasTexture;
    }

    const delight = el('paramDelight');
    if (delight) {
        if (!hasTexture) delight.checked = false;
        delight.disabled = !hasTexture;
    }

    const bake = el('paramBake');
    const canBake = !isSplat && hasTexture && !isUntexturedFormat;
    if (!canBake) bake.checked = false;
    bake.disabled = !canBake;

    const textureSize = el('paramTextureSize');
    if (textureSize) {
        textureSize.disabled = isSplat || !bake.checked || !canBake;
    }

    ['paramPivot', 'paramSegment', 'paramAutofix', 'paramRetopology'].forEach(id => {
        const node = el(id);
        if (node) {
            if (isSplat) node.checked = false;
            node.disabled = isSplat;
        }
    });

    const printCheck = el('paramPrintCheck');
    const printOptionsGroup = el('printOptionsGroup');
    if (printCheck) {
        if (isSplat) printCheck.checked = false;
        printCheck.disabled = isSplat;
    }
    if (printOptionsGroup) printOptionsGroup.hidden = isSplat || !printCheck?.checked;

    const rig = el('paramRig');
    const rigOption = el('rigOption');
    const rigNote = el('rigNote');
    const rigControlsGroup = el('rigControlsGroup');
    const rigType = el('paramRigType');
    const rigSpec = el('paramRigSpec');
    const animation = el('paramAnimation');
    const animateInPlace = el('paramAnimateInPlace');
    const canRig = !isSplat && !isObject && ['fbx', 'gltf'].includes(format);
    if (rig) {
        if (!canRig) rig.checked = false;
        rig.disabled = !canRig;
    }
    if (rigOption) rigOption.hidden = isObject || isSplat;
    if (rigNote) rigNote.hidden = isObject || isSplat;
    const showRigControls = Boolean(rig?.checked && canRig);
    if (rigControlsGroup) rigControlsGroup.hidden = !showRigControls;
    if (rigSpec) {
        const currentRigType = rigType ? rigType.value : 'biped';
        rigSpec.disabled = !showRigControls || !['biped', 'auto'].includes(currentRigType);
    }
    if (animateInPlace) {
        if (!showRigControls || !animation?.value) animateInPlace.checked = false;
        animateInPlace.disabled = !showRigControls || !animation?.value;
    }

    const forceSymmetry = el('paramForceSymmetry');
    if (forceSymmetry) {
        const canSymmetry = Boolean(!isSplat && quad.checked && format === 'fbx' && !showRigControls);
        if (!canSymmetry) forceSymmetry.checked = false;
        forceSymmetry.disabled = !canSymmetry;
    }

    const [min, max] = P.faceRange(model, quad.checked, geomQuality?.value, smartLowPoly);
    el('paramFaceLimit').min = min;
    el('paramFaceLimit').max = max;
    const rawFaces = el('paramFaceLimit').value.trim();
    const faces = Number(rawFaces);
    const invalidFaces = !isSplat && rawFaces !== '' && (!Number.isSafeInteger(faces) || faces < min || faces > max);
    if (isSplat) {
        el('faceHint').textContent = '';
        el('faceHint').className = 'helper';
    } else {
        const recMin = !smartLowPoly && info.recommendedFaceMin && !invalidFaces && rawFaces !== '' && faces < info.recommendedFaceMin
            ? ` ${t('faceRecommendedMin', { min: info.recommendedFaceMin.toLocaleString(document.documentElement.lang) })}`
            : '';
        el('faceHint').textContent = `${invalidFaces ? t('invalid') + ' ' : ''}${t('allowedFaces', { min: min.toLocaleString(document.documentElement.lang), max: max.toLocaleString(document.documentElement.lang) })}${recMin}`;
        el('faceHint').className = invalidFaces ? 'error' : 'muted';
    }
    runBtn.disabled = invalidFaces || running;

    const cost = P.estimateCredits(settings());
    el('creditTotal').textContent = t('credits', { count: cost.total });
    if (isSplat) {
        el('costEstimate').textContent = t('splatCostBreakdown', {
            usd: (cost.total * 0.01).toFixed(2),
            model: cost.model
        });
    } else {
        const addons = cost.geometry + cost.quadAddon + cost.smartLowPolyAddon + cost.partsAddon +
            cost.segmentation + cost.retopology + cost.printRepair + cost.retarget;
        el('costEstimate').textContent = t('costBreakdown', {
            usd: (cost.total * 0.01).toFixed(2),
            image: cost.image,
            views: cost.multiview,
            model: cost.model,
            texture: cost.texture,
            addons,
            export: cost.conversion,
            rig: cost.rig
        });
    }
}
[
    'inputType', 'paramModelVersion', 'paramFormat', 'paramTexture', 'paramQuad',
    'paramForceSymmetry', 'paramRig', 'paramRigType', 'paramRigSpec', 'paramAnimation',
    'paramAnimateInPlace', 'paramBake', 'paramDelight', 'paramUpscale', 'paramAutofix',
    'paramSmartLowPoly', 'paramGenerateParts', 'paramTextureQuality', 'paramTextureSize',
    'paramGeometryQuality', 'paramSegment', 'paramRetopology', 'paramPrintCheck',
    'paramPrintRepair', 'paramTexturePackaging', 'paramPivot'
].forEach(id => {
    const node = el(id);
    if (node) node.addEventListener('change', syncOptions);
});
el('paramFaceLimit').addEventListener('input', syncOptions);
if (el('paramPrintSize')) el('paramPrintSize').addEventListener('input', syncOptions);

const jsonModal = el('jsonModal');
const jsonConfigBtn = el('jsonConfigBtn');
const closeJsonModalBtn = el('closeJsonModalBtn');
const applyJsonBtn = el('applyJsonBtn');
const copyJsonBtn = el('copyJsonBtn');
const jsonConfigText = el('jsonConfigText');
const jsonError = el('jsonError');
const jsonSuccess = el('jsonSuccess');

if (jsonConfigBtn && jsonModal) {
    jsonConfigBtn.addEventListener('click', () => {
        if (jsonError) jsonError.hidden = true;
        if (jsonSuccess) jsonSuccess.hidden = true;
        if (jsonConfigText) jsonConfigText.value = P.exportJsonConfig(settings());
        if (typeof jsonModal.showModal === 'function') jsonModal.showModal();
        else jsonModal.hidden = false;
    });
}
const closeJsonModal = () => {
    if (jsonModal) {
        if (typeof jsonModal.close === 'function') jsonModal.close();
        else jsonModal.hidden = true;
    }
};
if (closeJsonModalBtn) closeJsonModalBtn.addEventListener('click', closeJsonModal);
if (jsonModal) {
    jsonModal.addEventListener('click', event => {
        if (event.target === jsonModal) closeJsonModal();
    });
}
if (copyJsonBtn) {
    copyJsonBtn.addEventListener('click', async () => {
        const text = jsonConfigText ? jsonConfigText.value : P.exportJsonConfig(settings());
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            if (jsonConfigText) {
                jsonConfigText.select();
                try { document.execCommand('copy'); } catch {}
            }
        }
        if (jsonSuccess) {
            jsonSuccess.textContent = t('jsonCopied');
            jsonSuccess.hidden = false;
        }
    });
}
if (applyJsonBtn) {
    applyJsonBtn.addEventListener('click', () => {
        if (jsonError) jsonError.hidden = true;
        if (jsonSuccess) jsonSuccess.hidden = true;
        try {
            const raw = jsonConfigText.value.trim();
            if (!raw) throw new Error('JSON is empty');
            const cfg = P.parseJsonConfig(raw);
            if (cfg.model && P.RETIRED_MODELS.includes(cfg.model)) {
                throw new Error('H2.5 (v2.5-20250123) has been retired by Tripo; choose H3.1 or H3.5');
            }
            if (cfg.inputType && el('inputType')) el('inputType').value = cfg.inputType;
            if (cfg.model && el('paramModelVersion')) el('paramModelVersion').value = cfg.model;
            if (cfg.format && el('paramFormat')) el('paramFormat').value = cfg.format.toLowerCase();
            if (cfg.faceLimit !== undefined && el('paramFaceLimit')) el('paramFaceLimit').value = cfg.faceLimit === null ? '' : String(cfg.faceLimit);
            if (cfg.bake !== undefined && el('paramBake')) el('paramBake').checked = !!cfg.bake;
            if (cfg.textureSize && el('paramTextureSize')) el('paramTextureSize').value = String(cfg.textureSize);
            if (cfg.textureQuality && el('paramTextureQuality')) el('paramTextureQuality').value = cfg.textureQuality;
            if (cfg.geometryQuality && el('paramGeometryQuality')) el('paramGeometryQuality').value = cfg.geometryQuality;
            if (cfg.quad !== undefined && el('paramQuad')) el('paramQuad').checked = !!cfg.quad;
            if (cfg.forceSymmetry !== undefined && el('paramForceSymmetry')) el('paramForceSymmetry').checked = !!cfg.forceSymmetry;
            if (cfg.texture !== undefined && el('paramTexture')) el('paramTexture').checked = !!cfg.texture;
            if (cfg.delight !== undefined && el('paramDelight')) el('paramDelight').checked = !!cfg.delight;
            if (cfg.upscale !== undefined && el('paramUpscale')) el('paramUpscale').checked = !!cfg.upscale;
            if (cfg.enableImageAutofix !== undefined && el('paramAutofix')) el('paramAutofix').checked = !!cfg.enableImageAutofix;
            if (cfg.smartLowPoly !== undefined && el('paramSmartLowPoly')) el('paramSmartLowPoly').checked = !!cfg.smartLowPoly;
            if (cfg.generateParts !== undefined && el('paramGenerateParts')) el('paramGenerateParts').checked = !!cfg.generateParts;
            if (cfg.segment !== undefined && el('paramSegment')) el('paramSegment').checked = !!cfg.segment;
            if (cfg.retopology !== undefined && el('paramRetopology')) el('paramRetopology').checked = !!cfg.retopology;
            if (cfg.printCheck !== undefined && el('paramPrintCheck')) el('paramPrintCheck').checked = !!cfg.printCheck;
            if (cfg.printRepair !== undefined && el('paramPrintRepair')) el('paramPrintRepair').checked = !!cfg.printRepair;
            if (cfg.printSize !== undefined && el('paramPrintSize')) el('paramPrintSize').value = String(cfg.printSize);
            if (cfg.texturePackaging !== undefined && el('paramTexturePackaging')) el('paramTexturePackaging').checked = cfg.texturePackaging === 'zip';
            if (cfg.pivotToCenterBottom !== undefined && el('paramPivot')) el('paramPivot').checked = !!cfg.pivotToCenterBottom;
            if (cfg.autoRig !== undefined && el('paramRig')) el('paramRig').checked = !!cfg.autoRig;
            if (cfg.rigType && el('paramRigType')) el('paramRigType').value = cfg.rigType;
            if (cfg.rigSpec && el('paramRigSpec')) el('paramRigSpec').value = cfg.rigSpec;
            if (cfg.animation !== undefined && el('paramAnimation')) el('paramAnimation').value = cfg.animation || '';
            if (cfg.animateInPlace !== undefined && el('paramAnimateInPlace')) el('paramAnimateInPlace').checked = !!cfg.animateInPlace;
            P.validateTaskTags(cfg.metadata, cfg.externalTaskId);
            customTaskMetadata = cfg.metadata;
            customExternalTaskId = cfg.externalTaskId || '';
            customTripoParams = cfg.customParams || {};
            syncOptions();
            if (jsonSuccess) {
                jsonSuccess.textContent = t('jsonApplied');
                jsonSuccess.hidden = false;
            }
            setTimeout(closeJsonModal, 800);
        } catch (err) {
            if (jsonError) {
                jsonError.textContent = errorText(err);
                jsonError.hidden = false;
            }
        }
    });
}

const historyModal = el('historyModal');
const usageHistoryBtn = el('usageHistoryBtn');
const closeHistoryModalBtn = el('closeHistoryModalBtn');
const closeHistoryFooterBtn = el('closeHistoryFooterBtn');
const refreshHistoryBtn = el('refreshHistoryBtn');
const historyStatus = el('historyStatus');
const historyList = el('historyList');

async function loadUsageHistory() {
    if (!historyStatus || !historyList) return;
    historyList.replaceChildren();
    historyStatus.className = 'helper';
    historyStatus.textContent = t('historyLoading');
    try {
        const end = new Date();
        const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
        const query = `start_time=${encodeURIComponent(start.toISOString())}&end_time=${encodeURIComponent(end.toISOString())}&page_size=25`;
        const response = await fetch(`/api/v3/account/usage/history?${query}`, {
            credentials: 'same-origin', signal: AbortSignal.timeout(15000)
        });
        const payload = await readApiResponse(response);
        const items = payload.data?.items || [];
        if (!items.length) {
            historyStatus.textContent = t('historyEmpty');
            return;
        }
        historyStatus.textContent = '';
        for (const item of items) {
            const row = document.createElement('div');
            row.className = 'history-row';
            const meta = document.createElement('div');
            meta.className = 'history-row-meta';
            const title = document.createElement('strong');
            title.textContent = item.model_version ? `${item.type} · ${item.model_version}` : String(item.type || 'task');
            const sub = document.createElement('small');
            const created = item.created_at ? new Date(item.created_at).toLocaleString(document.documentElement.lang) : '';
            const ext = item.external_task_id ? ` · #${item.external_task_id}` : '';
            sub.textContent = `${created}${ext}`;
            meta.append(title, sub);
            const cost = document.createElement('span');
            cost.className = 'history-row-cost';
            const credits = typeof item.credits_consumed === 'number' ? item.credits_consumed : 0;
            const usd = typeof item.cost_amount === 'string' ? item.cost_amount : (credits * 0.01).toFixed(2);
            cost.textContent = `${credits} cr ($${usd})`;
            row.append(meta, cost);
            historyList.appendChild(row);
        }
    } catch (error) {
        historyStatus.className = 'form-error';
        historyStatus.textContent = t('historyError', { error: errorText(error) });
    }
}
const closeHistoryModal = () => {
    if (historyModal) {
        if (typeof historyModal.close === 'function') historyModal.close();
        else historyModal.hidden = true;
    }
};
if (usageHistoryBtn && historyModal) {
    usageHistoryBtn.addEventListener('click', () => {
        if (typeof historyModal.showModal === 'function') historyModal.showModal();
        else historyModal.hidden = false;
        loadUsageHistory();
    });
}
if (refreshHistoryBtn) refreshHistoryBtn.addEventListener('click', loadUsageHistory);
if (closeHistoryModalBtn) closeHistoryModalBtn.addEventListener('click', closeHistoryModal);
if (closeHistoryFooterBtn) closeHistoryFooterBtn.addEventListener('click', closeHistoryModal);
if (historyModal) {
    historyModal.addEventListener('click', event => {
        if (event.target === historyModal) closeHistoryModal();
    });
}

syncOptions();

function log(key, values = {}, kind = '') {
    const row = document.createElement('div');
    row.className = kind;
    const time = new Date().toLocaleTimeString(document.documentElement.lang);
    const content = document.createElement('span');
    translatedNode(content, key, values);
    row.append(document.createTextNode(`[${time}] `), content);
    logBox.appendChild(row);
    logBox.scrollTop = logBox.scrollHeight;
}
function taskId(response) {
    const id = response?.data?.task_id;
    if (typeof id !== 'string' || !id) throw new Error('API response has no task_id');
    return id;
}
async function readApiResponse(response) {
    const body = await response.text();
    let data;
    try { data = JSON.parse(body); }
    catch { throw new Error(`Non-JSON API response (${response.status})`); }
    if (!response.ok || data.code !== 0) {
        if (response.status === 401) { sessionApplied = false; showKeyState(); }
        throw new Error(t('apiFailure', { status: response.status, error: I.localizeError(document.documentElement.lang, data.message || data.error_message || 'Request failed') }));
    }
    return data;
}
async function fetchWithBackoff(url, optionsFactory, maxRetries = 3) {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        const response = await fetch(url, optionsFactory());
        if (response.status === 429 && attempt + 1 < maxRetries) {
            const retryAfter = Number(response.headers?.get?.('retry-after'));
            const waitSec = Math.min(15, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2 ** attempt);
            await new Promise(resolve => setTimeout(resolve, waitSec * 1000));
            continue;
        }
        return response;
    }
}
async function postApi(path, payload) {
    const response = await fetchWithBackoff(path, () => ({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(60000)
    }));
    return readApiResponse(response);
}
async function normalizeImageForUpload(file) {
    if (!file || file.type !== 'image/webp' || typeof createImageBitmap !== 'function') return file;
    try {
        const canvas = document.createElement('canvas');
        const ctx = canvas?.getContext?.('2d');
        if (!ctx) return file;
        const bitmap = await createImageBitmap(file);
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close?.();
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (blob && blob.size > 0 && blob.size <= P.MAX_IMAGE_BYTES) {
            return new File([blob], file.name.replace(/\.webp$/i, '') + '.png', { type: 'image/png' });
        }
    } catch {}
    return file;
}
async function uploadImage(file) {
    const prepared = await normalizeImageForUpload(file);
    const form = new FormData();
    form.append('file', prepared);
    const response = await fetch('/api/v3/files', {
        method: 'POST', credentials: 'same-origin',
        body: form, signal: AbortSignal.timeout(120000)
    });
    const data = await readApiResponse(response);
    if (typeof data?.data?.file_token !== 'string') throw new Error('Upload returned no file_token');
    return data.data.file_token;
}
async function pollTask(id) {
    const deadline = Date.now() + 20 * 60 * 1000;
    while (Date.now() < deadline) {
        const response = await fetchWithBackoff(`/api/v3/tasks/${encodeURIComponent(id)}`, () => ({
            credentials: 'same-origin',
            signal: AbortSignal.timeout(30000)
        }));
        const task = (await readApiResponse(response)).data;
        if (!task || typeof task.status !== 'string') throw new Error('Task response has no status');
        if (task.files_expired === true) throw new Error('Task output files have expired');
        if (task.status === 'success') {
            setStatus('running', 'running');
            return { ...task, task_id: task.task_id || id };
        }
        if (['failed', 'cancelled', 'banned', 'expired'].includes(task.status)) {
            throw new Error(`Task ${id} ${task.status}: ${task.error_message || task.error_code || 'No details'}`);
        }
        if (!['queued', 'running'].includes(task.status)) throw new Error(`Unknown task status: ${task.status}`);
        if (typeof task.progress === 'number' && task.progress > 0) {
            setStatus('runningProgress', 'running', { percent: task.progress });
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
    }
    throw new Error(`Task ${id} did not finish within 20 minutes`);
}
function downloadLink(url, filename, label, values = {}) {
    const link = document.createElement('a');
    link.href = `/api/download?url=${encodeURIComponent(url)}`;
    link.download = filename;
    translatedNode(link, label, values);
    return link;
}
function sourceLink(url) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    translatedNode(link, 'originalFile');
    return link;
}
async function autoDownload(url, filename) {
    try {
        const response = await fetch(`/api/download?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(180000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        if (!blob.size) throw new Error('Empty download');
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
    } catch (error) {
        log('downloadFailed', { file: filename, error: errorText(error) }, 'error');
    }
}
function showImage(titleKey, url, filename, values = {}) {
    const card = document.createElement('div');
    card.className = 'preview';
    const heading = document.createElement('strong');
    translatedNode(heading, titleKey, values);
    const image = document.createElement('img');
    image.src = `/api/download?url=${encodeURIComponent(url)}`;
    image.alt = heading.textContent;
    card.append(heading, image, downloadLink(url, filename, 'downloadImage'), sourceLink(url));
    el('intermediateResults').appendChild(card);
    el('intermediateSection').hidden = false;
    autoDownload(url, filename);
}
function showModel(url, filename, label, values = {}) {
    const container = el('resultContainer');
    if (container.hidden) {
        const heading = document.createElement('h2');
        translatedNode(heading, 'files3d');
        container.appendChild(heading);
    }
    const row = document.createElement('p');
    row.append(downloadLink(url, filename, label, values), document.createTextNode(' · '), sourceLink(url));
    container.appendChild(row);
    container.hidden = false;
    autoDownload(url, filename);
}
function showRetentionNote(task) {
    if (typeof task?.files_expire_at !== 'string') return;
    const container = el('resultContainer');
    if (container.hidden) return;
    const parsed = new Date(task.files_expire_at);
    const dateText = Number.isNaN(parsed.getTime())
        ? task.files_expire_at
        : parsed.toLocaleString(document.documentElement.lang);
    const note = document.createElement('div');
    note.className = 'retention-note';
    translatedNode(note, 'retentionNotice', { date: dateText });
    container.appendChild(note);
}
function logCredits(task, label) {
    if (typeof task.credits_consumed === 'number') {
        if (typeof task.cost_amount === 'string') {
            log('actualCreditsUsd', { step: { key: label }, count: task.credits_consumed, usd: task.cost_amount }, 'success');
        } else {
            log('actualCredits', { step: { key: label }, count: task.credits_consumed }, 'success');
        }
    }
}
function withTags(payload, selected) {
    if (selected.metadata && typeof selected.metadata === 'object' && Object.keys(selected.metadata).length > 0) {
        payload.metadata = selected.metadata;
    }
    if (selected.externalTaskId) payload.external_task_id = selected.externalTaskId;
    return payload;
}

runBtn.addEventListener('click', async () => {
    await sessionReady;
    if (running || !sessionApplied) return;
    el('validationError').hidden = true;
    const selected = settings();
    const files = {
        single: el('imageFile').files[0], front: el('frontFile').files[0],
        left: el('leftFile').files[0], back: el('backFile').files[0], right: el('rightFile').files[0]
    };
    try { P.validateSettings(selected, files); }
    catch (error) {
        el('validationError').textContent = errorText(error);
        el('validationError').hidden = false;
        return;
    }
    running = true;
    setStatus('running', 'running');
    translatedNode(runBtn, 'generatingButton');
    runBtn.disabled = true;
    el('changeKeyBtn').disabled = true;
    pipelineCard.querySelectorAll('input, select').forEach(control => control.disabled = true);
    logBox.replaceChildren();
    el('intermediateResults').replaceChildren();
    el('intermediateSection').hidden = true;
    el('resultContainer').replaceChildren();
    el('resultContainer').hidden = true;
    try {
        if (selected.inputType === 'splat') {
            log('uploadSource');
            const fileToken = await uploadImage(files.single);
            log('createSplat');
            const splatId = taskId(await postApi('/api/v3/generation/image-to-splat', P.splatPayload(fileToken, selected)));
            const splatTask = await pollTask(splatId);
            const splatUrl = P.resultUrl(splatTask.output, 'model_url');
            showModel(splatUrl, 'final_scene.splat', 'downloadSplat');
            logCredits(splatTask, 'splatStep');
            showRetentionNote(splatTask);
            log('pipelineComplete', {}, 'success');
            setStatus('complete', 'complete');
            return;
        }

        let modelTaskId;
        const modelInfo = P.MODEL_INFO[selected.model] || {};
        if (selected.inputType === 'object') {
            log('uploadSource');
            const fileToken = await uploadImage(files.single);
            log('createModel', { model: selected.model });
            const modelId = taskId(await postApi('/api/v3/generation/image-to-model', P.imageToModelPayload(fileToken, selected)));
            const modelTask = await pollTask(modelId);
            modelTaskId = modelTask.task_id;
            const rawUrl = P.resultUrl(modelTask.output, 'model_url');
            const rawExt = ((selected.quad && !modelInfo.nativeQuad) || rawUrl.split('?')[0].toLowerCase().endsWith('.fbx')) ? 'fbx' : 'glb';
            showModel(rawUrl, `step1_raw_model.${rawExt}`, 'downloadRaw');
            logCredits(modelTask, 'model3d');
        } else {
            let inputs;
            if (selected.inputType === 'multiview') {
                const tokens = {};
                for (const view of P.VIEWS) {
                    if (files[view]) {
                        log('uploadView', { view: { key: view } });
                        tokens[view] = await uploadImage(files[view]);
                    }
                }
                inputs = P.viewInputs(tokens);
            } else {
                log('uploadSource');
                let mvSource = await uploadImage(files.single);
                if (selected.inputType === 'side') {
                    log('createPose');
                    const id = taskId(await postApi('/api/v3/generation/image-to-image', withTags({
                        input: mvSource, template: 't_pose', model: 'seedream_v5'
                    }, selected)));
                    const poseTask = await pollTask(id);
                    const poseUrl = P.resultUrl(poseTask.output, 'generated_image_url');
                    showImage('T-pose', poseUrl, 'step1_tpose.png');
                    logCredits(poseTask, 'T-pose');
                    mvSource = poseTask.task_id;
                }
                log('createViews');
                const mvId = taskId(await postApi('/api/v3/generation/image-to-multiview', withTags({ input: mvSource }, selected)));
                const mvTask = await pollTask(mvId);
                for (const view of P.VIEWS) {
                    const url = P.resultUrl(mvTask.output, `${view}_view_url`);
                    showImage('viewTitle', url, `step2_${view}.png`, { view: { key: view } });
                }
                logCredits(mvTask, 'multiview');
                inputs = [{ task_id: mvTask.task_id }];
            }
            log('createModel', { model: selected.model });
            const modelId = taskId(await postApi('/api/v3/generation/multiview-to-model', P.modelPayload(inputs, selected)));
            const modelTask = await pollTask(modelId);
            modelTaskId = modelTask.task_id;
            const rawUrl = P.resultUrl(modelTask.output, 'model_url');
            const rawExt = ((selected.quad && !modelInfo.nativeQuad) || rawUrl.split('?')[0].toLowerCase().endsWith('.fbx')) ? 'fbx' : 'glb';
            showModel(rawUrl, `step3_raw_model.${rawExt}`, 'downloadRaw');
            logCredits(modelTask, 'model3d');
        }

        if (selected.segment) {
            log('segmenting');
            const segId = taskId(await postApi('/api/v3/mesh/segment', P.segmentPayload(modelTaskId, {}, selected)));
            const segTask = await pollTask(segId);
            modelTaskId = segTask.task_id;
            const segUrl = P.resultUrl(segTask.output, 'model_url');
            showModel(segUrl, 'segmented_model.glb', 'downloadSegmented');
            logCredits(segTask, 'segmentStep');
            log('segmentComplete', {}, 'success');
        }

        if (selected.retopology) {
            log('retopologizing');
            const decId = taskId(await postApi('/api/v3/mesh/decimate', P.retopologyPayload(modelTaskId, selected)));
            const decTask = await pollTask(decId);
            modelTaskId = decTask.task_id;
            const decUrl = P.resultUrl(decTask.output, 'model_url');
            showModel(decUrl, 'retopologized_model.glb', 'downloadRetopologized');
            logCredits(decTask, 'retopologyStep');
            log('retopologyComplete', {}, 'success');
        }

        if (selected.printCheck) {
            log('printChecking');
            const printId = taskId(await postApi('/api/v3/mesh/print-autofix', P.printAutofixPayload(modelTaskId, selected)));
            const printTask = await pollTask(printId);
            const printable = printTask.output?.printable;
            if (printable) {
                log('printCheckResult', {
                    watertight: { key: printable.watertight ? 'yes' : 'no' },
                    nonManifold: printable.non_manifold ?? 0,
                    thinwall: typeof printable.thinwall_ratio === 'number' ? printable.thinwall_ratio.toFixed(4) : '-1'
                }, printable.watertight && printable.non_manifold === 0 ? 'success' : '');
            }
            if (typeof printTask.output?.model_url === 'string') {
                const repairedUrl = P.resultUrl(printTask.output, 'model_url');
                modelTaskId = printTask.task_id;
                showModel(repairedUrl, 'print_repaired_model.glb', 'downloadPrintRepaired');
                logCredits(printTask, 'printRepairStep');
                log('printRepaired', {}, 'success');
            } else if (selected.printRepair) {
                log('printRepairSkipped');
            }
        }

        let detectedRigType = null;
        if ((selected.autoRig || selected.format === 'fbx') && selected.inputType !== 'object') {
            try {
                log('rigCheck');
                const checkId = taskId(await postApi('/api/v3/animations/rig-check', withTags({ input: modelTaskId }, selected)));
                const check = await pollTask(checkId);
                if (check.output?.riggable === true && check.output?.rig_type) {
                    detectedRigType = check.output.rig_type;
                    log('rigSuccess', { type: detectedRigType }, 'success');
                } else {
                    log('rigUnconfirmed', { type: check.output?.rig_type || t('unknown') }, 'error');
                }
            } catch (error) {
                log('rigUnavailable', { error: errorText(error) }, 'error');
            }
        }

        if (selected.autoRig && selected.inputType !== 'object') {
            log('rigging');
            const rigPayload = P.rigPayload(modelTaskId, selected, detectedRigType);
            const rigFormat = rigPayload.out_format;
            const rigId = taskId(await postApi('/api/v3/animations/rig', rigPayload));
            const rigged = await pollTask(rigId);
            modelTaskId = rigged.task_id;
            const riggedUrl = P.resultUrl(rigged.output, 'model_url');
            showModel(riggedUrl, `rigged_model.${rigFormat}`, 'downloadRigged', { format: rigFormat.toUpperCase() });
            logCredits(rigged, 'rigStep');
            log('rigComplete', {}, 'success');

            if (selected.animation) {
                log('retargeting', { animation: selected.animation });
                const retargetPayload = P.retargetPayload(modelTaskId, selected);
                const retargetId = taskId(await postApi('/api/v3/animations/retarget', retargetPayload));
                const retargeted = await pollTask(retargetId);
                modelTaskId = retargeted.task_id;
                const animUrl = P.resultUrl(retargeted.output, 'model_url');
                showModel(animUrl, `animated_model.${rigFormat}`, 'downloadAnimated', { format: rigFormat.toUpperCase() });
                logCredits(retargeted, 'retargetStep');
                log('retargetComplete', {}, 'success');
            }
        }

        log('converting', { format: selected.format.toUpperCase() });
        const convertId = taskId(await postApi('/api/v3/models/convert', P.convertPayload(modelTaskId, selected)));
        const converted = await pollTask(convertId);
        const finalUrl = P.resultUrl(converted.output, 'model_url');
        const isZipPackage = (selected.format === 'fbx' && selected.texturePackaging === 'zip') || finalUrl.toLowerCase().includes('.zip');
        const outName = isZipPackage ? (selected.format === 'fbx' ? 'final_model_fbx.zip' : 'final_model.zip') : `final_model.${selected.format}`;
        showModel(finalUrl, outName, 'downloadModel', { format: isZipPackage ? `${selected.format.toUpperCase()} (ZIP)` : selected.format.toUpperCase() });
        logCredits(converted, 'conversion');
        showRetentionNote(converted);
        log('pipelineComplete', {}, 'success');
        setStatus('complete', 'complete');
    } catch (error) {
        log('pipelineStopped', { error: errorText(error) }, 'error');
        setStatus('stopped', 'failed');
    } finally {
        running = false;
        pipelineCard.querySelectorAll('input, select').forEach(control => control.disabled = false);
        el('changeKeyBtn').disabled = false;
        runBtn.disabled = false;
        const mode = el('inputType').value;
        translatedNode(runBtn, (mode === 'object' || mode === 'splat') ? 'generateModel' : 'generate');
        syncOptions();
        await fetchBalance();
    }
});

document.addEventListener('tripo-language-change', () => {
    showKeyState();
    syncOptions();
    if (!el('imageFile').files[0]) el('sourceFileInfo').textContent = t('noImage');
});
