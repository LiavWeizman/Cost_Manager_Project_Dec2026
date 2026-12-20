# Cost Manager (Front End)

Vanilla JavaScript, HTML and CSS cost-management application.

- `index.html`, `styles.css`, `app.js` - the user interface
- `db.js` - library that wraps localStorage (vanilla version, global `db`)
- `rates.json` - static exchange rates file (served by the same server)
- `test.html` - the testing code sample from the project document

Charts use Chart.js (loaded from cdnjs). No build step and no node_modules.
Deploy as a static site (e.g. render.com, publish directory = project root).
