/*
 * "Import from another sprite", the button in the My Blocks palette.
 */
import {copiesOf, definitionsOf, linksOf, setImports} from './block-imports';
import './block-imports-dialog.css';

const create = (tag, parent, text, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    if (parent) parent.appendChild(element);
    return element;
};

export default function openImportDialog (vm, portuguese, onDone) {
    const say = (en, pt) => (portuguese ? pt : en);
    const target = vm.editingTarget;
    const links = linksOf(target);
    const copies = copiesOf(target);
    const own = [...definitionsOf(target).keys()].filter(proccode => !copies[proccode]);

    const dialog = create('dialog', document.body, null, 'vs-import-blocks');
    const form = create('form', dialog);
    form.method = 'dialog';
    create('h2', form, say(`Blocks for ${target.getName()}`, `Blocos para ${target.getName()}`));
    create('p', form, say(
        'Imported blocks follow the original: change it in its own sprite.',
        'Os blocos importados acompanham o original: mude no ator de origem.'
    ));

    const groups = [];
    const list = create('div', form, null, 'vs-import-list');
    const check = (parent, text) => {
        const label = create('label', parent);
        const box = create('input', label);
        box.type = 'checkbox';
        create('span', label, text);
        return box;
    };
    for (const source of vm.runtime.targets) {
        if (!source.isOriginal || source === target) continue;
        const sourceCopies = copiesOf(source);
        // only blocks made there, not ones it imported itself
        const blocks = [...definitionsOf(source).keys()].filter(proccode => !sourceCopies[proccode]);
        if (!blocks.length) continue;
        const name = source.getName();
        const link = links.find(l => l.from === name);
        const group = create('fieldset', list);
        create('legend', group, source.isStage ? say('Stage', 'Palco') : name);
        const all = check(group, say('All, including new ones', 'Todos, inclusive os novos'));
        all.checked = Boolean(link && link.all);
        const boxes = blocks.map(proccode => {
            const box = check(group, proccode.replace(/%[sn]/g, '( )').replace(/%b/g, '< >'));
            const taken = own.includes(proccode);
            if (taken) {
                box.parentNode.title = say('This sprite already has its own block with this name',
                    'Este ator já tem um bloco próprio com esse nome');
            }
            box.checked = !taken && Boolean(link && (link.all || link.blocks.includes(proccode)));
            box.dataset.taken = taken ? '1' : '';
            return {box, proccode};
        });
        const update = () => {
            for (const {box} of boxes) {
                box.disabled = all.checked || Boolean(box.dataset.taken);
                if (all.checked && !box.dataset.taken) box.checked = true;
            }
        };
        all.addEventListener('change', update);
        update();
        groups.push({name, all, boxes});
    }
    if (!groups.length) {
        create('p', list, say(
            'No other sprite has custom blocks yet. Make one in another sprite first.',
            'Nenhum outro ator tem blocos próprios ainda. Crie um em outro ator primeiro.'
        ));
    }

    const buttons = create('div', form, null, 'vs-import-buttons');
    const cancel = create('button', buttons, say('Cancel', 'Cancelar'));
    cancel.value = 'cancel';
    const save = create('button', buttons, say('Save', 'Salvar'), 'vs-import-save');
    save.value = 'save';
    save.disabled = !groups.length;

    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('close', () => {
        if (dialog.returnValue === 'save' && vm.editingTarget === target) {
            // links to sprites that are not listed (renamed, deleted) stay as they are
            const next = links.filter(link => !groups.some(group => group.name === link.from));
            for (const {name, all, boxes} of groups) {
                const blocks = boxes.filter(({box}) => box.checked).map(({proccode}) => proccode);
                if (all.checked) next.push({from: name, all: true, blocks: []});
                else if (blocks.length) next.push({from: name, all: false, blocks});
            }
            const before = new Set(target.blocks.getScripts());
            setImports(vm, target, next);
            onDone(target.blocks.getScripts().filter(id => !before.has(id)));
        }
        dialog.remove();
    });
    dialog.showModal();
}
