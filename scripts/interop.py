"""Check the four bundled designs in native STEP, mesh and drawing readers."""

import json
from collections import Counter
from math import isclose
from pathlib import Path
from subprocess import check_output
from xml.etree import ElementTree

import ezdxf
import trimesh
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepGProp import BRepGProp
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader


def cli(*args):
    return check_output(["node", "dist/cli.js", *args], text=True)


def check(name):
    directory = Path("build/interop")
    directory.mkdir(parents=True, exist_ok=True)
    files = {fmt: directory / f"{name}.{fmt}" for fmt in ("step", "stl", "obj", "dxf", "svg")}
    cli("export", name, "--force", *(arg for file in files.values() for arg in ("-o", file)))
    info = json.loads(cli("inspect", name))

    reader = STEPControl_Reader()
    assert reader.ReadFile(str(files["step"])) == IFSelect_RetDone
    assert reader.TransferRoots() > 0
    shape = reader.OneShape()
    assert BRepCheck_Analyzer(shape).IsValid()
    properties = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, properties)
    assert isclose(properties.Mass(), info["volume"], rel_tol=1e-8)

    for fmt in ("stl", "obj"):
        mesh = trimesh.load(files[fmt], force="mesh")
        assert mesh.is_volume and mesh.is_watertight, (name, fmt)
        assert isclose(mesh.volume, info["volume"], rel_tol=0.002)
        assert all(abs(x - y) < 0.05 for x, y in zip(mesh.extents, info["size"]))

    drawing = ezdxf.readfile(files["dxf"])
    assert drawing.units == 4
    assert drawing.layers.get("VISIBLE").dxf.linetype == "CONTINUOUS"
    assert drawing.layers.get("HIDDEN").dxf.linetype == "HIDDEN"
    assert not drawing.audit().errors
    counts = Counter(entity.dxftype() for entity in drawing.modelspace())
    svg = ElementTree.parse(files["svg"]).getroot()
    assert svg.attrib["width"].endswith("mm")
    assert len(svg.findall(".//{*}circle")) == counts["CIRCLE"]
    assert len(svg.findall(".//{*}path")) == counts["LINE"] + counts["ARC"]
    print(f"{name}: {properties.Mass():.3f} mm³, {len(mesh.faces)} triangles, {counts.total()} drawing entities")


if __name__ == "__main__":
    for row in cli("examples").splitlines():
        check(row.split()[0])

