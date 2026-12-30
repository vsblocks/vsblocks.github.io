/*
 * Custom blocks of one sprite used in another.
 * Scratch can only call a block defined in the same sprite, so importing keeps a copy
 * of the definition here and updates it whenever the original changes.
 */
import {shortProc} from '../addons/addons/text-code/lang.js';

const KEY = 'codeEditorTabbing';
const STAMP = 'tabId';
const DEFINITION = 'procedures_definition';
const SOUP = '!#%()*+,-./:;=?@[]^_`{|}~ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const uid = () => Array.from({length: 20}, () => SOUP[Math.floor(Math.random() * SOUP.length)]).join('');
const portuguese = () => /^pt/i.test(document.documentElement.lang || navigator.language);
const storageOf = target => (target.extensionStorage && target.extensionStorage[KEY]) || {};

export const linksOf = target => (storageOf(target).imports || [])
    .map(link => ({from: link.from, all: Boolean(link.all), blocks: [...(link.blocks || [])]}));
export const copiesOf = target => Object.assign({}, storageOf(target).importedCopies);

const store = (target, links, copies) => {
    const before = JSON.stringify([linksOf(target), copiesOf(target)]);
    if (before === JSON.stringify([links, copies])) return false;
    target.extensionStorage = target.extensionStorage || {};
    target.extensionStorage[KEY] = Object.assign({}, target.extensionStorage[KEY], {
        imports: links,
        importedCopies: copies
    });
    return true;
};

const prototypeOf = (target, id) => {
    const block = target.blocks._blocks[id];
    const input = block && block.opcode === DEFINITION && block.inputs.custom_block;
    return input ? target.blocks._blocks[input.block] : null;
};

// proccode -> id of the definition at the top of its script
export const definitionsOf = target => {
    const result = new Map();
    for (const id of target.blocks._scripts) {
        const prototype = prototypeOf(target, id);
        if (prototype && prototype.mutation) result.set(prototype.mutation.proccode, id);
    }
    return result;
};

const scriptOf = (target, topId) => {
    const all = target.blocks._blocks;
    const found = [];
    const visit = id => {
        const block = id && all[id];
        if (!block) return;
        found.push(block);
        for (const input of Object.values(block.inputs)) {
            visit(input.block);
            if (input.shadow !== input.block) visit(input.shadow);
        }
        visit(block.next);
    };
    visit(topId);
    return found;
};

// What a script does, leaving out ids, positions and tabs, to tell when a copy is out of date
const signatureOf = (target, id) => {
    const block = id && target.blocks._blocks[id];
    if (!block) return null;
    const mutation = Object.assign({}, block.mutation);
    delete mutation[STAMP];
    delete mutation.children;
    delete mutation.tagName;
    return [
        block.opcode,
        Object.keys(block.fields).sort()
            .map(name => [name, block.fields[name].value]),
        Object.keys(block.inputs).sort()
            .map(name => [name, signatureOf(target, block.inputs[name].block),
                signatureOf(target, block.inputs[name].shadow)]),
        Object.keys(mutation).sort()
            .map(name => [name, String(mutation[name])]),
        signatureOf(target, block.next)
    ];
};

const variableFor = (vm, source, target, field) => {
    const stage = vm.runtime.getTargetForStage();
    if (!field.id || stage.variables[field.id]) return field.id;
    const type = field.variableType || '';
    const found = target.lookupVariableByNameAndType(field.value, type);
    if (found) return found.id;
    const id = uid();
    target.createVariable(id, field.value, type);
    return id;
};

const remove = (target, id) => {
    if (!target.blocks._blocks[id]) return;
    for (const block of scriptOf(target, id)) {
        if (block.comment) delete target.comments[block.comment];
    }
    target.blocks.deleteBlock(id);
};

const copy = (vm, source, sourceId, target, oldId) => {
    const old = oldId && target.blocks._blocks[oldId];
    const blocks = scriptOf(source, sourceId);
    const ids = new Map(blocks.map(block => [block.id, uid()]));
    const newId = old ? oldId : ids.get(sourceId);
    ids.set(sourceId, newId);

    let {x, y} = old || {};
    if (!old) {
        const lowest = Math.max(0, ...target.blocks._scripts.map(id => target.blocks._blocks[id].y || 0));
        x = 40;
        y = target.blocks._scripts.length ? lowest + 260 : 40;
    }
    const tab = old ? old.mutation && old.mutation[STAMP] : storageOf(target).selected;
    if (old) remove(target, oldId);

    for (const original of blocks) {
        const block = JSON.parse(JSON.stringify(original));
        block.id = ids.get(original.id);
        block.parent = original.id === sourceId ? null : ids.get(original.parent) || null;
        block.next = ids.get(original.next) || null;
        delete block.comment;
        for (const input of Object.values(block.inputs)) {
            input.block = ids.get(input.block) || null;
            input.shadow = ids.get(input.shadow) || null;
        }
        for (const field of Object.values(block.fields)) {
            if (field.id) field.id = variableFor(vm, source, target, field);
        }
        if (block.mutation) delete block.mutation[STAMP];
        if (original.id === sourceId) {
            Object.assign(block, {x, y, topLevel: true});
            if (tab) block.mutation = {tagName: 'mutation', children: [], [STAMP]: tab};
        }
        target.blocks.createBlock(block);
    }

    const commentId = uid();
    const name = source.getName();
    target.createComment(commentId, newId, portuguese() ?
        `Importado de ${name}. Mude o original lá: mudanças nesta cópia são substituídas.` :
        `Imported from ${name}. Edit the original there: changes to this copy are replaced.`,
    x + 300, y, 220, 80, true);
    target.blocks._blocks[newId].comment = commentId;
};

export const findSource = (vm, name) => vm.runtime.targets
    .find(target => target.isOriginal && target.getName() === name) ||
    // the stage is also known by the name on screen
    (name === 'Palco' || name === 'Stage' ? vm.runtime.getTargetForStage() : undefined);

// Links are kept by name, so renaming a sprite has to rename them
const renameSource = (vm, from, to) => {
    for (const target of vm.runtime.targets) {
        const links = linksOf(target);
        const copies = copiesOf(target);
        for (const link of links) if (link.from === from) link.from = to;
        for (const proccode of Object.keys(copies)) if (copies[proccode] === from) copies[proccode] = to;
        store(target, links, copies);
    }
};

// The proccode meant by a name written as code: the whole name or just the words
export const resolveBlock = (source, name) => {
    const all = [...definitionsOf(source).keys()];
    return all.find(proccode => proccode === name) || all.find(proccode => shortProc(proccode) === name) || null;
};

/**
 * Bring the copies in one sprite up to date with its links.
 * With forgetOnly, just drop the links of copies that were deleted, without touching blocks.
 * @returns {boolean} true if blocks of the sprite changed
 */
export const syncTarget = (vm, target, forgetOnly = false) => {
    let links = linksOf(target);
    const copies = copiesOf(target);
    if (!links.length && !Object.keys(copies).length) return false;
    const mine = definitionsOf(target);
    let changed = false;

    // A copy that is gone was deleted by hand: stop importing it.
    for (const proccode of Object.keys(copies)) {
        if (mine.has(proccode)) continue;
        for (const link of links) {
            if (link.all && link.from === copies[proccode]) {
                link.all = false;
                link.blocks = Object.keys(copies).filter(other => copies[other] === link.from);
            }
            link.blocks = link.blocks.filter(other => other !== proccode);
        }
        delete copies[proccode];
    }
    links = links.filter(link => link.all || link.blocks.length);
    if (forgetOnly) {
        if (store(target, links, copies)) vm.runtime.emitProjectChanged();
        return false;
    }

    const wanted = new Map();
    for (const link of links) {
        const source = findSource(vm, link.from);
        if (!source || source === target) {
            for (const proccode of Object.keys(copies)) {
                if (copies[proccode] === link.from) wanted.set(proccode, link.from);
            }
            continue;
        }
        const theirs = definitionsOf(source);
        const queue = link.all ? [...theirs.keys()] : [...link.blocks];
        while (queue.length) {
            const proccode = queue.shift();
            if (wanted.has(proccode)) continue;
            wanted.set(proccode, link.from);
            // blocks that this one calls have to come along
            if (!theirs.has(proccode)) continue;
            for (const block of scriptOf(source, theirs.get(proccode))) {
                if (block.opcode === 'procedures_call' && theirs.has(block.mutation.proccode)) {
                    queue.push(block.mutation.proccode);
                }
            }
        }
    }

    for (const proccode of Object.keys(copies)) {
        if (wanted.has(proccode)) continue;
        remove(target, mine.get(proccode));
        delete copies[proccode];
        changed = true;
    }
    for (const [proccode, from] of wanted) {
        const source = findSource(vm, from);
        const sourceId = source && source !== target && definitionsOf(source).get(proccode);
        const oldId = mine.get(proccode);
        // never replace a block the sprite made itself
        if (!sourceId || (oldId && !copies[proccode])) continue;
        if (!oldId || JSON.stringify(signatureOf(target, oldId)) !== JSON.stringify(signatureOf(source, sourceId))) {
            copy(vm, source, sourceId, target, oldId);
            changed = true;
        }
        copies[proccode] = from;
    }

    const stored = store(target, links, copies);
    if (changed) target.blocks.resetCache();
    if (changed || stored) vm.runtime.emitProjectChanged();
    return changed;
};

/**
 * Set what a sprite imports and apply it.
 * @returns {boolean} true if blocks of the sprite changed
 */
export const setImports = (vm, target, links) => {
    store(target, links, copiesOf(target));
    const changed = syncTarget(vm, target);
    if (changed && target === vm.editingTarget) vm.emitWorkspaceUpdate();
    return changed;
};

export const installBlockImports = vm => {
    let timer = null;
    let editing = null;
    const syncAll = includeEditing => {
        clearTimeout(timer);
        for (const target of vm.runtime.targets.filter(t => t.isOriginal)) {
            // the open sprite may be in the middle of a drag, leave its blocks alone
            const changed = syncTarget(vm, target, !includeEditing && target === vm.editingTarget);
            if (changed && target === vm.editingTarget) vm.emitWorkspaceUpdate();
        }
    };
    const changedSoon = () => {
        clearTimeout(timer);
        timer = setTimeout(() => syncAll(false), 400);
    };
    const started = () => syncAll(true);
    const switched = () => {
        if (vm.editingTarget === editing) return;
        editing = vm.editingTarget;
        setTimeout(() => syncAll(true), 0);
    };
    const renameSprite = vm.renameSprite;
    vm.renameSprite = function (id, name) {
        const target = vm.runtime.getTargetById(id);
        const before = target && target.getName();
        const result = renameSprite.call(this, id, name);
        if (target && target.getName() !== before) renameSource(vm, before, target.getName());
        return result;
    };
    vm.runtime.on('PROJECT_CHANGED', changedSoon);
    vm.runtime.on('PROJECT_START', started);
    vm.on('targetsUpdate', switched);
    return () => {
        clearTimeout(timer);
        vm.renameSprite = renameSprite;
        vm.runtime.off('PROJECT_CHANGED', changedSoon);
        vm.runtime.off('PROJECT_START', started);
        vm.off('targetsUpdate', switched);
    };
};
