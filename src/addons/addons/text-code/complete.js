/* What can be written at the cursor: the call around it and the choices of its dropdowns. */
import {nameOf, shortProc, CHAINS, isVarName, isBare} from './lang.js';

// The call the cursor is inside of, looking only at its own line.
export const callAt = (line, python) => {
    const stack = [];
    let quote = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quote) {
            if (c === '\\') i++;
            else if (c === '"') quote = false;
        } else if (c === '"') {
            quote = true;
        } else if (python ? c === '#' : line.startsWith('//', i)) {
            return null;
        } else if (c === '(') {
            stack.push({open: i, index: 0, from: i + 1});
        } else if (c === ',' && stack.length) {
            const top = stack[stack.length - 1];
            top.index++;
            top.from = i + 1;
        } else if (c === ')') {
            stack.pop();
        }
    }
    const top = stack[stack.length - 1];
    if (!top) return null;
    const before = /[\p{L}\p{N}_.]+(?: [\p{L}\p{N}_.]+)*(?= *$)/u.exec(line.slice(0, top.open));
    if (!before) return null;
    let from = top.from;
    while (line[from] === ' ') from++;
    // "nome do bloco(" may have other words before it, so every ending is tried.
    const words = before[0].split(' ');
    return {names: words.map((w, i) => words.slice(i).join(' ')), index: top.index, from, text: line.slice(from)};
};

const QUOTED = /"(?:\\.|[^"\\])*"?/g;
// the names already written in a list of imports
const listed = text => (text.match(/"(?:\\.|[^"\\])*"|[^,{}"]+/g) || []).map(name => name.trim()).filter(Boolean);

/*
 * What can be written at the cursor of an import line. "sources" are the sprites with blocks:
 * {name, written, label, blocks: [{written, label}]}. "tail" is how much after the cursor is replaced.
 */
export const importAt = (before, after, sources, say) => {
    const unquote = text => (text && text.startsWith('"') ? text.slice(1, -1) : text);
    const find = written => sources.find(s => s.written === written || s.name === unquote(written) ||
        s.label === unquote(written));
    const rest = /^"?[^\s,{}";]*/.exec(after)[0];
    const sprites = (typed, insert, extra) => ({kind: 'sprite', typed, tail: rest.length,
        items: sources.map(s => ({name: s.written, label: s.label, insert: insert(s), ...extra}))});
    const blocks = (typed, source, taken) => {
        const items = source.blocks.filter(b => !taken.includes(b.written))
            .map(b => ({name: b.written, label: b.label, insert: b.written}));
        if (!taken.length) items.push({name: '*', label: say('every block', 'todos os blocos'), insert: '*'});
        return {kind: 'block', typed, tail: rest.length, items};
    };

    // comments and text after the names are not part of the list
    if (/(^|\s)(#|\/\/)/.test(before.replace(QUOTED, '""'))) return null;
    let match = /^from +("?[^\s"]*)$/.exec(before);
    if (match) {
        const writesImport = !/^\S* +import\b/.test(after);
        return sprites(match[1], s => (writesImport ? `${s.written} import ` : s.written), {next: writesImport});
    }
    match = /^from +("(?:\\.|[^"\\])*"|\S+) +import +((?:(?:"(?:\\.|[^"\\])*"|[^,"]+), *)*)("?[^,"]*)$/.exec(before);
    if (match) {
        const source = find(match[1]);
        return source ? blocks(match[3], source, listed(match[2])) : null;
    }
    match = /^import *\{((?:(?:"(?:\\.|[^"\\])*"|[^,}"]+), *)*) *("?[^,}"]*)$/.exec(before);
    if (match) {
        const [, earlier, typed] = match;
        const from = /\} *from +("(?:\\.|[^"\\])*"|[^\s;]+)/.exec(after);
        if (from) {
            const source = find(from[1]);
            return source ? blocks(typed, source, listed(earlier)) : null;
        }
        // No sprite yet: every block, and choosing one writes where it comes from.
        const closes = /^ *\}? *$/.test(after);
        const items = [];
        for (const source of sources) {
            for (const block of source.blocks) {
                items.push({name: block.written, label: source.label,
                    insert: closes ? `${block.written}} from ${source.written};` : block.written});
            }
        }
        return {kind: 'block', typed, tail: closes ? after.length : 0, items};
    }
    match = /^import *(?:\{.*\}|\*) *from +("?[^\s";]*)$/.exec(before);
    if (match) return sprites(match[1], s => (/^ *;/.test(after) ? s.written : `${s.written};`), {});
    match = /^import *(?:\{.*\}|\*) *$/.exec(before);
    if (match && !/from/.test(after)) {
        return {kind: 'sprite', typed: '', tail: 0, items: sources.map(s => ({
            name: `from ${s.written}`, label: s.label,
            insert: `${before.endsWith(' ') ? '' : ' '}from ${s.written};`
        }))};
    }
    return null;
};

const TYPED = /^(math_|text$|colour|checkbox)/;

/*
 * The fixed choices for that argument, as {name: text to write, value, label}, or null
 * when anything may be written there.
 */
export const choicesFor = (call, {bridge, workspace, names, params, say}) => {
    const specs = bridge.specs();
    const truths = [
        {name: 'true', value: 'true', label: say('true', 'verdadeiro')},
        {name: 'false', value: 'false', label: say('false', 'falso')}
    ];
    const taken = [...names.variables, ...names.lists, ...params];
    const written = value => (isVarName(value) && !taken.includes(value) ? value : JSON.stringify(value));
    const data = (type, word) => workspace.getVariablesOfType(type).map(v => ({
        name: isBare(v.name) ? v.name : `${word}(${JSON.stringify(v.name)})`,
        value: v.name,
        label: type === 'list' ? say('list', 'lista') : say('variable', 'variável')
    }));
    const messages = () => workspace.getVariablesOfType('broadcast_msg')
        .map(v => ({name: written(v.name), value: v.name, label: say('message', 'mensagem')}));
    const menu = (type, field) => {
        const options = bridge.options(type, field);
        // Some dynamic menus carry entries that open a dialog instead of being a value.
        const real = options && options.filter(([, value]) => value !== '' && !/^function\b/.test(String(value)));
        return real && real.map(([label, value]) => ({
            name: written(String(value)),
            value: String(value),
            label: typeof label === 'string' ? label : String((label && label.alt) || value)
        }));
    };

    for (const name of call.names) {
        const chain = CHAINS[name];
        if (chain) {
            if (chain.codes && call.index % 2) {
                return Object.keys(chain.codes).map(symbol => ({name: symbol, value: symbol, label: ''}));
            }
            return chain.input === 'BOOL' ? truths : null;
        }
        const types = Object.keys(specs).filter(t => nameOf(t) === name || t.replace('_', '.') === name);
        if (!types.length) {
            const custom = Object.keys(bridge.procedures(workspace)).find(p => shortProc(p) === name);
            if (!custom) continue;
            return (custom.match(/%[sbn]/g) || [])[call.index] === '%b' ? truths : null;
        }
        const values = type => specs[type].args.filter(a => a.kind !== 'sub');
        const type = types.find(t => values(t).length > call.index);
        if (!type) return null;
        const argument = values(type)[call.index];
        const spec = specs[type];
        if (argument.kind === 'field') {
            if (argument.vartype === '') return data('', 'var');
            if (argument.vartype === 'list') return data('list', 'list');
            if (argument.vartype === 'broadcast_msg') return messages();
            return menu(type, argument.name);
        }
        if (spec.boolean.includes(argument.name)) return truths;
        const preset = spec.shadows[argument.name];
        if (!preset) return null;
        if (preset.type === 'checkbox') return truths;
        if (preset.vartype === 'broadcast_msg') return messages();
        return TYPED.test(preset.type) ? null : menu(preset.type, preset.field);
    }
    return null;
};
