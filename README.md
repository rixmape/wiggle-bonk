# Tracer

A tilt-and-tap artillery game for phones, playable in the browser.

## Rules

| Element | Rule |
|---|---|
| Field | 4 gold enemy bases at random (top), holes (middle quarter), 4 blue player bases (bottom) |
| Launch | Tap a surviving blue base. A tracer grows from it toward the enemy. |
| Steer | Tilt the phone left or right. Desktop: ← →. |
| Fire | Tap the screen (desktop: Space). The shot retraces the tracer, then flies straight from its tip. |
| Miss | A tracer or shot touching a hole or screen edge ends the turn. |
| Opponent | The AI alternates turns against your bases. The first side with no bases left loses. |

## Run

| Task | Command |
|---|---|
| Serve locally | `npm run serve`, then open `http://localhost:8080` |
| All checks | `npm run check` (unit tests plus headless Chrome games) |
| Demo, AI vs AI | open `?demo&speed=1` (`seed=N` fixes the layout) |

Phone tilt requires HTTPS. iOS asks for motion permission on Start.

## Layout

| Path | Role |
|---|---|
| `src/logic.js` | Pure rules: world generation, tracer, shot, AI |
| `src/main.js` | Browser shell: input, loop, rendering |
| `tests/logic.test.js` | Unit tests for the rules |
| `tests/browser.mjs` | Headless Chrome game runs over CDP |
