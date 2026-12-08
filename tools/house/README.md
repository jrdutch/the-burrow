# Drawing your own house for the Map

The Map ships with a generic two-storey sample house. To draw your own one-storey
house instead, describe it in `data/house.local.json` (gitignored, so your
floorplan and device names never reach a public fork) and run:

```bash
bun tools/house/build.ts data/house.local.json
```

The Docker build runs this by itself whenever the file is there.

## The description

```jsonc
{
  "unitsPerFoot": 20.4,        // units of the floorplan you read the rooms from (pixels per foot)
  "origin": [170, 480],        // the top-left of everything you describe, in those units
  "floorName": "The Whole House",
  "unnamed": ["hallway"],      // rooms the portal Map leaves unnamed
  "areas": [{ "id": "bedrooms", "label": "The Bedrooms" }],   // spell zones bigger than a room
  "rooms": [
    { "id": "kitchen", "label": "Kitchen", "rect": [x0, y0, x1, y1],
      "furniture": [{ "kind": "counter", "rect": [x0, y0, x1, y1] }] },
    { "id": "living", "label": "Living Room", "polygon": [[x, y], ...] },
    { "id": "backyard", "label": "Backyard", "outside": true, "polygon": [...] }
  ],
  "walls": [[x0, y0, x1, y1], ...],   // optional: the walls as drawn (open plans, closets); else every room edge is a wall
  "windows": [[x0, y0, x1, y1], ...], // optional
  "doors": [
    { "at": [x, y], "width": 2.6, "into": "kitchen" },   // a door swinging into a room (width in feet)
    { "at": [x, y], "width": 6, "open": true }           // an opening with no door
  ],
  "devices": {
    "kitchen": [{ "entity": "light.kitchen", "name": "Kitchen Lights", "state": "on" }]
  },
  "motion": {                          // optional: sensors that say someone is in a room (the footprints)
    "kitchen": ["binary_sensor.kitchen_motion"]
  }
}
```

Rooms that share a wall should share its coordinate exactly. Walls run straight
across or down. Optional per room: `labelAt` and `spotsAt` (where the name and the
devices sit), `hand` (the italic hand). Optional per device: `at`. Furniture kinds:
bed, sofa, table, counter, island, sink, stove, washer, tub, toilet, desk,
shelves, altar, chair, car, tree (anything else is a plain box).

Then run `bun run verify-custom`.
