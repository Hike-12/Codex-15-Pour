"""Sculpt and export the roasted bean and render the paper-edition bottle poster."""

from math import cos, exp, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "public" / "models"
ARTIFACTS = ROOT / ".artifacts"
MODELS.mkdir(parents=True, exist_ok=True)
ARTIFACTS.mkdir(exist_ok=True)


def clear():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def sculpt_bean():
    segments = 104
    rings = 72
    vertices = [(0, 0, .59)]
    pigments = [(0.17, .066, .027, 1)]
    faces = []
    for j in range(1, rings):
        latitude = pi * j / rings
        z = cos(latitude) * .59
        radius = sin(latitude)
        for i in range(segments):
            angle = 2 * pi * i / segments
            x = .365 * cos(angle) * radius * (1 - .11 * z)
            x += .024 * sin(z * 7.1) + .018 * z
            front = max(0, -sin(angle))
            y = .214 * sin(angle) * radius * (1 - .16 * front)
            crease_center = .044 * sin(z * 9.2) - .016 * cos(z * 16.0)
            crease_dist = x - crease_center
            ends = 1 - (abs(z) / .61) ** 6
            groove = exp(-((crease_dist / .033) ** 2)) * front ** 6 * ends
            ridge = exp(-(((abs(crease_dist) - .048) / .026) ** 2)) * front ** 4 * ends
            wrinkles = sin(x * 83 + z * 39) * sin(z * 65 - x * 22) * .004
            y += .091 * groove - .021 * ridge + wrinkles * sin(angle)
            vertices.append((x, y, z))
            roast = .85 + .12 * sin(x * 38 + z * 15) * sin(z * 25) + .12 * ridge - .72 * groove
            pigments.append((.23 * roast, .087 * roast, .035 * roast, 1))
    bottom = len(vertices)
    vertices.append((0, 0, -.59))
    pigments.append((.16, .055, .022, 1))
    for i in range(segments):
        next_i = (i + 1) % segments
        faces.append((0, 1 + i, 1 + next_i))
        for j in range(rings - 2):
            a = 1 + j * segments + i
            b = 1 + j * segments + next_i
            faces.append((a, a + segments, b + segments, b))
        faces.append((bottom, bottom - segments + next_i, bottom - segments + i))

    mesh = bpy.data.meshes.new("Sculpted bean with central crease")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    colors = mesh.color_attributes.new(name="Roast", type="FLOAT_COLOR", domain="POINT")
    for color, pigment in zip(colors.data, pigments):
        color.color = pigment
    for face in mesh.polygons:
        face.use_smooth = True
    bean = bpy.data.objects.new("Roasted coffee bean", mesh)
    bpy.context.collection.objects.link(bean)

    material = bpy.data.materials.new("Roasted coffee")
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = .37
    colors_node = material.node_tree.nodes.new("ShaderNodeVertexColor")
    colors_node.layer_name = colors.name
    material.node_tree.links.new(colors_node.outputs["Color"], bsdf.inputs["Base Color"])
    mesh.materials.append(material)

    bean.select_set(True)
    bpy.context.view_layer.objects.active = bean
    bpy.ops.export_scene.gltf(
        filepath=str(MODELS / "coffee-bean.glb"), export_format="GLB",
        use_selection=True, export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    )


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def render(path, center, camera_offset, scale, size):
    scene = bpy.context.scene
    scene.world.color = (.22, .19, .15)
    bpy.ops.object.camera_add(location=Vector(center) + Vector(camera_offset))
    camera = bpy.context.object
    aim(camera, center)
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = scale
    scene.camera = camera
    for offset, energy, width, tint in [
        ((-3, -4, 4), 470, 3.0, (1, .93, .81)),
        ((3, 2, 1), 640, 2.2, (1, .71, .46)),
        ((3, -2, 1), 180, .8, (1, .98, .93)),
    ]:
        bpy.ops.object.light_add(type="AREA", location=Vector(center) + Vector(offset))
        light = bpy.context.object
        light.data.energy = energy
        light.data.shape = "RECTANGLE"
        light.data.size = width
        light.data.size_y = width * 1.7
        light.data.color = tint
        aim(light, center)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 86
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


clear()
sculpt_bean()
render(ARTIFACTS / "coffee-bean-preview.webp", (0, 0, 0), (.8, -5, .8), 1.48, (420, 420))
clear()
bpy.ops.import_scene.gltf(filepath=str(MODELS / "coldbrew-bottle.glb"))
render(MODELS / "bottle-poster.webp", (0, 0, 1.56), (.55, -8, 1.35), 3.54, (460, 690))
