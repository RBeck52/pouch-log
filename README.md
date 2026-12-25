# Pouch Log

A simple log of nicotine pouches: how many, and how many mg, each day. No goals, no advice.

It is a web app for the iPhone Home Screen. Open it in Safari, tap Share, then **Add to Home Screen**.
It works offline. Entries are stored only on the phone; nothing is uploaded.

- `logic.js` dates and statistics (tested with `npm test`)
- `store.js` storage (IndexedDB)
- `app.js`, `index.html`, `style.css` the interface
- `sw.js` offline support. Bump `VERSION` with every release.

There is no build step. GitHub Pages serves the files as they are.
