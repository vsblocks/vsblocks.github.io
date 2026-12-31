/*
 * Text Code: the scripts of the current sprite are edited as a program in a
 * text editor, one under the other. The blocks stay underneath: what is typed
 * is turned back into blocks, so running and saving work as usual.
 */
import {parse, print, nameOf, setIndent, CodeError} from './lang.js';
import createEditor from './editor.js';
import createBridge from './blocks.js';
import {importSources, linksFromText, printImports, readImports} from './imports.js';
import {copiesOf, definitionsOf, setImports} from '../../../lib/block-imports';
import {loadExtensionsOf, markTextCode, takeTextImport} from '../../../lib/text-code-project.js';

export default async function ({addon}) {
    const Blockly = await addon.tab.traps.getBlockly();
    const vm = addon.tab.traps.vm;
    const mode = () => (addon.settings.get('style') === 'python' ? 'python' : 'javascript');
    const portuguese = () => /^pt/i.test((Blockly.ScratchMsgs && Blockly.ScratchMsgs.currentLocale_) || '');
    // The "Make a Block" window injects a second, toolbox-less block area. Never write into it.
    let main = null;
    const workspace = () => {
        const current = Blockly.getMainWorkspace();
        if (current && current.options && current.options.languageTree) main = current;
        return main;
    };
    const bridge = createBridge(Blockly, vm, workspace);
    const option = id => addon.settings.get(id);
    setIndent(Number(option('indentSize')) || 4);

    // Text that does not compile yet is kept per sprite and tab.
    const drafts = new Map();
    let context = null;
    let shown = null;
    let pending = false;
    let timer = null;
    let kept = [];
    let listening = null;

    const contextKey = () => {
        const target = vm.editingTarget;
        if (!target) return null;
        const tabs = target.extensionStorage && target.extensionStorage.codeEditorTabbing;
        return `${target.id}|${(tabs && tabs.selected) || ''}|${mode()}`;
    };

    // Imported definitions are not part of the text: the import line stands for them.
    const imported = () => {
        const target = vm.editingTarget;
        if (!target) return new Set();
        const definitions = definitionsOf(target);
        return new Set(Object.keys(copiesOf(target)).map(proccode => definitions.get(proccode)));
    };
    const onScreen = () => new Set(bridge.topBlocks(workspace()).map(block => block.id));

    const printWorkspace = () => {
        const store = [];
        const hidden = imported();
        const trees = bridge.topBlocks(workspace()).filter(block => !hidden.has(block.id))
            .map(block => bridge.toTree(block));
        const code = print(trees, bridge.specs(), mode(), store, bridge.names(workspace()));
        const header = vm.editingTarget ? printImports(vm, onScreen(), mode()) : '';
        return {text: header && code ? `${header}\n${code}` : header + code, kept: store};
    };

    const MESSAGES = {
        indent: ['Indentation does not match any block above', 'O recuo não combina com nenhum bloco acima'],
        string: ['Text is missing the closing quote', 'Faltam as aspas no fim do texto'],
        character: ['Unexpected character', 'Caractere inesperado'],
        expected: ['Something is missing here', 'Está faltando'],
        unknown: ['There is no command called', 'Não existe o comando'],
        arguments: ['Too many values for', 'Valores demais em'],
        value: ['A value was expected here', 'Aqui precisa de um valor'],
        boolean: ['A condition was expected, not plain text', 'Aqui precisa de uma condição, não de um texto'],
        text: ['Only typed text fits this value of', 'Este valor só aceita texto digitado em'],
        procedure: ['Define this block before calling it', 'Crie o bloco com define antes de chamar'],
        parameters: ['Parameters must match the %s and %b of', 'Os parâmetros devem combinar com os %s e %b de'],
        loose: ['A value alone needs its own paragraph', 'Um valor solto precisa ficar separado por uma linha vazia'],
        hat: ['"on_…" and "define" cannot go inside another block', '"on_…" e "define" não podem ficar dentro de outro bloco'],
        brace: ['There is an extra "}"', 'Tem um "}" sobrando'],
        after: ['Nothing can come after', 'Nada pode vir depois de'],
        import: ['Write the import like: from Sprite1 import name', 'Escreva a importação assim: import {nome} from Ator1'],
        sprite: ['There is no sprite called', 'Não existe o ator'],
        importSelf: ['A sprite cannot import its own blocks:', 'Um ator não importa os próprios blocos:'],
        importBlock: ['That sprite has no such custom block:', 'Esse ator não tem esse bloco:'],
        importOwn: ['This sprite already has its own block', 'Este ator já tem um bloco próprio chamado'],
        blocks: ['These blocks could not be created', 'Não foi possível criar estes blocos']
    };
    const describe = error => {
        if (!(error instanceof CodeError)) return `${MESSAGES.blocks[portuguese() ? 1 : 0]}: ${error.message}`;
        const message = (MESSAGES[error.message] || [error.message, error.message])[portuguese() ? 1 : 0];
        const words = {value: ['a value', 'um valor'], name: ['a name', 'um nome'], string: ['text in quotes', 'um texto entre aspas']};
        const known = error.message === 'expected' && words[error.data];
        const detail = known ? ` ${known[portuguese() ? 1 : 0]}` : (error.data ? ` ${error.data}` : '');
        return `${portuguese() ? 'Linha' : 'Line'} ${error.line}: ${message}${detail}`;
    };

    let editor = null;

    // The "My Blocks" palette is only rebuilt when asked, so do it when the set of custom blocks changes.
    let procedureList = null;
    let paletteTimer = null;
    const rebuildPalette = () => {
        const current = workspace();
        if (!current || !current.toolbox_ || (current.isDragging && current.isDragging())) return;
        const list = current.getAllBlocks()
            .filter(block => block.type === 'procedures_prototype')
            .map(block => block.mutationToDom().outerHTML)
            .sort()
            .join('');
        if (procedureList === list) return;
        procedureList = list;
        current.refreshToolboxSelection_();
    };
    // Blockly tells the VM about changes a moment later, and the palette also asks the VM
    // (custom blocks of other tabs), so look after that.
    const syncPalette = () => {
        clearTimeout(paletteTimer);
        paletteTimer = setTimeout(rebuildPalette, 60);
    };

    const apply = () => {
        clearTimeout(timer);
        if (!pending || addon.self.disabled || contextKey() !== context) return;
        const source = editor.getText();
        try {
            // imports come first: the code below may call the imported blocks
            const {code, found} = readImports(source);
            setImports(vm, vm.editingTarget, linksFromText(vm, onScreen(), found));
            const env = {kept, procedure: proccode => bridge.procedure(workspace(), proccode), newId: bridge.newId, replaced: [],
                procedures: bridge.procedures(workspace()), ...bridge.names(workspace())};
            const trees = parse(code, bridge.specs(), mode(), env);
            const copies = copiesOf(vm.editingTarget);
            const clash = trees.find(tree => tree.type === 'procedures_definition' &&
                Object.values(tree.values).some(value => value.shadow && value.shadow.mutation &&
                    copies[value.shadow.mutation.proccode]));
            if (clash) {
                const name = Object.values(clash.values)[0].shadow.mutation.proccode;
                throw new CodeError('importOwn', source.split('\n').findIndex(row => /^define\b/.test(row)) + 1, name);
            }
            const names = bridge.names(workspace());
            bridge.apply(workspace(), trees, tree => {
                const store = [];
                return print([bridge.clone(tree)], bridge.specs(), mode(), store, names) + bridge.signature(store);
            }, imported());
            if (trees.length) markTextCode(vm, mode());
            syncPalette();
            pending = false;
            drafts.delete(context);
            const now = printWorkspace();
            shown = now.text;
            kept = now.kept;
            // The text stays as typed, so keep(n) must still mean the same block.
            if (source.includes('keep(')) editor.setText(now.text);
            else if (env.replaced.length) editor.replace(env.replaced);
            editor.setError(null);
        } catch (error) {
            // pen.clear() and friends: add the extension and try again
            if (error.message === 'unknown' && loadExtensionsOf(vm, source)) timer = setTimeout(apply, 600);
            editor.setError(describe(error), error.line);
        }
    };

    const edited = () => {
        pending = true;
        clearTimeout(timer);
        // "manual" waits for Ctrl+S or for the editor to lose the focus.
        if (option('applyDelay') !== 'manual') timer = setTimeout(apply, Number(option('applyDelay')) || 900);
    };

    const refresh = () => {
        if (addon.self.disabled || !editor || !workspace()) return;
        const key = contextKey();
        if (!key) return;
        if (key !== context) {
            clearTimeout(timer);
            if (context && pending) drafts.set(context, {text: editor.getText(), shown, kept});
            context = key;
            const draft = drafts.get(key);
            const now = printWorkspace();
            pending = Boolean(draft) && draft.shown === now.text;
            shown = now.text;
            kept = now.kept;
            editor.reset(pending ? draft.text : now.text);
            editor.setError(null);
            const imported = takeTextImport(vm);
            if (imported !== null) {
                pending = true;
                editor.reset(imported);
            }
            if (pending) apply();
            syncPalette();
            return;
        }
        syncPalette();
        if (pending) return;
        const now = printWorkspace();
        kept = now.kept;
        if (now.text !== shown) {
            shown = now.text;
            editor.setText(now.text);
            editor.setError(null);
        }
    };

    let refreshTimer = null;
    const refreshSoon = () => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(refresh, 120);
    };

    // The language can rebuild the whole GUI, so the editor follows the live block area.
    const attach = () => {
        const current = workspace();
        const host = current && current.getInjectionDiv && current.getInjectionDiv();
        if (!host || !host.isConnected) return;
        if (current !== listening) {
            listening = current;
            current.addChangeListener(refreshSoon);
        }
        if (!editor) {
            editor = createEditor({
                Blockly,
                bridge,
                mode,
                portuguese,
                onInput: edited,
                onApply: apply,
                onReprint: () => {
                    const now = printWorkspace();
                    shown = now.text;
                    kept = now.kept;
                    editor.setText(now.text);
                    editor.setError(null);
                },
                workspace,
                nameOf,
                option,
                importSources: () => importSources(vm, (en, pt) => (portuguese() ? pt : en)),
                spriteName: () => (vm.editingTarget ? vm.editingTarget.getName() : 'code')
            });
        }
        if (editor.element.parentNode !== host) {
            editor.mount(host);
            context = null;
        }
        editor.layout();
        refresh();
    };

    let interval = null;
    const start = () => {
        document.body.setAttribute('data-vs-text-code', mode());
        context = null;
        interval = setInterval(attach, 250);
        attach();
    };
    const stop = () => {
        apply();
        clearInterval(interval);
        clearTimeout(timer);
        document.body.removeAttribute('data-vs-text-code');
        if (editor) editor.element.remove();
    };

    addon.settings.addEventListener('change', () => {
        if (addon.self.disabled) return;
        apply();
        document.body.setAttribute('data-vs-text-code', mode());
        setIndent(Number(option('indentSize')) || 4);
        if (editor) editor.configure();
        context = null;
        attach();
    });
    addon.self.addEventListener('disabled', stop);
    addon.self.addEventListener('reenabled', start);
    start();
}
