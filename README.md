# Lantern Brawl

A top-down arena brawl you can finish in 60 to 120 seconds, made for study breaks. It runs in the browser.

**[Play it here](https://idontreallyknow-20.github.io/lantern-brawl/)**

- Play with keyboard and mouse, or keyboard only.
- The characters, the pixel art and even the font are drawn in code. There are no image files.
- One script, no build step, no dependencies, no network calls. Opening `index.html` from disk works too.

## Put it in your own page

```html
<div id="game"></div>
<script src="lantern-brawl.js"></script>
<script>
  const game = LanternBrawl.mount(document.getElementById('game'), { muted: false, onExit() { game.destroy(); } });
</script>
```

## Tests

```bash
node --test test/*.js
```

The look and motion rules are in [DESIGN.md](DESIGN.md).

## Who made this

Joseph Leung, a student founder in Ontario, Canada. More of my projects: [idontreallyknow-20.github.io](https://idontreallyknow-20.github.io/)
