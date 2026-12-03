"""Run with Blender in background mode from the repository root."""

from pathlib import Path
from random import Random
from math import atan2, cos, pi, sin

import bmesh
import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "public" / "models"
ARTIFACTS = ROOT / ".artifacts"
MODELS.mkdir(parents=True, exist_ok=True)
ARTIFACTS.mkdir(exist_ok=True)
random = Random(18)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)


def material(name, color, roughness, transmission=0, ior=1.45, metal=0):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, 1)
    result.use_nodes = True
    bsdf = result.node_tree.nodes.get("Principled BSDF")
    for key, value in {
        "Base Color": (*color, 1),
        "Roughness": roughness,
        "Transmission Weight": transmission,
        "IOR": ior,
        "Metallic": metal,
    }.items():
        bsdf.inputs[key].default_value = value
    return result


def mesh_object(name, vertices, faces, surface):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(surface)
    return obj


def lathe(name, profile, surface, sides=96):
    vertices = [(r * cos(i * 2 * pi / sides), r * sin(i * 2 * pi / sides), z)
                for r, z in profile for i in range(sides)]
    faces = []
    for row in range(len(profile) - 1):
        for i in range(sides):
            a, b = row * sides + i, row * sides + (i + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.extend([tuple(reversed(range(sides))), tuple(range(len(vertices) - sides, len(vertices)))])
    obj = mesh_object(name, vertices, faces, surface)
    for polygon in obj.data.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    return obj


def curved_label(surface):
    radius = .678
    arc = [-1.04 + 2.08 * i / 64 for i in range(65)]
    vertices = [(radius * sin(angle), -radius * cos(angle), height)
                for height in (.81, 1.87) for angle in arc]
    return mesh_object("Ivory paper label", vertices,
                       [(i, i + 1, i + 66, i + 65) for i in range(64)], surface)


def lettering(name, words, height, size, surface):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = words
    curve.align_x = "CENTER"
    curve.size = size
    curve.resolution_u = 6
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(surface)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.object
    radius = .684
    for vertex in obj.data.vertices:
        x, y, _ = vertex.co
        angle = x / radius
        vertex.co = (radius * sin(angle), -radius * cos(angle), y + height)
    return obj


def label_mark(surface):
    vertices = [(0, -.686, 1.57)]
    vertices.extend((.092 * cos(i * pi / 32), -.686, 1.57 + .092 * sin(i * pi / 32))
                    for i in range(33))
    faces = [(0, i, i + 1) for i in range(1, 33)]
    for height in (1.549, 1.529):
        index = len(vertices)
        vertices.extend([(-.118, -.685, height), (.118, -.685, height),
                         (.118, -.685, height + .009), (-.118, -.685, height + .009)])
        faces.append(tuple(range(index, index + 4)))
    return mesh_object("Sunrise label mark", vertices, faces, surface)


def export(filename, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(MODELS / filename), export_format="GLB", use_selection=True,
        export_animations=False, export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )


amber = material("Amber bottle glass", (.53, .19, .045), .18, .83, 1.47)
coffee = material("Roasted cold brew", (.071, .019, .007), .24, .26, 1.34)
black = material("Matte black cap", (.021, .018, .015), .38, metal=.15)
paper = material("Warm ivory paper", (.91, .84, .68), .77)
ink = material("Espresso ink", (.025, .013, .008), .61)
glass = material("Clear pressed crystal", (.98, .94, .86), .105, 1, 1.47)
ice = material("Faceted clear ice", (.93, .96, .97), .17, .92, 1.309)
water = material("Condensation", (.94, .94, .91), .09, .92, 1.333)

bottle = lathe("Beveled apothecary bottle and shoulder ridge", [
    (.02, .04), (.49, .035), (.57, .015), (.61, .025), (.649, .064),
    (.67, .126), (.67, .22), (.67, 2.04), (.668, 2.11), (.69, 2.14),
    (.69, 2.18), (.663, 2.21), (.644, 2.27), (.595, 2.36), (.52, 2.45),
    (.406, 2.54), (.32, 2.58), (.275, 2.63), (.262, 2.69), (.262, 2.90),
    (.293, 2.91), (.299, 2.96), (.284, 3.00), (.223, 3.00), (.221, 2.89),
    (.223, 2.7), (.24, 2.61), (.299, 2.55), (.39, 2.50), (.49, 2.42),
    (.555, 2.34), (.618, 2.18), (.622, 2.07), (.622, .21), (.588, .153), (.02, .145),
], amber)
fill = lathe("Cold brew inside bottle", [
    (.018, .15), (.574, .15), (.617, .21), (.617, 2.075), (.613, 2.13),
    (.591, 2.25), (.55, 2.33), (.501, 2.40), (.48, 2.41), (.02, 2.41),
], coffee)
cap = lathe("Soft-touch cap", [
    (.02, 2.825), (.291, 2.825), (.322, 2.848), (.328, 2.89),
    (.328, 3.068), (.32, 3.108), (.29, 3.13), (.02, 3.13),
], black)
for vertex in cap.data.vertices:
    if 2.86 < vertex.co.z < 3.09:
        rib = 1 + .017 * cos(48 * atan2(vertex.co.y, vertex.co.x))
        vertex.co.x *= rib
        vertex.co.y *= rib

bottle_parts = [bottle, fill, cap, curved_label(paper), label_mark(ink),
                lettering("Brand lettering", "BRIGHTSIDE", 1.355, .177, ink),
                lettering("Product lettering", "C O L D  B R E W", 1.205, .086, ink),
                lettering("Edition lettering", "S L O W  S T E E P E D", .965, .055, ink)]

droplets = []
for index in range(26):
    angle = random.uniform(-1.46, 1.46)
    height = random.choice([random.uniform(.23, .76), random.uniform(1.91, 2.113)])
    radius = random.uniform(.013, .029)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6,
                                       location=(.676 * sin(angle), -.676 * cos(angle), height))
    drop = bpy.context.object
    drop.scale = (radius, radius * .72, radius * random.uniform(.85, 1.65))
    drop.data.materials.append(water)
    for polygon in drop.data.polygons:
        polygon.use_smooth = True
    droplets.append(drop)
bpy.ops.object.select_all(action="DESELECT")
for drop in droplets:
    drop.select_set(True)
bpy.context.view_layer.objects.active = droplets[0]
bpy.ops.object.join()
droplets[0].name = "Beaded condensation"
bottle_parts.append(droplets[0])
export("coldbrew-bottle.glb", bottle_parts)

tumbler = lathe("Heavy base rocks glass", [
    (.02, .065), (.53, .065), (.59, .035), (.65, .041), (.702, .077),
    (.723, .13), (.731, .21), (.768, 1.145), (.767, 1.178), (.751, 1.196),
    (.729, 1.197), (.709, 1.18), (.7, 1.15), (.664, .33), (.652, .285),
    (.622, .251), (.573, .234), (.024, .234),
], glass)
export("rocks-glass.glb", [tumbler])

cubes = []
for index, (position, scale, rotation) in enumerate([
    ((-.27, -.18, .66), (.52, .48, .49), (.24, .32, .25)),
    ((.27, .12, .72), (.49, .50, .53), (-.24, .21, -.36)),
    ((.04, -.02, 1.015), (.48, .45, .45), (.3, -.25, .59)),
]):
    bpy.ops.mesh.primitive_cube_add()
    obj = bpy.context.object
    obj.name = f"Ice {index + 1}"
    for vertex in obj.data.vertices:
        for axis in range(3):
            vertex.co[axis] = vertex.co[axis] * scale[axis] * .5 + random.uniform(-.041, .041)
    obj.location = position
    obj.rotation_euler = rotation
    obj.data.materials.append(ice)
    bevel = obj.modifiers.new("Soft fractured edges", "BEVEL")
    bevel.width = .07
    bevel.segments = 4
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    normal = obj.modifiers.new("Crystal face normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    bpy.ops.object.modifier_apply(modifier=normal.name)
    cubes.append(obj)
export("ice-cubes.glb", cubes)


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def softbox(name, position, target, energy, size, color, height):
    light = bpy.data.lights.new(name, "AREA")
    light.energy = energy
    light.shape = "RECTANGLE"
    light.size = size
    light.size_y = height
    light.color = color
    obj = bpy.data.objects.new(name, light)
    bpy.context.collection.objects.link(obj)
    obj.location = position
    aim(obj, target)


for obj in bottle_parts:
    obj.location.x -= .65
    obj.location.y += .07

glass_parts = [tumbler, *cubes, lathe("Coffee in glass preview", [
    (.02, .239), (.57, .239), (.623, .25), (.648, .287), (.665, .33),
    (.684, .825), (.677, .843), (.02, .843),
], coffee)]
for obj in glass_parts:
    obj.location.x += .66
    obj.location.y -= .36

bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, .004))
bpy.context.object.data.materials.append(material("Caramel studio sweep", (.34, .112, .038), .65))

bpy.ops.object.camera_add(location=(1.55, -9, 4.1))
camera = bpy.context.object
aim(camera, (.01, 0, 1.46))
camera.data.type = "ORTHO"
camera.data.ortho_scale = 4.30
scene = bpy.context.scene
scene.camera = camera
scene.world.color = (.16, .11, .084)
softbox("Key", (-3.5, -3, 5.5), (0, 0, 1), 620, 3, (1, .82, .64), 4.5)
softbox("Edge", (2.5, 3.1, 3.5), (0, 0, 1.35), 950, 2.4, (1, .66, .35), 4.8)
softbox("Vertical reflection", (3.2, -2, 2.7), (0, 0, 1.4), 290, .65, (1, .94, .79), 4)
scene.render.engine = "CYCLES"
scene.cycles.samples = 18
scene.cycles.use_denoising = True
scene.render.resolution_x = 900
scene.render.resolution_y = 850
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.quality = 87
scene.render.filepath = str(ARTIFACTS / "glassware-preview.webp")
bpy.ops.render.render(write_still=True)
