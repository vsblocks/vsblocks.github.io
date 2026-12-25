// Small helper for the VSBlocks-only interface strings, which are not part of
// the Scratch translation files. Portuguese for pt-* locales, English otherwise.
const translator = locale => {
    const pt = String(locale || '').toLowerCase()
        .startsWith('pt');
    return (en, ptText) => (pt ? ptText : en);
};

export default translator;
