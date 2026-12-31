/*
 * The import lines of Text Code:
 *   from Sprite1 import jump, "walk %s steps"        (python)
 *   import {jump, "walk %s steps"} from Sprite1;     (javascript)
 * "*" imports every custom block of the sprite. Both forms are read in both styles.
 */
import {CodeError, shortProc} from './lang.js';
import {copiesOf, definitionsOf, findSource, linksOf, resolveBlock} from '../../../lib/block-imports';

const QUOTED = '"(?:\\\\.|[^"\\\\])*"';
const SPRITE = `(${QUOTED}|[^\\s"';{}]+)`;
const PYTHON = new RegExp(`^from[ \\t]+${SPRITE}[ \\t]+import[ \\t]+(.+?)[ \\t]*(?:#.*)?$`);
const SCRIPT = new RegExp(`^import[ \\t]*(\\*|\\{.*\\})[ \\t]*from[ \\t]+${SPRITE}[ \\t]*;?[ \\t]*(?://.*)?$`);
const IDENT = /^[\p{L}_][\p{L}\p{N}_]*$/u;

const unquote = (text, line) => {
    if (!text.startsWith('"')) return text;
    try {
        return JSON.parse(text);
    } catch (e) {
        throw new CodeError('string', line);
    }
};
const quote = text => (IDENT.test(text) ? text : JSON.stringify(text));

// Takes the import lines out, leaving empty lines so error line numbers stay true.
export const readImports = source => {
    const found = [];
    const rows = source.split('\n').map((row, index) => {
        if (!/^(from[ \t]+\S.*\bimport\b|import[ \t]*[{*])/.test(row)) return row;
        const line = index + 1;
        const python = PYTHON.exec(row);
        const script = SCRIPT.exec(row);
        if (!python && !script) throw new CodeError('import', line);
        const list = python ? python[2] : script[1].replace(/^\{|\}$/g, '');
        const names = (list.match(new RegExp(`${QUOTED}|[^,]+`, 'g')) || [])
            .map(name => name.trim())
            .filter(Boolean)
            .map(name => unquote(name, line));
        if (!names.length) throw new CodeError('import', line);
        found.push({from: unquote(python ? python[1] : script[2], line), names, line});
        return '';
    });
    return {code: rows.join('\n'), found};
};

// The links of the sprite whose copies are among the blocks on screen (or nowhere yet)
const shownLinks = (vm, visible) => {
    const target = vm.editingTarget;
    const copies = copiesOf(target);
    const definitions = definitionsOf(target);
    return linksOf(target).filter(link => {
        const mine = Object.keys(copies).filter(proccode => copies[proccode] === link.from);
        return !mine.length || mine.some(proccode => visible.has(definitions.get(proccode)));
    });
};

export const printImports = (vm, visible, mode) => {
    const lines = shownLinks(vm, visible).map(link => {
        const source = findSource(vm, link.from);
        const all = source ? [...definitionsOf(source).keys()] : link.blocks;
        const short = proccode => {
            const name = shortProc(proccode);
            return name && all.filter(other => shortProc(other) === name).length === 1 ? name : proccode;
        };
        const names = link.all ? '*' : link.blocks.map(proccode => quote(short(proccode))).join(', ');
        const from = quote(link.from);
        if (mode === 'python') return `from ${from} import ${names}`;
        return `import ${link.all ? '*' : `{${names}}`} from ${from};`;
    });
    return lines.length ? `${lines.join('\n')}\n` : '';
};

// The sprites whose own custom blocks can be imported here, as autocomplete shows them
export const importSources = (vm, say) => vm.runtime.targets
    .filter(source => source.isOriginal && source !== vm.editingTarget)
    .map(source => {
        const copies = copiesOf(source);
        const all = [...definitionsOf(source).keys()].filter(proccode => !copies[proccode]);
        const written = proccode => {
            const name = shortProc(proccode);
            return quote(name && all.filter(other => shortProc(other) === name).length === 1 ? name : proccode);
        };
        const name = source.getName();
        return {
            name,
            written: quote(name),
            label: source.isStage ? say('Stage', 'Palco') : say('sprite', 'ator'),
            blocks: all.map(proccode => ({written: written(proccode), label: say('block', 'bloco')}))
        };
    })
    .filter(source => source.blocks.length);

// The links the sprite should have once the written lines apply. Throws on a wrong name.
export const linksFromText = (vm, visible, found) => {
    const target = vm.editingTarget;
    const copies = copiesOf(target);
    const mine = definitionsOf(target);
    const shown = shownLinks(vm, visible).map(link => link.from);
    const links = linksOf(target).filter(link => !shown.includes(link.from));
    for (const {from: written, names, line} of found) {
        const source = findSource(vm, written);
        const from = source ? source.getName() : written;
        const kept = linksOf(target).find(link => link.from === from);
        if (source === target) throw new CodeError('importSelf', line, from);
        if (!source && !kept) throw new CodeError('sprite', line, from);
        let link = links.find(other => other.from === from);
        if (!link) {
            link = {from, all: false, blocks: []};
            links.push(link);
        }
        for (const name of names) {
            if (name === '*') {
                link.all = true;
                continue;
            }
            const proccode = source ? resolveBlock(source, name) :
                kept.blocks.find(other => other === name || shortProc(other) === name);
            if (!proccode) throw new CodeError('importBlock', line, `${from}: ${name}`);
            if (mine.has(proccode) && !copies[proccode]) throw new CodeError('importOwn', line, name);
            if (!link.blocks.includes(proccode)) link.blocks.push(proccode);
        }
    }
    for (const link of links) if (link.all) link.blocks = [];
    return links;
};
