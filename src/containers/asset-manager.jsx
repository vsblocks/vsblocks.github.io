import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import JSZip from 'jszip';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';
import VM from 'scratch-vm';

import AssetDetails, {formatBytes} from '../components/asset-manager/asset-details.jsx';
import AssetThumb from '../components/asset-manager/asset-thumb.jsx';
import styles from '../components/asset-manager/asset-manager.css';
import {collectAssets} from '../lib/asset-index';
import * as actions from '../lib/asset-actions';
import downloadBlob from '../lib/download-blob';
import translator from '../lib/vs-i18n';
import {setPendingSound} from '../lib/pending-sound';
import {activateTab, COSTUMES_TAB_INDEX, SOUNDS_TAB_INDEX} from '../reducers/editor-tab';

const VIEW_KEY = 'vs:asset-view';

const safeName = name => String(name).replace(/[\\/:*?"<>|]/g, '_') || 'asset';
const fileName = item => `${safeName(item.name)}.${item.format}`;

const readView = () => {
    try {
        return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list';
    } catch (e) {
        return 'list';
    }
};

const KIND_FILTERS = {
    all: () => true,
    costume: item => item.type === 'costume',
    backdrop: item => item.type === 'backdrop',
    sound: item => item.type === 'sound',
    unused: item => item.unused,
    duplicate: item => item.duplicate
};

const SORTERS = {
    project: null,
    name: (a, b) => a.name.localeCompare(b.name, void 0, {numeric: true}),
    size: (a, b) => b.bytes - a.bytes
};

class AssetManager extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['refresh', 'scheduleRefresh', 'handleKeyDown', 'handleSearch', 'handleSort',
            'toggleView', 'handleImportClick', 'handleImportChange', 'setImportInput', 'setDetails',
            'handleDragOver', 'handleDragLeave', 'handleDrop', 'handleOpen', 'handleRename',
            'handleDelete', 'handleDuplicate', 'handleDownload', 'handleCopyTo', 'handleUndo',
            'dismissNotice', 'handleShowSprite', 'handleBulkCopy']);
        this.state = Object.assign({
            kind: 'all',
            sprite: null,
            query: '',
            sort: 'project',
            view: readView(),
            selected: new Set(),
            notice: null,
            dragging: false
        }, collectAssets(props.vm.runtime));
    }
    componentDidMount () {
        this.props.vm.on('targetsUpdate', this.scheduleRefresh);
        this.props.vm.runtime.on('PROJECT_CHANGED', this.scheduleRefresh);
    }
    componentWillUnmount () {
        this.props.vm.removeListener('targetsUpdate', this.scheduleRefresh);
        this.props.vm.runtime.removeListener('PROJECT_CHANGED', this.scheduleRefresh);
        clearTimeout(this.refreshTimer);
    }
    // Running scripts update targets every frame, so don't rescan more than twice a second.
    scheduleRefresh () {
        if (this.refreshTimer) return;
        this.refreshTimer = setTimeout(this.refresh, 500);
    }
    refresh () {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
        this.setState(collectAssets(this.props.vm.runtime));
    }
    getVisible () {
        const {assets, kind, sprite, query, sort} = this.state;
        const needle = query.trim().toLowerCase();
        const visible = assets.filter(item =>
            KIND_FILTERS[kind](item) &&
            (!sprite || item.targetId === sprite) &&
            (!needle || `${item.name} ${item.targetName} ${item.format}`.toLowerCase().includes(needle)));
        return SORTERS[sort] ? visible.sort(SORTERS[sort]) : visible;
    }
    getSelected () {
        return this.state.assets.filter(item => this.state.selected.has(item.data));
    }
    select (item, event) {
        const selected = new Set(this.state.selected);
        if (event.shiftKey && this.anchor) {
            const visible = this.getVisible();
            const from = visible.findIndex(other => other.data === this.anchor);
            const to = visible.findIndex(other => other.data === item.data);
            if (from !== -1) {
                for (const other of visible.slice(Math.min(from, to), Math.max(from, to) + 1)) {
                    selected.add(other.data);
                }
            }
        } else if (event.ctrlKey || event.metaKey) {
            if (selected.has(item.data)) selected.delete(item.data);
            else selected.add(item.data);
            this.anchor = item.data;
        } else {
            selected.clear();
            selected.add(item.data);
            this.anchor = item.data;
        }
        this.setState({selected});
    }
    setFilter (changes) {
        this.setState(Object.assign({selected: new Set()}, changes));
    }
    handleKeyDown (e) {
        if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
        // Enter on a button must press that button.
        if (e.target.tagName === 'BUTTON' && e.key === 'Enter') return;
        const visible = this.getVisible();
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!visible.length) return;
            const current = visible.findIndex(item => item.data === this.anchor);
            const step = e.key === 'ArrowDown' ? 1 : -1;
            const next = visible[Math.max(0, Math.min(visible.length - 1, current + step))];
            this.select(next, {});
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            this.setState({selected: new Set(visible.map(item => item.data))});
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            this.handleDelete();
        } else if (e.key === 'F2' && this.details) {
            e.preventDefault();
            this.details.focusName();
        } else if (e.key === 'Enter') {
            const selected = this.getSelected();
            if (selected.length === 1) this.handleOpen(selected[0]);
        } else if (e.key === 'Escape') {
            this.setState({selected: new Set()});
        }
    }
    handleOpen (item) {
        const {vm} = this.props;
        const target = vm.runtime.getTargetById(item.targetId);
        if (!target) return;
        vm.setEditingTarget(target.id);
        if (item.type === 'sound') {
            setPendingSound(target.getSounds().indexOf(item.data));
            this.props.onActivateTab(SOUNDS_TAB_INDEX);
        } else {
            target.setCostume(target.getCostumes().indexOf(item.data));
            vm.emitTargetsUpdate();
            this.props.onActivateTab(COSTUMES_TAB_INDEX);
        }
    }
    handleRename (item, name) {
        actions.rename(this.props.vm, item, name);
        this.refresh();
    }
    handleDelete () {
        const items = this.getSelected();
        if (!items.length) return;
        const t = translator(this.props.locale);
        const result = actions.remove(this.props.vm, items);
        const parts = [];
        if (result.removed) {
            parts.push(result.removed === 1 ? t('1 file deleted.', '1 arquivo apagado.') :
                t(`${result.removed} files deleted.`, `${result.removed} arquivos apagados.`));
        }
        if (result.skipped) {
            parts.push(t('The last costume of a sprite was kept.',
                'A última fantasia de um ator foi mantida.'));
        }
        this.setState({
            selected: new Set(),
            notice: {text: parts.join(' '), undo: result.removed ? result.undo : null}
        });
        this.refresh();
    }
    handleUndo () {
        this.state.notice.undo();
        this.setState({notice: null});
        this.refresh();
    }
    dismissNotice () {
        this.setState({notice: null});
    }
    async handleCopyTo (targetId) {
        const items = this.getSelected();
        const t = translator(this.props.locale);
        try {
            await actions.copyTo(this.props.vm, items, targetId);
            const target = this.state.targets.find(other => other.id === targetId);
            if (target) {
                this.setState({notice: {text: t(`Copied to ${target.name}.`, `Copiado para ${target.name}.`)}});
            }
        } catch (e) {
            this.setState({notice: {text: t('Could not copy.', 'Não foi possível copiar.')}});
        }
        this.refresh();
    }
    handleBulkCopy (e) {
        if (e.target.value) this.handleCopyTo(e.target.value);
    }
    handleDuplicate () {
        this.handleCopyTo(null);
    }
    async handleDownload () {
        const items = this.getSelected();
        if (items.length === 1) {
            downloadBlob(fileName(items[0]), new Blob([items[0].data.asset.data]));
            return;
        }
        const zip = new JSZip();
        const used = new Set();
        for (const item of items) {
            const folder = safeName(item.targetName);
            let path = `${folder}/${fileName(item)}`;
            // a costume and a sound of one sprite can share name and format only by mistake
            for (let i = 2; used.has(path); i++) path = `${folder}/${safeName(item.name)} ${i}.${item.format}`;
            used.add(path);
            zip.file(path, item.data.asset.data);
        }
        downloadBlob('assets.zip', await zip.generateAsync({type: 'blob'}));
    }
    importTargetId () {
        return this.state.sprite || this.props.editingTarget;
    }
    async import (files) {
        const t = translator(this.props.locale);
        const result = await actions.importFiles(this.props.vm, files, this.importTargetId());
        let text = result.added === 1 ? t('1 file imported.', '1 arquivo importado.') :
            t(`${result.added} files imported.`, `${result.added} arquivos importados.`);
        if (result.failed.length) {
            text += ` ${t('Not imported:', 'Não importados:')} ${result.failed.join(', ')}`;
        }
        this.setState({notice: {text}, kind: 'all', query: ''});
        this.refresh();
    }
    setImportInput (input) {
        this.importInput = input;
    }
    setDetails (details) {
        this.details = details;
    }
    handleImportClick () {
        this.importInput.click();
    }
    handleImportChange (e) {
        const files = Array.from(e.target.files);
        e.target.value = '';
        if (files.length) this.import(files);
    }
    handleDragOver (e) {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        if (!this.state.dragging) this.setState({dragging: true});
    }
    handleDragLeave (e) {
        if (!e.currentTarget.contains(e.relatedTarget)) this.setState({dragging: false});
    }
    handleDrop (e) {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        this.setState({dragging: false});
        this.import(e.dataTransfer.files);
    }
    handleSearch (e) {
        this.setState({query: e.target.value});
    }
    handleSort (e) {
        this.setState({sort: e.target.value});
    }
    handleShowSprite (targetId) {
        this.props.vm.setEditingTarget(targetId);
        this.props.onActivateTab(0);
    }
    toggleView () {
        const view = this.state.view === 'list' ? 'grid' : 'list';
        try {
            localStorage.setItem(VIEW_KEY, view);
        } catch (e) {
            // the view just isn't remembered
        }
        this.setState({view});
    }
    renderFilter (key, label, count, active, onClick) {
        return (
            <button
                aria-pressed={active}
                className={classNames(styles.filter, {[styles.filterActive]: active})}
                key={key}
                onClick={onClick}
            >
                <span>{label}</span>
                <span className={styles.count}>{count}</span>
            </button>
        );
    }
    renderItem (item, t) {
        const selected = this.state.selected.has(item.data);
        const props = {
            'aria-selected': selected,
            'key': item.key,
            'role': 'option',
            'onClick': e => this.select(item, e),
            'onDoubleClick': () => this.handleOpen(item)
        };
        const thumb = <span className={styles.thumb}><AssetThumb item={item} /></span>;
        if (this.state.view === 'grid') {
            return (
                <div
                    {...props}
                    className={classNames(styles.card, {[styles.selected]: selected})}
                    title={`${item.name} (${item.targetName})`}
                >
                    {thumb}
                    <span className={styles.cell}>{item.name}</span>
                </div>
            );
        }
        return (
            <div
                {...props}
                className={classNames(styles.row, {[styles.selected]: selected})}
            >
                {thumb}
                <span className={styles.cell}>
                    {item.name}
                    {item.unused ? <span className={styles.tag}>{t('unused', 'sem uso')}</span> : null}
                </span>
                <span className={styles.cellMuted}>{item.targetName}</span>
                <span className={classNames(styles.number, styles.sizeColumn)}>{formatBytes(item.bytes)}</span>
            </div>
        );
    }
    render () {
        const t = translator(this.props.locale);
        const {assets, targets, kind, sprite, view, notice} = this.state;
        const visible = this.getVisible();
        const selected = this.getSelected();
        const importTarget = targets.find(target => target.id === this.importTargetId());
        const bytes = visible.reduce((sum, item) => sum + item.bytes, 0);
        const inSprite = sprite ? assets.filter(item => item.targetId === sprite) : assets;
        const kinds = [
            ['all', t('All files', 'Todos')],
            ['costume', t('Costumes', 'Fantasias')],
            ['backdrop', t('Backdrops', 'Cenários')],
            ['sound', t('Sounds', 'Sons')],
            ['unused', t('Not used in blocks', 'Sem uso nos blocos')],
            ['duplicate', t('Duplicates', 'Repetidos')]
        ];
        return (
            <div
                className={classNames(styles.root, {[styles.dragging]: this.state.dragging})}
                onDragLeave={this.handleDragLeave}
                onDragOver={this.handleDragOver}
                onDrop={this.handleDrop}
                onKeyDown={this.handleKeyDown}
            >
                <nav
                    aria-label={t('Filters', 'Filtros')}
                    className={styles.sidebar}
                >
                    <h2 className={styles.heading}>{t('Assets', 'Assets')}</h2>
                    {kinds.map(([key, label]) => this.renderFilter(
                        key, label, inSprite.filter(KIND_FILTERS[key]).length, kind === key,
                        () => this.setFilter({kind: key})))}
                    <h2 className={styles.heading}>{t('Sprites', 'Atores')}</h2>
                    {this.renderFilter('every', t('Whole project', 'Projeto inteiro'), assets.length, !sprite,
                        () => this.setFilter({sprite: null}))}
                    {targets.map(target => this.renderFilter(
                        target.id, target.name,
                        assets.filter(item => item.targetId === target.id).length,
                        sprite === target.id,
                        () => this.setFilter({sprite: target.id})))}
                </nav>
                <div className={styles.main}>
                    <div className={styles.toolbar}>
                        <input
                            aria-label={t('Search assets', 'Buscar assets')}
                            className={styles.search}
                            placeholder={t('Search', 'Buscar')}
                            type="search"
                            value={this.state.query}
                            onChange={this.handleSearch}
                        />
                        <select
                            aria-label={t('Sort by', 'Ordenar por')}
                            className={styles.input}
                            value={this.state.sort}
                            onChange={this.handleSort}
                        >
                            <option value="project">{t('Project order', 'Ordem do projeto')}</option>
                            <option value="name">{t('Name', 'Nome')}</option>
                            <option value="size">{t('Largest first', 'Maiores primeiro')}</option>
                        </select>
                        <button
                            className={styles.button}
                            onClick={this.toggleView}
                        >
                            {view === 'list' ? t('Grid', 'Grade') : t('List', 'Lista')}
                        </button>
                        <button
                            className={styles.primary}
                            title={importTarget ? t(`Import into ${importTarget.name}`,
                                `Importar para ${importTarget.name}`) : null}
                            onClick={this.handleImportClick}
                        >
                            {t('Import', 'Importar')}
                        </button>
                        <input
                            multiple
                            accept={actions.acceptedImports}
                            ref={this.setImportInput}
                            style={{display: 'none'}}
                            type="file"
                            onChange={this.handleImportChange}
                        />
                    </div>
                    <div
                        aria-label={t('Files', 'Arquivos')}
                        aria-multiselectable="true"
                        className={styles.scroll}
                        role="listbox"
                        tabIndex="0"
                    >
                        {visible.length && view === 'list' ? (
                            <div className={styles.head}>
                                <span />
                                <span>{t('Name', 'Nome')}</span>
                                <span>{t('Sprite', 'Ator')}</span>
                                <span className={classNames(styles.number, styles.sizeColumn)}>
                                    {t('Size', 'Tamanho')}
                                </span>
                            </div>
                        ) : null}
                        {visible.length ? (
                            <div className={view === 'grid' ? styles.grid : null}>
                                {visible.map(item => this.renderItem(item, t))}
                            </div>
                        ) : (
                            <p className={styles.empty}>
                                {t('Nothing here.', 'Nada por aqui.')}
                                <br />
                                {t('Change the filters, or drop image and audio files to import them.',
                                    'Mude os filtros ou solte imagens e áudios aqui para importar.')}
                            </p>
                        )}
                    </div>
                    <div
                        aria-live="polite"
                        className={styles.notice}
                    >
                        <span>
                            {notice ? notice.text : `${visible.length} ${visible.length === 1 ?
                                t('file', 'arquivo') : t('files', 'arquivos')}, ${formatBytes(bytes)}`}
                        </span>
                        {notice ? (
                            <span>
                                {notice.undo ? (
                                    <button
                                        className={styles.link}
                                        onClick={this.handleUndo}
                                    >
                                        {t('Undo', 'Desfazer')}
                                    </button>
                                ) : null}
                                {' '}
                                <button
                                    aria-label={t('Dismiss', 'Dispensar')}
                                    className={styles.link}
                                    onClick={this.dismissNotice}
                                >
                                    {'×'}
                                </button>
                            </span>
                        ) : null}
                    </div>
                </div>
                {selected.length === 1 ? (
                    <AssetDetails
                        costumeCount={assets.filter(item =>
                            item.targetId === selected[0].targetId && item.type !== 'sound').length}
                        item={selected[0]}
                        ref={this.setDetails}
                        t={t}
                        targets={targets}
                        vm={this.props.vm}
                        onCopyTo={this.handleCopyTo}
                        onDelete={this.handleDelete}
                        onDownload={this.handleDownload}
                        onDuplicate={this.handleDuplicate}
                        onOpen={this.handleOpen}
                        onRename={this.handleRename}
                        onShowSprite={this.handleShowSprite}
                    />
                ) : null}
                {selected.length > 1 ? (
                    <aside className={styles.details}>
                        <p className={styles.hint}>
                            {t(`${selected.length} files selected`, `${selected.length} arquivos selecionados`)}
                            <br />
                            {formatBytes(selected.reduce((sum, item) => sum + item.bytes, 0))}
                        </p>
                        <div className={styles.actions}>
                            <select
                                aria-label={t('Copy to sprite', 'Copiar para outro ator')}
                                className={styles.input}
                                value=""
                                onChange={this.handleBulkCopy}
                            >
                                <option value="">{t('Copy to…', 'Copiar para…')}</option>
                                {targets.map(target => (
                                    <option
                                        key={target.id}
                                        value={target.id}
                                    >
                                        {target.name}
                                    </option>
                                ))}
                            </select>
                            <button
                                className={styles.button}
                                onClick={this.handleDownload}
                            >
                                {t('Download as ZIP', 'Baixar em ZIP')}
                            </button>
                            <button
                                className={styles.danger}
                                onClick={this.handleDelete}
                            >
                                {t('Delete', 'Apagar')}
                            </button>
                        </div>
                    </aside>
                ) : null}
            </div>
        );
    }
}

AssetManager.propTypes = {
    editingTarget: PropTypes.string,
    locale: PropTypes.string,
    onActivateTab: PropTypes.func.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

export default connect(
    state => ({
        editingTarget: state.scratchGui.targets.editingTarget,
        locale: state.locales.locale
    }),
    dispatch => ({
        onActivateTab: index => dispatch(activateTab(index))
    })
)(AssetManager);
