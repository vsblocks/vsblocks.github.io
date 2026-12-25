import PropTypes from 'prop-types';
import React from 'react';
import {inlineSvgFonts} from 'scratch-svg-renderer';

const urls = new WeakMap();

const getImageUrl = data => {
    const asset = data.asset;
    if (!asset) return null;
    if (!urls.has(asset)) {
        let url;
        if (String(data.dataFormat).toLowerCase() === 'svg') {
            const svg = asset.decodeText();
            url = /font-family(?!="none")/.test(svg) ?
                `data:image/svg+xml;utf8,${encodeURIComponent(inlineSvgFonts(svg))}` :
                asset.encodeDataURI();
        } else {
            url = asset.encodeDataURI();
        }
        urls.set(asset, url);
    }
    return urls.get(asset);
};

const SoundGlyph = () => (
    <svg
        aria-hidden="true"
        height="16"
        viewBox="0 0 16 16"
        width="16"
    >
        <path
            d="M2 6h1.5v4H2zm3-3h1.5v10H5zm3 2h1.5v6H8zm3-3h1.5v12H11z"
            fill="currentColor"
        />
    </svg>
);

const AssetThumb = ({item}) => (item.type === 'sound' ?
    <SoundGlyph /> :
    <img
        alt=""
        draggable={false}
        loading="lazy"
        src={getImageUrl(item.data)}
    />);

AssetThumb.propTypes = {
    item: PropTypes.shape({
        type: PropTypes.string,
        data: PropTypes.object
    }).isRequired
};

export {
    AssetThumb as default,
    getImageUrl
};
