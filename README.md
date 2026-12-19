# Apex Rush • Pacific GT

## Play locally
Use Node 22.12 or newer. From this project folder run `npm ci` once if dependencies are missing, then run `npm run dev`. Visit the loopback address shown in the terminal. On Windows you can use Start Race.cmd. The game loads models, sound, lighting, and libraries from the same server.

## Modes
- Start Race runs three laps with four AI drivers and 32 ordered gates per lap.
- Free Drive starts near the Old Port service station. Drive through either gap on the west side to reach the circuit. Drift points and distance are session totals.
- Garage saves body colour, wheel finish, handling, assists and transmission locally.

Use WASD or the arrow keys, Space for drift, Shift for boost, V for camera, R for a reset and repair, C for a recorded major crash, Esc to pause, T for lighting, F for weather, G to change transmission, Q/E to shift down/up in manual, H for assists and M for sound. Gamepad and touch controls are included.

## Phones
The game always plays in landscape: a tap on a menu button goes fullscreen and locks landscape where the browser allows it, and a phone held upright shows the game turned sideways. Gas, Brake, Nitro and Drift sit under the right thumb. Steering for the left thumb is picked under Controls (or Pause → Steering & controls): Arrows, Steering wheel, or Tilt (gyro), with a Steer sensitivity slider (1-10, also in Pause → Settings). With Arrows, holding ◀ or ▶ turns the wheel in gradually; the slider sets how far and how fast (1 gentle, 5 normal, 10 sharp and instant). Nitro works on its own: it is full throttle plus boost, so the right thumb doesn't need to hold Gas too. Held buttons never turn into a scroll gesture, so a sliding thumb keeps steering. Tilt needs the game opened over https:// (for example the Vercel link); iPhone asks for permission once. Phones start on Low graphics; the choice is remembered. The controls are see-through 3D parts (pedals, Nitro button, handbrake lever, steering wheel) that move on springs. The steering wheel's hub is the horn; with Arrows or Tilt there is a Horn key. Lights switches the headlights. On a keyboard: N horn, L lights.

## Nitro cans
Twelve glowing NITRO energy-drink cans (pulsing lime rim, soft halo, a light pillar seen from far down the road, a ring on the road and sparkles spiralling up; five draw calls for all of them) float above the circuit, at random places in the left lane, the middle or the right lane, new every race. Driving through one fills 40% of the nitro tank and fires a 1.3 s automatic boost; a taken can comes back 14 s later somewhere else.

## Settings in a race
The ⚙ button (top of the screen, or Esc / gamepad Start) pauses the race and opens Settings: graphics (Auto, Low, Medium, High), motion blur, FPS meter, headlights, camera, weather, time of day, sound and, on phones, steering style and sensitivity. Resume, Restart or go to the Home screen from there.

## Performance
Every quality uses dynamic resolution: the game measures its own frame time and lowers or raises the render resolution to hold 60 fps, so High keeps its effects and never stutters. Auto (the default) also moves the graphics tier at the ends. High draws at 1.25x the screen's CSS pixels on a computer and 1.5x on a phone (Medium draws 1x), with 2048 shadows and sharper road reflections on both. A quality picked by hand keeps its look: dynamic resolution softens it at most to 85% (High) or 75% (Medium), and only Auto drops further or changes tier. Shaders for every light set (headlights, tunnel lamps, night street lamps) are compiled while the menu is up, so lights switching on mid-race do not freeze the game. After a hitch the physics catches up at most four steps. Pause → FPS shows frames per second, the current tier, render scale and the screen's refresh rate. Frames are paced to whole screen refreshes, like console games, because an uneven rate (60 fps on a 144 Hz monitor) stutters even when the counter looks high. FPS limit (Settings): Auto (default) runs a computer at the refresh rate and drops to exactly half (144 → 72) only while frames can't keep up; phones hold the steady rate nearest 60 to stay cool. 60 picks the refresh divisor nearest 60 (60 on 60/120 Hz, 72 on 144 Hz). Max draws on every refresh. A phone in battery saver (an iPhone in Low Power Mode gives pages 30 fps) is detected, so the 30 fps cap is not mistaken for slowness and the picture is not blurred. Phones never go above Medium in Auto. Each undamaged car draws its body, panels and glass as one mesh per material (a dent, lost panel or broken glass switches that car back to its separate parts), and all cars' wheels and brake hubs are drawn by instancing, so the cars take about half the draw calls they used to with the same look.

## Physics
The car has a real drivetrain: a torque curve (420 Nm at 4,800 rpm, about 265 kW at 7,000 rpm, redline 7,400), a six-speed gearbox with a short torque cut on each shift, a final drive and rear-wheel drive limited by tyre grip. There is no speed governor: top speed comes from engine power against aero drag and tyre rolling resistance, and nitro adds 45% torque. 0–100 km/h takes about 4.6 s. Stability control, ABS and traction control are the assists toggled with H. Track barriers, buildings, fuel pumps, telegraph poles, lamp posts and the tree trunks a car can reach are solid; bushes are not.

## Motion blur
Real camera and object motion blur (1/80 s shutter) is on at every quality level; it can be turned off in the Pause menu.

## Production
Run `npm run build` and `npm run preview`. A static Vite host such as Vercel can build with `npm run build` and publish `dist`. Keep node_modules and dist out of source control. Review asset redistribution rights before publishing. See CREDITS.md.
