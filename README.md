# Apex Rush • Pacific GT

## Play locally
Use Node 22.12 or newer. From this project folder run `npm ci` once if dependencies are missing, then run `npm run dev`. Visit the loopback address shown in the terminal. On Windows you can use Start Race.cmd. The game loads models, sound, lighting, and libraries from the same server.

## Modes
- Start Race runs three laps with four AI drivers and 32 ordered gates per lap.
- Free Drive starts near the Old Port service station. Drive through either gap on the west side to reach the circuit. Drift points and distance are session totals.
- Garage saves body colour, wheel finish, handling, assists and transmission locally.

Use WASD or the arrow keys, Space for drift, Shift for boost, V for camera, R for a reset and repair, C for a recorded major crash, Esc to pause, T for lighting, F for weather, G to change transmission, Q/E to shift down/up in manual, H for assists and M for sound. Gamepad and touch controls are included.

## Phones
The game always plays in landscape: a tap on a menu button goes fullscreen and locks landscape where the browser allows it, and a phone held upright shows the game turned sideways. Gas, Brake, Nitro and Drift sit under the right thumb. Steering for the left thumb is picked under Controls (or Pause → Steering & controls): Arrows, Steering wheel, or Tilt (gyro), with a sensitivity slider. Tilt needs the game opened over https:// (for example the Vercel link); iPhone asks for permission once. Phones start on Low graphics; the choice is remembered. The controls are see-through 3D parts (pedals, Nitro button, handbrake lever, steering wheel) that move on springs. The steering wheel's hub is the horn; with Arrows or Tilt there is a Horn key. Lights switches the headlights. On a keyboard: N horn, L lights.

## Motion blur
Real camera and object motion blur (1/80 s shutter) is on at every quality level; it can be turned off in the Pause menu.

## Production
Run `npm run build` and `npm run preview`. A static Vite host such as Vercel can build with `npm run build` and publish `dist`. Keep node_modules and dist out of source control. Review asset redistribution rights before publishing. See CREDITS.md.
