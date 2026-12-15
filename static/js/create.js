/**
 * NARC puzzle creation interface — supports multi-mask.
 */

let selectedColor = 0;
let slotGrids = [];        // Array of Grid objects
let maskedSlots = new Set(); // Which slots are masked
let numSlots = 4;

document.addEventListener('DOMContentLoaded', () => {
    buildColorPicker(document.getElementById('color-picker'), c => { selectedColor = c; });

    const slider = document.getElementById('seq-length');
    const display = document.getElementById('seq-length-display');
    slider.addEventListener('input', () => {
        display.textContent = slider.value;
        numSlots = parseInt(slider.value);
        buildSlots();
    });

    document.getElementById('narrative').addEventListener('input', (e) => {
        document.getElementById('char-count').textContent = e.target.value.length;
    });

    if (EDIT_DATA) {
        loadFromData(EDIT_DATA);
        if (EDIT_DATA.variants) loadVariants(EDIT_DATA.variants);
        if (!IS_REVISION) {
            // Editing an existing puzzle — lock the ID to prevent accidental
            // forks. Revisions get a fresh _rev suffix that the admin can tweak.
            const idEl = document.getElementById('puzzle-id');
            idEl.readOnly = true;
            idEl.classList.add('text-muted');
            document.getElementById('btn-regen-id').style.display = 'none';
        } else {
            // Revision: check whether the suggested _rev ID is available
            checkIdAvailability();
        }
    } else {
        numSlots = parseInt(slider.value);
        buildSlots();
        // New puzzle — auto-fill an available ID
        regenerateId();
    }
});

// --- ID availability ---

let _idCheckTimer = null;

function onIdInput() {
    if (_idCheckTimer) clearTimeout(_idCheckTimer);
    setIdStatus('checking', 'Checking…');
    _idCheckTimer = setTimeout(checkIdAvailability, 300);
}

async function checkIdAvailability() {
    const id = document.getElementById('puzzle-id').value.trim();
    if (!id) {
        setIdStatus('hidden', '');
        return;
    }
    // In edit mode the existing ID is "ours" — not a conflict.
    if (EDIT_DATA && !IS_REVISION && id === EDIT_DATA.puzzle_id) {
        setIdStatus('ok', 'editing');
        return;
    }
    try {
        const r = await fetch('/api/puzzle-ids/check/' + encodeURIComponent(id));
        const data = await r.json();
        if (data.exists) {
            setIdStatus('bad', 'taken');
        } else {
            setIdStatus('ok', 'available');
        }
    } catch (e) {
        setIdStatus('hidden', '');
    }
}

function setIdStatus(kind, text) {
    const el = document.getElementById('id-status');
    if (!el) return;
    if (kind === 'hidden' || !text) {
        el.style.display = 'none';
        el.textContent = '';
        return;
    }
    el.style.display = '';
    el.textContent = text;
    el.className = 'small ms-1 ' + ({
        ok: 'text-success',
        bad: 'text-danger',
        checking: 'text-muted'
    }[kind] || 'text-muted');
}

async function regenerateId() {
    try {
        const r = await fetch('/api/puzzle-ids/next?prefix=sub');
        const data = await r.json();
        if (data.puzzle_id) {
            document.getElementById('puzzle-id').value = data.puzzle_id;
            setIdStatus('ok', 'available');
        }
    } catch (e) {
        setIdStatus('hidden', '');
    }
}

function loadFromData(data) {
    document.getElementById('puzzle-id').value = data.puzzle_id || '';
    document.getElementById('puzzle-title').value = data.title || '';
    document.getElementById('narrative').value = data.narrative || '';
    document.getElementById('char-count').textContent = (data.narrative || '').length;

    const seq = data.sequence;
    numSlots = seq.length;
    document.getElementById('seq-length').value = numSlots;
    document.getElementById('seq-length-display').textContent = numSlots;

    maskedSlots = new Set(data.masked_positions || []);
    slotGrids = [];
    buildSlots();

    const answerGrids = data.answer_grids || {};
    for (let i = 0; i < seq.length; i++) {
        const item = seq[i];
        const dimInput = document.querySelector(`#slot-${i} .dim-input`);
        const labelInput = document.querySelector(`#slot-${i} .label-input`);

        dimInput.value = item.cols + 'x' + item.rows;
        if (item.label) labelInput.value = item.label;

        if (maskedSlots.has(i)) {
            const ag = answerGrids[String(i)];
            if (ag) slotGrids[i] = new Grid(item.rows, item.cols, ag);
        } else if (item.grid) {
            slotGrids[i] = new Grid(item.rows, item.cols, item.grid);
        }
        resizeSlotGrid(i);
    }
}

// Cache of previously-seen slot state by index, so that shrinking and re-growing
// the sequence length (or toggling) restores prior grids/dims/labels.
let slotCache = {};

function snapshotSlots() {
    for (let i = 0; i < slotGrids.length; i++) {
        if (!slotGrids[i]) continue;
        const dimInput = document.querySelector(`#slot-${i} .dim-input`);
        const labelInput = document.querySelector(`#slot-${i} .label-input`);
        slotCache[i] = {
            grid: slotGrids[i],
            dim: dimInput ? dimInput.value : '5x5',
            label: labelInput ? labelInput.value : ''
        };
    }
}

function buildSlots() {
    snapshotSlots();
    // Shrinking the sequence must drop any masked slot that no longer exists,
    // otherwise a stale out-of-range index survives into masked_positions and
    // references a grid that isn't in the sequence (sequence[idx] -> IndexError
    // server-side). Deleting from a Set mid-iteration is safe.
    maskedSlots.forEach(idx => { if (idx >= numSlots) maskedSlots.delete(idx); });
    const container = document.getElementById('grid-slots');
    container.innerHTML = '';
    const prev = slotGrids;
    slotGrids = [];

    for (let i = 0; i < numSlots; i++) {
        if (i > 0) {
            const arrow = document.createElement('div');
            arrow.className = 'sequence-arrow';
            arrow.textContent = '\u2192';
            container.appendChild(arrow);
        }

        const isMasked = maskedSlots.has(i);
        const slot = document.createElement('div');
        slot.className = 'grid-slot' + (isMasked ? ' masked' : '');
        slot.id = 'slot-' + i;

        const cached = slotCache[i];
        const dimVal = cached ? cached.dim : '5x5';
        const labelVal = cached ? cached.label : '';

        slot.innerHTML = `
            <div class="slot-label">Grid ${i + 1}</div>
            <div class="mb-1">
                <input type="text" class="dim-input" value="${escAttr(dimVal)}" placeholder="WxH"
                       onchange="resizeSlotGrid(${i})">
                <input type="text" class="label-input dim-input" value="${escAttr(labelVal)}" placeholder="label"
                       style="width:80px; margin-left:4px;">
            </div>
            <div class="grid-wrapper">
                <div class="grid-canvas" id="canvas-${i}"></div>
            </div>
            <div class="mt-1">
                <button class="btn btn-sm ${isMasked ? 'btn-warning' : 'btn-outline-secondary'}"
                        onclick="toggleMask(${i})" id="mask-btn-${i}">
                    ${isMasked ? 'Masked' : 'Mask'}
                </button>
            </div>
        `;
        container.appendChild(slot);

        if (cached && cached.grid) {
            slotGrids[i] = cached.grid;
        } else {
            const parts = dimVal.split('x');
            const w = parseInt(parts[0]) || 5;
            const h = parseInt(parts[1]) || 5;
            slotGrids[i] = new Grid(h, w);
        }
        renderSlotGrid(i);
    }
}

function renderSlotGrid(idx) {
    const canvas = document.getElementById('canvas-' + idx);
    renderGrid(canvas, slotGrids[idx], {
        editable: true,
        cellSize: 28,
        onCellClick: (r, c) => {
            slotGrids[idx].grid[r][c] = selectedColor;
            const cell = canvas.querySelectorAll('.grid_row')[r].querySelectorAll('.cell')[c];
            setCellColor(cell, selectedColor);
        }
    });
}

function resizeSlotGrid(idx) {
    const dimInput = document.querySelector(`#slot-${idx} .dim-input`);
    const parts = dimInput.value.split('x');
    if (parts.length !== 2) return;
    const w = parseInt(parts[0]);
    const h = parseInt(parts[1]);
    if (isNaN(w) || isNaN(h) || w < 1 || h < 1 || w > 30 || h > 30) return;
    slotGrids[idx].resize(h, w);
    renderSlotGrid(idx);
}

function toggleMask(idx) {
    if (maskedSlots.has(idx)) {
        maskedSlots.delete(idx);
    } else {
        maskedSlots.add(idx);
    }
    // Update just the button and slot class without rebuilding everything
    const slot = document.getElementById('slot-' + idx);
    const btn = document.getElementById('mask-btn-' + idx);
    if (maskedSlots.has(idx)) {
        slot.classList.add('masked');
        btn.className = 'btn btn-sm btn-warning';
        btn.textContent = 'Masked';
    } else {
        slot.classList.remove('masked');
        btn.className = 'btn btn-sm btn-outline-secondary';
        btn.textContent = 'Mask';
    }
}

function collectPuzzleData() {
    const puzzleId = document.getElementById('puzzle-id').value.trim();
    const title = document.getElementById('puzzle-title').value.trim();
    const narrative = document.getElementById('narrative').value.trim();
    const difficulty = document.getElementById('puzzle-difficulty').value;

    if (!puzzleId || !title || !narrative || maskedSlots.size === 0) {
        return null;
    }

    const sequence = [];
    // Defensive: never emit a masked position outside the sequence range.
    const maskedPositions = [...maskedSlots].filter(i => i < numSlots).sort((a, b) => a - b);
    const answerGrids = {};

    for (let i = 0; i < numSlots; i++) {
        const dimInput = document.querySelector(`#slot-${i} .dim-input`);
        const labelInput = document.querySelector(`#slot-${i} .label-input`);
        const parts = dimInput.value.split('x');
        const cols = parseInt(parts[0]) || 5;
        const rows = parseInt(parts[1]) || 5;
        const label = labelInput ? labelInput.value.trim() : '';

        const gridData = slotGrids[i].toArray();

        if (maskedSlots.has(i)) {
            answerGrids[String(i)] = gridData;
            sequence.push({
                position: i, grid: null, rows: rows, cols: cols,
                label: label, masked: true
            });
        } else {
            sequence.push({
                position: i, grid: gridData, rows: rows, cols: cols,
                label: label
            });
        }
    }

    return {
        puzzle_id: puzzleId,
        title: title,
        narrative: narrative,
        sequence: sequence,
        masked_positions: maskedPositions,
        answer_grids: answerGrids,
        metadata: { creator: determineCreator(), difficulty: difficulty }
    };
}

function collectVariants() {
    const fields = document.querySelectorAll('.variant-field');
    const variants = [];
    fields.forEach(f => {
        const name = f.querySelector('.variant-name').value.trim();
        const text = f.querySelector('.variant-text').value.trim();
        if (name && text) variants.push({ variant: name, narrative: text });
    });
    return variants;
}

// Save flow: validate → confirm modal → POST → acknowledgment modal.
// performSave does the network call; savePuzzle and confirmSave bracket it
// with the two modals.
let pendingSaveData = null;
let _confirmModal = null;
let _ackModal = null;
let _saveBusy = false;

function savePuzzle() {
    const data = collectPuzzleData();
    if (!data) {
        showStatus('Please fill in puzzle ID, title, narrative, and mask at least one grid.', 'danger');
        return;
    }

    // Include variants
    data.variants = collectVariants();
    data.mask_variants = collectMaskVariants();

    // Include submitter info and revision flag for visitors
    if (!IS_ADMIN) {
        const nameEl = document.getElementById('submitter-name');
        if (nameEl) data.submitter_name = nameEl.value.trim();
    }
    if (IS_REVISION) {
        data.is_revision = true;
        data.original_puzzle_id = EDIT_DATA ? EDIT_DATA.puzzle_id.replace(/_rev$/, '') : null;
    }

    // is_new tells the server whether to enforce ID uniqueness. Pure edits
    // legitimately upsert; everything else is a new ID.
    data.is_new = !EDIT_DATA || IS_REVISION;

    // Confirm before anything hits the server.
    pendingSaveData = data;
    openConfirmModal(data);
}

// Confirm-dialog wording. Three cases: a visitor submission, an admin
// overwriting an existing puzzle, and a fresh admin save.
function confirmCopy(data) {
    const title = data.title || 'this puzzle';
    if (!IS_ADMIN) {
        const what = IS_REVISION ? 'revision' : 'puzzle';
        return {
            title: `Submit this ${what} for review?`,
            body: `"${title}" will be sent to the review queue. A reviewer will look it `
                + `over before it's published — you won't be able to edit it after submitting.`,
            confirm: 'Submit',
        };
    }
    if (EDIT_DATA && !IS_REVISION) {
        return {
            title: 'Save changes to this puzzle?',
            body: `This overwrites the existing puzzle "${data.puzzle_id}" — the previous version is replaced.`,
            confirm: 'Save changes',
        };
    }
    return {
        title: 'Save this puzzle?',
        body: `"${title}" will be saved to the corpus as "${data.puzzle_id}".`,
        confirm: 'Save',
    };
}

function openConfirmModal(data) {
    const copy = confirmCopy(data);
    document.getElementById('confirm-submit-title').textContent = copy.title;
    document.getElementById('confirm-submit-body').textContent = copy.body;
    const btn = document.getElementById('confirm-submit-btn');
    btn.textContent = copy.confirm;
    btn.dataset.label = copy.confirm;
    btn.disabled = false;
    if (!_confirmModal) {
        const el = document.getElementById('confirm-submit-modal');
        _confirmModal = new bootstrap.Modal(el);
        // Block dismissal (button, ESC, backdrop) while a save is in flight.
        el.addEventListener('hide.bs.modal', (e) => { if (_saveBusy) e.preventDefault(); });
    }
    _confirmModal.show();
}

// Confirm-button handler: run the save, then hand off to the acknowledgment
// modal once the confirm modal has fully closed (so the backdrops don't stack).
async function confirmSave() {
    if (!pendingSaveData) return;
    const btn = document.getElementById('confirm-submit-btn');
    btn.disabled = true;
    btn.textContent = 'Working…';
    _saveBusy = true;

    const result = await performSave(pendingSaveData);

    _saveBusy = false;
    btn.textContent = btn.dataset.label || 'Submit';
    btn.disabled = false;

    if (result) {
        const el = document.getElementById('confirm-submit-modal');
        el.addEventListener('hidden.bs.modal', () => openAckModal(result), { once: true });
        pendingSaveData = null;
    }
    _confirmModal.hide();
}

// Returns the server result object on success, or null on failure (after
// surfacing the error inline on the page).
async function performSave(data) {
    try {
        const resp = await fetch('/api/puzzles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        const result = await resp.json();
        if (resp.ok) {
            return result;
        } else if (resp.status === 409 && result.code === 'duplicate_id') {
            showStatus(result.error + ' Click the regenerate button or pick another ID.', 'danger');
            setIdStatus('bad', 'taken');
        } else {
            showStatus('Error: ' + (result.error || 'Unknown error'), 'danger');
        }
    } catch (e) {
        showStatus('Error: ' + e.message, 'danger');
    }
    return null;
}

function openAckModal(result) {
    const submitted = result.status === 'submitted';
    document.getElementById('ack-submit-title').textContent =
        submitted ? '✓ Submitted!' : '✓ Saved';
    document.getElementById('ack-submit-body').textContent = submitted
        ? 'Thanks — your puzzle is now in the review queue. A reviewer will take a look soon.'
        : `Puzzle "${result.puzzle_id}" has been saved.`;
    if (!_ackModal) {
        _ackModal = new bootstrap.Modal(document.getElementById('ack-submit-modal'));
    }
    _ackModal.show();
}

function showStatus(msg, type) {
    const el = document.getElementById('save-status');
    el.className = 'alert alert-' + type;
    el.textContent = msg;
    el.style.display = 'block';
    setTimeout(() => { el.style.display = 'none'; }, 4000);
}

function togglePreview() {
    const area = document.getElementById('preview-area');
    if (area.style.display === 'none') {
        renderPreview();
        area.style.display = 'block';
    } else {
        area.style.display = 'none';
    }
}

function renderPreview() {
    const container = document.getElementById('preview-sequence');
    container.innerHTML = '';

    for (let i = 0; i < numSlots; i++) {
        if (i > 0) {
            const arrow = document.createElement('div');
            arrow.className = 'sequence-arrow';
            arrow.textContent = '\u2192';
            container.appendChild(arrow);
        }

        const slot = document.createElement('div');
        slot.className = 'grid-slot' + (maskedSlots.has(i) ? ' masked' : '');

        const dimInput = document.querySelector(`#slot-${i} .dim-input`);
        const parts = dimInput.value.split('x');
        const cols = parseInt(parts[0]) || 5;
        const rows = parseInt(parts[1]) || 5;

        const label = document.createElement('div');
        label.className = 'slot-label';
        label.textContent = 'Grid ' + (i + 1);
        slot.appendChild(label);

        const wrapper = document.createElement('div');
        wrapper.className = 'grid-wrapper';
        const canvas = document.createElement('div');

        if (maskedSlots.has(i)) {
            renderMaskedPlaceholder(canvas, rows, cols, 28);
        } else {
            renderGrid(canvas, slotGrids[i], { cellSize: 28 });
        }
        wrapper.appendChild(canvas);
        slot.appendChild(wrapper);
        container.appendChild(slot);
    }

    document.getElementById('preview-narrative').textContent =
        document.getElementById('narrative').value;
}

function togglePreviewNarrative() {
    document.getElementById('preview-narrative').classList.toggle('visible');
}

function clearAll() {
    if (!confirm('Clear all grids and narrative?')) return;
    maskedSlots.clear();
    slotCache = {};
    document.getElementById('narrative').value = '';
    document.getElementById('char-count').textContent = '0';
    document.getElementById('variants-container').innerHTML =
        '<p class="text-muted small" id="no-variants-msg">No additional variants. The main narrative is saved as "original".</p>';
    const maskContainer = document.getElementById('mask-variants-container');
    if (maskContainer) maskContainer.innerHTML =
        '<p class="text-muted small" id="no-mask-variants-msg">The grids you masked above are the <strong>original</strong> mask. Add a mask variant to hide different grid(s) over the same sequence.</p>';
    buildSlots();
}

// --- Variant management ---

let variantCount = 0;

function escAttr(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g,
        c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function addVariantField(name, text) {
    const msg = document.getElementById('no-variants-msg');
    if (msg) msg.style.display = 'none';

    const container = document.getElementById('variants-container');
    const idx = variantCount++;
    const div = document.createElement('div');
    div.className = 'mb-2 variant-field';
    div.innerHTML = `
        <div class="d-flex gap-2 mb-1">
            <input type="text" class="form-control form-control-sm variant-name"
                   placeholder="Variant name (e.g. physics, mythology)" value="${escAttr(name)}" style="width:200px;">
            <button class="btn btn-sm btn-outline-danger" onclick="this.closest('.variant-field').remove()">Remove</button>
        </div>
        <textarea class="form-control form-control-sm variant-text" rows="3"
                  placeholder="Variant narrative...">${escAttr(text)}</textarea>
    `;
    container.appendChild(div);
}

function loadVariants(variants) {
    if (!variants || variants.length <= 1) return;
    for (const v of variants) {
        if (v.variant !== 'original') {
            addVariantField(v.source_domain || v.variant, v.narrative);
        }
    }
}

// --- Mask variant management ---
// Additional masks (which grid[s] to hide) over the same sequence, defined at
// creation time and persisted with the puzzle. Grid numbers are 1-indexed in the
// UI, 0-indexed in the payload.

function addMaskVariantField(label, positions) {
    const msg = document.getElementById('no-mask-variants-msg');
    if (msg) msg.style.display = 'none';
    const container = document.getElementById('mask-variants-container');
    if (!container) return;
    const posStr = (positions && positions.length) ? positions.map(p => p + 1).join(',') : '';
    const div = document.createElement('div');
    div.className = 'd-flex gap-2 mb-2 mask-variant-field';
    div.innerHTML = `
        <input type="text" class="form-control form-control-sm mask-variant-label"
               placeholder="label e.g. mask-4" value="${escAttr(label)}" style="width:160px;">
        <input type="text" class="form-control form-control-sm mask-variant-pos"
               placeholder="grids to hide e.g. 4 or 2,3" value="${posStr}" style="width:200px;">
        <button type="button" class="btn btn-sm btn-outline-danger"
                onclick="this.closest('.mask-variant-field').remove()">Remove</button>
    `;
    container.appendChild(div);
}

function collectMaskVariants() {
    const out = [];
    document.querySelectorAll('.mask-variant-field').forEach(f => {
        const label = f.querySelector('.mask-variant-label').value.trim();
        const raw = f.querySelector('.mask-variant-pos').value.trim();
        if (!label || label === 'original' || !raw) return;
        const positions = [...new Set(
            raw.split(',').map(s => parseInt(s.trim(), 10) - 1)
               .filter(n => !isNaN(n) && n >= 0 && n < numSlots)
        )].sort((a, b) => a - b);
        if (positions.length) out.push({ label: label, masked_positions: positions });
    });
    return out;
}

function determineCreator() {
    // New puzzle from scratch = human
    if (!IS_REVISION && !EDIT_DATA) return 'human';
    // Editing or revising an existing puzzle: human revising anything → colab
    // (original "human" edited by human stays "human" only in edit mode, not revision)
    if (!ORIGINAL_CREATOR) return 'human';
    if (IS_REVISION) {
        // Revising always means a human is modifying, so:
        // claude → colab, colab stays colab, human stays human
        if (ORIGINAL_CREATOR === 'claude') return 'colab';
        if (ORIGINAL_CREATOR === 'colab') return 'colab';
        return 'human';
    }
    // Edit mode (same puzzle_id): preserve original creator
    return ORIGINAL_CREATOR;
}
