/*
 * Text Code: scripts look like written code but stay real blocks.
 * The block outline is only made invisible (see userstyle.css), so dragging,
 * snapping and field editing keep working. This file tightens the block
 * spacing to line height and adds the punctuation of the chosen style.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

export default async function ({ addon }) {
    const Blockly = await addon.tab.traps.getBlockly();
    const vm = addon.tab.traps.vm;
    const BlockSvg = Blockly.BlockSvg;
    const G = BlockSvg.GRID_UNIT;

    const style = () => addon.settings.get('style');

    const geometry = () => ({
        MIN_BLOCK_X: 8 * G,
        MIN_BLOCK_X_OUTPUT: 6 * G,
        MIN_BLOCK_X_SHADOW_OUTPUT: 6 * G,
        MIN_BLOCK_X_WITH_STATEMENT: 20 * G,
        MIN_BLOCK_Y: 7 * G,
        MIN_BLOCK_Y_REPORTER: 6 * G,
        MIN_BLOCK_Y_SINGLE_FIELD_OUTPUT: 5.5 * G,
        MIN_STATEMENT_INPUT_HEIGHT: 6 * G,
        // Height of the line that closes a C block.
        EXTRA_STATEMENT_ROW_Y: (style() === 'javascript' ? 6 : 2.5) * G,
        STATEMENT_INPUT_EDGE_WIDTH: 6 * G,
        FIELD_HEIGHT: 5.5 * G,
        FIELD_HEIGHT_MAX_EDIT: 5.5 * G,
        INPUT_AND_FIELD_MIN_X: 0,
        INLINE_PADDING_Y: 0.5 * G,
        START_HAT_PATH: '',
        // Empty boolean slot, small enough to sit inside a line of text.
        INPUT_SHAPE_HEIGHT: 5 * G,
        INPUT_SHAPE_HEXAGONAL_WIDTH: 9 * G,
        INPUT_SHAPE_HEXAGONAL: 'M 8,0 h 20 l 8,10 l -8,10 h -20 l -8,-10 z',
        INPUT_SHAPE_ROUND_WIDTH: 8 * G,
        INPUT_SHAPE_ROUND: 'M 10,0 h 12 a 10,10 0 0 1 0,20 h -12 a 10,10 0 0 1 0,-20 z',
        INPUT_SHAPE_SQUARE_WIDTH: 8 * G,
        INPUT_SHAPE_SQUARE: 'M 3,0 h 26 a 3,3 0 0 1 3,3 v 14 a 3,3 0 0 1 -3,3 h -26 a 3,3 0 0 1 -3,-3 v -14 a 3,3 0 0 1 3,-3 z'
    });

    let original = null;
    const applyGeometry = () => {
        const next = geometry();
        if (!original) {
            original = {};
            for (const key of Object.keys(next)) original[key] = BlockSvg[key];
        }
        Object.assign(BlockSvg, next);
    };
    const restoreGeometry = () => {
        if (original) Object.assign(BlockSvg, original);
        original = null;
    };

    const fieldX = field => {
        const root = field.getSvgRoot();
        const match = root && /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(root.getAttribute('transform') || '');
        return match ? {x: Number(match[1]), y: Number(match[2])} : null;
    };

    // Right edge of the content of one rendered line.
    const lineEnd = row => {
        let end = 0;
        for (const input of row) {
            for (const field of input.fieldRow) {
                const position = fieldX(field);
                if (position) end = Math.max(end, position.x + (field.renderWidth || 0));
            }
            const connection = input.connection;
            if (connection && connection.type === Blockly.INPUT_VALUE) {
                const child = connection.targetBlock();
                end = Math.max(end, connection.offsetInBlock_.x + (child ? child.width : input.renderWidth));
            }
        }
        return end;
    };

    const clearDecorations = block => {
        const svg = block.getSvgRoot();
        for (const child of Array.from(svg.children)) {
            if (child.classList.contains('vs-tc-deco')) child.remove();
        }
    };

    const decorate = block => {
        const svg = block.getSvgRoot();
        const rows = block.vsTextRows_;
        if (!svg || !rows) return;
        clearDecorations(block);

        // Used by the stylesheet to color words by category.
        svg.style.setProperty('--tc', block.getColour());
        const isShadow = block.isShadow();
        if (isShadow) {
            svg.setAttribute('data-tc-literal', /^math_/.test(block.type) ? 'number' :
                (block.type === 'text' ? 'string' : 'value'));
        } else {
            svg.removeAttribute('data-tc-literal');
        }

        // The loop arrow is a picture, not text.
        for (const input of block.inputList) {
            for (const field of input.fieldRow) {
                if (field instanceof Blockly.FieldImage && /repeat\.svg$/.test(field.src_ || '')) {
                    field.getSvgRoot().style.display = 'none';
                }
            }
        }

        const mode = style();
        if (block.RTL) return;

        const group = document.createElementNS(SVG_NS, 'g');
        group.setAttribute('class', 'vs-tc-deco');
        const write = (text, x, y, anchor) => {
            const node = document.createElementNS(SVG_NS, 'text');
            node.setAttribute('class', 'vs-tc-punct');
            node.setAttribute('x', x);
            node.setAttribute('y', y);
            if (anchor) node.setAttribute('text-anchor', anchor);
            node.textContent = text;
            group.appendChild(node);
        };

        const hasStatement = rows.some(row => row.type === Blockly.NEXT_STATEMENT);
        const statementRows = [];
        let top = 0;
        rows.forEach((row, index) => {
            if (row.type === Blockly.NEXT_STATEMENT) {
                const last = index === rows.length - 1;
                const followedByStatement = !last && rows[index + 1].type === Blockly.NEXT_STATEMENT;
                const extra = last || followedByStatement ? BlockSvg.EXTRA_STATEMENT_ROW_Y : 0;
                statementRows.push({index, top, height: row.height, extra});
                top += row.height + extra;
            } else {
                top += row.height;
            }
        });

        // Indent guides.
        for (const statement of statementRows) {
            const line = document.createElementNS(SVG_NS, 'line');
            line.setAttribute('class', 'vs-tc-guide');
            line.setAttribute('x1', 3 * G);
            line.setAttribute('x2', 3 * G);
            line.setAttribute('y1', statement.top);
            line.setAttribute('y2', statement.top + statement.height);
            group.appendChild(line);
        }

        if (isShadow) {
            if (block.type === 'text' && mode !== 'editor') {
                const middle = block.height / 2;
                write('"', 2, middle);
                write('"', block.width - 2, middle, 'end');
            }
        } else if (block.outputConnection) {
            const hasInputs = block.inputList.some(input => input.type === Blockly.INPUT_VALUE);
            if (mode !== 'editor' && hasInputs && !hasStatement) {
                const middle = block.height / 2;
                write('(', 3, middle);
                write(')', block.width - 3, middle, 'end');
            }
        } else if (hasStatement && mode !== 'editor') {
            const open = mode === 'python' ? ':' : '{';
            const gap = mode === 'python' ? 1 : 6;
            const header = rows[0];
            if (header.type !== Blockly.NEXT_STATEMENT) {
                write(open, lineEnd(header) + gap, header.height / 2);
            }
            for (const statement of statementRows) {
                const next = rows[statement.index + 1];
                const labelled = next && next.type !== Blockly.NEXT_STATEMENT &&
                    next.some(input => input.fieldRow.some(field =>
                        !(field instanceof Blockly.FieldImage) && field.getText().trim()));
                const closeHeight = next && next.type !== Blockly.NEXT_STATEMENT ? next.height : statement.extra;
                const middle = statement.top + statement.height + (closeHeight / 2);
                if (labelled) {
                    // "else" line: make room for the closing brace before the word.
                    if (mode === 'javascript') {
                        write('}', 2 * G, middle);
                        for (const input of next) {
                            for (const field of input.fieldRow) {
                                const position = fieldX(field);
                                if (position) {
                                    field.getSvgRoot().setAttribute('transform',
                                        `translate(${position.x + (4 * G)}, ${position.y})`);
                                }
                            }
                        }
                    }
                    write(open, lineEnd(next) + gap, middle);
                } else if (mode === 'javascript') {
                    write('}', 2 * G, middle);
                }
            }
        } else if (mode === 'javascript' && block.previousConnection) {
            write(';', lineEnd(rows[0] || []) + 1, block.vsTextRows_[0].height / 2);
        }
        svg.appendChild(group);
    };

    const originalRenderDraw = BlockSvg.prototype.renderDraw_;
    BlockSvg.prototype.renderDraw_ = function (iconWidth, rows) {
        this.vsTextRows_ = rows;
        // Room for the quotes drawn around typed text.
        if (!addon.self.disabled && style() !== 'editor' && this.isShadow() && this.type === 'text') {
            rows[0].paddingStart += G;
            rows[0].paddingEnd += G;
        }
        return originalRenderDraw.call(this, iconWidth, rows);
    };
    const originalRender = BlockSvg.prototype.render;
    BlockSvg.prototype.render = function (bubble) {
        originalRender.call(this, bubble);
        if (!addon.self.disabled) decorate(this);
    };

    // Rebuild every block so that text is measured again with the new font.
    const redraw = () => {
        const workspace = Blockly.getMainWorkspace();
        if (!workspace) return;
        if (vm.editingTarget) vm.emitWorkspaceUpdate();
        const flyout = workspace.getFlyout();
        if (flyout) {
            const flyoutWorkspace = flyout.getWorkspace();
            Blockly.Xml.clearWorkspaceAndLoadFromXml(
                Blockly.Xml.workspaceToDom(flyoutWorkspace), flyoutWorkspace);
            workspace.getToolbox().refreshSelection();
            workspace.toolboxRefreshEnabled_ = true;
        }
    };

    const enable = () => {
        document.body.setAttribute('data-vs-text-code', style());
        applyGeometry();
        redraw();
    };

    addon.settings.addEventListener('change', () => {
        if (!addon.self.disabled) enable();
    });
    addon.self.addEventListener('disabled', () => {
        document.body.removeAttribute('data-vs-text-code');
        restoreGeometry();
        redraw();
    });
    addon.self.addEventListener('reenabled', enable);
    enable();
}
