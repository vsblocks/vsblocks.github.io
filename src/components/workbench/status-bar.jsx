import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import {countScripts, getRepository, getTabs} from './workbench-index';
import translator from '../../lib/vs-i18n';
import styles from './workbench.css';

class StatusBar extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['scheduleUpdate', 'update']);
        this.state = this.read();
    }
    componentDidMount () {
        const {vm} = this.props;
        vm.on('targetsUpdate', this.scheduleUpdate);
        vm.on('workspaceUpdate', this.scheduleUpdate);
        vm.runtime.on('PROJECT_CHANGED', this.scheduleUpdate);
        // tabs and the git settings change without any event
        this.interval = setInterval(this.update, 1500);
    }
    componentWillUnmount () {
        const {vm} = this.props;
        vm.removeListener('targetsUpdate', this.scheduleUpdate);
        vm.removeListener('workspaceUpdate', this.scheduleUpdate);
        vm.runtime.removeListener('PROJECT_CHANGED', this.scheduleUpdate);
        clearInterval(this.interval);
        clearTimeout(this.timeout);
    }
    scheduleUpdate () {
        if (this.timeout) return;
        this.timeout = setTimeout(this.update, 250);
    }
    read () {
        const target = this.props.vm.editingTarget;
        const repository = getRepository();
        const {tabs, selected} = target ? getTabs(target) : {tabs: []};
        const tab = tabs.find(other => other.id === selected);
        return {
            sprite: target ? target.getName() : '',
            tab: tab ? `${tab.name}.sbscript` : '',
            scripts: target ? countScripts(target) : 0,
            repository: repository ? `${repository.repo} (${repository.branch})` : ''
        };
    }
    update () {
        clearTimeout(this.timeout);
        this.timeout = null;
        const next = this.read();
        if (Object.keys(next).some(key => next[key] !== this.state[key])) this.setState(next);
    }
    render () {
        const t = translator(this.props.locale);
        const {sprite, tab, scripts, repository} = this.state;
        return (
            <footer className={styles.status}>
                <button
                    className={styles.item}
                    title={t('Open the Git panel', 'Abrir o painel do Git')}
                    onClick={this.props.onOpenGit}
                >
                    <svg
                        aria-hidden="true"
                        height="12"
                        viewBox="0 0 16 16"
                        width="12"
                    >
                        <path
                            d="M4 2a2 2 0 0 1 .75 3.85v4.3a2 2 0 1 1-1.5 0v-4.3A2 2 0 0 1 4 2zm8 0a2 2 0 0 1 .75 3.85V7c0 1.5-1 2.500-2.500 2.500H8a2 2 0 0 0-1.6.8 3 3 0 0 1 1.6-2.3h2.250c.7 0 1-.3 1-1V5.850A2 2 0 0 1 12 2z"
                            fill="currentColor"
                        />
                    </svg>
                    <span className={styles.text}>{repository || t('No repository', 'Sem repositório')}</span>
                </button>
                <button
                    className={styles.item}
                    title={t('Go to sprite or file (Ctrl+P)', 'Ir para ator ou arquivo (Ctrl+P)')}
                    onClick={this.props.onQuickOpen}
                >
                    <span className={styles.text}>{tab ? `${sprite} / ${tab}` : sprite}</span>
                </button>
                <span className={styles.item}>
                    {`${scripts} ${scripts === 1 ? 'script' : 'scripts'}`}
                </span>
                <span className={styles.spacer} />
                {this.props.projectChanged ? (
                    <span className={styles.item}>
                        {t('File not saved', 'Arquivo não salvo')}
                    </span>
                ) : null}
                <button
                    className={styles.item}
                    title="Ctrl+Shift+P"
                    onClick={this.props.onCommands}
                >
                    {t('Commands', 'Comandos')}
                </button>
            </footer>
        );
    }
}

StatusBar.propTypes = {
    locale: PropTypes.string,
    onCommands: PropTypes.func.isRequired,
    onOpenGit: PropTypes.func.isRequired,
    onQuickOpen: PropTypes.func.isRequired,
    projectChanged: PropTypes.bool,
    vm: PropTypes.object.isRequired
};

export default connect(state => ({
    locale: state.locales.locale,
    projectChanged: state.scratchGui.projectChanged
}))(StatusBar);
