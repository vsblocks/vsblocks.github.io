import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import CommandPalette from '../components/workbench/command-palette.jsx';
import StatusBar from '../components/workbench/status-bar.jsx';
import SB3Downloader from './sb3-downloader.jsx';
import translator from '../lib/vs-i18n';
import {setPendingSound} from '../lib/pending-sound';
import {openAsText, styleOfProject} from '../lib/text-code-project';
import {installBlockImports} from '../lib/block-imports';
import {
    activateTab,
    ASSETS_TAB_INDEX,
    BLOCKS_TAB_INDEX,
    COSTUMES_TAB_INDEX,
    GIT_TAB_INDEX,
    SOUNDS_TAB_INDEX
} from '../reducers/editor-tab';
import {openExtensionLibrary} from '../reducers/modals';

// The status bar and the command palette, with the shortcuts that open it.
class Workbench extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleProjectLoaded','handleKeyDown', 'closePalette', 'openCommands', 'openFiles', 'openGit',
            'openTab', 'openSprite', 'openCostume', 'openSound']);
        this.state = {palette: null};
    }
    componentDidMount () {
        window.addEventListener('keydown', this.handleKeyDown, true);
        window.addEventListener('vs:open-commands', this.openCommands);
        this.props.vm.runtime.on('PROJECT_LOADED', this.handleProjectLoaded);
        this.uninstallImports = installBlockImports(this.props.vm);
    }
    componentWillUnmount () {
        window.removeEventListener('keydown', this.handleKeyDown, true);
        window.removeEventListener('vs:open-commands', this.openCommands);
        this.props.vm.runtime.off('PROJECT_LOADED', this.handleProjectLoaded);
        clearTimeout(this.textCodeTimer);
        this.uninstallImports();
    }
    handleProjectLoaded () {
        clearTimeout(this.textCodeTimer);
        // wait for the loading screen to go away before asking anything
        this.textCodeTimer = setTimeout(() => {
            const style = styleOfProject(this.props.vm);
            if (style) openAsText(style);
        }, 700);
    }
    handleKeyDown (e) {
        const key = String(e.key).toLowerCase();
        const commands = (key === 'p' && (e.ctrlKey || e.metaKey) && e.shiftKey) || key === 'f1';
        const files = key === 'p' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
        if (!commands && !files) return;
        // not over a modal such as the extension library
        if (!this.state.palette && document.querySelector('.ReactModalPortal .ReactModal__Content')) return;
        e.preventDefault();
        e.stopPropagation();
        if (commands) this.openCommands();
        else this.openFiles();
    }
    openCommands () {
        // Whatever editor is showing may add its own commands, asked while it still has the focus.
        const extra = {commands: [], focused: false};
        window.dispatchEvent(new CustomEvent('vs:commands', {detail: extra}));
        this.setState({palette: '>', extra});
    }
    openFiles () {
        this.setState({palette: ''});
    }
    closePalette () {
        this.setState({palette: null});
    }
    openGit () {
        this.props.onActivateTab(GIT_TAB_INDEX);
    }
    openSprite (targetId) {
        this.props.vm.setEditingTarget(targetId);
        this.props.onActivateTab(BLOCKS_TAB_INDEX);
    }
    openTab (targetId, tabId) {
        this.openSprite(targetId);
        // the tabs addon switches once the workspace shows that sprite
        setTimeout(() => window.dispatchEvent(new CustomEvent('vs:open-tab', {detail: tabId})), 50);
    }
    openCostume (targetId, costume) {
        const {vm} = this.props;
        vm.setEditingTarget(targetId);
        const target = vm.runtime.getTargetById(targetId);
        target.setCostume(target.getCostumes().indexOf(costume));
        vm.emitTargetsUpdate();
        this.props.onActivateTab(COSTUMES_TAB_INDEX);
    }
    openSound (targetId, sound) {
        const {vm} = this.props;
        vm.setEditingTarget(targetId);
        setPendingSound(vm.runtime.getTargetById(targetId).getSounds()
            .indexOf(sound));
        // remount the sound editor if it is already showing
        this.props.onActivateTab(BLOCKS_TAB_INDEX);
        this.props.onActivateTab(SOUNDS_TAB_INDEX);
    }
    getAllCommands (t, downloadProject, extended) {
        const own = this.getCommands(t, downloadProject, extended);
        const {extra} = this.state;
        if (!extra) return own;
        return extra.focused ? extra.commands.concat(own) : own.concat(extra.commands);
    }
    getCommands (t, downloadProject, extended) {
        const {vm, onActivateTab} = this.props;
        const command = (label, run, detail) => ({label, run, detail});
        return [
            command(t('Save project to computer (.pmp)', 'Salvar projeto no computador (.pmp)'),
                downloadProject),
            command(t('Save with .sbscript', 'Salvar com .sbscript'), extended.saveWithSbscript),
            command(t('Open file from computer', 'Abrir arquivo do computador'),
                this.props.onStartSelectingFileUpload),
            command(t('Add extension', 'Adicionar extensão'), this.props.onOpenExtensions),
            command(t('Show code', 'Mostrar código'), () => onActivateTab(BLOCKS_TAB_INDEX)),
            command(t('Show costumes', 'Mostrar fantasias'), () => onActivateTab(COSTUMES_TAB_INDEX)),
            command(t('Show sounds', 'Mostrar sons'), () => onActivateTab(SOUNDS_TAB_INDEX)),
            command(t('Show Git', 'Mostrar Git'), () => onActivateTab(GIT_TAB_INDEX)),
            command(t('Manage assets', 'Gerenciar assets'), () => onActivateTab(ASSETS_TAB_INDEX)),
            command(t('Switch light/dark theme', 'Alternar tema claro/escuro'), this.props.onClickTheme),
            command(t('Run project (green flag)', 'Executar projeto (bandeira verde)'), () => vm.greenFlag()),
            command(t('Stop project', 'Parar projeto'), () => vm.stopAll()),
            command(t('Go to sprite or file', 'Ir para ator ou arquivo'),
                () => setTimeout(this.openFiles), 'Ctrl+P')
        ].filter(item => item.run);
    }
    render () {
        const t = translator(this.props.locale);
        return (
            <React.Fragment>
                <StatusBar
                    vm={this.props.vm}
                    onCommands={this.openCommands}
                    onOpenGit={this.openGit}
                    onQuickOpen={this.openFiles}
                />
                <SB3Downloader>{(_className, downloadProject, extended) => (
                    this.state.palette === null ? null : (
                        <CommandPalette
                            commands={this.getAllCommands(t, downloadProject, extended)}
                            initialQuery={this.state.palette}
                            key={this.state.palette}
                            t={t}
                            vm={this.props.vm}
                            onClose={this.closePalette}
                            onOpenCostume={this.openCostume}
                            onOpenSound={this.openSound}
                            onOpenSprite={this.openSprite}
                            onOpenTab={this.openTab}
                        />
                    )
                )}</SB3Downloader>
            </React.Fragment>
        );
    }
}

Workbench.propTypes = {
    locale: PropTypes.string,
    onActivateTab: PropTypes.func.isRequired,
    onClickTheme: PropTypes.func,
    onOpenExtensions: PropTypes.func.isRequired,
    onStartSelectingFileUpload: PropTypes.func,
    vm: PropTypes.object.isRequired
};

export default connect(
    state => ({locale: state.locales.locale}),
    dispatch => ({
        onActivateTab: index => dispatch(activateTab(index)),
        onOpenExtensions: () => dispatch(openExtensionLibrary())
    })
)(Workbench);
