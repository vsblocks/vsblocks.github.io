import {gitBlobSha} from './github-api.js';

// Posição não conta como mudança: onde o sprite está no palco (x, y), onde os scripts, comentários e
// monitores estão na tela. Mover essas coisas, ou rodar o projeto (que move sprites), não deixa o
// projeto "com mudanças não salvas".

const withoutXY = obj => {
    const copy = Object.assign({}, obj);
    delete copy.x;
    delete copy.y;
    return copy;
};

const mapValues = (obj, fn) => {
    if (!obj || typeof obj !== 'object') return obj;
    const out = {};
    Object.keys(obj).forEach(key => {
        out[key] = fn(obj[key]);
    });
    return out;
};

// bloco solto no topo: objeto com x/y, ou lista [tipo, nome, id, x, y] (variável/lista fora de encaixe)
const stripBlock = block => {
    if (Array.isArray(block)) return block.length >= 5 ? block.slice(0, 3) : block;
    return block && typeof block === 'object' ? withoutXY(block) : block;
};

// As abas guardam onde a tela estava e qual estava aberta: isso não é mudança no projeto.
// Com uma aba só (ou nenhuma), os dados de aba também não contam.
const VARIABLE_FIELDS = ['VARIABLE', 'LIST', 'BROADCAST_OPTION'];

// o editor regera os IDs dos campos de menu e a marca de aba dos blocos internos ao redesenhar
const cleanBlock = (block, manyTabs) => {
    if (!block || Array.isArray(block)) return block;
    const result = Object.assign({}, block);
    if (block.fields) {
        result.fields = Object.assign({}, block.fields);
        Object.keys(result.fields).forEach(name => {
            const field = result.fields[name];
            if (Array.isArray(field) && field.length === 2 && !VARIABLE_FIELDS.includes(name)) {
                result.fields[name] = [field[0]];
            }
        });
    }
    if (block.mutation) {
        const mutation = Object.assign({}, block.mutation);
        delete mutation.tabList;
        // stripPositions já tirou x/y; topLevel continua no bloco
        if (!manyTabs || !block.topLevel) delete mutation.tabId;
        result.mutation = mutation;
        const empty = Object.keys(mutation).every(k => k === 'tagName' || k === 'children') &&
            !(mutation.children && mutation.children.length);
        if (empty) delete result.mutation;
    }
    return result;
};

const normalizeTarget = target => {
    const storage = target.extensionStorage && target.extensionStorage.codeEditorTabbing;
    const tabs = (storage && storage.tabs) || [];
    const many = tabs.length > 1;
    const blocks = {};
    const loose = {};
    Object.keys(target.blocks || {}).forEach(id => {
        const block = cleanBlock(stripBlock(target.blocks[id]), many);
        if (Array.isArray(block)) {
            const content = JSON.stringify(block);
            loose[content] = (loose[content] || 0) + 1;
            blocks[`loose ${content} ${loose[content]}`] = block;
        } else {
            blocks[id] = block;
        }
    });
    const result = Object.assign(withoutXY(target), {
        blocks,
        comments: mapValues(target.comments, withoutXY)
    });
    delete result.extensionStorage;
    if (many) {
        result.tabs = {
            list: tabs.map(t => [t.id, t.name]),
            comments: storage.comments || {}
        };
    }
    return result;
};

export const stripPositions = project => Object.assign({}, project, {
    targets: (project.targets || []).map(normalizeTarget),
    monitors: (project.monitors || []).map(withoutXY)
});

// JSON com as chaves em ordem fixa, para a ordem em que o editor escreve os campos não importar
const stable = value => {
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') {
        return `{${Object.keys(value).sort()
            .map(key => `${JSON.stringify(key)}:${stable(value[key])}`)
            .join(',')}}`;
    }
    return JSON.stringify(value === undefined ? null : value);
};

/**
 * Hash do projeto sem as posições. Dois projetos iguais, só com coisas em lugares diferentes, dão o mesmo hash.
 * @param {object} project project.json já convertido em objeto
 * @returns {Promise<string>} hash em hexadecimal
 */
export const normalizedProjectSha = project =>
    gitBlobSha(new TextEncoder().encode(stable(stripPositions(project))));