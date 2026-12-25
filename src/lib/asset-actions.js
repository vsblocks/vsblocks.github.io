// Changes to costumes and sounds of any sprite, not only the one being edited.
import {handleFileUpload, costumeUpload, soundUpload} from './file-uploader';

const isSound = item => item.type === 'sound';

const changed = vm => {
    vm.runtime.emitProjectChanged();
    vm.emitTargetsUpdate();
    if (vm.editingTarget) vm.emitWorkspaceUpdate();
};

const listOf = (target, sound) => (sound ? target.getSounds() : target.getCostumes());

// Run a change that may add or remove costumes without switching the visible one.
const keepingCostume = (target, change) => {
    const current = target.getCostumes()[target.currentCostume];
    const restore = () => {
        const index = target.getCostumes().indexOf(current);
        if (index !== -1) target.setCostume(index);
    };
    const result = change();
    if (result && result.then) return result.then(value => (restore(), value));
    restore();
    return result;
};

const rename = (vm, item, name) => {
    const target = vm.runtime.getTargetById(item.targetId);
    if (!target) return;
    const sound = isSound(item);
    const index = listOf(target, sound).indexOf(item.data);
    if (index === -1) return;
    if (sound) target.renameSound(index, name);
    else target.renameCostume(index, name);
    changed(vm);
};

// Returns {removed, skipped, undo}. A sprite always keeps at least one costume.
const remove = (vm, items) => {
    const undoStack = [];
    let skipped = 0;
    for (const item of items) {
        const target = vm.runtime.getTargetById(item.targetId);
        if (!target) continue;
        const sound = isSound(item);
        const index = listOf(target, sound).indexOf(item.data);
        if (index === -1) continue;
        if (!sound && target.getCostumes().length === 1) {
            skipped++;
            continue;
        }
        if (sound) target.deleteSound(index);
        else keepingCostume(target, () => target.deleteCostume(index));
        undoStack.push({target, sound, index, data: item.data});
    }
    if (undoStack.length) changed(vm);
    return {
        removed: undoStack.length,
        skipped,
        undo: () => {
            for (const entry of undoStack.reverse()) {
                if (!vm.runtime.targets.includes(entry.target)) continue;
                if (entry.sound) entry.target.addSound(entry.data, entry.index);
                else keepingCostume(entry.target, () => entry.target.addCostume(entry.data, entry.index));
            }
            changed(vm);
        }
    };
};

const copyTo = async (vm, items, targetId) => {
    for (const item of items) {
        const target = vm.runtime.getTargetById(targetId || item.targetId);
        if (!target) continue;
        const clone = Object.assign({}, item.data);
        delete clone.fromPenguinModLibrary;
        if (isSound(item)) {
            await vm.addSound(clone, target.id);
        } else {
            const md5ext = `${clone.assetId}.${clone.dataFormat}`;
            await keepingCostume(target, () => vm.addCostume(md5ext, clone, target.id));
        }
    }
    changed(vm);
};

const imageExtensions = /\.(svg|png|jpe?g|bmp|gif|webp)$/i;
const soundExtensions = /\.(mp3|wav|ogg|flac|m4a|aac)$/i;

const acceptedImports = '.svg,.png,.jpg,.jpeg,.bmp,.gif,.webp,.mp3,.wav,.ogg,.flac,.m4a,.aac';

// Adds image files as costumes and audio files as sounds of one sprite.
const importFiles = async (vm, fileList, targetId) => {
    const files = Array.from(fileList);
    const failed = [];
    let added = 0;
    for (const file of files) {
        const image = file.type.startsWith('image/') || imageExtensions.test(file.name);
        const sound = file.type.startsWith('audio/') || soundExtensions.test(file.name);
        if (!image && !sound) {
            failed.push(file.name);
            continue;
        }
        try {
            await new Promise((resolve, reject) => {
                handleFileUpload({files: [file]}, (data, type, name) => {
                    const target = vm.runtime.getTargetById(targetId);
                    if (!target) {
                        reject(new Error('Sprite no longer exists'));
                        return;
                    }
                    if (image) {
                        const pending = [];
                        costumeUpload(data, type, vm, costumes => {
                            costumes.forEach(costume => {
                                costume.name = name;
                                pending.push(keepingCostume(target, () =>
                                    vm.addCostume(costume.md5, costume, targetId)));
                            });
                            Promise.all(pending).then(resolve, reject);
                        }, reject);
                    } else {
                        soundUpload(data, type, vm.runtime.storage, newSound => {
                            newSound.name = name;
                            vm.addSound(newSound, targetId).then(resolve, reject);
                        }, reject);
                    }
                }, reject);
            });
            added++;
        } catch (e) {
            failed.push(file.name);
        }
    }
    if (added) changed(vm);
    return {added, failed};
};

export {
    acceptedImports,
    copyTo,
    importFiles,
    remove,
    rename
};
