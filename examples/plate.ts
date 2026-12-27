import {
  add,
  build,
  cut,
  cylinder,
  extrude,
  linearPattern,
  rectangle,
  translate,
  type Design,
} from "cad-typescript"

const plate: Design = {
  name: "Two-hole plate",
  parameters: {
    length: { value: 80, min: 40, max: 160 },
    thickness: { value: 6, min: 2, max: 12 },
  },
  formulas: { pitch: "length - 20" },
  features: [
    add("Blank", extrude(rectangle("length", 30, 4), "thickness")),
    cut(
      "Mounting holes",
      linearPattern(translate(cylinder(3, "thickness"), ["-pitch / 2", 0, 0]), 2, ["pitch", 0, 0]),
    ),
  ],
}

const part = await build(plate, { length: 96 })
try {
  console.log(part.measurements.size, part.measurements.volume)
} finally {
  part.dispose()
}
