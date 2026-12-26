const manifest = {
  "editorOnly": true,
  "noTranslations": true,
  "name": "Text Code",
  "description": "Shows scripts as written code instead of colored blocks. They are still blocks: drag, snap and edit them as usual.",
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
      "default": "editor",
      "potentialValues": [
        { "id": "editor", "name": "Editor (colored text)" },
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
