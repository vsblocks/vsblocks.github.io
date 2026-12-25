// What the status bar and quick open read from the project.
const TABS_KEY = 'codeEditorTabbing';

const getTabs = target => {
    const saved = target.extensionStorage && target.extensionStorage[TABS_KEY];
    const tabs = saved && Array.isArray(saved.tabs) ? saved.tabs : [];
    return {
        tabs: tabs.filter(tab => tab && tab.id && tab.name),
        selected: saved && saved.selected
    };
};

const getSprites = runtime => runtime.targets.filter(target => target.isOriginal);

// Scripts on the workspace, not counting loose reporters' shadows.
const countScripts = target => target.blocks.getScripts().length;

// Only the repository and branch are read; the token is left alone.
const getRepository = () => {
    try {
        const config = JSON.parse(localStorage.getItem('git-tab:config')) || {};
        return config.repo ? {repo: config.repo, branch: config.branch || 'main'} : null;
    } catch (e) {
        return null;
    }
};

export {
    countScripts,
    getRepository,
    getSprites,
    getTabs
};
