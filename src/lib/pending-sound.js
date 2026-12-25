// Lets another panel ask the sound editor to open on a given sound.
let pending = null;

const setPendingSound = index => {
    pending = index;
};

const takePendingSound = () => {
    const index = pending;
    pending = null;
    return index > 0 ? index : 0;
};

export {
    setPendingSound,
    takePendingSound
};
