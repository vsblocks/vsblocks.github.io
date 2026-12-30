/* Everything that reads or changes real blocks. */

export default function createBridge (Blockly, vm, mainWorkspace) {
    const SOUP = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const newId = () => Array.from({length: 20}, () => SOUP[Math.floor(Math.random() * SOUP.length)]).join('');
    const clone = value => JSON.parse(JSON.stringify(value));

    // Shadows of the blocks that live in the generated Variables and Lists categories.
    const number = (value, type = 'math_number') => ({type, field: 'NUM', value});
    const string = value => ({type: 'text', field: 'TEXT', value});
    const FALLBACK = {
        data_setvariableto: {VALUE: string('0')},
        data_changevariableby: {VALUE: number('1')},
        data_addtolist: {ITEM: string('thing')},
        data_deleteoflist: {INDEX: number('1', 'math_integer')},
        data_insertatlist: {ITEM: string('thing'), INDEX: number('1', 'math_integer')},
        data_replaceitemoflist: {ITEM: string('thing'), INDEX: number('1', 'math_integer')},
        data_itemoflist: {INDEX: number('1', 'math_integer')},
        data_itemnumoflist: {ITEM: string('thing')},
        data_listcontainsitem: {ITEM: string('thing')}
    };

    let cache = null;
    let cacheKey = null;

    const attributes = element => {
        const result = {};
        for (const attribute of Array.from(element.attributes)) {
            if (!['xmlns', 'tabid', 'tablist'].includes(attribute.name.toLowerCase())) {
                result[attribute.name] = attribute.value;
            }
        }
        if (element.children.length) result.__children = element.innerHTML;
        return Object.keys(result).length ? result : null;
    };

    const toolboxShadows = toolbox => {
        const found = {};
        if (!toolbox || !toolbox.querySelectorAll) return found;
        for (const element of toolbox.querySelectorAll('block')) {
            const shadows = found[element.getAttribute('type')] = found[element.getAttribute('type')] || {};
            for (const child of element.children) {
                if (child.tagName.toLowerCase() !== 'value') continue;
                const shadow = Array.from(child.children).find(c => c.tagName.toLowerCase() === 'shadow');
                if (!shadow) continue;
                const field = Array.from(shadow.children).find(c => c.tagName.toLowerCase() === 'field');
                const info = {type: shadow.getAttribute('type')};
                if (field) {
                    info.field = field.getAttribute('name');
                    info.value = field.textContent;
                    if (field.hasAttribute('variabletype')) info.vartype = field.getAttribute('variabletype');
                }
                shadows[child.getAttribute('name')] = info;
            }
        }
        return found;
    };

    // What arguments every kind of block takes, asked from Blockly itself.
    const specs = () => {
        const main = mainWorkspace();
        const toolbox = main && main.options && main.options.languageTree;
        const key = `${Object.keys(Blockly.Blocks).length}|${toolbox ? toolbox.outerHTML.length : 0}|${
            Blockly.ScratchMsgs && Blockly.ScratchMsgs.currentLocale_}`;
        if (cache && key === cacheKey) return cache;
        const shadows = toolboxShadows(toolbox);
        const result = {};
        const scratch = new Blockly.Workspace();
        Blockly.Events.disable();
        try {
            for (const type of Object.keys(Blockly.Blocks)) {
                if (type.startsWith('procedures_') && !/^procedures_(return|set)$/.test(type)) continue;
                try {
                    const block = scratch.newBlock(type);
                    const spec = {
                        args: [],
                        boolean: [],
                        shadows: {...(FALLBACK[type] || {}), ...(shadows[type] || {})},
                        output: Boolean(block.outputConnection),
                        cap: Boolean(block.previousConnection) && !block.nextConnection,
                        hat: !block.outputConnection && !block.previousConnection && Boolean(block.nextConnection),
                        mutation: null,
                        label: ''
                    };
                    for (const input of block.inputList) {
                        for (const field of input.fieldRow) {
                            if (!field.name || !field.EDITABLE) continue;
                            const argument = {kind: 'field', name: field.name, value: String(field.getValue() || '')};
                            if (field instanceof Blockly.FieldVariable) {
                                argument.vartype = field.defaultType_ || '';
                                argument.value = field.defaultVariableName || '';
                            }
                            spec.args.push(argument);
                        }
                        if (input.type === Blockly.INPUT_VALUE) {
                            spec.args.push({kind: 'value', name: input.name});
                            const check = input.connection.check_;
                            if (check && check.includes('Boolean') && !spec.shadows[input.name]) {
                                spec.boolean.push(input.name);
                            }
                        } else if (input.type === Blockly.NEXT_STATEMENT) {
                            spec.args.push({kind: 'sub', name: input.name});
                        }
                    }
                    if (block.mutationToDom) {
                        const mutation = block.mutationToDom();
                        if (mutation) spec.mutation = attributes(mutation);
                    }
                    try {
                        spec.label = block.toString(80);
                    } catch (e) { /* only used for suggestions */ }
                    result[type] = spec;
                    block.dispose();
                } catch (e) { /* blocks that need a mutation first are written as keep(n) */ }
            }
        } finally {
            Blockly.Events.enable();
            scratch.dispose();
        }
        // Menus are often listed without their field; take it from the menu block itself.
        for (const spec of Object.values(result)) {
            for (const name of Object.keys(spec.shadows)) {
                const shadow = spec.shadows[name];
                const menu = result[shadow.type];
                const first = !shadow.field && menu && menu.args.find(a => a.kind === 'field');
                if (first) {
                    spec.shadows[name] = {...shadow, field: first.name, value: first.value, vartype: first.vartype};
                }
            }
        }
        cache = result;
        cacheKey = key;
        return result;
    };

    // The entries of a dropdown, asked from a throwaway block so that live menus are current.
    const options = (type, name) => {
        const scratch = new Blockly.Workspace();
        Blockly.Events.disable();
        try {
            const field = scratch.newBlock(type).getField(name);
            return field && field.getOptions ? field.getOptions() : null;
        } catch (e) {
            return null;
        } finally {
            Blockly.Events.enable();
            scratch.dispose();
        }
    };

    const domToTree = element => {
        const node = {
            type: element.getAttribute('type'),
            fields: {},
            values: {},
            subs: {},
            next: null,
            mutation: null,
            comment: null
        };
        for (const child of element.children) {
            const tag = child.tagName.toLowerCase();
            const name = child.getAttribute('name');
            const block = Array.from(child.children).find(c => c.tagName.toLowerCase() === 'block');
            const shadow = Array.from(child.children).find(c => c.tagName.toLowerCase() === 'shadow');
            if (tag === 'mutation') {
                node.mutation = attributes(child);
            } else if (tag === 'field') {
                const field = {value: child.textContent};
                if (child.hasAttribute('variabletype')) field.vartype = child.getAttribute('variabletype');
                else if (child.hasAttribute('id')) field.vartype = '';
                node.fields[name] = field;
            } else if (tag === 'comment') {
                node.comment = child.textContent || null;
            } else if (tag === 'value') {
                node.values[name] = {
                    shadow: shadow ? domToTree(shadow) : null,
                    block: block ? domToTree(block) : null
                };
            } else if (tag === 'statement') {
                const first = block || shadow;
                if (!first) continue;
                if (name === 'custom_block') node.values[name] = {shadow: domToTree(first), block: null};
                else node.subs[name] = domToTree(first);
            } else if (tag === 'next' && block) {
                node.next = domToTree(block);
            }
        }
        return node;
    };

    const toTree = block => domToTree(Blockly.Xml.blockToDom(block));

    const treeToDom = (workspace, node, tag = 'block') => {
        const element = document.createElement(tag);
        element.setAttribute('type', node.type);
        element.setAttribute('id', newId());
        const add = (parent, name, attrs = {}) => {
            const child = document.createElement(name);
            for (const key of Object.keys(attrs)) child.setAttribute(key, attrs[key]);
            parent.appendChild(child);
            return child;
        };
        if (node.mutation) {
            const {__children: inner, ...attrs} = node.mutation;
            const mutation = add(element, 'mutation', attrs);
            if (inner) mutation.innerHTML = inner;
        }
        for (const name of Object.keys(node.fields)) {
            const {value, vartype} = node.fields[name];
            const field = add(element, 'field', {name});
            field.textContent = value;
            if (vartype !== undefined) {
                const variable = workspace.getVariable(value, vartype) || workspace.createVariable(value, vartype);
                field.setAttribute('id', variable.getId());
                field.setAttribute('variabletype', vartype);
            }
        }
        // The project file needs an id and a position, or the comment is lost on saving.
        if (node.comment) {
            const attrs = {id: newId(), x: '300', y: '40', pinned: 'false', h: '80', w: '180'};
            add(element, 'comment', attrs).textContent = node.comment;
        }
        for (const name of Object.keys(node.values)) {
            const {shadow, block} = node.values[name];
            const value = add(element, name === 'custom_block' ? 'statement' : 'value', {name});
            if (shadow) value.appendChild(treeToDom(workspace, shadow, 'shadow'));
            if (block) value.appendChild(treeToDom(workspace, block));
        }
        for (const name of Object.keys(node.subs)) {
            add(element, 'statement', {name}).appendChild(treeToDom(workspace, node.subs[name]));
        }
        if (node.next) add(element, 'next').appendChild(treeToDom(workspace, node.next));
        return element;
    };

    const topBlocks = workspace => workspace.getTopBlocks(false)
        .filter(block => !block.isInsertionMarker())
        .map(block => ({block, at: block.getRelativeToSurfaceXY()}))
        .sort((a, b) => (a.at.y - b.at.y) || (a.at.x - b.at.x))
        .map(item => item.block);

    // The mutation of a custom block, taken from its definition or from a caller.
    const procedure = (workspace, proccode) => {
        const all = workspace.getAllBlocks();
        const match = type => all.find(b => b.type === type && b.getProcCode && b.getProcCode() === proccode);
        const block = match('procedures_prototype') || match('procedures_call');
        if (block) return attributes(block.mutationToDom());
        const blocks = vm.editingTarget && vm.editingTarget.blocks._blocks;
        const stored = blocks && Object.values(blocks).find(b => b.opcode === 'procedures_prototype' &&
            b.mutation && b.mutation.proccode === proccode);
        if (!stored) return null;
        const {tagName, children, ...attrs} = stored.mutation;
        return attrs;
    };

    const names = workspace => ({
        variables: workspace.getVariablesOfType('').map(v => v.name),
        lists: workspace.getVariablesOfType('list').map(v => v.name)
    });

    const procedures = workspace => {
        const result = {};
        // Also the ones defined in other code tabs, which are not in this workspace.
        const stored = vm.editingTarget ? Object.values(vm.editingTarget.blocks._blocks) : [];
        for (const block of stored) {
            if (block.opcode === 'procedures_prototype' && block.mutation) result[block.mutation.proccode] = true;
        }
        for (const block of workspace.getAllBlocks()) {
            if (block.type === 'procedures_prototype' || block.type === 'procedures_call') {
                result[block.getProcCode()] = true;
            }
        }
        return result;
    };

    // Changes only the scripts whose text changed, then lines all of them up in one column.
    // "fixed": ids of scripts the text does not describe (imported blocks); they stay, at the bottom.
    const apply = (workspace, trees, signatureOf, fixed = new Set()) => {
        const top = topBlocks(workspace);
        const old = top.filter(block => !fixed.has(block.id)).map(block => ({block, signature: signatureOf(toTree(block))}));
        const next = trees.map(tree => {
            const signature = signatureOf(tree);
            const index = old.findIndex(item => item.signature === signature);
            return {tree, block: index === -1 ? null : old.splice(index, 1)[0].block};
        });
        Blockly.Events.setGroup(true);
        const created = [];
        try {
            for (const item of next) {
                if (item.block) continue;
                item.block = Blockly.Xml.domToBlock(treeToDom(workspace, item.tree), workspace);
                created.push(item.block);
                // Creating from XML is silent about comments; tell the project about them.
                for (const block of item.block.getDescendants()) {
                    if (block.comment) Blockly.ScratchBlockComment.fireCreateEvent(block.comment);
                }
            }
        } catch (error) {
            for (const block of created) block.dispose(false);
            Blockly.Events.setGroup(false);
            throw error;
        }
        for (const item of old) item.block.dispose(false);
        let y = 40;
        for (const {block} of [...next, ...top.filter(b => fixed.has(b.id)).map(block => ({block}))]) {
            const at = block.getRelativeToSurfaceXY();
            if (Math.abs(at.x - 40) > 1 || Math.abs(at.y - y) > 1) block.moveBy(40 - at.x, y - at.y);
            y += block.getHeightWidth().height + 40;
        }
        Blockly.Events.setGroup(false);
    };

    const signature = store => (store.length ?
        JSON.stringify(store, (key, value) => (key === 'kept' || key === 'consumed' ? undefined : value)) : '');

    return {options, specs, toTree, topBlocks, apply, procedure, procedures, names, newId, clone, signature};
}
