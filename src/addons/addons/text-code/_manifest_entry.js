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
        { "id": "javascript", "name": "JavaScript ({ } ;)" },
        { "id": "python", "name": "Python (: and indentation)" }
      ]
    }
  ],
  "dynamicEnable": true,
  "dynamicDisable": true,
  "enabledByDefault": false
};
export default manifest;
