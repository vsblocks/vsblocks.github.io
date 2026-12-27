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
