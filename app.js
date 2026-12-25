'use strict';

const P = TripoPipeline;
const I = TripoI18n;
const lang = () => document.documentElement.lang;
const t = (key, values) => I.translate(lang(), key, values);
const errorText = error => I.localizeError(lang(), error.message);
const number = value => value.toLocaleString(lang());
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const el = id => document.getElementById(id);
const apiKeyInput = el('apiKey');
const pipelineCard = el('pipelineCard');
const runBtn = el('runBtn');
const logBox = el('logs');
// Remove legacy keys once. New keys never go into browser storage.
try { localStorage.removeItem('tripo_api_key'); } catch {}
try { sessionStorage.removeItem('tripo_api_key'); } catch {}
let sessionApplied = false;
let running = false;
let hasActivity = false;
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
    el('apiKeyCard').hidden = sessionApplied;
    pipelineCard.hidden = !sessionApplied;
    el('accountControls').hidden = !sessionApplied;
    el('runControls').hidden = !sessionApplied;
    // Keep the log readable if the session ends during a generation.
    el('runPanel').hidden = !sessionApplied && !hasActivity;
    translatedNode(el('connectionStatus'), sessionApplied ? 'keyApplied' : 'keyNotApplied');
    el('connectionStatus').className = `connection-pill ${sessionApplied ? 'connected' : 'disconnected'}`;
    return fetchBalance();
}
async function fetchBalance() {
    const badge = el('accountBalanceBadge');
    if (!sessionApplied) {
        badge.hidden = true;
        badge.textContent = '';
        return;
    }
    try {
        const response = await fetch('/api/v3/account/balance', { signal: AbortSignal.timeout(8000) });
        if (!response.ok) return;
        const data = (await response.json()).data || {};
        if (typeof data.balance !== 'number') return;
        const usd = (amount, credits) => typeof amount === 'string' ? amount : (credits * 0.01).toFixed(2);
        const values = { credits: number(data.balance), usd: usd(data.balance_amount, data.balance) };
        if (typeof data.frozen === 'number' && data.frozen > 0) {
            badge.textContent = t('accountBalanceFrozen', { ...values, frozen: number(data.frozen), frozenUsd: usd(data.frozen_amount, data.frozen) });
        } else {
            badge.textContent = t('accountBalance', values);
        }
        badge.hidden = false;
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

function wireDialog(dialog, closeButton) {
    closeButton.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
}

// The comparison table is built from MODEL_INFO, so it cannot drift from the limits the app enforces.
const MODEL_ROLES = {
    'v3.5-20261108': 'roleH35', 'v3.1-20260211': 'roleH31', 'v3.0-20250812': 'roleH30',
    'P2-20260801': 'roleP2', 'P1-20260311': 'roleP1'
};
function renderModelTable() {
    const mark = value => value ? '✓' : '—';
    el('modelTableBody').replaceChildren(...Object.entries(P.MODEL_INFO).map(([id, info]) => {
        const row = document.createElement('tr');
        const faces = info.detailedFaceMax ? `${number(info.faceMax)} · Ultra ${number(info.detailedFaceMax)}` : number(info.faceMax);
        const cells = [
            info.name, t(MODEL_ROLES[id]), `${info.credits} / ${info.credits - 10}`, faces,
            info.quadFaceMax ? number(info.quadFaceMax) : '—',
            mark(info.smartLowPoly), mark(info.generateParts), mark(info.upscale)
        ];
        row.append(...cells.map((text, index) => {
            const cell = document.createElement(index ? 'td' : 'th');
            cell.textContent = text;
            if (!index) { cell.scope = 'row'; cell.title = id; }
            return cell;
        }));
        return row;
    }));
}
wireDialog(el('modelModal'), el('closeModalBtn'));
el('modelInfoBtn').addEventListener('click', () => {
    renderModelTable();
    el('modelModal').showModal();
});

for (const [input, preview, info, emptyKey] of [
    ['imageFile', 'sourcePreview', 'sourceFileInfo', 'imageSize'], ['frontFile', 'frontPreview', 'frontInfo', 'required'],
    ['leftFile', 'leftPreview', 'leftInfo', 'optional'], ['backFile', 'backPreview', 'backInfo', 'optional'],
    ['rightFile', 'rightPreview', 'rightInfo', 'optional']
]) {
    let previewUrl;
    el(input).addEventListener('change', () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = undefined;
        const file = el(input).files[0];
        el(preview).hidden = true;
        if (file) translatedNode(el(info), 'fileInfo', { name: file.name, size: (file.size / 1024 / 1024).toFixed(2) });
        else translatedNode(el(info), emptyKey);
        if (file && P.IMAGE_MIME_TYPES.includes(file.type) && file.size <= P.MAX_IMAGE_BYTES) {
            previewUrl = URL.createObjectURL(file);
            el(preview).src = previewUrl;
            el(preview).hidden = false;
        }
        el('validationError').hidden = true;
    });
}

// Documented API settings that have no control in the form and arrive only through JSON.
const JSON_ONLY_FIELDS = ['textureAlignment', 'orientation', 'flattenBottom', 'textureFormat', 'metadata', 'externalTaskId', 'customParams'];
let jsonOnlySettings = {};
const FLAG_CONTROLS = {
    texture: 'paramTexture', bake: 'paramBake', pivotToCenterBottom: 'paramPivot', quad: 'paramQuad',
    forceSymmetry: 'paramForceSymmetry', delight: 'paramDelight', upscale: 'paramUpscale',
    enableImageAutofix: 'paramAutofix', smartLowPoly: 'paramSmartLowPoly', generateParts: 'paramGenerateParts',
    segment: 'paramSegment', retopology: 'paramRetopology', printCheck: 'paramPrintCheck',
    printRepair: 'paramPrintRepair', autoRig: 'paramRig', animateInPlace: 'paramAnimateInPlace'
};
const SELECT_CONTROLS = {
    inputType: ['inputType', P.INPUT_TYPES], model: ['paramModelVersion', Object.keys(P.MODEL_INFO)],
    imageModel: ['paramImageModel', Object.keys(P.IMAGE_MODELS)], format: ['paramFormat', P.FORMATS],
    textureModel: ['paramTextureModel', Object.keys(P.TEXTURE_MODELS)], textureQuality: ['paramTextureQuality', P.TEXTURE_QUALITIES],
    textureSize: ['paramTextureSize', ['4096', '2048', '1024']], geometryQuality: ['paramGeometryQuality', P.GEOMETRY_QUALITIES],
    rigType: ['paramRigType', P.RIG_TYPES], rigSpec: ['paramRigSpec', P.RIG_SPECS], animation: ['paramAnimation', ['', ...P.ANIMATION_PRESETS]]
};
// A checkbox keeps the user's choice while it is unavailable; only available ones count.
const isOn = id => el(id).checked && !el(id).disabled;

function settings() {
    return {
        ...jsonOnlySettings,
        ...Object.fromEntries(Object.entries(FLAG_CONTROLS).map(([field, id]) => [field, isOn(id)])),
        ...Object.fromEntries(Object.entries(SELECT_CONTROLS).map(([field, [id]]) => [field, el(id).value])),
        faceLimit: el('paramFaceLimit').value.trim(),
        geometryQuality: el('geometryQualityField').hidden ? 'standard' : el('paramGeometryQuality').value,
        texturePackaging: isOn('paramTexturePackaging') ? 'zip' : 'embedded',
        textureSize: Number(el('paramTextureSize').value),
        printSize: Number(el('paramPrintSize').value || 100)
    };
}

const OPTION_GROUPS = {
    mesh: ['paramQuad', 'paramForceSymmetry', 'paramSmartLowPoly', 'paramRetopology', 'paramGenerateParts', 'paramSegment', 'paramPivot'],
    texture: ['paramDelight', 'paramBake', 'paramTexturePackaging', 'paramUpscale', 'paramAutofix'],
    rig: ['paramRig'],
    print: ['paramPrintCheck', 'paramPrintRepair']
};
const INPUT_HINTS = {
    object: 'singleObjectHint', splat: 'splatHint', multiview: 'consistentViews', side: 'characterHint', tpose: 'characterHint'
};
// supported: the model, format and mode have this option. enabled: no other chosen option conflicts with it.
function setOption(id, supported, enabled = true) {
    el(id).disabled = !supported || !enabled;
    el(id).closest('.option').hidden = !supported;
}

function syncOptions() {
    el('validationError').hidden = true;
    const mode = el('inputType').value;
    const isSplat = mode === 'splat';
    const canRigMode = !isSplat && mode !== 'object';
    const info = P.MODEL_INFO[el('paramModelVersion').value];
    const format = el('paramFormat').value;

    translatedNode(el('inputDescription'), INPUT_HINTS[mode]);
    el('singleInput').hidden = mode === 'multiview';
    el('viewInputs').hidden = mode !== 'multiview';
    el('imageModelField').hidden = mode !== 'side';
    for (const id of ['modelSection', 'exportSection', 'optionGroups']) el(id).hidden = isSplat;

    // Editable parts win over quads and low-poly if both were chosen on different models.
    const hasParts = info.generateParts && el('paramGenerateParts').checked;
    setOption('paramSmartLowPoly', info.smartLowPoly, !hasParts);
    setOption('paramQuad', info.quad, (info.nativeQuad || format === 'fbx') && !hasParts);
    setOption('paramGenerateParts', info.generateParts, !isOn('paramQuad') && !isOn('paramSmartLowPoly'));
    translatedNode(el('partsHint'), 'generatePartsHint', { credits: info.partsCredits });

    setOption('paramTexture', true, !hasParts);
    const hasTexture = isOn('paramTexture');
    const canBake = hasTexture && !['stl', '3mf'].includes(format);
    setOption('paramDelight', hasTexture);
    setOption('paramBake', canBake);
    setOption('paramTexturePackaging', hasTexture && format === 'fbx');
    setOption('paramUpscale', info.upscale);
    setOption('paramAutofix', mode === 'object');
    el('textureModelField').hidden = el('textureQualityField').hidden = !hasTexture;
    el('textureSizeField').hidden = !isOn('paramBake');
    const onlyStandard = P.TEXTURE_MODELS[el('paramTextureModel').value].qualities.length === 1;
    if (onlyStandard) el('paramTextureQuality').value = 'standard';
    el('paramTextureQuality').disabled = onlyStandard;

    el('geometryQualityField').hidden = !info.detailedGeometryCredits;
    translatedNode(el('geometryDetailedOption'), 'geometryQualityDetailed', { count: info.detailedGeometryCredits });

    el('rigGroup').hidden = !canRigMode;
    setOption('paramRig', canRigMode, ['fbx', 'gltf'].includes(format));
    const hasRig = isOn('paramRig');
    const rigType = el('paramRigType').value;
    const animation = el('paramAnimation');
    const animations = P.animationsFor(rigType);
    for (const option of animation.options) option.hidden = option.disabled = option.value !== '' && !animations.includes(option.value);
    if (!animations.includes(animation.value)) animation.value = '';
    el('rigControlsGroup').hidden = !hasRig;
    el('rigSpecField').hidden = !['biped', 'auto'].includes(rigType);
    el('animationField').hidden = !animations.length;
    setOption('paramAnimateInPlace', hasRig && Boolean(animation.value));
    setOption('paramForceSymmetry', info.quad && format === 'fbx', isOn('paramQuad') && !hasRig);

    setOption('paramPrintRepair', isOn('paramPrintCheck'));
    el('printOptionsGroup').hidden = !isOn('paramPrintCheck');

    for (const [group, ids] of Object.entries(OPTION_GROUPS)) {
        const count = ids.filter(isOn).length;
        el(`${group}Count`).hidden = !count;
        translatedNode(el(`${group}Count`), 'optionsOn', { count });
    }
    el('textureGroup').hidden = OPTION_GROUPS.texture.every(id => el(id).closest('.option').hidden);

    translatedNode(el('modelSummaryHint'), 'modelPrice', { model: info.name, credits: info.credits, bare: info.credits - 10 });
    const selected = settings();
    const [min, max] = P.faceRange(selected);
    const rawFaces = selected.faceLimit;
    const faces = Number(rawFaces);
    const invalidFaces = !isSplat && rawFaces !== '' && (!Number.isSafeInteger(faces) || faces < min || faces > max);
    el('paramFaceLimit').min = min;
    el('paramFaceLimit').max = max;
    const faceHints = [t('allowedFaces', { min: number(min), max: number(max) })];
    if (invalidFaces) faceHints.unshift(t('invalid'));
    else if (rawFaces !== '' && !selected.smartLowPoly && faces < info.recommendedFaceMin) faceHints.push(t('faceRecommendedMin', { min: number(info.recommendedFaceMin) }));
    if (P.needsRigFaceCap(selected) && max === P.RIG_MAX_FACES) faceHints.push(t('rigFaceCap'));
    el('faceHint').textContent = faceHints.join(' ');
    el('faceHint').className = invalidFaces ? 'helper error' : 'helper';
    runBtn.disabled = invalidFaces || running;
    renderCost(P.estimateCredits(selected), isSplat);
}
function renderCost(cost, isSplat) {
    translatedNode(el('creditTotal'), 'credits', { count: cost.total });
    el('costUsd').textContent = `≈ $${(cost.total * 0.01).toFixed(2)}`;
    const steps = [
        ['poseStep', cost.image], ['multiview', cost.multiview],
        [isSplat ? 'splatStep' : 'model3d', cost.model + cost.texture + cost.geometry + cost.quadAddon + cost.smartLowPolyAddon + cost.partsAddon],
        ['segmentStep', cost.segmentation], ['retopologyStep', cost.retopology], ['printRepairStep', cost.printRepair],
        ['rigStep', cost.rig], ['retargetStep', cost.retarget], ['conversion', cost.conversion]
    ].filter(([, credits]) => credits > 0);
    // A single step would only repeat the total.
    el('costEstimate').replaceChildren(...(steps.length > 1 ? steps : []).map(([key, credits]) => {
        const row = document.createElement('li');
        const name = document.createElement('span');
        translatedNode(name, key);
        const value = document.createElement('span');
        value.textContent = String(credits);
        row.append(name, value);
        return row;
    }));
}
for (const id of [...Object.values(FLAG_CONTROLS), ...Object.values(SELECT_CONTROLS).map(([control]) => control), 'paramTexturePackaging']) {
    el(id).addEventListener('change', syncOptions);
}
el('paramFaceLimit').addEventListener('input', syncOptions);

function showJsonMessage(error, text) {
    el('jsonError').hidden = !error;
    el('jsonSuccess').hidden = error || !text;
    el(error ? 'jsonError' : 'jsonSuccess').textContent = text;
}
function applyJsonConfig(raw) {
    if (!raw) throw new Error('JSON is empty');
    const config = P.parseJsonConfig(raw);
    if (P.RETIRED_MODELS.includes(config.model)) throw new Error('H2.5 (v2.5-20250123) has been retired by Tripo; choose H3.5 or H3.1');
    // Check everything first so that a bad value never leaves the form half-changed.
    for (const [field, [, allowed]] of Object.entries(SELECT_CONTROLS)) {
        if (config[field] === undefined || config[field] === null) continue;
        if (!allowed.includes(String(config[field]))) throw new Error(`Unsupported value for ${field}: ${config[field]}`);
    }
    P.validateTaskTags(config.metadata, config.externalTaskId);
    for (const [field, [id]] of Object.entries(SELECT_CONTROLS)) {
        if (config[field] !== undefined && config[field] !== null) el(id).value = String(config[field]);
    }
    for (const [field, id] of Object.entries(FLAG_CONTROLS)) if (config[field] !== undefined) el(id).checked = Boolean(config[field]);
    if (config.texturePackaging !== undefined) el('paramTexturePackaging').checked = config.texturePackaging === 'zip';
    if (config.faceLimit !== undefined) el('paramFaceLimit').value = config.faceLimit === null ? '' : String(config.faceLimit);
    if (config.printSize !== undefined) el('paramPrintSize').value = String(config.printSize);
    jsonOnlySettings = Object.fromEntries(JSON_ONLY_FIELDS.filter(field => config[field] !== undefined).map(field => [field, config[field]]));
    syncOptions();
    return Object.entries(FLAG_CONTROLS).filter(([field, id]) => config[field] && !isOn(id)).map(([field]) => field);
}
wireDialog(el('jsonModal'), el('closeJsonModalBtn'));
el('jsonConfigBtn').addEventListener('click', () => {
    showJsonMessage(false, '');
    el('jsonConfigText').value = P.exportJsonConfig(settings());
    el('jsonModal').showModal();
});
el('copyJsonBtn').addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText(el('jsonConfigText').value);
        showJsonMessage(false, t('jsonCopied'));
    } catch {
        // Clipboard access can be denied; leave the text selected for a manual copy.
        el('jsonConfigText').select();
    }
});
el('applyJsonBtn').addEventListener('click', () => {
    try {
        const ignored = applyJsonConfig(el('jsonConfigText').value.trim());
        showJsonMessage(false, ignored.length ? t('jsonIgnored', { list: ignored.join(', ') }) : t('jsonApplied'));
        if (!ignored.length) setTimeout(() => el('jsonModal').close(), 800);
    } catch (error) { showJsonMessage(true, errorText(error)); }
});

async function loadUsageHistory() {
    const status = el('historyStatus');
    el('historyList').replaceChildren();
    status.className = 'helper';
    status.textContent = t('historyLoading');
    try {
        const end = new Date();
        const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
        const query = `start_time=${encodeURIComponent(start.toISOString())}&end_time=${encodeURIComponent(end.toISOString())}&page_size=25`;
        const response = await fetch(`/api/v3/account/usage/history?${query}`, {
            credentials: 'same-origin', signal: AbortSignal.timeout(15000)
        });
        const items = (await readApiResponse(response)).data?.items || [];
        status.textContent = items.length ? '' : t('historyEmpty');
        for (const item of items) {
            const row = document.createElement('div');
            row.className = 'history-row';
            const meta = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = item.model_version ? `${item.type} · ${item.model_version}` : String(item.type || 'task');
            const sub = document.createElement('small');
            const created = item.created_at ? new Date(item.created_at).toLocaleString(lang()) : '';
            sub.textContent = `${created}${item.external_task_id ? ` · #${item.external_task_id}` : ''}`;
            meta.append(title, sub);
            const cost = document.createElement('span');
            const credits = typeof item.credits_consumed === 'number' ? item.credits_consumed : 0;
            cost.textContent = `${t('creditsShort', { count: credits })} ($${typeof item.cost_amount === 'string' ? item.cost_amount : (credits * 0.01).toFixed(2)})`;
            row.append(meta, cost);
            el('historyList').appendChild(row);
        }
    } catch (error) {
        status.className = 'form-error';
        status.textContent = t('historyError', { error: errorText(error) });
    }
}
wireDialog(el('historyModal'), el('closeHistoryModalBtn'));
el('usageHistoryBtn').addEventListener('click', () => {
    el('historyModal').showModal();
    loadUsageHistory();
});
el('refreshHistoryBtn').addEventListener('click', loadUsageHistory);

syncOptions();

function log(key, values = {}, kind = '') {
    hasActivity = true;
    const row = document.createElement('div');
    row.className = kind;
    const time = new Date().toLocaleTimeString(lang());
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
    catch { throw Object.assign(new Error(`Non-JSON API response (${response.status})`), { status: response.status }); }
    if (!response.ok || data.code !== 0) {
        if (response.status === 401) { sessionApplied = false; showKeyState(); }
        const error = new Error(t('apiFailure', { status: response.status, error: I.localizeError(lang(), data.message || data.error_message || 'Request failed') }));
        error.status = response.status;
        throw error;
    }
    return data;
}
async function fetchWithBackoff(url, optionsFactory, maxRetries = 3) {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        const response = await fetch(url, optionsFactory());
        if (response.status === 429 && attempt + 1 < maxRetries) {
            const retryAfter = Number(response.headers?.get?.('retry-after'));
            const waitSec = Math.min(15, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2 ** attempt);
            await sleep(waitSec * 1000);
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
    let failures = 0;
    while (Date.now() < deadline) {
        let task;
        try {
            const response = await fetchWithBackoff(`/api/v3/tasks/${encodeURIComponent(id)}`, () => ({
                credentials: 'same-origin',
                signal: AbortSignal.timeout(30000)
            }));
            task = (await readApiResponse(response)).data;
            failures = 0;
        } catch (error) {
            // The task keeps running at Tripo, so a dropped connection or 5xx must not lose a paid result.
            const temporary = !error.status || error.status === 429 || error.status >= 500;
            if (!temporary || ++failures >= 5) throw error;
            await sleep(2000 * failures);
            continue;
        }
        if (!task || typeof task.status !== 'string') throw new Error('Task response has no status');
        if (task.files_expired === true) throw new Error('Task output files have expired');
        if (task.status === 'success') {
            setStatus('running', 'running');
            return { ...task, task_id: task.task_id || id };
        }
        if (['failed', 'cancelled', 'banned', 'expired'].includes(task.status)) {
            throw new Error(`Task ${id} ${task.status}: ${task.error_message || task.error_code || 'No details'}`);
        }
        // Tripo asks clients to keep polling on any other status, including unknown ones.
        if (typeof task.progress === 'number' && task.progress > 0) {
            setStatus('runningProgress', 'running', { percent: task.progress });
        }
        await sleep(2000);
    }
    throw new Error(`Task ${id} did not finish within 20 minutes`);
}
// Tripo may return GLB for GLTF, FBX for quad meshes and ZIP for textures: trust the file URL.
function fileExtension(url, fallback) {
    const match = new URL(url).pathname.toLowerCase().match(/\.(glb|gltf|fbx|obj|stl|usdz|3mf|zip|splat)$/);
    return match ? match[1] : fallback;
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
function showModel(url, name, extension, label) {
    const container = el('resultContainer');
    if (container.hidden) {
        const heading = document.createElement('h2');
        translatedNode(heading, 'files3d');
        container.appendChild(heading);
    }
    const filename = `${name}.${extension}`;
    const row = document.createElement('p');
    if (name.startsWith('final_')) row.className = 'final-file';
    row.append(downloadLink(url, filename, label, { format: extension.toUpperCase() }), document.createTextNode(' · '), sourceLink(url));
    container.appendChild(row);
    container.hidden = false;
    autoDownload(url, filename);
}
function showRetentionNote(task) {
    if (typeof task?.files_expire_at !== 'string') return;
    const parsed = new Date(task.files_expire_at);
    const note = document.createElement('div');
    note.className = 'retention-note';
    translatedNode(note, 'retentionNotice', { date: Number.isNaN(parsed.getTime()) ? task.files_expire_at : parsed.toLocaleString(lang()) });
    el('resultContainer').appendChild(note);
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
async function runTask(path, payload) {
    return pollTask(taskId(await postApi(`/api/v3/${path}`, payload)));
}

async function runSplat(selected, files) {
    log('uploadSource');
    const fileToken = await uploadImage(files.single);
    log('createSplat');
    const task = await runTask('generation/image-to-splat', P.splatPayload(fileToken, selected));
    showModel(P.resultUrl(task.output, 'model_url'), 'final_scene', 'splat', 'downloadSplat');
    logCredits(task, 'splatStep');
    showRetentionNote(task);
}
async function prepareViews(selected, files) {
    if (selected.inputType === 'multiview') {
        const tokens = {};
        for (const view of P.VIEWS) {
            if (!files[view]) continue;
            log('uploadView', { view: { key: view } });
            tokens[view] = await uploadImage(files[view]);
        }
        return P.viewInputs(tokens);
    }
    log('uploadSource');
    let source = await uploadImage(files.single);
    if (selected.inputType === 'side') {
        log('createPose');
        const poseTask = await runTask('generation/image-to-image', P.posePayload(source, selected));
        showImage('poseStep', P.resultUrl(poseTask.output, 'generated_image_url'), 'step1_tpose.png');
        logCredits(poseTask, 'poseStep');
        source = poseTask.task_id;
    }
    log('createViews');
    const viewsTask = await runTask('generation/image-to-multiview', P.withTags({ input: source }, selected));
    for (const view of P.VIEWS) {
        showImage('viewTitle', P.resultUrl(viewsTask.output, `${view}_view_url`), `step2_${view}.png`, { view: { key: view } });
    }
    logCredits(viewsTask, 'multiview');
    return [{ task_id: viewsTask.task_id }];
}
async function runModel(selected, files) {
    const isObject = selected.inputType === 'object';
    let input;
    if (isObject) {
        log('uploadSource');
        input = await uploadImage(files.single);
    } else input = await prepareViews(selected, files);
    const model = P.MODEL_INFO[selected.model];
    log('createModel', { model: model.name });
    const modelTask = isObject
        ? await runTask('generation/image-to-model', P.imageToModelPayload(input, selected))
        : await runTask('generation/multiview-to-model', P.modelPayload(input, selected));
    let modelTaskId = modelTask.task_id;
    const rawUrl = P.resultUrl(modelTask.output, 'model_url');
    showModel(rawUrl, 'raw_model', fileExtension(rawUrl, selected.quad && !model.nativeQuad ? 'fbx' : 'glb'), 'downloadRaw');
    logCredits(modelTask, 'model3d');

    if (selected.segment) {
        log('segmenting');
        const task = await runTask('mesh/segment', P.segmentPayload(modelTaskId, {}, selected));
        modelTaskId = task.task_id;
        const url = P.resultUrl(task.output, 'model_url');
        showModel(url, 'segmented_model', fileExtension(url, 'glb'), 'downloadSegmented');
        logCredits(task, 'segmentStep');
    }

    if (selected.retopology) {
        log('retopologizing');
        const task = await runTask('mesh/decimate', P.retopologyPayload(modelTaskId, selected));
        modelTaskId = task.task_id;
        const url = P.resultUrl(task.output, 'model_url');
        showModel(url, 'retopologized_model', fileExtension(url, selected.quad ? 'fbx' : 'glb'), 'downloadRetopologized');
        logCredits(task, 'retopologyStep');
    }

    if (selected.printCheck) {
        log('printChecking');
        const task = await runTask('mesh/print-autofix', P.printAutofixPayload(modelTaskId, selected));
        const printable = task.output?.printable;
        if (printable) {
            // thinwall_ratio is -1 when the wall thickness could not be measured.
            const measured = typeof printable.thinwall_ratio === 'number' && printable.thinwall_ratio >= 0;
            log('printCheckResult', {
                watertight: { key: printable.watertight ? 'yes' : 'no' },
                nonManifold: printable.non_manifold ?? 0,
                thinwall: measured ? `${(printable.thinwall_ratio * 100).toFixed(1)}%` : { key: 'unknown' }
            }, printable.watertight && printable.non_manifold === 0 ? 'success' : '');
        }
        if (typeof task.output?.model_url === 'string') {
            const url = P.resultUrl(task.output, 'model_url');
            modelTaskId = task.task_id;
            showModel(url, 'print_repaired_model', fileExtension(url, 'glb'), 'downloadPrintRepaired');
            logCredits(task, 'printRepairStep');
        } else if (selected.printRepair) log('printRepairSkipped');
    }

    let detectedRigType = null;
    if ((selected.autoRig || selected.format === 'fbx') && !isObject) {
        try {
            log('rigCheck');
            const check = await runTask('animations/rig-check', P.withTags({ input: modelTaskId }, selected));
            if (check.output?.riggable === true && check.output?.rig_type) {
                detectedRigType = check.output.rig_type;
                log('rigSuccess', { type: detectedRigType }, 'success');
            } else {
                log('rigUnconfirmed', { type: check.output?.rig_type || { key: 'unknown' } }, 'error');
            }
        } catch (error) {
            log('rigUnavailable', { error: errorText(error) }, 'error');
        }
    }

    if (selected.autoRig) {
        log('rigging');
        const payload = P.rigPayload(modelTaskId, selected, detectedRigType);
        const rigged = await runTask('animations/rig', payload);
        modelTaskId = rigged.task_id;
        showModel(P.resultUrl(rigged.output, 'model_url'), 'rigged_model', payload.out_format, 'downloadRigged');
        logCredits(rigged, 'rigStep');

        if (selected.animation && !P.animationsFor(payload.rig_type).includes(selected.animation)) {
            log('animationSkipped', { type: payload.rig_type }, 'error');
        } else if (selected.animation) {
            log('retargeting', { animation: selected.animation.replace('preset:', '') });
            const retargeted = await runTask('animations/retarget', P.retargetPayload(modelTaskId, selected));
            modelTaskId = retargeted.task_id;
            showModel(P.resultUrl(retargeted.output, 'model_url'), 'animated_model', payload.out_format, 'downloadAnimated');
            logCredits(retargeted, 'retargetStep');
        }
    }

    log('converting', { format: selected.format.toUpperCase() });
    const converted = await runTask('models/convert', P.convertPayload(modelTaskId, selected));
    const finalUrl = P.resultUrl(converted.output, 'model_url');
    const isZip = selected.format === 'fbx' && selected.texturePackaging === 'zip';
    showModel(finalUrl, 'final_model', isZip ? 'zip' : fileExtension(finalUrl, selected.format), 'downloadModel');
    logCredits(converted, 'conversion');
    showRetentionNote(converted);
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
    pipelineCard.inert = true;
    logBox.replaceChildren();
    el('intermediateResults').replaceChildren();
    el('intermediateSection').hidden = true;
    el('resultContainer').replaceChildren();
    el('resultContainer').hidden = true;
    try {
        await (selected.inputType === 'splat' ? runSplat : runModel)(selected, files);
        log('pipelineComplete', {}, 'success');
        setStatus('complete', 'complete');
        el('resultContainer').scrollIntoView?.({ block: 'nearest' });
    } catch (error) {
        log('pipelineStopped', { error: errorText(error) }, 'error');
        setStatus('stopped', 'failed');
    } finally {
        running = false;
        pipelineCard.inert = false;
        el('changeKeyBtn').disabled = false;
        translatedNode(runBtn, 'generateModel');
        syncOptions();
        await fetchBalance();
    }
});

document.addEventListener('tripo-language-change', () => {
    showKeyState();
    syncOptions();
    renderModelTable();
});
