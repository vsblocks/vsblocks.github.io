import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import localforage from 'localforage';
import PropTypes from 'prop-types';
import React from 'react';
import {injectIntl, intlShape} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import translator from '../../lib/vs-i18n';
import styles from './extension-browser.css';

import bluetoothIcon from '../library-item/bluetooth.svg';
import internetIcon from '../library-item/internet-connection.svg';
import starFilled from '../library-item/favorite/filled.svg';
import starOutline from '../library-item/favorite/outline.svg';
import deleteIcon from '../library-item/delete/filled.svg';

const FAVORITES_KEY = 'pm:favorited_extensions';
const VIEW_KEY = 'vs:extension-view';

// Tags that say where an extension comes from. Picking two of them shows both.
const SOURCE_TAGS = ['vsblocks', 'penguinmod', 'turbowarp', 'scratch'];

const readView = () => {
    try {
        return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
    } catch (e) {
        return 'grid';
    }
};

const lowerTags = item => (item.tags || []).map(tag => tag.toLowerCase());

const originOf = url => {
    try {
        return new URL(url).origin;
    } catch (e) {
        return url;
    }
};

class ExtensionBrowser extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['handleSearch', 'handleSearchKeyDown', 'toggleView', 'clearFilters',
            'handleCustom']);
        this.state = {
            query: '',
            tags: [],
            scope: 'all',
            view: readView(),
            favorites: []
        };
    }
    componentDidMount () {
        this.mounted = true;
        this.loadFavorites();
    }
    componentWillUnmount () {
        this.mounted = false;
    }
    async loadFavorites () {
        const favorites = (await localforage.getItem(FAVORITES_KEY)) || [];
        if (this.mounted) this.setState({favorites});
    }
    // Favorites hold extension ids (strings) and saved custom extensions (objects).
    async updateFavorites (change) {
        const favorites = change((await localforage.getItem(FAVORITES_KEY)) || []);
        await localforage.setItem(FAVORITES_KEY, favorites);
        if (this.mounted) this.setState({favorites});
    }
    text (value) {
        if (value && value.props && value.props.id) return this.props.intl.formatMessage(value.props);
        return typeof value === 'string' ? value : '';
    }
    getAllItems () {
        const {favorites} = this.state;
        const custom = favorites
            .filter(item => item && typeof item === 'object')
            .map(item => Object.assign({}, item, {custom: true, deletable: true}));
        const builtIn = this.props.data.filter(item => item.extensionId !== '' && !item.hidden);
        const favorited = builtIn.filter(item => favorites.includes(item.extensionId));
        const others = builtIn.filter(item => !favorites.includes(item.extensionId));
        return [...custom, ...favorited, ...others];
    }
    isAdded (item) {
        return Boolean(item.extensionId) && this.props.isAdded(item.extensionId);
    }
    isFavorite (item) {
        return item.custom || this.state.favorites.includes(item.extensionId);
    }
    matches (item, tags, scope) {
        if (scope === 'added' && !this.isAdded(item)) return false;
        if (scope === 'favorites' && !this.isFavorite(item)) return false;
        const itemTags = lowerTags(item);
        const sources = tags.filter(tag => SOURCE_TAGS.includes(tag));
        if (sources.length && !sources.some(tag => itemTags.includes(tag))) return false;
        if (!tags.filter(tag => !SOURCE_TAGS.includes(tag)).every(tag => itemTags.includes(tag))) return false;
        const query = this.state.query.trim().toLowerCase();
        if (!query) return true;
        return [this.text(item.name), this.text(item.description), item.extensionId, ...itemTags]
            .some(value => String(value || '').toLowerCase()
                .includes(query));
    }
    select (item, event) {
        if (item.disabled) return;
        if (item.href) {
            window.open(item.href);
            return;
        }
        // shift keeps the window open to add several extensions in a row
        if (!event.shiftKey) this.props.onRequestClose();
        this.props.onItemSelected(item);
    }
    handleCustom () {
        this.props.onRequestClose();
        this.props.onItemSelected({extensionId: ''});
    }
    handleSearch (e) {
        this.setState({query: e.target.value});
    }
    handleSearchKeyDown (e) {
        if (e.key !== 'Enter') return;
        const first = this.getAllItems().find(item =>
            !item.disabled && this.matches(item, this.state.tags, this.state.scope));
        if (first && this.state.query.trim()) this.select(first, e);
    }
    toggleTag (tag) {
        const {tags} = this.state;
        this.setState({tags: tags.includes(tag) ? tags.filter(other => other !== tag) : [...tags, tag]});
    }
    toggleView () {
        const view = this.state.view === 'grid' ? 'list' : 'grid';
        try {
            localStorage.setItem(VIEW_KEY, view);
        } catch (e) {
            // the view just isn't remembered
        }
        this.setState({view});
    }
    clearFilters () {
        this.setState({query: '', tags: [], scope: 'all'});
    }
    renderCredits (item, t) {
        const credit = (label, value) => (value ? (
            <span
                className={styles.credit}
                key={label}
            >
                {label} <strong>{value}</strong>
            </span>
        ) : null);
        const custom = item.custom && (item.extensionId.startsWith('data:') ? (
            <span className={styles.credit}>
                {item._unsandboxed ?
                    t('From a file, unsandboxed', 'De um arquivo, sem sandbox') :
                    t('From a file, sandboxed', 'De um arquivo, com sandbox')}
                {' '}
                <a
                    download="extension.js"
                    href={item.extensionId}
                    onClick={e => e.stopPropagation()}
                >
                    {t('Download code', 'Baixar código')}
                </a>
            </span>
        ) : (
            <a
                className={styles.credit}
                href={item.extensionId}
                rel="noopener noreferrer"
                target="_blank"
                onClick={e => e.stopPropagation()}
            >
                {originOf(item.extensionId)}
            </a>
        ));
        return (
            <div className={styles.meta}>
                {custom}
                {credit(t('By', 'Por'), item.extDeveloper)}
                {credit(t('For TurboWarp by', 'Para o TurboWarp por'), item.twDeveloper)}
                {credit(t('With', 'Com'), item.collaborator)}
                {credit(t('Submitted by', 'Enviado por'), item.eventSubmittor)}
                {credit(t('Credits', 'Créditos'), item.credits)}
                {(item.extraLabels || []).map(label => credit(label.name, label.value))}
                {item.bluetoothRequired || item.internetConnectionRequired ? (
                    <span className={styles.requires}>
                        {t('Needs', 'Precisa de')}
                        {item.bluetoothRequired ? <img
                            alt="Bluetooth"
                            src={bluetoothIcon}
                            title="Bluetooth"
                        /> : null}
                        {item.internetConnectionRequired ? <img
                            alt={t('Internet', 'Internet')}
                            src={internetIcon}
                            title={t('Internet connection', 'Conexão com a internet')}
                        /> : null}
                    </span>
                ) : null}
            </div>
        );
    }
    renderCard (item, t) {
        const added = this.isAdded(item);
        const favorite = this.state.favorites.includes(item.extensionId);
        const name = item.name;
        const label = favorite ?
            t('Remove from favorites', 'Tirar dos favoritos') :
            t('Add to favorites', 'Favoritar');
        return (
            <div
                className={classNames(styles.card, {[styles.disabled]: item.disabled})}
                key={item._id || item.extensionId || this.text(name)}
            >
                <button
                    aria-label={this.text(name)}
                    className={styles.cardButton}
                    disabled={item.disabled}
                    onClick={e => this.select(item, e)}
                />
                <div className={styles.banner}>
                    <img
                        alt=""
                        draggable={false}
                        loading="lazy"
                        src={item.rawURL}
                    />
                </div>
                <div className={styles.body}>
                    <div className={styles.titleRow}>
                        {item.insetIconURL ? (
                            <span
                                className={classNames(styles.inset, {[styles.insetTurbowarp]: item.twDeveloper})}
                                style={item.customInsetColor ? {backgroundColor: item.customInsetColor} : null}
                            >
                                <img
                                    alt=""
                                    draggable={false}
                                    loading="lazy"
                                    src={item.insetIconURL}
                                />
                            </span>
                        ) : null}
                        <span className={styles.name}>{name}</span>
                        {item.deletable ? (
                            <button
                                aria-label={t('Remove saved extension', 'Remover extensão salva')}
                                className={styles.iconButton}
                                title={t('Remove saved extension', 'Remover extensão salva')}
                                onClick={() => this.updateFavorites(list => list.filter(other => other._id !== item._id))}
                            >
                                <img
                                    alt=""
                                    className={styles.dim}
                                    src={deleteIcon}
                                />
                            </button>
                        ) : (item.extensionId ? (
                            <button
                                aria-label={label}
                                aria-pressed={favorite}
                                className={styles.iconButton}
                                title={label}
                                onClick={() => this.updateFavorites(list => (list.includes(item.extensionId) ?
                                    list.filter(other => other !== item.extensionId) :
                                    [...list, item.extensionId]))}
                            >
                                <img
                                    alt=""
                                    className={favorite ? null : styles.dim}
                                    src={favorite ? starFilled : starOutline}
                                />
                            </button>
                        ) : null)}
                    </div>
                    <div className={styles.description}>{item.description}</div>
                    {added ? <span className={styles.added}>{t('Added to project', 'No projeto')}</span> : null}
                    {item.disabled ? <span className={styles.added}>{t('Coming soon', 'Em breve')}</span> : null}
                    {this.renderCredits(item, t)}
                </div>
            </div>
        );
    }
    render () {
        const {intl, tags: tagList} = this.props;
        const {tags, scope, query, view} = this.state;
        const t = translator(intl.locale);
        const all = this.getAllItems();
        const visible = all.filter(item => this.matches(item, tags, scope));
        const filtering = query || tags.length || scope !== 'all';
        const scopes = [
            ['all', t('All', 'Todas'), all.length],
            ['added', t('In this project', 'No projeto'), all.filter(item => this.isAdded(item)).length],
            ['favorites', t('Favorites', 'Favoritas'), all.filter(item => this.isFavorite(item)).length]
        ];
        return (
            <Modal
                fullScreen
                contentLabel={this.props.title}
                id="extensionLibrary"
                onRequestClose={this.props.onRequestClose}
            >
                <div className={styles.layout}>
                    <div className={styles.sidebar}>
                        <input
                            autoFocus
                            aria-label={t('Search extensions', 'Buscar extensões')}
                            className={styles.search}
                            placeholder={t('Search extensions', 'Buscar extensões')}
                            type="search"
                            value={query}
                            onChange={this.handleSearch}
                            onKeyDown={this.handleSearchKeyDown}
                        />
                        <div className={styles.scroll}>
                            {scopes.map(([key, label, count]) => (
                                <button
                                    aria-pressed={scope === key}
                                    className={classNames(styles.scope, {[styles.scopeActive]: scope === key})}
                                    key={key}
                                    onClick={() => this.setState({scope: key})}
                                >
                                    <span>{label}</span>
                                    <span className={styles.count}>{count}</span>
                                </button>
                            ))}
                            <hr className={styles.divider} />
                            {tagList.map((tag, index) => {
                                if (tag.type === 'divider') {
                                    return (<hr
                                        className={styles.divider}
                                        key={index}
                                    />);
                                }
                                if (tag.type === 'title' || tag.type === 'custom') return null;
                                return (
                                    <label
                                        className={styles.tag}
                                        key={tag.tag}
                                    >
                                        <input
                                            checked={tags.includes(tag.tag)}
                                            type="checkbox"
                                            onChange={() => this.toggleTag(tag.tag)}
                                        />
                                        <span>{intl.formatMessage(tag.intlLabel)}</span>
                                        <span className={styles.count}>
                                            {all.filter(item => lowerTags(item).includes(tag.tag)).length}
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                        <button
                            className={styles.custom}
                            onClick={this.handleCustom}
                        >
                            {t('Load custom extension', 'Carregar extensão própria')}
                        </button>
                    </div>
                    <div className={styles.main}>
                        <div className={styles.toolbar}>
                            <span aria-live="polite">
                                {`${visible.length} ${visible.length === 1 ?
                                    t('extension', 'extensão') : t('extensions', 'extensões')}`}
                            </span>
                            {filtering ? (
                                <button
                                    className={styles.clear}
                                    onClick={this.clearFilters}
                                >
                                    {t('Clear filters', 'Limpar filtros')}
                                </button>
                            ) : null}
                            <span className={styles.spacer} />
                            <span className={styles.shiftHint}>
                                {t('Shift + click adds without closing', 'Shift + clique adiciona sem fechar')}
                            </span>
                            <button
                                className={styles.viewButton}
                                onClick={this.toggleView}
                            >
                                {view === 'grid' ? t('List', 'Lista') : t('Grid', 'Grade')}
                            </button>
                        </div>
                        <div
                            className={styles.results}
                            key={`${scope} ${tags.join()} ${query}`}
                        >
                            {visible.length ? (
                                <div className={view === 'grid' ? styles.grid : styles.list}>
                                    {visible.map(item => this.renderCard(item, t))}
                                </div>
                            ) : (
                                <p className={styles.empty}>
                                    {scope === 'added' && !query && !tags.length ?
                                        t('No extension has been added to this project yet.',
                                            'Nenhuma extensão foi adicionada a este projeto.') :
                                        t('No extension matches these filters.',
                                            'Nenhuma extensão combina com esses filtros.')}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </Modal>
        );
    }
}

ExtensionBrowser.propTypes = {
    data: PropTypes.array.isRequired,
    intl: intlShape.isRequired,
    isAdded: PropTypes.func.isRequired,
    onItemSelected: PropTypes.func.isRequired,
    onRequestClose: PropTypes.func.isRequired,
    tags: PropTypes.array.isRequired,
    title: PropTypes.string.isRequired
};

export default injectIntl(ExtensionBrowser);
