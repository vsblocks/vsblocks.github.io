/*
 * The keys and tools people know from VS Code: line editing, find and replace,
 * go to line, rename, zoom and a command palette.
 */
import {callAt} from './complete.js';
import {nameOf} from './lang.js';

const ZOOM_KEY = 'vsblocks:text-code-zoom';
const WORD = /[\p{L}\p{N}_]/u;

export default function createExtras (api) {
    const {root, sheet, paint, input, status, create, replace, say, python, bridge, option} = api;
    const unit = () => ' '.repeat(Number(option('indentSize')) || 4);
    const mac = /Mac/.test(navigator.platform);
    const key = text => (mac ? text.replace('Ctrl', '⌘').replace('Alt', '⌥') : text);

    const marks = create('div', 'tc-marks', sheet);
    sheet.insertBefore(marks, paint);
    const hint = create('span', 'tc-hint', status);
    const message = create('span', 'tc-message', status);
    const place = create('button', 'tc-button', status);
    const more = create('button', 'tc-button', status);
    const gear = create('button', 'tc-button', status);
    place.type = more.type = gear.type = 'button';
    gear.textContent = '⚙';
    gear.title = say('Editor settings', 'Configurações do editor');
    gear.setAttribute('aria-label', gear.title);

    /* ---- lines ---- */

    const lines = () => input.value.split('\n');
    const lineStart = at => input.value.lastIndexOf('\n', at - 1) + 1;
    const lineEnd = at => {
        const end = input.value.indexOf('\n', at);
        return end === -1 ? input.value.length : end;
    };
    // The whole lines touched by the selection.
    const block = () => {
        const {selectionStart: start, selectionEnd: end} = input;
        // A selection ending at the very start of a line does not take that line.
        const last = end > start && input.value[end - 1] === '\n' ? end - 1 : end;
        return {from: lineStart(start), to: lineEnd(last), start, end};
    };

    // Rewrites the selected lines and keeps the same text selected.
    const rewrite = change => {
        const {from, to, start, end} = block();
        const before = input.value.slice(from, to).split('\n');
        const after = change(before);
        const text = after.join('\n');
        if (text === before.join('\n')) return;
        const firstShift = after[0].length - before[0].length;
        const total = text.length - (to - from);
        replace(from, to, text);
        if (start === end) {
            const caret = Math.max(from, start + firstShift);
            input.setSelectionRange(caret, caret);
        } else {
            input.setSelectionRange(Math.max(from, start + firstShift), Math.max(from, end + total));
        }
    };

    const comment = () => {
        const mark = python() ? '#' : '//';
        rewrite(rows => {
            const written = rows.filter(row => row.trim());
            const all = written.length && written.every(row => row.trimStart().startsWith(mark));
            const depth = Math.min(...written.map(row => row.length - row.trimStart().length));
            return rows.map(row => {
                if (!row.trim()) return row;
                if (all) {
                    const at = row.indexOf(mark);
                    return row.slice(0, at) + row.slice(at + mark.length).replace(/^ /, '');
                }
                return `${row.slice(0, depth)}${mark} ${row.slice(depth)}`;
            });
        });
    };
    const indent = back => rewrite(rows => rows.map(row => {
        if (back) return row.replace(new RegExp(`^ {1,${unit().length}}`), '');
        return row.trim() ? unit() + row : row;
    }));

    const copyLines = down => {
        let {from, to, start, end} = block();
        // On the first line of a command with a body, the whole command is copied.
        if (start === end) to = api.commandEnd(input.value.slice(0, from).split('\n').length - 1);
        const text = input.value.slice(from, to);
        replace(to, to, `\n${text}`);
        const shift = down ? text.length + 1 : 0;
        input.setSelectionRange(start + shift, end + shift);
    };
    const deleteLines = () => {
        const {from, to, start} = block();
        const column = start - from;
        if (to < input.value.length) replace(from, to + 1, '');
        else replace(Math.max(0, from - 1), to, '');
        const at = Math.min(from, input.value.length);
        const caret = Math.min(lineStart(at) + column, lineEnd(at));
        input.setSelectionRange(caret, caret);
    };
    const newLine = above => {
        const at = input.selectionStart;
        const from = lineStart(at);
        const row = input.value.slice(from, lineEnd(at));
        const opens = python() ? /:\s*$/.test(row) : /{\s*$/.test(row);
        const depth = ' '.repeat(row.length - row.trimStart().length + (!above && opens ? unit().length : 0));
        const where = above ? from : lineEnd(at);
        replace(where, where, above ? `${depth}\n` : `\n${depth}`);
        const caret = where + depth.length + (above ? 0 : 1);
        input.setSelectionRange(caret, caret);
    };
    const selectLine = () => {
        const {from, to} = block();
        input.setSelectionRange(from, Math.min(input.value.length, to + 1));
    };

    const wordAt = at => {
        let from = at;
        let to = at;
        while (from > 0 && WORD.test(input.value[from - 1])) from--;
        while (to < input.value.length && WORD.test(input.value[to])) to++;
        return [from, to];
    };
    // Without several cursors, Ctrl+D selects the word and then jumps to the next one.
    const nextSame = () => {
        const {selectionStart: start, selectionEnd: end} = input;
        if (start === end) {
            input.setSelectionRange(...wordAt(start));
        } else {
            const text = input.value.slice(start, end);
            let at = input.value.indexOf(text, end);
            if (at === -1) at = input.value.indexOf(text);
            input.setSelectionRange(at, at + text.length);
            reveal(at);
        }
        update();
    };

    /* ---- marks behind the text ---- */

    // Screen boxes for the characters [from, to) of the text.
    const boxes = (from, to) => {
        const index = input.value.slice(0, from).split('\n').length - 1;
        const row = paint.children[index];
        if (!row) return [];
        const range = document.createRange();
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        let at = lineStart(from);
        let started = false;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const next = at + node.length;
            if (!started && from < next) {
                range.setStart(node, from - at);
                started = true;
            }
            if (started && to <= next) {
                range.setEnd(node, to - at);
                return Array.from(range.getClientRects());
            }
            at = next;
        }
        return [];
    };
    const mark = (from, to, kind) => {
        const base = sheet.getBoundingClientRect();
        for (const box of boxes(from, to)) {
            const element = create('div', `tc-mark ${kind}`, marks);
            element.style.left = `${box.left - base.left}px`;
            element.style.top = `${box.top - base.top}px`;
            element.style.width = `${box.width}px`;
            element.style.height = `${box.height}px`;
        }
    };
    const reveal = at => {
        const box = boxes(at, Math.min(at + 1, lineEnd(at)))[0];
        const row = paint.children[input.value.slice(0, at).split('\n').length - 1];
        if (box || row) (row || input).scrollIntoView({block: 'nearest'});
    };

    const bracket = at => {
        const value = input.value;
        for (const index of [at, at - 1]) {
            const character = value[index];
            const pair = {'(': [')', 1], ')': ['(', -1], '{': ['}', 1], '}': ['{', -1]}[character];
            if (!pair) continue;
            const [other, step] = pair;
            let depth = 0;
            let quoted = false;
            for (let i = index; i >= 0 && i < value.length; i += step) {
                if (value[i] === '"' && value[i - 1] !== '\\') quoted = !quoted;
                if (quoted) continue;
                if (value[i] === character) depth++;
                else if (value[i] === other && --depth === 0) return [index, i];
            }
        }
        return null;
    };

    // "go_to_xy: vá para x: ? y: ?" for the command around the cursor.
    const describe = at => {
        const call = callAt(input.value.slice(lineStart(at), at), python());
        if (!call) return '';
        const specs = bridge.specs();
        for (const name of call.names) {
            const type = Object.keys(specs).find(t => nameOf(t) === name || t.replace('_', '.') === name);
            if (type) {
                return `${name}: ${specs[type].label}  (${say('value', 'valor')} ${call.index + 1})`;
            }
        }
        return '';
    };

    let matches = [];
    let current = -1;
    const update = () => {
        marks.textContent = '';
        const {selectionStart: start, selectionEnd: end} = input;
        const before = input.value.slice(0, start).split('\n');
        place.textContent = `${say('Ln', 'Lin')} ${before.length}, Col ${before[before.length - 1].length + 1}`;
        more.textContent = key(say('F1 Commands', 'F1 Comandos'));
        hint.textContent = describe(start);
        if (document.activeElement === input || !find.hidden) {
            const row = paint.children[before.length - 1];
            if (row && start === end && option('currentLine')) {
                const current_ = create('div', 'tc-mark tc-current', marks);
                current_.style.cssText = `left:0;right:0;top:${row.offsetTop}px;height:${row.offsetHeight}px`;
            }
        }
        if (!find.hidden) {
            matches.forEach(([from, to], index) => mark(from, to, index === current ? 'tc-found tc-here' : 'tc-found'));
            return;
        }
        const picked = input.value.slice(start, end);
        if (picked.length > 1 && /^[\p{L}\p{N}_]+$/u.test(picked)) {
            for (let at = input.value.indexOf(picked); at !== -1; at = input.value.indexOf(picked, at + 1)) {
                if (at !== start) mark(at, at + picked.length, 'tc-same');
            }
        }
        if (start === end && document.activeElement === input) {
            const pair = bracket(start);
            if (pair) pair.forEach(at => mark(at, at + 1, 'tc-bracket'));
        }
    };

    /* ---- find and replace ---- */

    const find = create('div', 'tc-find', root);
    find.hidden = true;
    const field = (parent, label) => {
        const element = create('input', 'tc-field', parent);
        element.type = 'text';
        element.spellcheck = false;
        element.placeholder = label;
        element.setAttribute('aria-label', label);
        return element;
    };
    const button = (parent, text, title, run) => {
        const element = create('button', 'tc-button', parent);
        element.type = 'button';
        element.textContent = text;
        element.title = title;
        element.addEventListener('click', run);
        return element;
    };
    const findRow = create('div', 'tc-row', find);
    const replaceRow = create('div', 'tc-row', find);
    const options = {sensitive: false, whole: false};
    let needle;
    let other;
    let count;

    const search = () => {
        matches = [];
        const value = options.sensitive ? input.value : input.value.toLowerCase();
        const text = options.sensitive ? needle.value : needle.value.toLowerCase();
        for (let at = text ? value.indexOf(text) : -1; at !== -1; at = value.indexOf(text, at + text.length)) {
            const glued = WORD.test(value[at - 1] || '') || WORD.test(value[at + text.length] || '');
            if (!options.whole || !glued) matches.push([at, at + text.length]);
        }
    };
    const show = index => {
        current = matches.length ? (index + matches.length) % matches.length : -1;
        count.textContent = matches.length ? `${current + 1}/${matches.length}` :
            (needle.value ? say('No results', 'Nada') : '');
        if (current >= 0) {
            input.setSelectionRange(...matches[current]);
            reveal(matches[current][0]);
        }
        update();
    };
    const seek = () => {
        search();
        const from = input.selectionStart;
        const at = matches.findIndex(([start]) => start >= from);
        show(at === -1 ? 0 : at);
    };
    const step = direction => {
        search();
        show(current + direction);
    };
    const replaceOne = () => {
        search();
        if (current < 0 || !matches[current]) return;
        const [from, to] = matches[current];
        replace(from, to, other.value);
        input.setSelectionRange(from + other.value.length, from + other.value.length);
        other.focus();
        seek();
    };
    const replaceAll = () => {
        search();
        if (!matches.length) return;
        let text = input.value;
        for (const [from, to] of matches.slice().reverse()) text = text.slice(0, from) + other.value + text.slice(to);
        const total = matches.length;
        replace(0, input.value.length, text);
        other.focus();
        search();
        count.textContent = say(`${total} replaced`, `${total} trocados`);
        update();
    };
    const closeFind = () => {
        find.hidden = true;
        input.focus();
        update();
    };
    const buildFind = () => {
        findRow.textContent = replaceRow.textContent = '';
        needle = field(findRow, say('Find', 'Localizar'));
        count = create('span', 'tc-count', findRow);
        for (const [option, text, title] of [
            ['sensitive', 'Aa', say('Match case', 'Diferenciar maiúsculas')],
            ['whole', 'ab', say('Whole word', 'Palavra inteira')]
        ]) {
            const toggle = button(findRow, text, title, () => {
                options[option] = !options[option];
                toggle.classList.toggle('tc-on', options[option]);
                seek();
            });
            toggle.classList.toggle('tc-on', options[option]);
        }
        button(findRow, '↑', say('Previous', 'Anterior'), () => step(-1));
        button(findRow, '↓', say('Next', 'Próximo'), () => step(1));
        button(findRow, '✕', say('Close', 'Fechar'), closeFind);
        other = field(replaceRow, say('Replace', 'Substituir'));
        button(replaceRow, say('Replace', 'Trocar'), '', replaceOne);
        button(replaceRow, say('All', 'Todos'), '', replaceAll);
        needle.addEventListener('input', seek);
    };
    const openFind = withReplace => {
        const picked = input.value.slice(input.selectionStart, input.selectionEnd);
        const old = needle ? needle.value : '';
        buildFind();
        needle.value = picked && !picked.includes('\n') ? picked : old;
        replaceRow.hidden = !withReplace;
        find.hidden = false;
        seek();
        (withReplace && needle.value ? other : needle).focus();
        if (!withReplace || !needle.value) needle.select();
    };
    find.addEventListener('keydown', event => {
        event.stopPropagation();
        const command = event.ctrlKey || event.metaKey;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeFind();
        } else if (event.key === 'F3' || (event.key === 'Enter' && event.target === needle)) {
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
        } else if (event.key === 'Enter' && event.target === other) {
            event.preventDefault();
            if (command) replaceAll();
            else replaceOne();
        } else if (command && ['f', 'h'].includes(event.key.toLowerCase())) {
            event.preventDefault();
            openFind(event.key.toLowerCase() === 'h');
        }
    });

    /* ---- one line questions ---- */

    const quick = create('div', 'tc-quick', root);
    quick.hidden = true;
    const closeQuick = focus => {
        quick.hidden = true;
        if (focus !== false) input.focus();
    };
    // A box at the top: asks for one line of text, or picks one of `choices` by typing part of it.
    const ask = ({label, value = '', accept, choices}) => {
        quick.textContent = '';
        const box = field(quick, label);
        box.value = value;
        const list = create('div', 'tc-options', quick);
        let listed = [];
        let chosen = 0;
        const run = index => {
            const item = listed[index];
            closeQuick();
            if (!choices) accept(box.value);
            else if (item) item.run();
        };
        const fill = () => {
            list.textContent = '';
            const typed = box.value.toLowerCase();
            listed = (choices || []).filter(item => item.name.toLowerCase().includes(typed));
            chosen = 0;
            listed.forEach((item, index) => {
                const element = create('div', index === chosen ? 'tc-choice tc-active' : 'tc-choice', list);
                element.textContent = item.name;
                element.addEventListener('pointerdown', event => {
                    event.preventDefault();
                    run(index);
                });
            });
        };
        box.addEventListener('input', fill);
        box.addEventListener('blur', () => closeQuick(false));
        box.addEventListener('keydown', event => {
            event.stopPropagation();
            if (event.key === 'Escape') {
                event.preventDefault();
                closeQuick();
            } else if (event.key === 'Enter') {
                event.preventDefault();
                run(chosen);
            } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && listed.length) {
                event.preventDefault();
                list.children[chosen].classList.remove('tc-active');
                chosen = (chosen + (event.key === 'ArrowDown' ? 1 : -1) + listed.length) % listed.length;
                list.children[chosen].classList.add('tc-active');
                list.children[chosen].scrollIntoView({block: 'nearest'});
            }
        });
        fill();
        quick.hidden = false;
        box.focus();
        box.select();
    };

    const goToLine = () => ask({
        label: say(`Line number (1 to ${lines().length})`, `Número da linha (1 a ${lines().length})`),
        accept: text => {
            const number = Math.max(1, Math.min(lines().length, parseInt(text, 10) || 1));
            const before = lines().slice(0, number - 1).join('\n').length;
            const caret = number === 1 ? 0 : before + 1;
            input.setSelectionRange(caret, caret);
            reveal(caret);
            update();
        }
    });

    // Renames the variable or list itself, in every script that uses it.
    const rename = () => {
        if (!api.commit()) return api.notify(say('Fix the error before renaming.', 'Corrija o erro antes de renomear.'));
        const {selectionStart: at} = input;
        const from = lineStart(at);
        const row = input.value.slice(from, lineEnd(at));
        const column = at - from;
        const workspace = api.workspace();
        const found = workspace.getAllVariables()
            .filter(variable => variable.type === '' || variable.type === 'list')
            .sort((a, b) => b.name.length - a.name.length)
            .find(variable => {
                for (let i = row.indexOf(variable.name); i !== -1; i = row.indexOf(variable.name, i + 1)) {
                    if (i <= column && column <= i + variable.name.length) return true;
                }
                return false;
            });
        if (!found) {
            return api.notify(say('Put the cursor on a variable or list name.',
                'Coloque o cursor no nome de uma variável ou lista.'));
        }
        return ask({
            label: say(`New name for ${found.name}`, `Novo nome para ${found.name}`),
            value: found.name,
            accept: text => {
                const name = text.trim();
                if (!name || name === found.name) return;
                if (workspace.getVariable(name, found.type)) {
                    api.notify(say('That name is already used.', 'Esse nome já está em uso.'));
                    return;
                }
                workspace.renameVariableById(found.getId(), name);
                api.reprint();
            }
        });
    };

    /* ---- zoom and wrapping ---- */

    // Ctrl+= and Ctrl+- are remembered as steps away from the size in the settings.
    let zoom = 0;
    let wrap = null;
    try {
        zoom = Number(localStorage.getItem(ZOOM_KEY)) || 0;
    } catch (e) { /* private mode */ }
    const apply = () => {
        const size = Math.max(10, Math.min(28, (Number(option('fontSize')) || 14) + zoom));
        root.style.setProperty('--tc-size', `${size}px`);
        root.style.setProperty('--tc-row', `${Math.round(size * 1.57)}px`);
        const wrapped = wrap === null ? option('wordWrap') : wrap;
        root.classList.toggle('tc-nowrap', !wrapped);
        input.wrap = wrapped ? 'soft' : 'off';
        api.render();
    };
    const resize = step => {
        zoom = step ? Math.max(-6, Math.min(16, zoom + step)) : 0;
        try {
            localStorage.setItem(ZOOM_KEY, String(zoom));
        } catch (e) { /* private mode */ }
        apply();
    };
    const toggleWrap = () => {
        wrap = root.classList.contains('tc-nowrap');
        apply();
    };

    /* ---- finding blocks, exporting, settings ---- */

    // Every script and block definition: the lines that start at the left edge and open a body.
    const headers = () => lines()
        .map((text, index) => ({text: text.trim().replace(/\s*[{:]$/, ''), index, raw: text}))
        .filter(row => /^(define\b|on_|event\.when|control\.start)/.test(row.raw));
    const jump = index => {
        const caret = index ? lines().slice(0, index).join('\n').length + 1 : 0;
        input.focus();
        input.setSelectionRange(caret, caret);
        reveal(caret);
        update();
    };
    const goToBlock = () => {
        const found = headers();
        if (!found.length) return api.notify(say('No scripts here yet.', 'Ainda não há scripts aqui.'));
        return ask({
            label: say('Go to script or block', 'Ir para script ou bloco'),
            choices: found.map(row => ({name: row.text, run: () => jump(row.index)}))
        });
    };
    const definition = () => {
        const from = lineStart(input.selectionStart);
        const row = input.value.slice(from, lineEnd(from));
        const found = headers().map(header => {
            const match = /^define\s+"?(.*?)"?\s*\(/.exec(header.raw);
            return match && {name: match[1], index: header.index};
        }).filter(item => item && row.includes(`${item.name}(`))
            .sort((a, b) => b.name.length - a.name.length)[0];
        if (found) jump(found.index);
        else api.notify(say('No block defined here is used on this line.',
            'Esta linha não usa um bloco criado aqui.'));
    };
    const download = () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([input.value], {type: 'text/plain'}));
        link.download = `${api.spriteName()}.sbscript`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    const copyAll = () => {
        navigator.clipboard.writeText(input.value).then(
            () => api.notify(say('Code copied.', 'Código copiado.')),
            () => api.notify(say('The browser did not allow copying.', 'O navegador não deixou copiar.')));
    };
    const settings = () => {
        const path = process.env.ROUTING_STYLE === 'wildcard' ? 'addons' : 'addons.html';
        window.open(`${process.env.ROOT || ''}${path}#Text`);
    };

    /* ---- the command list and the keys ---- */

    // `keys` is shown; `match` tells whether a key press is that command.
    const ctrl = event => (event.ctrlKey || event.metaKey) && !event.altKey;
    const press = (name, shift = false) => event => ctrl(event) && event.shiftKey === shift &&
        event.key.toLowerCase() === name;
    const commands = () => [
        {name: say('Find', 'Localizar'), keys: 'Ctrl+F', match: press('f'), run: () => openFind(false)},
        {name: say('Replace', 'Substituir'), keys: 'Ctrl+H', match: press('h'), run: () => openFind(true)},
        {name: say('Go to line', 'Ir para a linha'), keys: 'Ctrl+G', match: press('g'), run: goToLine},
        {name: say('Rename variable or list', 'Renomear variável ou lista'), keys: 'F2',
            match: event => event.key === 'F2', run: rename},
        {name: say('Format document', 'Formatar documento'), keys: 'Shift+Alt+F',
            match: event => event.altKey && event.shiftKey && event.code === 'KeyF', run: () => {
                if (api.commit()) api.reprint();
            }},
        {name: say('Go to script or block', 'Ir para script ou bloco'), keys: 'Ctrl+Shift+O',
            match: press('o', true), run: goToBlock},
        {name: say('Go to block definition', 'Ir para a definição do bloco'), keys: 'F12',
            match: event => event.key === 'F12' && !ctrl(event), run: definition},
        {name: say('Toggle line wrap', 'Quebrar ou não as linhas'), keys: 'Alt+Z',
            match: event => event.altKey && !event.shiftKey && !event.ctrlKey && event.code === 'KeyZ', run: toggleWrap},
        {name: say('Copy all code', 'Copiar todo o código'), run: copyAll},
        {name: say('Download code (.sbscript)', 'Baixar código (.sbscript)'), run: download},
        {name: say('Editor settings', 'Configurações do editor'), run: settings},
        {name: say('Toggle comment', 'Comentar ou descomentar'), keys: 'Ctrl+/',
            match: event => ctrl(event) && (event.key === '/' || event.key === ';'), run: comment},
        {name: say('Move line up', 'Mover linha para cima'), keys: 'Alt+↑', run: () => api.moveByKey(-1)},
        {name: say('Move line down', 'Mover linha para baixo'), keys: 'Alt+↓', run: () => api.moveByKey(1)},
        {name: say('Copy line up', 'Copiar linha para cima'), keys: 'Shift+Alt+↑',
            match: event => event.altKey && event.shiftKey && event.key === 'ArrowUp', run: () => copyLines(false)},
        {name: say('Copy line down', 'Copiar linha para baixo'), keys: 'Shift+Alt+↓',
            match: event => event.altKey && event.shiftKey && event.key === 'ArrowDown', run: () => copyLines(true)},
        {name: say('Delete line', 'Apagar linha'), keys: 'Ctrl+Shift+K', match: press('k', true), run: deleteLines},
        {name: say('Insert line below', 'Nova linha abaixo'), keys: 'Ctrl+Enter', match: press('enter'),
            run: () => newLine(false)},
        {name: say('Insert line above', 'Nova linha acima'), keys: 'Ctrl+Shift+Enter', match: press('enter', true),
            run: () => newLine(true)},
        {name: say('Select line', 'Selecionar linha'), keys: 'Ctrl+L', match: press('l'), run: selectLine},
        {name: say('Select word, then the next one', 'Selecionar palavra e a próxima igual'), keys: 'Ctrl+D',
            match: press('d'), run: nextSame},
        {name: say('Indent', 'Aumentar recuo'), keys: 'Ctrl+]',
            match: event => ctrl(event) && event.key === ']', run: () => indent(false)},
        {name: say('Outdent', 'Diminuir recuo'), keys: 'Ctrl+[',
            match: event => ctrl(event) && event.key === '[', run: () => indent(true)},
        {name: say('Show suggestions', 'Mostrar sugestões'), keys: 'Ctrl+Space', run: () => api.suggest()},
        {name: say('Zoom in', 'Aumentar letra'), keys: 'Ctrl+=',
            match: event => ctrl(event) && (event.key === '=' || event.key === '+'), run: () => resize(1)},
        {name: say('Zoom out', 'Diminuir letra'), keys: 'Ctrl+-',
            match: event => ctrl(event) && event.key === '-', run: () => resize(-1)},
        {name: say('Reset zoom', 'Letra no tamanho normal'), keys: 'Ctrl+0',
            match: event => ctrl(event) && event.key === '0', run: () => resize(0)}
    ];
    // The editor's commands are listed in the app's command palette (F1, Ctrl+Shift+P).
    window.addEventListener('vs:commands', event => {
        if (!root.isConnected || !root.offsetWidth) return;
        const extra = event.detail;
        extra.focused = root.contains(document.activeElement);
        for (const {name, keys, run} of commands()) {
            extra.commands.push({
                label: `${say('Code', 'Código')}: ${name}`,
                detail: key(keys),
                // After the palette has closed, so that the focus stays here.
                run: () => setTimeout(() => {
                    input.focus();
                    run();
                    update();
                }, 30)
            });
        }
    });
    more.addEventListener('click', () => {
        input.focus();
        window.dispatchEvent(new CustomEvent('vs:open-commands'));
    });
    place.addEventListener('click', goToLine);
    gear.addEventListener('click', settings);

    const smartHome = select => {
        const {selectionStart: start, selectionEnd: end, selectionDirection} = input;
        const head = selectionDirection === 'backward' ? start : end;
        const anchor = selectionDirection === 'backward' ? end : start;
        const from = lineStart(head);
        const row = input.value.slice(from, lineEnd(head));
        const first = from + row.length - row.trimStart().length;
        const target = head === first ? from : first;
        if (!select) input.setSelectionRange(target, target);
        else input.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target), target < anchor ? 'backward' : 'forward');
    };

    const keydown = event => {
        const command = commands().find(c => c.match && c.match(event));
        if (command) {
            event.preventDefault();
            api.closeMenu();
            command.run();
            return true;
        }
        if (event.key === 'F3' && needle) {
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
            return true;
        }
        if (event.key === 'Home' && !ctrl(event) && !event.altKey) {
            event.preventDefault();
            smartHome(event.shiftKey);
            update();
            return true;
        }
        if (event.key === 'Escape' && !find.hidden) {
            closeFind();
            return true;
        }
        return false;
    };

    // Ahead of the editor's own shortcuts: the find bar addon, for one, also wants Ctrl+F.
    window.addEventListener('keydown', event => {
        if (event.target !== input || !root.isConnected || event.key === 'Escape') return;
        if (keydown(event)) event.stopImmediatePropagation();
    }, true);

    // With nothing selected, copy and cut take the whole line, and it is pasted as a line.
    let copied = null;
    for (const type of ['copy', 'cut']) {
        input.addEventListener(type, event => {
            if (input.selectionStart !== input.selectionEnd || !event.clipboardData) return;
            event.preventDefault();
            const {from, to} = block();
            const whole = `${input.value.slice(from, to)}\n`;
            copied = whole;
            event.clipboardData.setData('text/plain', whole);
            if (type === 'cut') deleteLines();
        });
    }
    input.addEventListener('copy', () => {
        if (input.selectionStart !== input.selectionEnd) copied = null;
    });
    input.addEventListener('paste', event => {
        const {selectionStart: start, selectionEnd: end} = input;
        const text = event.clipboardData && event.clipboardData.getData('text/plain').replace(/\r/g, '');
        if (start !== end || !copied || text !== copied) return;
        event.preventDefault();
        const from = lineStart(start);
        replace(from, from, text);
        input.setSelectionRange(start + text.length, start + text.length);
    });
    for (const type of ['keyup', 'click', 'select', 'focus', 'blur']) input.addEventListener(type, update);
    root.addEventListener('keydown', event => event.stopPropagation());

    let timer = null;
    return {
        keydown,
        update,
        configure: apply,
        message,
        notify (text) {
            message.textContent = text;
            status.classList.add('tc-has-notice');
            clearTimeout(timer);
            timer = setTimeout(() => {
                status.classList.remove('tc-has-notice');
                api.renderStatus();
            }, 3500);
        }
    };
}
