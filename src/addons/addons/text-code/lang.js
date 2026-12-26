/*
 * The text language of Text Code. Pure functions, no DOM and no Blockly:
 *   print(scripts, specs, mode)  block trees -> source text
 *   parse(source, specs, mode, env) -> block trees (throws CodeError)
 * A block tree is {type, fields, values, subs, next, mutation, comment}.
 */

export const ALIASES = {
    event_whenflagclicked: 'on_flag', event_whenthisspriteclicked: 'on_click',
    event_whenstageclicked: 'on_stage_click', event_whenkeypressed: 'on_key',
    event_whenbroadcastreceived: 'on_message', event_whenbackdropswitchesto: 'on_backdrop',
    control_start_as_clone: 'on_clone', event_broadcast: 'broadcast', event_broadcastandwait: 'broadcast_wait',
    control_wait: 'wait', control_wait_until: 'wait_until', control_repeat: 'repeat', control_forever: 'forever',
    control_while: 'while', control_repeat_until: 'until', control_if: 'if', control_if_else: 'if',
    control_stop: 'stop', control_create_clone_of: 'clone', control_delete_this_clone: 'delete_clone',
    motion_movesteps: 'move', motion_turnright: 'turn_right', motion_turnleft: 'turn_left',
    motion_goto: 'go_to', motion_gotoxy: 'go_to_xy', motion_glideto: 'glide_to', motion_glidesecstoxy: 'glide_to_xy',
    motion_pointindirection: 'point_direction', motion_pointtowards: 'point_towards',
    motion_changexby: 'change_x', motion_setx: 'set_x', motion_changeyby: 'change_y', motion_sety: 'set_y',
    motion_ifonedgebounce: 'bounce_on_edge', motion_setrotationstyle: 'rotation_style',
    motion_xposition: 'x_position', motion_yposition: 'y_position', motion_direction: 'direction',
    looks_say: 'say', looks_sayforsecs: 'say_for', looks_think: 'think', looks_thinkforsecs: 'think_for',
    looks_show: 'show', looks_hide: 'hide', looks_switchcostumeto: 'costume', looks_nextcostume: 'next_costume',
    looks_switchbackdropto: 'backdrop', looks_nextbackdrop: 'next_backdrop', looks_changesizeby: 'change_size',
    looks_setsizeto: 'set_size', looks_size: 'size', looks_cleargraphiceffects: 'clear_effects',
    sound_play: 'play', sound_playuntildone: 'play_wait', sound_stopallsounds: 'stop_sounds',
    sound_setvolumeto: 'set_volume', sound_changevolumeby: 'change_volume',
    sensing_askandwait: 'ask', sensing_answer: 'answer', sensing_keypressed: 'key_down',
    sensing_mousedown: 'mouse_down', sensing_mousex: 'mouse_x', sensing_mousey: 'mouse_y',
    sensing_touchingobject: 'touching', sensing_timer: 'timer', sensing_resettimer: 'reset_timer',
    operator_random: 'random', operator_join: 'join', operator_letter_of: 'letter_of',
    operator_length: 'length', operator_contains: 'contains', operator_round: 'round',
    procedures_return: 'return', data_addtolist: 'add_to', data_deleteoflist: 'delete_from',
    data_deletealloflist: 'clear_list', data_itemoflist: 'item_of', data_lengthoflist: 'list_length',
    data_showvariable: 'show_variable', data_hidevariable: 'hide_variable'
};

// [operator, opcode, left input, right input, precedence]
const BINARY = [
    ['||', 'operator_or', 'OPERAND1', 'OPERAND2', 1],
    ['&&', 'operator_and', 'OPERAND1', 'OPERAND2', 2],
    ['==', 'operator_equals', 'OPERAND1', 'OPERAND2', 3],
    ['!=', 'operator_notequal', 'OPERAND1', 'OPERAND2', 3],
    ['<', 'operator_lt', 'OPERAND1', 'OPERAND2', 4],
    ['>', 'operator_gt', 'OPERAND1', 'OPERAND2', 4],
    ['<=', 'operator_ltorequal', 'OPERAND1', 'OPERAND2', 4],
    ['>=', 'operator_gtorequal', 'OPERAND1', 'OPERAND2', 4],
    ['+', 'operator_add', 'NUM1', 'NUM2', 5],
    ['-', 'operator_subtract', 'NUM1', 'NUM2', 5],
    ['*', 'operator_multiply', 'NUM1', 'NUM2', 6],
    ['/', 'operator_divide', 'NUM1', 'NUM2', 6],
    ['%', 'operator_mod', 'NUM1', 'NUM2', 6]
];
const WORDS = new Set(['if', 'else', 'define', 'call', 'var', 'list', 'keep', 'pass', 'not', 'and', 'or']);
const IDENT = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const NUMBER = /^-?(\d+(\.\d+)?|\.\d+)$/;

export class CodeError extends Error {
    constructor (message, line, data) {
        super(message);
        this.line = line;
        this.data = data;
    }
}

export const nameOf = type => ALIASES[type] ||
    (type.indexOf('_') > 0 ? `${type.slice(0, type.indexOf('_'))}.${type.slice(type.indexOf('_') + 1)}` : type);

const quote = text => JSON.stringify(String(text));
const plainNumber = text => NUMBER.test(text) && String(Number(text)) === text;
const RESERVED = new Set(Object.values(ALIASES));
const isVarName = name => IDENT.test(name) && !WORDS.has(name) && !RESERVED.has(name) &&
    name !== 'true' && name !== 'false';

/* ---------------------------------------------------------------- printing */

const procArgs = mutation => ({
    names: JSON.parse(mutation.argumentnames || '[]'),
    ids: JSON.parse(mutation.argumentids || '[]')
});

export const print = (scripts, specs, mode, kept = []) => {
    const python = mode === 'python';
    const lines = [];

    const keep = node => `keep(${kept.push(node) - 1})`;

    const literal = shadow => {
        if (!shadow) return '';
        const field = Object.values(shadow.fields)[0];
        if (!field) return '';
        const value = field.value;
        // A tick box: unticked reads the same as nothing there.
        if (shadow.type === 'checkbox') return String(value).toUpperCase() === 'TRUE' ? 'true' : '_';
        if (field.vartype === undefined && /^(math_|text$)/.test(shadow.type) && plainNumber(value)) return value;
        return quote(value);
    };

    const reference = (word, name) => (word === 'var' && isVarName(name) ? name : `${word}(${quote(name)})`);

    // A node is written as text only if reading that text gives the same node back.
    const expressible = node => {
        const spec = specs[node.type];
        if (node.type === 'procedures_definition' || node.type === 'procedures_call') return true;
        if (node.type.startsWith('argument_reporter')) return true;
        if (node.type === 'data_variable' || node.type === 'data_listcontents') return true;
        if (!spec) return false;
        if (node.mutation && JSON.stringify(node.mutation) !== JSON.stringify(spec.mutation || null)) return false;
        // A placeholder that is not typed text (a draggable reporter, say) cannot be spelled out.
        const special = Object.keys(node.values).some(name => {
            const {shadow, block} = node.values[name];
            const preset = spec.shadows[name];
            return !block && shadow && !/^(math_|text$)/.test(shadow.type) &&
                (!preset || preset.type !== shadow.type);
        });
        if (special) return false;
        const known = new Set(spec.args.map(a => a.name));
        return [...Object.keys(node.fields), ...Object.keys(node.values), ...Object.keys(node.subs)]
            .every(name => known.has(name));
    };

    const expression = (node, parent) => {
        if (!expressible(node)) return keep(node);
        if (node.type === 'data_variable') return reference('var', node.fields.VARIABLE.value);
        if (node.type === 'data_listcontents') return reference('list', node.fields.LIST.value);
        if (node.type.startsWith('argument_reporter')) {
            const name = node.fields.VALUE.value;
            return IDENT.test(name) ? `$${name}` : `$${quote(name)}`;
        }
        if (node.type === 'procedures_call') return call(node);
        if (node.type === 'operator_not') {
            const inner = input(node, 'OPERAND', 7);
            if (inner) return `${python ? 'not ' : '!'}${inner}`;
        }
        const binary = BINARY.find(b => b[1] === node.type);
        if (binary && specs[node.type]) {
            const [op, , a, b, level] = binary;
            const left = input(node, a, level);
            const right = input(node, b, level + 1);
            if (left && right) {
                const word = python && op === '&&' ? 'and' : (python && op === '||' ? 'or' : op);
                const text = `${left} ${word} ${right}`;
                return level < parent ? `(${text})` : text;
            }
        }
        return generic(node);
    };

    const input = (node, name, level = 0) => {
        const value = node.values[name];
        if (!value) return '';
        return value.block ? expression(value.block, level) : literal(value.shadow);
    };

    const generic = node => {
        const args = specs[node.type].args.filter(a => a.kind !== 'sub').map(a => {
            if (a.kind === 'value') return input(node, a.name) || '_';
            const field = node.fields[a.name];
            return field ? quote(field.value) : '_';
        });
        return `${nameOf(node.type)}(${args.join(', ')})`;
    };

    const call = node => {
        const {ids} = procArgs(node.mutation);
        return `call ${quote(node.mutation.proccode)}(${ids.map(id => input(node, id) || '_').join(', ')})`;
    };

    const emit = (depth, text) => lines.push('    '.repeat(depth) + text);

    const body = (first, depth) => {
        if (!first && python) emit(depth, 'pass');
        for (let node = first; node; node = node.next) statement(node, depth);
    };

    const open = (depth, header, child) => {
        emit(depth, python ? `${header}:` : `${header} {`);
        body(child, depth + 1);
    };
    const close = depth => {
        if (!python) emit(depth, '}');
    };

    const statement = (node, depth) => {
        if (node.comment) {
            for (const line of node.comment.split('\n')) emit(depth, `${python ? '#' : '//'} ${line}`);
        }
        const end = python ? '' : ';';
        if (!expressible(node)) return emit(depth, `${keep({...node, next: null})}${end}`);

        if (node.type === 'procedures_definition') {
            const proto = node.values.custom_block.shadow || node.values.custom_block.block;
            const {names} = procArgs(proto.mutation);
            const params = names.map(n => (IDENT.test(n) ? n : quote(n))).join(', ');
            const warp = String(proto.mutation.warp) === 'true' ? ' warp' : '';
            open(depth, `define ${quote(proto.mutation.proccode)}(${params})${warp}`, node.next);
            close(depth);
            node.consumed = true;
            return undefined;
        }
        if (node.type === 'procedures_call') return emit(depth, `${call(node)}${end}`);
        if (node.type === 'data_setvariableto' || node.type === 'data_changevariableby') {
            const value = input(node, 'VALUE');
            if (value) {
                const op = node.type === 'data_setvariableto' ? '=' : '+=';
                return emit(depth, `${reference('var', node.fields.VARIABLE.value)} ${op} ${value}${end}`);
            }
        }
        const spec = specs[node.type];
        if (spec.hat) {
            open(depth, generic(node), node.next);
            close(depth);
            node.consumed = true;
            return undefined;
        }
        const subs = spec.args.filter(a => a.kind === 'sub');
        if (!subs.length) return emit(depth, `${generic(node)}${end}`);

        let header = generic(node);
        if (node.type === 'control_if' || node.type === 'control_if_else') {
            const condition = input(node, 'CONDITION') || '_';
            header = python ? `if ${condition}` : `if (${condition})`;
        } else if (header.endsWith('()')) {
            header = header.slice(0, -2);
        }
        subs.forEach((sub, index) => {
            if (index && !python) {
                emit(depth, '} else {');
                body(node.subs[sub.name], depth + 1);
            } else {
                open(depth, index ? 'else' : header, node.subs[sub.name]);
            }
        });
        return close(depth);
    };

    scripts.forEach((script, index) => {
        if (index) lines.push('');
        const spec = specs[script.type];
        if (spec && spec.output && expressible(script)) return emit(0, expression(script, 0));
        if (script.type.startsWith('argument_reporter') || script.type === 'data_variable') {
            return emit(0, expression(script, 0));
        }
        for (let node = script; node; node = node.next) {
            statement(node, 0);
            if (node.consumed) break;
        }
        return undefined;
    });
    return lines.length ? `${lines.join('\n')}\n` : '';
};

/* ----------------------------------------------------------------- reading */

const SYMBOLS = ['&&', '||', '==', '!=', '<=', '>=', '+=', '{', '}', '(', ')', ',', ';', ':', '=', '<', '>',
    '+', '-', '*', '/', '%', '!', '.', '$'];

export const tokenize = (source, mode) => {
    const python = mode === 'python';
    const tokens = [];
    const indents = [0];
    let depth = 0;
    const push = (type, value, line) => tokens.push({type, value, line});
    // Python: blank lines and comments belong to the block of the next line of code.
    let waiting = [];
    const flush = () => {
        tokens.push(...waiting);
        waiting = [];
    };

    source.split('\n').forEach((text, row) => {
        const line = row + 1;
        let i = text.length - text.trimStart().length;
        const rest = text.slice(i);
        const comment = python ? rest.startsWith('#') : rest.startsWith('//');
        if (!rest || comment) {
            if (depth && !comment) return;
            const token = comment ?
                {type: 'comment', value: rest.slice(python ? 1 : 2).trim(), line} :
                {type: 'blank', value: '', line};
            (python ? waiting : tokens).push(token);
            return;
        }
        if (python && !depth) {
            const width = text.slice(0, i).replace(/\t/g, '    ').length;
            if (width > indents[indents.length - 1]) {
                indents.push(width);
                push('{', '{', line);
            }
            while (width < indents[indents.length - 1]) {
                indents.pop();
                push('}', '}', line);
            }
            if (width !== indents[indents.length - 1]) throw new CodeError('indent', line);
            flush();
        }
        while (i < text.length) {
            const c = text[i];
            if (/\s/.test(c)) {
                i++;
            } else if (python ? c === '#' : text.startsWith('//', i)) {
                break;
            } else if (c === '"') {
                const match = /^"(\\.|[^"\\])*"/.exec(text.slice(i));
                if (!match) throw new CodeError('string', line);
                let value;
                try {
                    value = JSON.parse(match[0]);
                } catch (e) {
                    value = match[0].slice(1, -1);
                }
                push('string', value, line);
                i += match[0].length;
            } else if (/[\d.]/.test(c) && /^(\d+(\.\d+)?|\.\d+)/.test(text.slice(i))) {
                const match = /^(\d+(\.\d+)?|\.\d+)/.exec(text.slice(i));
                push('number', match[0], line);
                i += match[0].length;
            } else if (/[\p{L}_]/u.test(c)) {
                const match = /^[\p{L}\p{N}_]+/u.exec(text.slice(i));
                push('name', match[0], line);
                i += match[0].length;
            } else {
                const symbol = SYMBOLS.find(s => text.startsWith(s, i));
                if (!symbol) throw new CodeError('character', line, c);
                if (symbol === '(') depth++;
                if (symbol === ')') depth = Math.max(0, depth - 1);
                // In Python style the colon only announces the indented block.
                if (!(python && symbol === ':')) push(symbol, symbol, line);
                i += symbol.length;
            }
        }
        if (python && !depth) push('newline', '', line);
    });
    const last = source.split('\n').length;
    while (indents.length > 1) {
        indents.pop();
        push('}', '}', last);
    }
    flush();
    push('end', '', last);
    return tokens;
};

/*
 * env: {kept, procedure(proccode) -> mutation | null, newId()}
 */
export const parse = (source, specs, mode, env) => {
    const tokens = tokenize(source, mode);
    const python = mode === 'python';
    const byName = {};
    for (const type of Object.keys(specs)) {
        for (const name of [nameOf(type), type.replace('_', '.')]) {
            (byName[name] = byName[name] || []).push(type);
        }
    }
    let at = 0;
    const procedures = {};
    const assigned = new Set(tokens.filter((t, i) => t.type === 'name' &&
        ['=', '+='].includes(tokens[i + 1].type)).map(t => t.value));
    let params = {};

    const skipNoise = () => {
        while (tokens[at].type === 'newline' || tokens[at].type === ';') at++;
    };
    const peek = (offset = 0) => tokens[at + offset];
    const fail = (message, data) => {
        throw new CodeError(message, peek().line, data);
    };
    const eat = type => {
        if (peek().type !== type) return null;
        return tokens[at++];
    };
    const expect = type => eat(type) || fail('expected', type);

    const node = type => ({type, fields: {}, values: {}, subs: {}, next: null, mutation: null, comment: null});

    const shadowFor = (type, name, value) => {
        const spec = specs[type];
        const preset = spec.shadows[name];
        if (!preset) return value === null ? null : {...node('text'), fields: {TEXT: {value}}};
        const shadow = node(preset.type);
        if (preset.type === 'checkbox') {
            shadow.fields[preset.field || 'CHECKBOX'] = {value: String(value).toUpperCase() === 'TRUE' ? 'TRUE' : 'FALSE'};
            return shadow;
        }
        if (preset.field) {
            let text = value === null ? preset.value : value;
            let kind = preset.type;
            if (value !== null && /^math_/.test(kind) && !NUMBER.test(value) && value !== '') kind = 'text';
            shadow.type = kind;
            const field = kind === preset.type ? preset.field : 'TEXT';
            shadow.fields[field] = {value: text};
            if (preset.vartype !== undefined && kind === preset.type) shadow.fields[field].vartype = preset.vartype;
        }
        return shadow;
    };

    // An argument of a block: either typed text (literal) or a nested block.
    const argument = () => {
        const token = peek();
        const next = peek(1);
        const alone = next.type === ',' || next.type === ')' || next.type === 'newline' || next.type === ';' ||
            next.type === '}' || next.type === 'end' || next.type === '{' || next.type === 'blank';
        if ((token.type === 'string' || token.type === 'number') && alone) {
            at++;
            return {literal: token.value};
        }
        if (token.type === 'name' && (token.value === 'true' || token.value === 'false') && alone) {
            at++;
            return {literal: token.value};
        }
        if (token.type === '-' && next.type === 'number') {
            at += 2;
            return {literal: `-${next.value}`};
        }
        if (token.type === 'name' && token.value === '_') {
            at++;
            return {empty: true};
        }
        if (token.type === ')' || token.type === ',') return {empty: true};
        const value = expression(0);
        return value.type ? {block: value} : value;
    };

    const asBlock = arg => {
        if (arg.block) return arg.block;
        return fail('value');
    };

    const setInput = (target, name, arg) => {
        const boolean = specs[target.type].boolean && specs[target.type].boolean.includes(name);
        if (arg.block) {
            target.values[name] = {shadow: boolean ? null : shadowFor(target.type, name, null), block: arg.block};
        } else if (!boolean) {
            const shadow = shadowFor(target.type, name, arg.empty ? null : arg.literal);
            if (shadow) target.values[name] = {shadow, block: null};
        } else if (!arg.empty) {
            fail('boolean');
        }
    };

    const list = () => {
        const args = [];
        expect('(');
        if (eat(')')) return args;
        do args.push(argument()); while (eat(','));
        expect(')');
        return args;
    };

    const build = (name, args) => {
        const types = byName[name];
        if (!types) fail('unknown', name);
        const count = type => specs[type].args.filter(a => a.kind !== 'sub').length;
        const type = types.find(t => count(t) === args.length) || types[0];
        if (args.length > count(type)) fail('arguments', name);
        const result = node(type);
        if (specs[type].mutation) result.mutation = specs[type].mutation;
        specs[type].args.filter(a => a.kind !== 'sub').forEach((spec, index) => {
            const arg = args[index] || {empty: true};
            if (spec.kind === 'value') return setInput(result, spec.name, arg);
            if (arg.block) return fail('text', name);
            const value = arg.empty ? spec.value : arg.literal;
            result.fields[spec.name] = {value};
            if (spec.vartype !== undefined) result.fields[spec.name].vartype = spec.vartype;
            return undefined;
        });
        return result;
    };

    const dataNode = (type, field, name, vartype) => {
        const result = node(type);
        result.fields[field] = {value: name, vartype};
        return result;
    };

    const procedureCall = () => {
        const proccode = expect('string').value;
        const args = list();
        const mutation = procedures[proccode] || env.procedure(proccode);
        if (!mutation) fail('procedure', proccode);
        const result = node('procedures_call');
        result.mutation = {...mutation};
        const {ids} = procArgs(mutation);
        const kinds = proccode.match(/%[sbn]/g) || [];
        if (args.length > ids.length) fail('arguments', proccode);
        ids.forEach((id, index) => {
            const arg = args[index] || {empty: true};
            if (arg.block) {
                result.values[id] = {
                    shadow: kinds[index] === '%b' ? null : {...node('text'), fields: {TEXT: {value: ''}}},
                    block: arg.block
                };
            } else if (kinds[index] !== '%b') {
                result.values[id] = {
                    shadow: {...node('text'), fields: {TEXT: {value: arg.empty ? '' : arg.literal}}},
                    block: null
                };
            }
        });
        return result;
    };

    const primary = () => {
        const token = peek();
        if (eat('(')) {
            const inner = expression(0);
            expect(')');
            return inner;
        }
        if (eat('$')) {
            const name = (eat('string') || expect('name')).value;
            const result = node(params[name] === '%b' ?
                'argument_reporter_boolean' : 'argument_reporter_string_number');
            result.fields.VALUE = {value: name};
            return result;
        }
        if (token.type === 'string' || token.type === 'number') {
            at++;
            return {literal: token.value};
        }
        if (eat('!') || (token.value === 'not' && eat('name'))) {
            const result = node('operator_not');
            const inner = primary();
            if (!specs.operator_not) fail('unknown', '!');
            setInput(result, 'OPERAND', inner.type ? {block: inner} : inner);
            return result;
        }
        if (token.type !== 'name') fail('expected', 'value');
        at++;
        let name = token.value;
        if (name === '_') return {empty: true};
        if (name === 'call') return procedureCall();
        if ((name === 'var' || name === 'list') && peek().type === '(') {
            expect('(');
            const value = expect('string').value;
            expect(')');
            return name === 'var' ?
                dataNode('data_variable', 'VARIABLE', value, '') :
                dataNode('data_listcontents', 'LIST', value, 'list');
        }
        if (name === 'keep') {
            const args = list();
            const kept = env.kept[Number(args[0] && args[0].literal)];
            if (!kept) fail('unknown', 'keep');
            return {...JSON.parse(JSON.stringify(kept)), kept: true};
        }
        while (eat('.')) name += `.${expect('name').value}`;
        if (peek().type === '(') return build(name, list());
        if (byName[name] && (peek().type === '{' || specs[byName[name][0]].args.every(a => a.kind === 'sub'))) {
            return build(name, []);
        }
        // A misspelled command must not silently become a new variable.
        if (!env.hasVariable(name) && !assigned.has(name)) fail('unknown', name);
        return dataNode('data_variable', 'VARIABLE', name, '');
    };

    const expression = minimum => {
        let left = primary();
        for (;;) {
            const token = peek();
            let op = token.type;
            if (token.type === 'name' && token.value === 'and') op = '&&';
            if (token.type === 'name' && token.value === 'or') op = '||';
            const binary = BINARY.find(b => b[0] === op);
            if (!binary || binary[4] < minimum) break;
            at++;
            const [, type, a, b, level] = binary;
            if (!specs[type]) fail('unknown', op);
            const right = expression(level + 1);
            const result = node(type);
            const wrap = value => (value.type ? {block: value} : value);
            setInput(result, a, wrap(left));
            setInput(result, b, wrap(right));
            left = result;
        }
        return left;
    };

    const braces = () => {
        skipNoise();
        while (peek().type === 'blank') at++;
        if (peek().type !== '{') {
            if (python) return null;
            fail('expected', '{');
        }
        at++;
        const first = sequence(true);
        expect('}');
        return first;
    };

    const definition = () => {
        const proccode = expect('string').value;
        const names = [];
        expect('(');
        if (!eat(')')) {
            do names.push((eat('string') || expect('name')).value); while (eat(','));
            expect(')');
        }
        const warp = Boolean(peek().value === 'warp' && eat('name'));
        const kinds = proccode.match(/%[sbn]/g) || [];
        if (kinds.length !== names.length) fail('parameters', proccode);
        const old = env.procedure(proccode);
        const ids = old ? procArgs(old).ids : names.map(() => env.newId());
        const mutation = {
            ...(old || {}),
            proccode,
            argumentids: JSON.stringify(ids),
            argumentnames: JSON.stringify(names),
            argumentdefaults: JSON.stringify(kinds.map(k => (k === '%b' ? 'false' : ''))),
            warp: String(warp)
        };
        procedures[proccode] = mutation;
        const prototype = node('procedures_prototype');
        prototype.mutation = mutation;
        ids.forEach((id, i) => {
            const reporter = node(kinds[i] === '%b' ?
                'argument_reporter_boolean' : 'argument_reporter_string_number');
            reporter.fields.VALUE = {value: names[i]};
            prototype.values[id] = {shadow: reporter, block: null};
        });
        const result = node('procedures_definition');
        result.values.custom_block = {shadow: prototype, block: null};
        const outer = params;
        params = {};
        names.forEach((n, i) => {
            params[n] = kinds[i];
        });
        result.next = braces();
        params = outer;
        return result;
    };

    const statement = () => {
        const token = peek();
        if (token.type !== 'name' && token.type !== '$') {
            return {loose: asBlock(argument())};
        }
        if (token.value === 'define') {
            at++;
            return definition();
        }
        if (token.value === 'if') {
            at++;
            const condition = argument();
            const first = braces();
            const mark = at;
            while (['newline', ';', 'blank', 'comment'].includes(peek().type)) at++;
            let second = null;
            const hasElse = peek().value === 'else';
            if (hasElse) {
                at++;
                second = braces();
            } else {
                at = mark;
            }
            const result = node(hasElse ? 'control_if_else' : 'control_if');
            setInput(result, 'CONDITION', condition);
            if (first) result.subs.SUBSTACK = first;
            if (second) result.subs.SUBSTACK2 = second;
            return result;
        }
        const next = peek(1);
        const variableName = () => {
            if (token.value === 'var' && next.type === '(') {
                at += 2;
                const name = expect('string').value;
                expect(')');
                return name;
            }
            at++;
            return token.value;
        };
        const isSet = next.type === '=' || next.type === '+=' ||
            (token.value === 'var' && next.type === '(' && peek(3).type === ')' &&
                (peek(4).type === '=' || peek(4).type === '+='));
        if (isSet) {
            const name = variableName();
            const type = tokens[at++].type === '=' ? 'data_setvariableto' : 'data_changevariableby';
            const result = node(type);
            result.fields.VARIABLE = {value: name, vartype: ''};
            setInput(result, 'VALUE', argument());
            return result;
        }
        const value = expression(0);
        if (!value.type) return {loose: value};
        const spec = specs[value.type];
        const isStatement = value.type === 'procedures_call' || value.type.startsWith('procedures_') ||
            (spec && !spec.output) || (value.kept && !(spec && spec.output));
        if (!isStatement) return {loose: value};
        if (spec && spec.hat && !value.kept) {
            value.next = braces();
            return value;
        }
        const subs = spec ? spec.args.filter(a => a.kind === 'sub') : [];
        subs.forEach((sub, index) => {
            if (index) {
                while (['newline', ';', 'blank'].includes(peek().type)) at++;
                if (peek().value !== 'else') return;
                at++;
            }
            const child = braces();
            if (child) value.subs[sub.name] = child;
        });
        return value;
    };

    // Statements joined with next. Inside braces blank lines do not split anything.
    const sequence = inside => {
        let first = null;
        let last = null;
        let comments = [];
        for (;;) {
            skipNoise();
            const token = peek();
            if (token.type === 'end' || token.type === '}') break;
            if (token.type === 'blank') {
                at++;
                if (!inside && first) break;
                continue;
            }
            if (token.type === 'comment') {
                at++;
                comments.push(token.value);
                continue;
            }
            if (token.type === 'name' && token.value === 'pass') {
                at++;
                continue;
            }
            const before = at;
            const result = statement();
            if (result.loose) {
                if (inside || first) {
                    at = before;
                    fail('loose');
                }
                if (!result.loose.type) fail('loose');
                return result.loose;
            }
            const startsScript = result.type === 'procedures_definition' ||
                (specs[result.type] && specs[result.type].hat);
            if (startsScript && first) {
                if (inside) fail('hat');
                at = before;
                break;
            }
            if (startsScript && inside) fail('hat');
            if (comments.length) result.comment = comments.join('\n');
            comments = [];
            if (!first) first = result;
            else last.next = result;
            if (startsScript) return result;
            last = result;
            while (last.next) last = last.next;
        }
        return first;
    };

    const scripts = [];
    while (peek().type !== 'end') {
        if (peek().type === '}') fail('brace');
        const script = sequence(false);
        if (script) scripts.push(script);
    }
    return scripts;
};
