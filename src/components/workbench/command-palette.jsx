import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import ReactDOM from 'react-dom';

import {getSprites, getTabs} from './workbench-index';
import styles from './workbench.css';

// Ranks "tab1" against "Sprite1 / Tab 1.sbscript": substrings first, then letters in order.
const score = (query, text) => {
    const needle = query.toLowerCase().replace(/\s+/g, '');
    const hay = text.toLowerCase().replace(/\s+/g, '');
    if (!needle) return 1;
    const at = hay.indexOf(needle);
    if (at !== -1) return 1000 - at;
    let position = 0;
    for (const letter of needle) {
        position = hay.indexOf(letter, position) + 1;
        if (!position) return 0;
    }
    return 500 - position;
};

// A leading ">" lists commands, as in VS Code; without it, sprites and files.
class CommandPalette extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['handleChange', 'handleKeyDown', 'handleBackdrop', 'setList']);
        this.state = {query: props.initialQuery, active: 0};
    }
    componentDidMount () {
        this.previousFocus = document.activeElement;
    }
    componentDidUpdate () {
        const option = this.list && this.list.children[this.state.active];
        if (option && option.scrollIntoView) option.scrollIntoView({block: 'nearest'});
    }
    getFiles () {
        const {vm, t, onOpenTab, onOpenSprite, onOpenCostume, onOpenSound} = this.props;
        const files = [];
        const sprites = getSprites(vm.runtime);
        for (const target of sprites) {
            const sprite = target.getName();
            for (const tab of getTabs(target).tabs) {
                files.push({
                    label: `${sprite} / ${tab.name}.sbscript`,
                    detail: t('Scripts', 'Scripts'),
                    run: () => onOpenTab(target.id, tab.id)
                });
            }
            files.push({
                label: sprite,
                detail: target.isStage ? t('Stage', 'Palco') : t('Sprite', 'Ator'),
                run: () => onOpenSprite(target.id)
            });
        }
        for (const target of sprites) {
            const sprite = target.getName();
            target.getCostumes().forEach(costume => files.push({
                label: `${sprite} / ${costume.name}.${costume.dataFormat}`,
                detail: target.isStage ? t('Backdrop', 'Cenário') : t('Costume', 'Fantasia'),
                run: () => onOpenCostume(target.id, costume)
            }));
            target.getSounds().forEach(sound => files.push({
                label: `${sprite} / ${sound.name}.${sound.dataFormat}`,
                detail: t('Sound', 'Som'),
                run: () => onOpenSound(target.id, sound)
            }));
        }
        return files;
    }
    getResults () {
        const {query} = this.state;
        const commands = query.startsWith('>');
        const needle = commands ? query.slice(1) : query;
        return (commands ? this.props.commands : this.getFiles())
            .map((item, index) => ({item, index, rank: score(needle, item.label)}))
            .filter(entry => entry.rank > 0)
            .sort((a, b) => b.rank - a.rank || a.index - b.index)
            .slice(0, 80)
            .map(entry => entry.item);
    }
    close (restoreFocus) {
        if (restoreFocus && this.previousFocus && this.previousFocus.focus) this.previousFocus.focus();
        this.props.onClose();
    }
    run (item) {
        this.close(false);
        item.run();
    }
    setList (list) {
        this.list = list;
    }
    handleChange (e) {
        this.setState({query: e.target.value, active: 0});
    }
    handleKeyDown (e) {
        const results = this.getResults();
        // keep the editor's own shortcuts from acting on what is typed here
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            this.close(true);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            if (results.length) {
                this.setState({active: (this.state.active + step + results.length) % results.length});
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (results[this.state.active]) this.run(results[this.state.active]);
        } else if (e.key === 'Tab') {
            e.preventDefault();
        }
    }
    handleBackdrop (e) {
        if (e.target === e.currentTarget) this.close(true);
    }
    render () {
        const {t} = this.props;
        const results = this.getResults();
        return ReactDOM.createPortal((
            <div
                className={styles.backdrop}
                onMouseDown={this.handleBackdrop}
            >
                <div
                    aria-label={t('Command palette', 'Paleta de comandos')}
                    className={styles.palette}
                    role="dialog"
                >
                    <input
                        autoFocus
                        aria-label={t('Search files, or type > for commands',
                            'Busque arquivos, ou digite > para comandos')}
                        className={styles.input}
                        placeholder={t('Search files, or type > for commands',
                            'Busque arquivos, ou digite > para comandos')}
                        spellCheck="false"
                        value={this.state.query}
                        onChange={this.handleChange}
                        onKeyDown={this.handleKeyDown}
                    />
                    {results.length ? (
                        <ul
                            className={styles.list}
                            ref={this.setList}
                            role="listbox"
                        >
                            {results.map((item, index) => (
                                <li
                                    aria-selected={index === this.state.active}
                                    className={index === this.state.active ? styles.optionActive : styles.option}
                                    key={`${index} ${item.label}`}
                                    role="option"
                                    onClick={() => this.run(item)}
                                    onMouseMove={() => index !== this.state.active && this.setState({active: index})}
                                >
                                    <span className={styles.label}>{item.label}</span>
                                    <span className={styles.detail}>{item.detail}</span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className={styles.empty}>{t('Nothing found', 'Nada encontrado')}</div>
                    )}
                </div>
            </div>
        ), document.body);
    }
}

CommandPalette.propTypes = {
    commands: PropTypes.array.isRequired,
    initialQuery: PropTypes.string.isRequired,
    onClose: PropTypes.func.isRequired,
    onOpenCostume: PropTypes.func.isRequired,
    onOpenSound: PropTypes.func.isRequired,
    onOpenSprite: PropTypes.func.isRequired,
    onOpenTab: PropTypes.func.isRequired,
    t: PropTypes.func.isRequired,
    vm: PropTypes.object.isRequired
};

export default CommandPalette;
