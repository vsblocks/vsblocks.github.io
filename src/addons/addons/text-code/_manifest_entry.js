const manifest = {
  "editorOnly": true,
  "noTranslations": true,
  "name": "Text Code",
  "description": "Write scripts as code in a text editor, or click palette blocks to write them. Lines move up and down.",
  "tags": ["theme", "new"],
  "credits": [{ "name": "VSBlocks" }],
  "userscripts": [{ "url": "userscript.js" }],
  "userstyles": [{ "url": "userstyle.css" }],
  "settings": [
    {
      "dynamic": true,
      "name": "Code style",
      "id": "style",
      "type": "select",
      "default": "javascript",
      "potentialValues": [
        {
          "id": "javascript",
          "name": "JavaScript ({ } ;)"
        },
        {
          "id": "python",
          "name": "Python (: and indentation)"
        }
      ]
    },
    {
      "dynamic": true,
      "name": "Color theme",
      "id": "theme",
      "type": "select",
      "default": "auto",
      "potentialValues": [
        {
          "id": "auto",
          "name": "Same as the editor"
        },
        {
          "id": "dark",
          "name": "Dark"
        },
        {
          "id": "light",
          "name": "Light"
        },
        {
          "id": "monokai",
          "name": "Monokai"
        },
        {
          "id": "dracula",
          "name": "Dracula"
        },
        {
          "id": "solarized",
          "name": "Solarized Dark"
        },
        {
          "id": "contrast",
          "name": "High contrast"
        }
      ]
    },
    {
      "dynamic": true,
      "name": "Font",
      "id": "font",
      "type": "select",
      "default": "auto",
      "potentialValues": [
        {
          "id": "auto",
          "name": "Default monospace"
        },
        {
          "id": "jetbrains",
          "name": "JetBrains Mono"
        },
        {
          "id": "cascadia",
          "name": "Cascadia Code"
        },
        {
          "id": "fira",
          "name": "Fira Code"
        },
        {
          "id": "consolas",
          "name": "Consolas"
        },
        {
          "id": "courier",
          "name": "Courier New"
        }
      ]
    },
    {
      "dynamic": true,
      "name": "Font size",
      "id": "fontSize",
      "type": "integer",
      "default": 14,
      "min": 10,
      "max": 28
    },
    {
      "dynamic": true,
      "name": "Indentation",
      "id": "indentSize",
      "type": "select",
      "default": "4",
      "potentialValues": [
        {
          "id": "2",
          "name": "2 spaces"
        },
        {
          "id": "4",
          "name": "4 spaces"
        }
      ]
    },
    {
      "dynamic": true,
      "name": "Turn text into blocks",
      "id": "applyDelay",
      "type": "select",
      "default": "900",
      "potentialValues": [
        {
          "id": "300",
          "name": "Right away"
        },
        {
          "id": "900",
          "name": "After a short pause"
        },
        {
          "id": "2500",
          "name": "After a long pause"
        },
        {
          "id": "manual",
          "name": "Only on Ctrl+S or when leaving the editor"
        }
      ]
    },
    {
      "dynamic": true,
      "name": "Wrap long lines",
      "id": "wordWrap",
      "type": "boolean",
      "default": true
    },
    {
      "dynamic": true,
      "name": "Line numbers (also used to drag lines)",
      "id": "lineNumbers",
      "type": "boolean",
      "default": true
    },
    {
      "dynamic": true,
      "name": "Indentation guides",
      "id": "indentGuides",
      "type": "boolean",
      "default": true
    },
    {
      "dynamic": true,
      "name": "Highlight the current line",
      "id": "currentLine",
      "type": "boolean",
      "default": true
    },
    {
      "dynamic": true,
      "name": "Show colors under \"#rrggbb\" texts",
      "id": "colorPreview",
      "type": "boolean",
      "default": true
    },
    {
      "dynamic": true,
      "name": "Suggestions while typing (Ctrl+Space always works)",
      "id": "suggestions",
      "type": "boolean",
      "default": true
    },
    {
      "dynamic": true,
      "name": "Close ( ) and \" \" automatically",
      "id": "autoClose",
      "type": "boolean",
      "default": true
    },
    {
      "dynamic": true,
      "name": "Status bar",
      "id": "statusBar",
      "type": "boolean",
      "default": true
    }
  ],
  "dynamicEnable": true,
  "dynamicDisable": true,
  "enabledByDefault": false
};
export default manifest;
