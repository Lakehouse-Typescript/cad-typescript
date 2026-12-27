import {
  add,
  box,
  chamfer,
  cut,
  cylinder,
  extrude,
  fillet,
  linearPattern,
  mirror,
  polarPattern,
  polygon,
  rectangle,
  revolve,
  rotate,
  shell,
  slot,
  translate,
  union,
  type Design,
  type Solid,
} from "./model.js"

const mountingPattern = (tool: Solid) =>
  linearPattern(linearPattern(translate(tool, ["-pitchX/2", "-pitchY/2", 0]), 2, ["pitchX", 0, 0]), 2, [
    0,
    "pitchY",
    0,
  ])

export const mount: Design = {
  name: "Bearing mount",
  parameters: {
    width: { label: "Plate width", value: 112, min: 104, max: 160, step: 1 },
    depth: { label: "Plate depth", value: 76, min: 70, max: 115, step: 1 },
    thickness: { label: "Plate thickness", value: 10, min: 7, max: 18, step: 1 },
    boss: { label: "Hub height", value: 22, min: 16, max: 36, step: 1 },
    bore: { label: "Bore diameter", value: 30, min: 16, max: 36, step: 0.5 },
    seat: { label: "Bearing seat", value: 42, min: 36, max: 44, step: 0.5 },
    bolts: { label: "Hub holes", value: 6, min: 3, max: 12, step: 1, unit: "count" },
  },
  formulas: { pitchX: "width-20", pitchY: "depth-20", total: "thickness+boss" },
  constraints: [
    {
      expression: "seat-bore",
      min: 3,
      message: "Leave at least 3 mm between the bore and seat diameters.",
    },
  ],
  features: [
    add("Base plate", extrude(rectangle("width", "depth", 10), "thickness")),
    chamfer("Plate chamfer", 0.9, "top"),
    cut("Mounting holes", mountingPattern(cylinder(3.4, "thickness"))),
    cut("Counterbores", mountingPattern(translate(cylinder(6, 4.5), [0, 0, "thickness-4.5"]))),
    cut(
      "Relief slots",
      linearPattern(
        translate(extrude({ ...slot("depth-48", 8), angle: 90 }, "thickness"), ["-pitchX/2+4", 0, 0]),
        2,
        ["pitchX-8", 0, 0],
      ),
    ),
    add("Hub shoulder", translate(cylinder(32, 4), [0, 0, "thickness"])),
    add("Bearing housing", translate(cylinder(28, "boss-4"), [0, 0, "thickness+4"])),
    chamfer("Hub chamfer", 1, "top"),
    cut("Shaft bore", cylinder("bore/2", "total")),
    cut("Bearing recess", translate(cylinder("seat/2", 9), [0, 0, "total-9"])),
    cut("Bolt circle", polarPattern(translate(cylinder(1.6, 10), [24.5, 0, "total-10"]), "bolts")),
  ],
}

export const flange: Design = {
  name: "Pipe flange",
  parameters: {
    diameter: { label: "Outer diameter", value: 104, min: 90, max: 160, step: 2 },
    thickness: { label: "Flange thickness", value: 12, min: 8, max: 22, step: 1 },
    length: { label: "Neck length", value: 28, min: 18, max: 50, step: 1 },
    bore: { label: "Pipe bore", value: 34, min: 20, max: 40, step: 1 },
    holes: { label: "Bolt count", value: 8, min: 3, max: 14, unit: "count" },
    drill: { label: "Bolt diameter", value: 8, min: 4, max: 12, step: 0.5 },
  },
  formulas: { r: "diameter/2", z: "thickness+length", inner: "bore/2", outer: "inner+4" },
  constraints: [
    {
      expression: "r-10-drill/2-outer-6",
      min: 1,
      message: "Increase flange diameter for the selected bore and bolts.",
    },
  ],
  features: [
    add(
      "Turned section",
      revolve(
        polygon([
          ["inner", 0],
          ["r-1", 0],
          ["r", 1],
          ["r", "thickness-1"],
          ["r-1", "thickness"],
          ["outer+6", "thickness"],
          ["outer", "thickness+10"],
          ["outer", "z-2"],
          ["outer-1", "z"],
          ["inner", "z"],
        ]),
      ),
    ),
    cut(
      "Bolt circle",
      polarPattern(translate(cylinder("drill/2", "thickness"), ["r-10", 0, 0]), "holes"),
    ),
  ],
}

export const enclosure: Design = {
  name: "Vented enclosure",
  parameters: {
    width: { label: "Case width", value: 96, min: 82, max: 150, step: 1 },
    depth: { label: "Case depth", value: 68, min: 54, max: 105, step: 1 },
    height: { label: "Case height", value: 32, min: 24, max: 52, step: 1 },
    wall: { label: "Wall thickness", value: 2.5, min: 1.5, max: 3.5, step: 0.1 },
    vents: { label: "Vent count", value: 8, min: 3, max: 11, unit: "count" },
  },
  formulas: { pitchX: "width-18", pitchY: "depth-18" },
  features: [
    add("Case blank", box("width", "depth", "height")),
    fillet("Corner rounds", 7, "vertical"),
    shell("Open cavity", "wall"),
    add("Screw posts", mountingPattern(cylinder(4, "height-3"))),
    cut("Pilot holes", mountingPattern(translate(cylinder(1.6, "height"), [0, 0, "wall"]))),
    cut(
      "Vent array",
      linearPattern(
        translate(extrude({ ...slot("height-12", 3), angle: 90 }, "depth", "XZ"), [
          "-3*(vents-1)",
          "depth/2",
          "height/2",
        ]),
        "vents",
        [6, 0, 0],
      ),
    ),
  ],
}

export const bracket: Design = {
  name: "Pivot bracket",
  parameters: {
    width: { label: "Foot width", value: 84, min: 76, max: 125, step: 1 },
    reach: { label: "Foot depth", value: 58, min: 48, max: 96, step: 1 },
    base: { label: "Base thickness", value: 8, min: 5, max: 16, step: 1 },
    height: { label: "Pin height", value: 42, min: 34, max: 85, step: 1 },
    pin: { label: "Pin diameter", value: 16, min: 8, max: 24, step: 0.5 },
    gap: { label: "Fork opening", value: 28, min: 16, max: 36, step: 1 },
  },
  formulas: { pitchX: "width-16", pitchY: "reach-16" },
  features: [
    add("Foot", extrude(rectangle("width", "reach", 7), "base")),
    cut("Fixing holes", mountingPattern(cylinder(3.2, "base"))),
    add("Fork ears", fork()),
    cut("Pin bore", translate(rotate(cylinder("pin/2", "width"), 90, "Y"), ["-width/2", 0, "height"])),
  ],
}
function fork(): Solid {
  const ear = translate(
    union(box(10, 34, "height"), translate(rotate(cylinder(17, 10), 90, "Y"), [-5, 0, "height"])),
    ["gap/2+5", 0, 0],
  )
  return union(ear, mirror(ear, "YZ"))
}
export const examples = { mount, flange, enclosure, bracket }
