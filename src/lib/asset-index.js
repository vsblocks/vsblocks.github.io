// Read-only view of every costume, backdrop and sound in the project.

const FIELD_KINDS = {
    COSTUME: 'costume',
    BACKDROP: 'backdrop',
    SOUND_MENU: 'sound'
};

// A menu covered by a reporter keeps its old value but never runs.
const isCoveredMenu = (block, allBlocks) => {
    if (!block.shadow || !block.parent) return false;
    const parent = allBlocks[block.parent];
    if (!parent) return false;
    return Object.keys(parent.inputs).some(name => {
        const input = parent.inputs[name];
        return input.shadow === block.id && input.block !== block.id;
    });
};

const getTargets = runtime => runtime.targets.filter(target => target.isOriginal);

const scanReferences = targets => {
    const references = new Map();
    const relativeSwitch = new Set();
    const stage = targets.find(target => target.isStage);
    for (const target of targets) {
        const blocks = target.blocks._blocks;
        for (const id in blocks) {
            const block = blocks[id];
            if (block.opcode === 'looks_nextcostume') relativeSwitch.add(target.id);
            if (block.opcode === 'looks_nextbackdrop' && stage) relativeSwitch.add(stage.id);
            for (const fieldName in FIELD_KINDS) {
                const field = block.fields && block.fields[fieldName];
                if (!field || isCoveredMenu(block, blocks)) continue;
                const kind = FIELD_KINDS[fieldName];
                const owner = kind === 'backdrop' ? stage : target;
                if (!owner) continue;
                const key = `${owner.id}\n${kind === 'sound' ? 'sound' : 'image'}\n${field.value}`;
                if (!references.has(key)) references.set(key, new Map());
                const byTarget = references.get(key);
                byTarget.set(target.id, (byTarget.get(target.id) || 0) + 1);
            }
        }
    }
    return {references, relativeSwitch};
};

const collectAssets = runtime => {
    const targets = getTargets(runtime);
    const {references, relativeSwitch} = scanReferences(targets);
    const nameOf = id => {
        const target = targets.find(t => t.id === id);
        return target ? target.getName() : '';
    };
    const assets = [];
    const copies = new Map();

    const push = (target, type, data, index) => {
        const isImage = type !== 'sound';
        const assetId = data.assetId || (data.asset && data.asset.assetId);
        const byTarget = references.get(`${target.id}\n${isImage ? 'image' : 'sound'}\n${data.name}`);
        const usedIn = byTarget ?
            Array.from(byTarget, ([id, count]) => ({id, name: nameOf(id), count})) : [];
        const onlyCostume = isImage && target.getCostumes().length === 1;
        const item = {
            key: `${target.id}:${isImage ? 'i' : 's'}:${index}`,
            targetId: target.id,
            targetName: target.getName(),
            isStage: target.isStage,
            type,
            index,
            data,
            name: data.name,
            assetId,
            format: String(data.dataFormat || '').toLowerCase(),
            bytes: data.asset && data.asset.data ? data.asset.data.byteLength : 0,
            usedIn,
            relativeSwitch: isImage && relativeSwitch.has(target.id),
            unused: usedIn.length === 0 && !onlyCostume && !(isImage && relativeSwitch.has(target.id)),
            duration: !isImage && data.rate ? data.sampleCount / data.rate : null
        };
        copies.set(assetId, (copies.get(assetId) || 0) + 1);
        assets.push(item);
    };

    for (const target of targets) {
        target.getCostumes().forEach((costume, i) => {
            push(target, target.isStage ? 'backdrop' : 'costume', costume, i);
        });
        target.getSounds().forEach((sound, i) => push(target, 'sound', sound, i));
    }
    for (const item of assets) item.duplicate = copies.get(item.assetId) > 1;

    return {
        assets,
        targets: targets.map(target => ({
            id: target.id,
            name: target.getName(),
            isStage: target.isStage
        }))
    };
};

export {
    collectAssets,
    getTargets
};
