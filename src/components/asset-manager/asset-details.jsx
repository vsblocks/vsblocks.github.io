import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';

import {getImageUrl} from './asset-thumb.jsx';
import styles from './asset-manager.css';

const formatBytes = bytes => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

class AssetDetails extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['handleNameChange', 'handleNameKeyDown', 'commitName', 'handleImageLoad',
            'togglePlay', 'setCanvas', 'setNameInput', 'handleCopyTo']);
        this.state = {name: props.item.name, size: null, playing: false};
    }
    componentDidMount () {
        this.drawWave();
    }
    componentDidUpdate (prevProps) {
        if (prevProps.item.data !== this.props.item.data || prevProps.item.name !== this.props.item.name) {
            if (prevProps.item.data !== this.props.item.data) this.stop(prevProps.item);
            this.setState({name: this.props.item.name, size: null, playing: false}); // eslint-disable-line
        }
        this.drawWave();
    }
    componentWillUnmount () {
        this.stop(this.props.item);
    }
    getSoundBank (item) {
        const target = this.props.vm.runtime.getTargetById(item.targetId);
        const bank = target && target.sprite.soundBank;
        return bank && bank.soundPlayers[item.data.soundId] ? {target, bank} : null;
    }
    stop (item) {
        if (item.type !== 'sound') return;
        const sound = this.getSoundBank(item);
        this.playId = null;
        if (sound) sound.bank.stop(sound.target, item.data.soundId);
    }
    togglePlay () {
        const {item} = this.props;
        if (this.state.playing) {
            this.stop(item);
            this.setState({playing: false});
            return;
        }
        const sound = this.getSoundBank(item);
        if (!sound) return;
        const playId = {};
        this.playId = playId;
        this.setState({playing: true});
        sound.bank.playSound(sound.target, item.data.soundId).then(() => {
            if (this.playId === playId) this.setState({playing: false});
        });
    }
    setCanvas (canvas) {
        this.canvas = canvas;
    }
    setNameInput (input) {
        this.nameInput = input;
    }
    focusName () {
        if (this.nameInput) this.nameInput.select();
    }
    drawWave () {
        const canvas = this.canvas;
        const {item} = this.props;
        if (!canvas || item.type !== 'sound') return;
        const sound = this.getSoundBank(item);
        const buffer = sound && sound.bank.soundPlayers[item.data.soundId].buffer;
        const context = canvas.getContext('2d');
        const {width, height} = canvas;
        context.clearRect(0, 0, width, height);
        context.fillStyle = getComputedStyle(canvas).color;
        if (!buffer) return;
        const samples = buffer.getChannelData(0);
        const step = Math.max(1, Math.floor(samples.length / width));
        for (let x = 0; x < width; x++) {
            let peak = 0;
            for (let i = x * step; i < (x + 1) * step && i < samples.length; i += 1) {
                peak = Math.max(peak, Math.abs(samples[i]));
            }
            const bar = Math.max(1, peak * (height - 4));
            context.fillRect(x, (height - bar) / 2, 1, bar);
        }
    }
    commitName () {
        const name = this.state.name.trim();
        if (name && name !== this.props.item.name) this.props.onRename(this.props.item, name);
        else this.setState({name: this.props.item.name});
    }
    handleNameChange (e) {
        this.setState({name: e.target.value});
    }
    handleNameKeyDown (e) {
        e.stopPropagation();
        if (e.key === 'Enter') e.target.blur();
        if (e.key === 'Escape') this.setState({name: this.props.item.name});
    }
    handleImageLoad (e) {
        const resolution = this.props.item.data.bitmapResolution || 1;
        const {naturalWidth, naturalHeight} = e.target;
        this.setState({
            size: `${Math.round(naturalWidth / resolution)} × ${Math.round(naturalHeight / resolution)}`
        });
    }
    handleCopyTo (e) {
        if (e.target.value) this.props.onCopyTo(e.target.value);
        e.target.value = '';
    }
    render () {
        const {item, t, targets} = this.props;
        const sound = item.type === 'sound';
        const onlyCostume = !sound && this.props.costumeCount === 1;
        const typeName = {
            costume: t('Costume', 'Fantasia'),
            backdrop: t('Backdrop', 'Cenário'),
            sound: t('Sound', 'Som')
        }[item.type];
        return (
            <aside
                aria-label={t('Details', 'Detalhes')}
                className={styles.details}
            >
                {sound ? (
                    <React.Fragment>
                        <canvas
                            className={styles.wave}
                            height={64}
                            ref={this.setCanvas}
                            width={208}
                        />
                        <p className={styles.hint}>
                            <button
                                className={styles.button}
                                onClick={this.togglePlay}
                            >
                                {this.state.playing ? t('Stop', 'Parar') : t('Play', 'Tocar')}
                            </button>
                        </p>
                    </React.Fragment>
                ) : (
                    <div className={styles.preview}>
                        <img
                            alt={item.name}
                            src={getImageUrl(item.data)}
                            onLoad={this.handleImageLoad}
                        />
                    </div>
                )}
                <input
                    aria-label={t('Name', 'Nome')}
                    className={styles.name}
                    ref={this.setNameInput}
                    value={this.state.name}
                    onBlur={this.commitName}
                    onChange={this.handleNameChange}
                    onKeyDown={this.handleNameKeyDown}
                />
                <dl className={styles.facts}>
                    <dt>{t('Type', 'Tipo')}</dt>
                    <dd>{`${typeName} (${item.format.toUpperCase()})`}</dd>
                    <dt>{t('Sprite', 'Ator')}</dt>
                    <dd>{item.targetName}</dd>
                    <dt>{t('File size', 'Tamanho')}</dt>
                    <dd>{formatBytes(item.bytes)}</dd>
                    {sound && item.duration !== null ? (
                        <React.Fragment>
                            <dt>{t('Length', 'Duração')}</dt>
                            <dd>{`${item.duration.toFixed(2)} s`}</dd>
                        </React.Fragment>
                    ) : null}
                    {!sound && this.state.size ? (
                        <React.Fragment>
                            <dt>{t('Dimensions', 'Dimensões')}</dt>
                            <dd>{this.state.size}</dd>
                        </React.Fragment>
                    ) : null}
                    <dt>{t('Used in', 'Usado em')}</dt>
                    <dd>
                        {item.usedIn.length ? item.usedIn.map(use => (
                            <div key={use.id}>
                                <button
                                    className={styles.link}
                                    onClick={() => this.props.onShowSprite(use.id)} // eslint-disable-line
                                >
                                    {`${use.name} (${use.count} ${use.count === 1 ?
                                        t('block', 'bloco') : t('blocks', 'blocos')})`}
                                </button>
                            </div>
                        )) : t('No block names it', 'Nenhum bloco cita o nome')}
                    </dd>
                </dl>
                {item.relativeSwitch ? (
                    <p className={styles.hint}>
                        {item.isStage ?
                            t('A "next backdrop" block can still show it.',
                                'Um bloco "próximo cenário" ainda pode mostrá-lo.') :
                            t('A "next costume" block can still show it.',
                                'Um bloco "próxima fantasia" ainda pode mostrá-la.')}
                    </p>
                ) : null}
                {item.duplicate ? (
                    <p className={styles.hint}>
                        {t('The project has another file with identical content.',
                            'O projeto tem outro arquivo com o mesmo conteúdo.')}
                    </p>
                ) : null}
                <div className={styles.actions}>
                    <button
                        className={styles.primary}
                        onClick={() => this.props.onOpen(item)} // eslint-disable-line
                    >
                        {sound ? t('Open in sound editor', 'Abrir no editor de som') :
                            t('Open in paint editor', 'Abrir no editor de pintura')}
                    </button>
                    <button
                        className={styles.button}
                        onClick={this.props.onDuplicate}
                    >
                        {t('Duplicate', 'Duplicar')}
                    </button>
                    <select
                        aria-label={t('Copy to sprite', 'Copiar para outro ator')}
                        className={styles.input}
                        value=""
                        onChange={this.handleCopyTo}
                    >
                        <option value="">{t('Copy to…', 'Copiar para…')}</option>
                        {targets.filter(target => target.id !== item.targetId).map(target => (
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
                        onClick={this.props.onDownload}
                    >
                        {t('Download file', 'Baixar arquivo')}
                    </button>
                    <button
                        className={styles.danger}
                        disabled={onlyCostume}
                        title={onlyCostume ? t('A sprite needs at least one costume',
                            'Um ator precisa de pelo menos uma fantasia') : null}
                        onClick={this.props.onDelete}
                    >
                        {t('Delete', 'Apagar')}
                    </button>
                </div>
            </aside>
        );
    }
}

AssetDetails.propTypes = {
    costumeCount: PropTypes.number.isRequired,
    item: PropTypes.shape({
        bytes: PropTypes.number,
        data: PropTypes.object,
        duplicate: PropTypes.bool,
        duration: PropTypes.number,
        format: PropTypes.string,
        isStage: PropTypes.bool,
        name: PropTypes.string,
        relativeSwitch: PropTypes.bool,
        targetId: PropTypes.string,
        targetName: PropTypes.string,
        type: PropTypes.string,
        usedIn: PropTypes.array
    }).isRequired,
    onCopyTo: PropTypes.func.isRequired,
    onDelete: PropTypes.func.isRequired,
    onDownload: PropTypes.func.isRequired,
    onDuplicate: PropTypes.func.isRequired,
    onOpen: PropTypes.func.isRequired,
    onRename: PropTypes.func.isRequired,
    onShowSprite: PropTypes.func.isRequired,
    t: PropTypes.func.isRequired,
    targets: PropTypes.array.isRequired,
    vm: PropTypes.object.isRequired
};

export {
    AssetDetails as default,
    formatBytes
};
