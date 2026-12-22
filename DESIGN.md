# Design

Written from the built game on 2026-11-29. Everything is drawn on one 480 by 270 canvas; there is no DOM UI inside the game.

## World

A patchwork quilt on a cabin floor at night, lit by one lantern in the middle and a small lantern carried by each brawler. Cross-stitch is native pixel art, so headings are stitched in thread and light falls off in ordered-dither steps instead of smooth gradients.

## Colour

| Role | Value |
|---|---|
| Night (letterbox, HUD strip) | `#0b1022` |
| Panel navy, raised navy, inactive pip | `#121a33`, `#1a2445`, `#25335c` |
| Lamp amber (player, focus, headings) | `#f4c58a`, deeper `#e8a35e`, ember `#ff9b4a` |
| Cream text, muted text, dim text | `#f6e9cf`, `#9aa3c4`, `#5d6790` |
| Ink outline | `#1b1424` |
| Rival threads | rose `#e2738a`, teal `#62c2b4`, plum `#a988dc` |
| Low health | `#ff8a6b` |

The player always wears amber; each rival wears one thread colour on scarf, health bar, name and score.

## Type

One authored 5 by 7 pixel font, capitals only, proportional widths, drawn at 1x for body and HUD. Headings use the same glyphs as raised satin stitch at 2x or 3x: thread fill, shaded underside, glint on top edges, soft drop shadow.

## Components

- Panel: navy fill, 1 px top light, running-stitch border in amber at 55 percent, soft offset shadow.
- Key cap: small filled tab with the key name; amber when it is the action to take.
- Menu item: full-width bar, amber with ink text when selected, raised navy otherwise.
- HUD strip: 20 px, stitched seam under it. Player portrait, snuff count, knack meter on the left; candle clock in the centre; rivals on the right.
- In world: health bar over each head in the owner's thread, amber ring at the player's feet, three aim dots, a pixel crosshair in mouse mode.

## Motion

Menus follow the Lantern motion tokens (motion.css, mirrored in the script and read from the host page when present): overlays arrive over `--m-slow` with `--e-out` and a rise of `--m-rise-lg` converted to logical pixels; brawler cards stagger by `--m-stagger`; the pause and results panels leave with `--e-in` at `--m-exit` of the entrance. Screen to screen swaps cut, so only the arriving screen moves. Reduced motion keeps fades and drops rises, shake, bobbing and drifting motes. In-game juice (hit flash, shake, sparks, smoke, hitstop) is tuned separately.
