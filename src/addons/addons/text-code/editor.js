/* The text editor laid over the block area. */
import {print, ALIASES} from './lang.js';
import {callAt, choicesFor, importAt} from './complete.js';
import createExtras from './vscode.js';

const KEYWORDS = new Set(['if', 'elif', 'multi_if', 'else', 'define', 'call', 'pass', 'and', 'or', 'not', 'true', 'false', 'warp',
    'repeat', 'forever', 'while', 'until', 'wait', 'wait_until', 'stop', 'return']);
const HATS = /^on_/;

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const COLOR = /^"(#[0-9a-fA-F]{6})"$/;

const IMPORT_LINE = /^(?:from\b|import(?=\s*[{*]))/;

// "from Sprite import block": words, sprite and block names each in their colour
const highlightImport = (line, python) => {
    const pattern = python ?
        /(#.*)|("(?:\\.|[^"\\])*"?)|(from\b|import\b|\*)|([^\s"{},;*#]+)|(\s+|.)/g :
        /(\/\/.*)|("(?:\\.|[^"\\])*"?)|(from\b|import\b|\*)|([^\s"{},;*/]+)|(\s+|.)/g;
    let html = '';
    // the sprite follows "from"; in the python style "import" then starts the block names
    let sprite = false;
    let match;
    while ((match = pattern.exec(line))) {
        const [text, comment, string, keyword, word] = match;
        let kind = 'punct';
        if (comment) kind = 'comment';
        else if (keyword) {
            kind = 'keyword';
            if (keyword === 'from') sprite = true;
            if (keyword === 'import') sprite = false;
        } else if (string || word) {
            kind = sprite ? 'sprite' : 'function';
        }
        html += `<span class="tc-${kind}">${escape(text)}</span>`;
    }
    return html;
};

const highlight = (line, python, swatches) => {
    if (IMPORT_LINE.test(line)) return highlightImport(line, python);
    const pattern = /(\/\/.*|#.*)|("(?:\\.|[^"\\])*"?)|(\$[\p{L}\p{N}_]*)|(\d+(?:\.\d+)?)|([\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}\p{N}_]+)*)|(^\s+|\s+|.)/gu;
    let html = '';
    let match;
    while ((match = pattern.exec(line))) {
        const [text, comment, string, parameter, number, word] = match;
        let kind = 'punct';
        if (comment) {
            // Each style has one comment mark; the other one is ordinary text.
            if (python === comment.startsWith('#')) kind = 'comment';
            else {
                html += `<span class="tc-punct">${escape(comment[0])}</span>`;
                pattern.lastIndex = match.index + 1;
                continue;
            }
        } else if (string) kind = 'string';
        else if (parameter) kind = 'variable';
        else if (number) kind = 'number';
        else if (word) {
            if (HATS.test(word) || word === 'define') kind = 'hat';
            else if (KEYWORDS.has(word)) kind = 'keyword';
            else if (/^\s*\(/.test(line.slice(pattern.lastIndex)) || word.includes('.')) kind = 'function';
            else kind = 'variable';
        }
        const color = swatches && kind === 'string' && COLOR.exec(text);
        const style = color ? ` style="box-shadow: inset 0 -3px ${color[1]}"` : '';
        // Leading spaces carry the indentation guides.
        if (match.index === 0 && !text.trim()) kind = 'guide';
        html += `<span class="tc-${kind}"${style}>${escape(text)}</span>`;
    }
    return html;
};

const indentOf = line => line.length - line.trimStart().length;
const braceBalance = line => {
    const code = line.replace(/"(\\.|[^"\\])*"/g, '').replace(/\/\/.*/, '');
    return (code.match(/{/g) || []).length - (code.match(/}/g) || []).length;
};

// The lines that belong together with line `start`: a command and everything inside it.
const chunk = (lines, start, python) => {
    let end = start;
    if (python) {
        const depth = indentOf(lines[start]);
        for (let i = start + 1; i < lines.length; i++) {
            const text = lines[i].trim();
            if (!text) continue;
            if (indentOf(lines[i]) > depth || (indentOf(lines[i]) === depth && /^else\b/.test(text))) end = i;
            else break;
        }
    } else {
        let balance = braceBalance(lines[start]);
        while (balance > 0 && end < lines.length - 1) balance += braceBalance(lines[++end]);
    }
    return end;
};

// Lines that only close or continue a block cannot be moved on their own.
const movable = line => line.trim() && !/^\s*(}|else\b)/.test(line);

export default function createEditor ({Blockly, bridge, mode, portuguese, onInput, onApply, onReprint, workspace, nameOf, option, spriteName, importSources}) {
    const python = () => mode() === 'python';
    const unit = () => ' '.repeat(Number(option('indentSize')) || 4);
    const say = (en, pt) => (portuguese() ? pt : en);
    const create = (tag, className, parent) => {
        const element = document.createElement(tag);
        element.className = className;
        if (parent) parent.appendChild(element);
        return element;
    };

    const root = create('div', 'sa-text-code');
    const scroller = create('div', 'tc-scroller', root);
    const page = create('div', 'tc-page', scroller);
    const gutter = create('div', 'tc-gutter', page);
    const sheet = create('div', 'tc-sheet', page);
    const paint = create('div', 'tc-paint', sheet);
    paint.setAttribute('aria-hidden', 'true');
    const input = create('textarea', 'tc-input', sheet);
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-label', 'Code');
    const drop = create('div', 'tc-drop', sheet);
    const menu = create('div', 'tc-menu', root);
    const status = create('div', 'tc-status', root);
    drop.hidden = true;
    menu.hidden = true;

    let errorLine = 0;
    let errorText = null;
    let extras = null;

    const renderStatus = () => {
        status.classList.toggle('tc-has-error', Boolean(errorText));
        if (extras) {
            extras.message.textContent = errorText || say(
                'F1 shows every command and its key. Click a block on the left to write it.',
                'F1 mostra os comandos e atalhos. Clique num bloco à esquerda para escrevê-lo.');
        }
    };

    const render = () => {
        const lines = input.value.split('\n');
        paint.innerHTML = lines.map((line, index) =>
            `<div class="tc-line${index + 1 === errorLine ? ' tc-bad' : ''}">${highlight(line, python(), option('colorPreview')) || '<br>'}</div>`
        ).join('');
        input.placeholder = python() ?
            say('Write here, for example:\n\non_flag():\n    move(10)',
                'Escreva aqui, por exemplo:\n\non_flag():\n    move(10)') :
            say('Write here, for example:\n\non_flag() {\n    move(10);\n}',
                'Escreva aqui, por exemplo:\n\non_flag() {\n    move(10);\n}');
        while (gutter.children.length > lines.length) gutter.lastChild.remove();
        while (gutter.children.length < lines.length) create('div', 'tc-ln', gutter);
        lines.forEach((line, index) => {
            const number = gutter.children[index];
            number.textContent = index + 1;
            number.style.height = `${paint.children[index].offsetHeight}px`;
            number.classList.toggle('tc-movable', Boolean(movable(line)));
            number.classList.toggle('tc-bad', index + 1 === errorLine);
        });
        if (extras) extras.update();
    };

    /* ---- editing helpers; execCommand keeps the browser's undo working ---- */

    const replace = (from, to, text) => {
        input.focus();
        input.setSelectionRange(from, to);
        if (!document.execCommand(text ? 'insertText' : 'delete', false, text)) {
            input.setRangeText(text, from, to, 'end');
            input.dispatchEvent(new Event('input'));
        }
    };
    const lineStarts = lines => {
        const starts = [0];
        for (const line of lines) starts.push(starts[starts.length - 1] + line.length + 1);
        return starts;
    };
    const lineAt = position => input.value.slice(0, position).split('\n').length - 1;

    /* ---- moving lines up and down ---- */

    // Moves the command starting at line `from` so that it starts before line `to`.
    const move = (from, to) => {
        const lines = input.value.split('\n');
        if (!movable(lines[from] || '')) return;
        const end = chunk(lines, from, python());
        if (to >= from && to <= end + 1) return;
        const piece = lines.slice(from, end + 1);
        const rest = lines.slice(0, from).concat(lines.slice(end + 1));
        const at = to > end ? to - piece.length : to;
        // Indent like the place it lands in.
        let before = at - 1;
        while (before >= 0 && !rest[before].trim()) before--;
        let depth = 0;
        if (before >= 0) {
            const previous = rest[before];
            const opens = python() ? /:\s*$/.test(previous) : /{\s*$/.test(previous);
            depth = indentOf(previous) + (opens ? unit().length : 0);
        }
        const after = rest[at] || '';
        if (python() && indentOf(after) > depth) depth = indentOf(after);
        const shift = depth - indentOf(piece[0]);
        const moved = piece.map(line => (line.trim() ? ' '.repeat(Math.max(0, indentOf(line) + shift)) : '') +
            line.trimStart());
        rest.splice(at, 0, ...moved);
        const value = rest.join('\n');
        replace(0, input.value.length, value);
        const starts = lineStarts(rest);
        const caret = starts[at] + indentOf(moved[0]);
        input.setSelectionRange(caret, caret);
    };

    const moveByKey = direction => {
        const lines = input.value.split('\n');
        const from = lineAt(input.selectionStart);
        if (!movable(lines[from])) return;
        const end = chunk(lines, from, python());
        if (direction < 0) {
            if (from > 0) move(from, from - 1);
        } else if (end + 1 < lines.length) {
            move(from, end + 2);
        }
    };

    let dragging = null;
    const dropLine = y => {
        const rows = paint.children;
        for (let i = 0; i < rows.length; i++) {
            const rect = rows[i].getBoundingClientRect();
            if (y < rect.top + (rect.height / 2)) return i;
        }
        return rows.length;
    };
    const showDrop = line => {
        const rows = paint.children;
        const row = rows[Math.min(line, rows.length - 1)];
        drop.style.top = `${line < rows.length ? row.offsetTop : row.offsetTop + row.offsetHeight}px`;
        drop.hidden = false;
    };
    gutter.addEventListener('pointerdown', event => {
        const index = Array.from(gutter.children).indexOf(event.target);
        if (index === -1 || !event.target.classList.contains('tc-movable')) return;
        event.preventDefault();
        dragging = {from: index, to: index, end: chunk(input.value.split('\n'), index, python())};
        for (let i = dragging.from; i <= dragging.end; i++) paint.children[i].classList.add('tc-lifted');
        gutter.setPointerCapture(event.pointerId);
    });
    gutter.addEventListener('pointermove', event => {
        if (!dragging) return;
        dragging.to = dropLine(event.clientY);
        showDrop(dragging.to);
    });
    const stopDrag = commit => {
        if (!dragging) return;
        const {from, to} = dragging;
        dragging = null;
        drop.hidden = true;
        render();
        if (commit) move(from, to);
    };
    gutter.addEventListener('pointerup', () => stopDrag(true));
    gutter.addEventListener('pointercancel', () => stopDrag(false));

    /* ---- writing whole blocks: suggestions and the palette ---- */

    const printTree = tree => print([tree], bridge.specs(), mode(), [], bridge.names(workspace()))
        .replace(/\n$/, '');

    const defaultTree = type => {
        const spec = bridge.specs()[type];
        const tree = {type, fields: {}, values: {}, subs: {}, next: null, mutation: spec.mutation, comment: null};
        for (const argument of spec.args) {
            if (argument.kind === 'field') {
                let value = argument.value;
                if (argument.vartype !== undefined && !value) {
                    const variable = workspace().getVariablesOfType(argument.vartype)[0];
                    value = variable ? variable.name : say('my variable', 'minha variável');
                }
                tree.fields[argument.name] = {value, vartype: argument.vartype};
            } else if (argument.kind === 'value') {
                const preset = spec.shadows[argument.name];
                if (preset && preset.field) {
                    tree.values[argument.name] = {
                        block: null,
                        shadow: {
                            type: preset.type, values: {}, subs: {}, next: null, mutation: null, comment: null,
                            fields: {[preset.field]: {value: preset.value, vartype: preset.vartype}}
                        }
                    };
                }
            }
        }
        return tree;
    };

    // Writes whole lines at `line`, or in place of the word being typed.
    const insertCommand = (text, range) => {
        const value = input.value;
        const position = range ? range[0] : input.selectionStart;
        const start = value.lastIndexOf('\n', position - 1) + 1;
        let end = value.indexOf('\n', position);
        if (end === -1) end = value.length;
        const line = value.slice(start, end);
        const depth = ' '.repeat(indentOf(line));
        let body = text.split('\n');
        const opener = python() ? /:$/ : /{$/;
        let caret = null;
        if (body.length > 1 && opener.test(body[0])) {
            if (python() && body[1].trim() === 'pass') body[1] = unit();
            else if (!python() && body[1] === '}') body.splice(1, 0, unit());
            caret = 1;
        }
        body = body.map(row => depth + row).join('\n');
        const inValue = range && value.slice(start, range[0]).trim();
        if (inValue) {
            // In the middle of a line only the expression itself fits.
            replace(range[0], range[1], text.split('\n')[0].replace(/;$/, ''));
            return;
        }
        const blank = range ? true : !line.trim();
        const from = blank ? start : end;
        replace(from, blank ? end : from, blank ? body : `\n${body}`);
        const first = from + (blank ? 0 : 1);
        const rows = body.split('\n');
        if (caret !== null) {
            const at = first + rows[0].length + 1 + rows[1].length;
            input.setSelectionRange(at, at);
        }
    };

    const writeHat = text => {
        const value = input.value.replace(/\s+$/, '');
        input.setSelectionRange(value.length, value.length);
        replace(value.length, input.value.length, value ? '\n\n' : '');
        insertCommand(text);
    };

    let choices = [];
    let chosen = 0;
    let wordRange = null;

    const suggestions = () => {
        const specs = bridge.specs();
        const list = [];
        for (const type of Object.keys(specs)) {
            if (/_menu$|^(math_|text$|colour_|argument_|data_variable$|data_listcontents$)/.test(type)) continue;
            const spec = specs[type];
            if (spec.output && spec.args.length === 1 && spec.args[0].kind === 'field' && !ALIASES[type]) continue;
            if (/^control_if|^data_(set|change)variable/.test(type)) continue;
            list.push({name: nameOf(type), label: spec.label, type});
        }
        list.push({name: python() ? 'from' : 'import', label: say('blocks of another sprite', 'blocos de outro ator'),
            insert: python() ? 'from ' : 'import {}', back: python() ? 0 : 1, next: true});
        list.push({name: 'if', label: say('if … then', 'se … então'),
            text: python() ? 'if _:\n    pass' : 'if (_) {\n}'});
        list.push({name: 'define', label: say('make a block', 'criar um bloco'),
            text: python() ? `define ${say('name', 'nome')}():\n    pass` : `define ${say('name', 'nome')}() {\n}`});
        const own = [];
        for (const variable of workspace().getAllVariables()) {
            if (variable.type === '') own.push({name: variable.name, label: say('variable', 'variável')});
            if (variable.type === 'list') own.push({name: variable.name, label: say('list', 'lista')});
        }
        // Parameters of the blocks defined in this text.
        for (const header of input.value.matchAll(/^\s*define\b[^(\n]*\((.*)\)/gm)) {
            for (const part of header[1].split(',')) {
                const name = part.trim().replace(/^bool\s+/, '');
                if (name) own.push({name, label: say('parameter', 'parâmetro')});
            }
        }
        // The person's own names come first.
        return own.map(item => ({...item, text: item.name, own: true})).concat(list);
    };

    const closeMenu = () => {
        menu.hidden = true;
    };

    const accept = index => {
        const choice = choices[index];
        closeMenu();
        if (!choice) return;
        if (choice.insert) {
            replace(wordRange[0], wordRange[1], choice.insert);
            const caret = wordRange[0] + choice.insert.length - (choice.back || 0);
            input.setSelectionRange(caret, caret);
            if (choice.next) openMenu(false);
            return;
        }
        if (choice.option) {
            // A dropdown value takes the place of the argument, and nothing else.
            replace(wordRange[0], wordRange[1], choice.name);
            closeMenu();
            return;
        }
        let text = choice.text;
        if (!text) text = printTree(defaultTree(choice.type));
        const spec = choice.type && bridge.specs()[choice.type];
        insertCommand(text, wordRange);
        if (spec && !spec.args.length) input.setSelectionRange(input.selectionStart, input.selectionStart);
    };

    const caretPoint = () => {
        const position = input.selectionStart;
        const before = input.value.slice(0, position).split('\n');
        const row = paint.children[before.length - 1];
        let remaining = before[before.length - 1].length;
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            if (remaining <= node.length) {
                const range = document.createRange();
                range.setStart(node, remaining);
                range.collapse(true);
                const rect = range.getBoundingClientRect();
                return {x: rect.left, y: rect.bottom};
            }
            remaining -= node.length;
        }
        const rect = row.getBoundingClientRect();
        return {x: rect.left, y: rect.bottom};
    };

    const showMenu = active => {
        chosen = active;
        menu.textContent = '';
        choices.forEach((choice, index) => {
            const item = create('div', 'tc-choice', menu);
            create('span', 'tc-name', item).textContent = choice.name;
            create('span', 'tc-label', item).textContent = choice.label;
            item.addEventListener('pointerdown', event => {
                event.preventDefault();
                accept(index);
            });
        });
        menu.children[chosen].classList.add('tc-active');
        menu.hidden = false;
        const point = caretPoint();
        const bounds = root.getBoundingClientRect();
        const left = Math.max(4, Math.min(point.x - bounds.left, bounds.width - menu.offsetWidth - 4));
        let top = point.y - bounds.top + 2;
        if (top + menu.offsetHeight > bounds.height) top = Math.max(4, top - menu.offsetHeight - 24);
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
        menu.scrollTop = 0;
        menu.children[chosen].scrollIntoView({block: 'nearest'});
    };

    const parameters = () => {
        const found = [];
        for (const header of input.value.matchAll(/^\s*define\b[^(\n]*\((.*)\)/gm)) {
            for (const part of header[1].split(',')) {
                const name = part.trim().replace(/^bool\s+/, '');
                if (name) found.push(name);
            }
        }
        return found;
    };

    // Inside a dropdown value: its own choices. True when this took care of the menu.
    const openDropdown = how => {
        const position = input.selectionStart;
        const value = input.value;
        const lineStart = value.lastIndexOf('\n', position - 1) + 1;
        const before = value.slice(lineStart, position);
        if (input.selectionEnd !== position || /^\s*define\b/.test(before)) return false;
        const call = callAt(before, python());
        if (!call) return false;
        const all = choicesFor(call, {bridge, workspace: workspace(), names: bridge.names(workspace()),
            params: parameters(), say});
        if (!all || !all.length) return false;

        let lineEnd = value.indexOf('\n', position);
        if (lineEnd === -1) lineEnd = value.length;
        const rest = value.slice(position, lineEnd);
        const quoted = call.text.startsWith('"');
        const tail = (quoted ? /^(?:\\.|[^"\\])*"?/ : /^[^,)"]*/).exec(rest)[0];
        const current = (call.text + tail).trim();
        const typed = call.text.replace(/^"/, '').toLowerCase();
        const matches = item => item.value.toLowerCase().includes(typed) ||
            item.name.toLowerCase().includes(typed) || item.label.toLowerCase().includes(typed);
        const exact = item => item.name === current || item.value === current;
        const starts = item => item.value.toLowerCase().startsWith(typed) || item.label.toLowerCase().startsWith(typed);
        // Clicking or Ctrl+Space shows everything; typing narrows it down.
        const listed = how === 'typed' ? all.filter(matches).sort((a, b) => starts(b) - starts(a)) : all;
        // A finished value lets Enter make a new line.
        if (!listed.length || (how === 'typed' && typed && all.some(exact))) {
            // Something else is being written here (a sum, another block): the usual suggestions.
            if (!listed.length) return false;
            closeMenu();
            return true;
        }
        wordRange = [lineStart + call.from, position + (current ? tail.length : 0)];
        choices = listed.map(item => ({...item, option: true, label: item.label === item.value ? '' : item.label}));
        showMenu(Math.max(0, choices.findIndex(exact)));
        return true;
    };

    // On an import line: sprites and their blocks. True when this is such a line.
    const openImport = forced => {
        const position = input.selectionStart;
        const value = input.value;
        const lineStart = value.lastIndexOf('\n', position - 1) + 1;
        let lineEnd = value.indexOf('\n', position);
        if (lineEnd === -1) lineEnd = value.length;
        const before = value.slice(lineStart, position);
        if (input.selectionEnd !== position || !IMPORT_LINE.test(before)) return false;
        const found = importAt(before, value.slice(position, lineEnd), importSources(), say);
        if (!found) {
            closeMenu();
            return true;
        }
        const typed = found.typed.replace(/^"/, '').toLowerCase();
        const matches = item => item.name.toLowerCase().includes(typed) || item.label.toLowerCase().includes(typed);
        const starts = item => item.name.replace(/^"/, '').toLowerCase().startsWith(typed);
        const listed = found.items.filter(matches).sort((a, b) => starts(b) - starts(a));
        // a finished block name lets Enter make a new line
        if (!listed.length || (!forced && found.kind === 'block' && listed.some(item => item.name === found.typed))) {
            closeMenu();
            return true;
        }
        wordRange = [position - found.typed.length, position + found.tail];
        choices = listed;
        showMenu(0);
        return true;
    };

    const openMenu = forced => {
        if (!forced && !option('suggestions')) return closeMenu();
        if (openImport(forced)) return undefined;
        if (openDropdown(forced ? 'all' : 'typed')) return undefined;
        const position = input.selectionStart;
        const before = input.value.slice(0, position);
        const word = /[\p{L}_][\p{L}\p{N}_.]*$/u.exec(before);
        const typed = word ? word[0].toLowerCase() : '';
        const line = before.slice(before.lastIndexOf('\n') + 1);
        const quoted = (line.match(/"/g) || []).length % 2 === 1;
        const commented = python() ? line.includes('#') : line.includes('//');
        const header = /^\s*define\b/.test(line);
        if (!forced && (typed.length < 2 || quoted || commented || header)) return closeMenu();
        wordRange = [position - typed.length, position];
        const all = suggestions();
        const lower = line.toLowerCase();
        // Is `text` at the end of the line, not glued to a longer word?
        const ends = text => lower.endsWith(text) && !/[\p{L}\p{N}_]/u.test(lower[lower.length - text.length - 1] || '');
        let spaced = [];
        if (!forced) {
            // A finished name must let Enter make a new line.
            if (all.some(c => c.own && ends(c.name.toLowerCase()))) return closeMenu();
            // The next word of a name with spaces is never a command.
            const previous = /([\p{L}\p{N}_]+) +$/u.exec(line.slice(0, line.length - typed.length));
            if (previous && !['if', 'elif', 'else', 'not', 'and', 'or'].includes(previous[1])) {
                for (const item of all.filter(c => c.own && c.name.includes(' '))) {
                    const name = item.name.toLowerCase();
                    for (let size = Math.min(name.length - 1, line.length); size > typed.length; size--) {
                        if (ends(name.slice(0, size))) {
                            spaced.push(item);
                            wordRange = [position - size, position];
                            break;
                        }
                    }
                    if (spaced.length) break;
                }
                if (!spaced.length) return closeMenu();
            }
        }
        // "pendown" finds pen.penDown, "gotoxy" finds go_to_xy, "penc" finds pen.setPenColor…
        const plain = text => text.toLowerCase().replace(/[._]/g, '');
        const compact = plain(typed);
        const rank = item => {
            const name = item.name.toLowerCase();
            if (name === typed) return 0;
            if (name.startsWith(typed)) return 1;
            const short = name.slice(name.indexOf('.') + 1);
            if (compact && (short.startsWith(typed) || plain(name).startsWith(compact))) return 2;
            if (name.includes(typed) || (compact && plain(name).includes(compact))) return 3;
            const label = item.label.toLowerCase();
            // The block's own words, in the person's language: "mova", "espere"…
            if (typed.length > 2 && label.startsWith(typed)) return 2;
            return label.includes(typed) ? 4 : 9;
        };
        choices = spaced.length ? spaced : all.map(item => [rank(item), item]).filter(pair => pair[0] < 9)
            .sort((a, b) => a[0] - b[0]).slice(0, forced && !typed ? 300 : 30).map(pair => pair[1]);
        // While typing, stay out of the way unless a name really starts like this; a name that is
        // already complete must let Enter make a new line.
        const weak = () => rank(choices[0]) > 2 || ['pass', 'else', 'true', 'false', 'and', 'or', 'not'].includes(typed);
        if (!choices.length || (!forced && !spaced.length && weak())) {
            return closeMenu();
        }
        showMenu(0);
        return undefined;
    };

    const highlightChoice = step => {
        menu.children[chosen].classList.remove('tc-active');
        chosen = (chosen + step + choices.length) % choices.length;
        menu.children[chosen].classList.add('tc-active');
        menu.children[chosen].scrollIntoView({block: 'nearest'});
    };

    /* ---- keyboard ---- */

    input.addEventListener('input', event => {
        errorLine = 0;
        render();
        onInput();
        if (event.inputType === 'insertText' && event.data && event.data.length === 1) openMenu(false);
        else if (event.inputType === 'deleteContentBackward' && !menu.hidden) openMenu(false);
        else closeMenu();
    });
    input.addEventListener('blur', () => {
        closeMenu();
        onApply();
    });
    // Clicking a dropdown value opens its list, as on the block.
    input.addEventListener('click', () => {
        closeMenu();
        if (option('suggestions')) openDropdown('all');
    });

    input.addEventListener('keydown', event => {
        const command = event.ctrlKey || event.metaKey;
        if (command && event.key.toLowerCase() === 's') {
            onApply();
            return;
        }
        event.stopPropagation();
        if (!menu.hidden) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                highlightChoice(event.key === 'ArrowDown' ? 1 : -1);
                return;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                accept(chosen);
                return;
            }
            if (event.key === 'Escape') {
                closeMenu();
                return;
            }
        }
        // Escape closes the find box; every other shortcut is caught before it gets here.
        if (event.key === 'Escape' && extras.keydown(event)) return;
        let start = input.selectionStart;
        let end = input.selectionEnd;
        const value = input.value;
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        if (command && event.code === 'Space') {
            event.preventDefault();
            openMenu(true);
        } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault();
            moveByKey(event.key === 'ArrowUp' ? -1 : 1);
        } else if (event.key === 'Tab') {
            event.preventDefault();
            const several = value.slice(start, end).includes('\n');
            if (!several && !event.shiftKey) {
                replace(start, end, unit());
                return;
            }
            let last = value.indexOf('\n', end);
            if (last === -1) last = value.length;
            const changed = value.slice(lineStart, last).split('\n')
                .map(line => (event.shiftKey ? line.replace(new RegExp(`^ {1,${unit().length}}`), '') : unit() + line))
                .join('\n');
            replace(lineStart, last, changed);
            input.setSelectionRange(lineStart, lineStart + changed.length);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            // Just before the closing ")" of a finished command, the new line goes after it.
            const after = /^"?\)+ *[{:;]?(?=\n|$)/.exec(value.slice(start));
            if (after && start === end) {
                start += after[0].length;
                end = start;
                input.setSelectionRange(start, end);
            }
            const line = value.slice(lineStart, start);
            const depth = ' '.repeat(indentOf(line));
            const opens = python() ? /:\s*$/.test(line) : /{\s*$/.test(line);
            let text = `\n${depth}${opens ? unit() : ''}`;
            const unclosed = opens && !python() && value.split('\n').reduce((sum, row) => sum + braceBalance(row), 0) > 0 && !value.slice(start, value.indexOf('\n', start) + 1 || value.length).trim();
            const closing = opens && !python() && (value[end] === '}' || unclosed);
            if (closing) text += unclosed ? `\n${depth}}` : `\n${depth}`;
            replace(start, end, text);
            if (closing) {
                const caret = start + 1 + depth.length + unit().length;
                input.setSelectionRange(caret, caret);
            }
        } else if (!command && option('autoClose') && (event.key === '(' || event.key === '"')) {
            // Pairs: type the opening one, the closing one comes along.
            const after = value[end] || '';
            if (event.key === '"' && start === end && after === '"') {
                event.preventDefault();
                input.setSelectionRange(start + 1, start + 1);
            } else if (start !== end || !after || /[\s),;:{]/.test(after)) {
                const inText = (value.slice(lineStart, start).match(/"/g) || []).length % 2 === 1;
                if (inText) return;
                event.preventDefault();
                const close = event.key === '(' ? ')' : '"';
                replace(start, end, `${event.key}${value.slice(start, end)}${close}`);
                input.setSelectionRange(start + 1, end + 1);
                closeMenu();
                if (start === end) openMenu(false);
            }
        } else if (!command && event.key === ')' && start === end && value[start] === ')') {
            event.preventDefault();
            input.setSelectionRange(start + 1, start + 1);
        } else if (!command && event.key === 'Backspace' && start === end && start > 0 &&
            ['()', '""'].includes(value.slice(start - 1, start + 1))) {
            event.preventDefault();
            replace(start - 1, start + 1, '');
        } else if (event.key === '}' && !python() && !value.slice(lineStart, start).trim() && start === end) {
            event.preventDefault();
            const depth = ' '.repeat(Math.max(0, start - lineStart - unit().length));
            replace(lineStart, start, `${depth}}`);
        }
    });

    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'touchstart', 'wheel', 'contextmenu', 'dblclick',
        'keyup', 'keypress', 'copy', 'cut', 'paste']) {
        root.addEventListener(type, event => event.stopPropagation());
    }
    // Clicking the empty space under the code writes there.
    scroller.addEventListener('pointerdown', event => {
        if (event.target === scroller || event.target === page || event.target === gutter) {
            event.preventDefault();
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
        }
    });

    /* ---- the palette writes code instead of dragging blocks ---- */

    let picked = null;
    const paletteBlock = target => {
        const flyout = target.closest && target.closest('.blocklyFlyout');
        if (!flyout) return null;
        let group = null;
        for (let node = target; node && node !== flyout; node = node.parentNode) {
            if (node.getAttribute && node.hasAttribute('data-shapes')) group = node;
        }
        return group;
    };
    const press = event => {
        const group = paletteBlock(event.target);
        if (!group || event.button > 0) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type !== 'pointerdown') return;
        const flyout = workspace().getFlyout().getWorkspace();
        const block = flyout.getBlockById(group.getAttribute('data-id'));
        if (block) picked = block;
    };
    window.addEventListener('pointerup', event => {
        const block = picked;
        picked = null;
        if (!block || !root.isConnected) return;
        const tree = bridge.toTree(block);
        const text = printTree(tree);
        const spec = bridge.specs()[block.type];
        const rect = scroller.getBoundingClientRect();
        if (event.clientX >= rect.left && event.clientX <= rect.right &&
            event.clientY >= rect.top && event.clientY <= rect.bottom) {
            const starts = lineStarts(input.value.split('\n'));
            const line = dropLine(event.clientY);
            if (line >= starts.length - 1) {
                input.setSelectionRange(input.value.length, input.value.length);
            } else {
                const caret = starts[line + 1] - 1;
                input.setSelectionRange(caret, caret);
            }
        }
        if ((spec && spec.hat) || block.type.startsWith('procedures_definition')) writeHat(text);
        else insertCommand(text);
    });

    extras = createExtras({
        root, sheet, paint, input, status, create, replace, say, python, bridge, workspace, render, renderStatus,
        closeMenu, moveByKey, option, spriteName,
        suggest: () => openMenu(true),
        // Turns what is typed into blocks now; false when it has an error.
        commit: () => {
            onApply();
            return !errorText;
        },
        reprint: () => onReprint(),
        notify: text => extras.notify(text),
        commandEnd: index => {
            const rows = input.value.split('\n');
            const last = chunk(rows, index, python());
            return rows.slice(0, last + 1).join('\n').length;
        }
    });
    const FONTS = {
        jetbrains: '"JetBrains Mono"', cascadia: '"Cascadia Code"', fira: '"Fira Code"',
        consolas: 'Consolas', courier: '"Courier New"'
    };
    // Settings that only change how the editor looks.
    const configure = () => {
        root.dataset.theme = option('theme');
        const font = FONTS[option('font')];
        if (font) root.style.setProperty('--tc-font', `${font}, monospace`);
        else root.style.removeProperty('--tc-font');
        root.style.setProperty('--tc-indent', `${unit().length}ch`);
        root.classList.toggle('tc-nonumbers', !option('lineNumbers'));
        root.classList.toggle('tc-noguides', !option('indentGuides'));
        root.classList.toggle('tc-nostatus', !option('statusBar'));
        closeMenu();
        extras.configure();
    };
    configure();
    renderStatus();

    return {
        configure,
        element: root,
        mount (host) {
            host.appendChild(root);
            for (const type of ['pointerdown', 'mousedown', 'touchstart']) {
                host.addEventListener(type, press, true);
            }
        },
        // Fill the space right of the palette and under the tabs.
        layout () {
            const host = root.parentNode;
            if (!host) return;
            const bounds = host.getBoundingClientRect();
            if (!bounds.width) return;
            let left = 0;
            for (const element of host.querySelectorAll('.blocklyFlyout, .blocklyToolboxDiv')) {
                const rect = element.getBoundingClientRect();
                if (rect.width && window.getComputedStyle(element).display !== 'none') {
                    left = Math.max(left, rect.right - bounds.left);
                }
            }
            const tabs = host.querySelector('.tab-wrapper');
            const top = tabs ? Math.max(0, tabs.getBoundingClientRect().bottom - bounds.top) : 0;
            const width = `${left}px ${top}px`;
            if (root.dataset.layout !== `${width} ${bounds.width}`) {
                root.dataset.layout = `${width} ${bounds.width}`;
                root.style.left = `${left}px`;
                root.style.top = `${top}px`;
                render();
            }
        },
        getText: () => input.value,
        setText (text) {
            const {selectionStart, selectionEnd} = input;
            input.value = text;
            input.setSelectionRange(selectionStart, selectionEnd);
            closeMenu();
            render();
        },
        // Swaps words in the text without moving the cursor away from where it was.
        replace (changes) {
            let value = input.value;
            let {selectionStart: start, selectionEnd: end} = input;
            const offsets = [0];
            for (let i = 0; i < value.length; i++) if (value[i] === '\n') offsets.push(i + 1);
            const sorted = changes.map(c => ({...c, from: offsets[c.line - 1] + c.column}))
                .sort((a, b) => b.from - a.from);
            for (const {from, length, text} of sorted) {
                const to = from + length;
                const move = at => (at >= to ? at + text.length - length : (at > from ? from + text.length : at));
                value = value.slice(0, from) + text + value.slice(to);
                start = move(start);
                end = move(end);
            }
            input.value = value;
            input.setSelectionRange(start, end);
            closeMenu();
            render();
        },
        reset (text) {
            input.value = text;
            input.setSelectionRange(0, 0);
            scroller.scrollTop = 0;
            closeMenu();
            render();
        },
        setError (message, line) {
            errorText = message;
            errorLine = line || 0;
            renderStatus();
            render();
        }
    };
}
