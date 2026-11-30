# GSD Floorplan 3D

A Home Assistant dashboard card that shows **your floor plan in 3D** with your devices where they really are, live:
lights glow in their real colour and brightness, fans spin, the TV lights up (tinted by the app that's playing),
the AC blows, cameras pan and tilt with a view cone, door sensors open, the UPS warns on battery, and more.
Tap a device to toggle it; long-press for more-info.

Draw your home in the **built-in floor-plan designer**: draw rooms and walls, or upload a picture of your plan,
let it detect the walls and rooms, then drop in furniture and devices and pick their entities. No YAML needed.

![The card](docs/img/card.png)

**[Live demo →](https://gera-devp.github.io/gsd-floorplan-3d/docs/)** (the real card and designer, with made-up states)

## Install

### HACS (recommended)

1. HACS → ⋮ (top right) → **Custom repositories**
2. Repository: `https://github.com/gera-devp/gsd-floorplan-3d` · Type: **Dashboard** → Add
3. Open **GSD Floorplan 3D** in HACS → **Download**, then reload the browser

HACS adds the dashboard resource for you. Updates show up in HACS.

### Manual

Copy both files from [`dist/`](dist) to `/config/www/`, then add a resource
(Settings → Dashboards → ⋮ → Resources): URL `/local/gsd-floorplan-3d.js`, type **JavaScript module**.

`three.module.min.js` (Three.js r170) must sit next to the card file. The card loads it from there,
or from the jsDelivr CDN if it isn't found.

## Get started

1. Edit a dashboard → **Add card** → **GSD Floorplan 3D**. It starts with a sample home in demo mode.
2. In the card editor, click **✏️ Design floor plan**. The designer opens full screen.
3. Make your plan, either way:
   - **Trace a picture**: *Upload image* → *Set scale* (click both ends of a wall you know, type its length)
     → *Check scale* with a second length (another wall, or a doorway — usually 80–90 cm), because an error
     in one measurement spreads to every room → *Detect* finds walls and rooms. Fix anything it missed with the tools.
   - **Draw it**: *Room* (drag rectangles) → *Plan ▾ → Walls around rooms* → *Door* / *Window* (click a wall).
4. **＋ Add** furniture and devices. Wall devices (lights, sensors, plugs, AC…) stick to the nearest wall;
   sofas, beds and wardrobes back onto it. Pick each device's entity in the panel on the right.
5. **3D** shows a live preview. **Save** puts the plan into the card config.

![The designer](docs/img/designer.png)

You can also link entities later in the card editor under **Devices & entities**, and hide anything under
**Show / hide in the model**.

## What the designer does

| Tool | How |
|---|---|
| Select | Drag to move. Handles: ⟳ rotate (15° steps, Shift = free), ◢ resize, wall ends, room corners. Drag empty space to pan; wheel / pinch to zoom. |
| Room | Drag a rectangle. Corners snap to walls and other rooms. |
| Wall | Click each corner, double-click or Esc to finish. Snaps straight and to other wall ends. |
| Door / Window | Click a wall. Drag it along the wall; drag its ends to change the width. |
| ＋ Add | Lights, climate, sensors, cameras, media, power & IT, furniture, kitchen & bath, stairs, plants, boxes. |
| Plan ▾ | Name, wall height and thickness, snap grid, templates, plan image, detect walls, export / import. |

Keyboard: `Del` delete · `R` rotate 90° · `Ctrl+D` duplicate · `Ctrl+Z` / `Ctrl+Shift+Z` undo / redo · arrows nudge · `Alt` while dragging = no snapping.

**Share a design**: *Plan ▾ → Download JSON* (tick *Leave out entities* first) and someone else can *Import* it.

Uploaded images are stored by Home Assistant's own image store (the same one area and person pictures use).

## Devices

Each device has a main entity and, for some types, extra ones:

| Type | Main entity | Extra entities | Shows |
|---|---|---|---|
| Ceiling light, wall light, floor lamp | `light` / `switch` | | Real colour and brightness, light pool. Wall lights can be outdoor lanterns. |
| Curtain / star lights | `switch` | | Nothing when off; running, twinkle or steady lights when on |
| Ceiling fan | `fan` | | Spins at its speed |
| Air conditioner | `climate` | | Airflow coloured by mode, target and room temperature |
| Temperature sensor | `sensor` | humidity | Value, colour by temperature |
| Motion sensor | `binary_sensor` | | Sweep cone; optional link to the light it switches (animated) |
| Door / window sensor | `binary_sensor` | | Open / closed (smoke, gas and leak sensors alarm) |
| Sensor (any value) | `sensor` | | Value with unit |
| Overhead water tank | `binary_sensor` (overflow) | level | Level gauge, overflow animation |
| Water pump | `switch` | power, overload | Water running up the pipe to the tank |
| PTZ camera | `camera` | online, motion, left/right/up/down buttons, preset, angle, pan/tilt helpers | View cone that follows pan and tilt |
| TV | `media_player` or `switch` | plug | Screen on, tinted by the app |
| Streaming stick, speakers | `switch` / `media_player` | | |
| Smart speaker | `media_player` | | Light ring while playing |
| Smart plug | `switch` | | LED |
| UPS | `sensor` (status) | battery, load, voltage | On battery: amber leads to the NAS / PC / monitors next to it |
| NAS, PC, monitor | any | | Online / off |
| EV scooter + charger | `switch` | | Charging glow |

Tap toggles lights, fans, switches, media players and climate; sensors and cameras open more-info.
Long-press always opens more-info (on a camera it shows its pan/tilt tracking).

**Camera pan / tilt.** Tapo-style cameras have move buttons but no position entity, so the card counts
button presses and preset selections. To share the position between screens, use the optional
[`examples/camera_pan_tracker.yaml`](examples/camera_pan_tracker.yaml) package and set the camera's
*Pan helper* / *Tilt helper*.

**Master power.** Set *Master power switch* (Advanced) and tick *Lock when Master is off* on devices:
they lock while it's off.

## Card options

Everything is in the visual editor. In YAML:

| Option | Default | |
|---|---|---|
| `title` | `Home` | |
| `layout` | sample home | The floor plan (written by the designer) |
| `height` | `560` | px, or `fill` (sections view: fills the grid rows) |
| `match_height` | | CSS selector of a card in the next column to line the bottom up with |
| `mobile_aspect` | `1.15` | Phones: height ≤ width × this |
| `fit` | `contain` | `contain` = whole plan with margins · `cover` = fill the card |
| `margin`, `zoom`, `max_crop`, `tilt` | `14`, `1`, `0.25` | Framing |
| `remember_view` | `browser` | Keep zoom/rotation: `browser`, `user` (your HA login), `off` |
| `background` | `navy` | `auto` (theme), `transparent`, `navy`, `midnight`, `graphite`, `slate`, or any CSS colour |
| `labels` | `all` | `all`, `active`, `none` |
| `night_mode` | `auto` | Follows `sun.sun`; or `day` / `night` |
| `day_brightness` | `0.55` | Lower = lights stand out more in daytime |
| `camera_cone_opacity` | `0.2` | |
| `show_lights_mode` | `running` | Curtain lights: `running`, `twinkle`, `steady` |
| `shadows`, `pixel_ratio` | `false`, `1.5` | GPU cost |
| `assets` | | `{ id: false }` hides an item |
| `entities` | | `master:`, `sun:`, or `<id>:` / `<id>_<extra>:` to override a device's entities |
| `switch_script` | | e.g. `script.plug_`: tapping `switch.x` runs `script.plug_x` with `{ to: on/off }` |
| `demo` | | `true` = made-up states for devices without an entity |
| `three_url` | `auto` | Where Three.js comes from |

### Layout format

The designer writes this for you; it's plain YAML/JSON if you'd rather edit by hand. Units are centimetres
(`scale: 100` units per metre); `rot` is degrees clockwise, 0 = the item's front faces the bottom of the plan.

```yaml
layout:
  name: My home
  wall_height: 1.1          # cut-away height of the walls in 3D (m)
  wall_thickness: 10        # cm
  rooms:
    - { name: Living, x: 0, y: 300, w: 550, h: 500, floor: tile, color: "#d5c9b3", tile: 100 }
    - { name: Bedroom, x: 0, y: 0, w: 450, h: 300, floor: wood }      # tile | wood | carpet | grass | plain
  walls:
    - [0, 0, 1000, 0]       # x1, y1, x2, y2
  openings:
    - { type: door, x: 250, y: 800, w: 100 }      # on a wall; window = low wall + glass
  items:
    - { type: sofa, id: sofa, x: 260, y: 735, rot: 180, w: 250 }
    - { type: ceiling_light, id: living_light, name: Living light, x: 260, y: 520, entity: light.living }
    - { type: motion, id: hall_motion, x: 540, y: 306, link: living_light, entity: binary_sensor.hall_motion }
    - type: camera
      id: porch_cam
      x: 60
      y: 900
      heading: 30            # where it looks at pan 0: 0 = up the plan, 90 = right
      entity: camera.porch
      left: button.porch_move_left
      right: button.porch_move_right
  image: { url: /local/plan.png, x: 0, y: 0, w: 1000, h: 940, opacity: 0.6, show3d: false }
```

## Notes

- Works in masonry, sections (set `height: fill` to use the grid rows) and panel views, on phones and wall tablets.
- The render loop only runs while something moves, and pauses when the card is off screen.
- Old configs using `custom:gsd-floorplan-3d-v12` keep loading.

## License

MIT
