/*
 * Knowing that code was written with the Text Code addon, and in which style.
 * The mark lives in the tab storage of each sprite, which every save format keeps.
 */
import SettingsStore from '../addons/settings-store-singleton';

const KEY = 'codeEditorTabbing';
const STYLES = ['javascript', 'python'];
const NAMES = {javascript: 'JavaScript', python: 'Python'};

let textImport = null;

const styleOfTarget = target => {
    const storage = target && target.extensionStorage && target.extensionStorage[KEY];
    return storage && STYLES.includes(storage.textCode) ? storage.textCode : null;
};

export const styleOfProject = vm => {
    for (const target of [vm.editingTarget, ...vm.runtime.targets]) {
        const style = styleOfTarget(target);
        if (style) return style;
    }
    return null;
};

export const markTextCode = (vm, style) => {
    const target = vm.editingTarget;
    if (!target || styleOfTarget(target) === style) return;
    target.extensionStorage = target.extensionStorage || {};
    target.extensionStorage[KEY] = Object.assign({}, target.extensionStorage[KEY], {textCode: style});
    vm.runtime.emitProjectChanged();
};

export const isJsonScript = text => text.replace(/^\uFEFF/, '').trim()
    .startsWith('{');

export const styleOfScript = text => {
    try {
        const style = JSON.parse(text).textCode;
        return STYLES.includes(style) ? style : null;
    } catch (e) {
        return null;
    }
};

export const withTextCode = (json, target) => {
    const style = styleOfTarget(target);
    if (!style) return json;
    return `${JSON.stringify(Object.assign(JSON.parse(json), {textCode: style}), null, 2)}\n`;
};

// null when the text reads the same in both styles (a plain list of commands)
export const detectStyle = text => {
    const code = text.replace(/"(\\.|[^"\\\n])*"|'(\\.|[^'\\\n])*'/g, '""');
    if (/\{[ \t]*(\/\/.*)?$|^[ \t]*\}|;[ \t]*(\/\/.*)?$|^[ \t]*\/\//m.test(code)) return 'javascript';
    if (/:[ \t]*(#.*)?$|^[ \t]*#/m.test(code)) return 'python';
    return null;
};

/**
 * Code that uses pen.clear() and friends needs the built-in extension before it can become blocks.
 * @returns {boolean} true if some extension had to be added
 */
export const loadExtensionsOf = (vm, text) => {
    const code = text.replace(/"(\\.|[^"\\\n])*"|'(\\.|[^'\\\n])*'/g, '""');
    const manager = vm.extensionManager;
    let added = false;
    for (const match of code.matchAll(/(?<![\w.])([A-Za-z]\w*)\.[A-Za-z]/g)) {
        const id = match[1];
        if (manager.isBuiltinExtension(id) && !manager.isExtensionLoaded(id)) {
            manager.loadExtensionIdSync(id);
            added = true;
        }
    }
    return added;
};

/**
 * Show the code as text in the given style, asking first if Text Code is off.
 * @param {?string} style javascript, python or null to keep the chosen one
 * @param {object} [script] {target, tabId, text} of code still to be turned into blocks
 * @returns {boolean} false if the person kept Text Code off
 */
export const openAsText = (style, script) => {
    const enabled = SettingsStore.getAddonEnabled('text-code');
    if (!enabled) {
        const portuguese = /^pt/i.test(document.documentElement.lang || navigator.language);
        const named = style ? ` (${NAMES[style]})` : '';
        const question = portuguese ?
            `Este código foi feito com o Text Code${named}. Ativar o Text Code para abrir como texto?` :
            `This code was made with Text Code${named}. Turn Text Code on to open it as text?`;
        // eslint-disable-next-line no-alert
        if (!confirm(question)) return false;
    }
    if (script) textImport = script;
    // setStore (and not the single setters) is what tells the running addons
    const next = Object.assign({}, SettingsStore.getAddonStorage('text-code'), {enabled: true});
    if (style) next.style = style;
    SettingsStore.setStore({'text-code': next});
    SettingsStore.saveToLocalStorage();
    return true;
};

export const takeTextImport = vm => {
    const script = textImport;
    if (!script || vm.editingTarget !== script.target) return null;
    const storage = script.target.extensionStorage && script.target.extensionStorage[KEY];
    if (!storage || storage.selected !== script.tabId) return null;
    textImport = null;
    return script.text;
};
