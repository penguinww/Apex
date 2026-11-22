#!/usr/bin/env python3
"""
Install curated CC0 pre-made 3D GLB models into public/models/world/.

Sources (all CC0 Public Domain):
  1. Poly Haven (https://polyhaven.com) — photorealistic 1K PBR scanned props packed into self-contained GLB.
  2. Kenney 3D Kits (https://kenney.nl via CC0 mirror shorepine/kenney) — racing structures, grandstands,
     pit complex, safety barriers, broadcast gear, city skyscrapers, palms, pines, boats, trackside vehicles.
  3. Quaternius Ultimate Packs (https://quaternius.com via CC0 mirror trebeljahr/quaternius-showcase) —
     organic deciduous trees, shrubs, urban buildings, double streetlights.

Every output .glb is packed to be 100% self-contained (all external textures & buffers embedded into
glTF 2.0 BIN chunk bufferViews) and verified against the glTF 2.0 binary specification.
"""

from __future__ import annotations

import json
import os
import struct
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

UA_HEADERS = {"User-Agent": "ApexRemaster/1.0 (+https://github.com/penguinww/Apex)"}

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "models" / "world"

KENNEY_BASE = "https://raw.githubusercontent.com/shorepine/kenney/main"
QUAT_BASE = "https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb"

POLY_HAVEN_ASSETS: dict[str, str] = {
    "ph_concrete_barrier": "concrete_road_barrier_02",
    "ph_tyre_stack": "old_tyre",
    "ph_street_lamp": "street_lamp_01",
    "ph_shrub": "shrub_02",
    "ph_tool_cart": "tool_cart",
    "ph_generator": "portable_generator",
}

KENNEY_ASSETS: dict[str, str] = {
    # Trackside racing structures, pit lane, grandstands & safety
    "grandstand_covered": "3d/racing/grandStandCovered.glb",
    "grandstand_awning": "3d/racing/grandStandAwning.glb",
    "pit_garage": "3d/racing/pitsGarage.glb",
    "pit_garage_closed": "3d/racing/pitsGarageClosed.glb",
    "pit_office": "3d/racing/pitsOffice.glb",
    "pit_office_roof": "3d/racing/pitsOfficeRoof.glb",
    "gantry_lights": "3d/racing/overheadLights.glb",
    "gantry_overhead": "3d/racing/overhead.glb",
    "banner_tower": "3d/racing/bannerTowerRed.glb",
    "tv_camera_tower": "3d/racing/camera_exclusive.glb",
    "radar_tower": "3d/racing/radarEquipment.glb",
    "light_post_large": "3d/racing/lightPostLarge.glb",
    "barrier_red": "3d/racing/barrierRed.glb",
    "barrier_white": "3d/racing/barrierWhite.glb",
    "barrier_wall": "3d/racing/barrierWall.glb",
    "fence_straight": "3d/racing/fenceStraight.glb",
    "billboard_double": "3d/racing/billboardDouble_exclusive.glb",
    "flag_checkered": "3d/racing/flagCheckers.glb",
    "tent_long": "3d/racing/tentLong.glb",
    "tent_roof": "3d/racing/tentRoofDouble.glb",
    # Trackside vehicles & props
    "medical_ambulance": "3d/car/ambulance.glb",
    "safety_suv": "3d/car/suv-luxury.glb",
    "paddock_truck": "3d/car/truck.glb",
    "racing_cone": "3d/car/cone.glb",
    # Urban skyline & buildings
    "skyscraper_a": "3d/city-commercial/building-skyscraper-a.glb",
    "skyscraper_b": "3d/city-commercial/building-skyscraper-b.glb",
    "skyscraper_c": "3d/city-commercial/building-skyscraper-c.glb",
    "skyscraper_d": "3d/city-commercial/building-skyscraper-d.glb",
    "skyscraper_e": "3d/city-commercial/building-skyscraper-e.glb",
    "city_building_a": "3d/city-commercial/building-a.glb",
    "city_building_b": "3d/city-commercial/building-b.glb",
    "city_building_c": "3d/city-commercial/building-c.glb",
    "city_building_d": "3d/city-commercial/building-d.glb",
    # Regional biome nature (palms, conifers, oaks, bushes)
    "k_tree_oak": "3d/nature/tree_oak.glb",
    "k_tree_detailed": "3d/nature/tree_detailed.glb",
    "k_pine_tall_a": "3d/nature/tree_pineTallA_detailed.glb",
    "k_pine_tall_b": "3d/nature/tree_pineTallB_detailed.glb",
    "k_palm_tall": "3d/nature/tree_palmDetailedTall.glb",
    "k_palm_bend": "3d/nature/tree_palmBend.glb",
    "k_bush_detailed": "3d/nature/plant_bushDetailed.glb",
    # Harbor yachts & watercraft
    "yacht_sail": "3d/watercraft/boat-sail-a.glb",
    "yacht_speed": "3d/watercraft/boat-speed-a.glb",
    "yacht_house": "3d/watercraft/boat-house-a.glb",
}

QUATERNIUS_ASSETS: dict[str, str] = {
    "q_birch_1": "nature_pack/BirchTree_1.glb",
    "q_birch_2": "nature_pack/BirchTree_2.glb",
    "q_bush_1": "nature_pack/Bush_1.glb",
    "q_building_large": "buildings_pack_2/Building2_Large.glb",
    "q_building_med": "buildings_pack_2/Building3_Big.glb",
    "q_streetlight_double": "street_pack/Streetlight_Double.glb",
}

_URL_CACHE: dict[str, bytes] = {}


def fetch_bytes(url: str) -> bytes:
    if url in _URL_CACHE:
        return _URL_CACHE[url]
    req = urllib.request.Request(url, headers=UA_HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    _URL_CACHE[url] = data
    return data


def guess_mime(path: str) -> str:
    lower = path.lower()
    if lower.endswith(".png"):
        return "image/png"
    if lower.endswith(".webp"):
        return "image/webp"
    return "image/jpeg"


def pad4(data: bytes, pad_byte: bytes) -> bytes:
    rem = len(data) % 4
    if rem == 0:
        return data
    return data + pad_byte * (4 - rem)


def build_glb(gltf_json: dict[str, Any], bin_data: bytes) -> bytes:
    bin_padded = pad4(bin_data, b"\x00")
    if len(bin_padded) > 0:
        buffers = gltf_json.setdefault("buffers", [{}])
        if not buffers:
            buffers.append({})
        buffers[0] = {"byteLength": len(bin_padded)}

    json_bytes = json.dumps(gltf_json, separators=(",", ":")).encode("utf-8")
    json_padded = pad4(json_bytes, b" ")

    chunks = struct.pack("<I4s", len(json_padded), b"JSON") + json_padded
    if len(bin_padded) > 0:
        chunks += struct.pack("<I4s", len(bin_padded), b"BIN\x00") + bin_padded

    total_len = 12 + len(chunks)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    return header + chunks


def parse_glb(data: bytes) -> tuple[dict[str, Any], bytes]:
    if len(data) < 20:
        raise ValueError("GLB too short")
    magic, version, total_len = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Invalid GLB header: magic={magic!r}, version={version}")
    if total_len != len(data):
        raise ValueError(f"GLB length mismatch: header={total_len}, actual={len(data)}")

    offset = 12
    c0_len, c0_type = struct.unpack_from("<I4s", data, offset)
    if c0_type != b"JSON":
        raise ValueError(f"Chunk 0 is not JSON: {c0_type!r}")
    offset += 8
    gltf_json = json.loads(data[offset : offset + c0_len].decode("utf-8"))
    offset += c0_len

    bin_data = b""
    if offset + 8 <= len(data):
        c1_len, c1_type = struct.unpack_from("<I4s", data, offset)
        offset += 8
        if c1_type == b"BIN\x00":
            bin_data = data[offset : offset + c1_len]
    return gltf_json, bin_data


def pack_external_images_into_glb(glb_bytes: bytes, source_url: str) -> bytes:
    """Ensure any external image URIs inside a GLB are embedded into its BIN chunk."""
    gltf_json, bin_data = parse_glb(glb_bytes)
    images = gltf_json.get("images", [])
    needs_embed = any(
        isinstance(img, dict) and "uri" in img and not str(img["uri"]).startswith("data:")
        for img in images
    )
    if not needs_embed:
        return glb_bytes

    bin_buf = bytearray(pad4(bin_data, b"\x00"))
    buffer_views = gltf_json.setdefault("bufferViews", [])
    base_url = source_url.rsplit("/", 1)[0] + "/"

    for img in images:
        uri = img.get("uri")
        if not uri or str(uri).startswith("data:"):
            continue
        img_url = urllib.parse.urljoin(base_url, uri)
        img_bytes = fetch_bytes(img_url)
        byte_offset = len(bin_buf)
        bin_buf.extend(img_bytes)
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        bv_index = len(buffer_views)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": byte_offset,
                "byteLength": len(img_bytes),
            }
        )
        del img["uri"]
        img["bufferView"] = bv_index
        img["mimeType"] = guess_mime(uri)

    return build_glb(gltf_json, bytes(bin_buf))


def install_polyhaven_asset(key: str, asset_id: str) -> dict[str, Any]:
    meta = json.loads(fetch_bytes(f"https://api.polyhaven.com/files/{asset_id}").decode("utf-8"))
    gltf_entry = meta["gltf"]["1k"]["gltf"]
    gltf_url = gltf_entry["url"]
    include_map: dict[str, dict[str, Any]] = gltf_entry.get("include", {})

    gltf_json = json.loads(fetch_bytes(gltf_url).decode("utf-8"))

    # Find primary .bin payload
    bin_bytes = b""
    buffers = gltf_json.get("buffers", [])
    if buffers:
        buf_uri = buffers[0].get("uri", "")
        if buf_uri in include_map:
            bin_bytes = fetch_bytes(include_map[buf_uri]["url"])
        else:
            base_url = gltf_url.rsplit("/", 1)[0] + "/"
            bin_bytes = fetch_bytes(urllib.parse.urljoin(base_url, buf_uri))

    bin_buf = bytearray(pad4(bin_bytes, b"\x00"))
    buffer_views = gltf_json.setdefault("bufferViews", [])

    # Embed all referenced textures into bufferViews
    for img in gltf_json.get("images", []):
        uri = img.get("uri")
        if not uri or str(uri).startswith("data:"):
            continue
        if uri in include_map:
            img_url = include_map[uri]["url"]
        else:
            base_url = gltf_url.rsplit("/", 1)[0] + "/"
            img_url = urllib.parse.urljoin(base_url, uri)
        img_bytes = fetch_bytes(img_url)
        byte_offset = len(bin_buf)
        bin_buf.extend(img_bytes)
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        bv_index = len(buffer_views)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": byte_offset,
                "byteLength": len(img_bytes),
            }
        )
        del img["uri"]
        img["bufferView"] = bv_index
        img["mimeType"] = guess_mime(uri)

    glb = build_glb(gltf_json, bytes(bin_buf))
    out_path = OUT_DIR / f"{key}.glb"
    out_path.write_bytes(glb)
    verify_glb(out_path)
    return {
        "key": key,
        "file": f"{key}.glb",
        "source": f"polyhaven:{asset_id}",
        "license": "CC0",
        "bytes": len(glb),
    }


def install_remote_glb(key: str, url: str, source_tag: str) -> dict[str, Any]:
    raw = fetch_bytes(url)
    packed = pack_external_images_into_glb(raw, url)
    out_path = OUT_DIR / f"{key}.glb"
    out_path.write_bytes(packed)
    verify_glb(out_path)
    return {
        "key": key,
        "file": f"{key}.glb",
        "source": source_tag,
        "license": "CC0",
        "bytes": len(packed),
    }


def verify_glb(path: Path) -> None:
    data = path.read_bytes()
    gltf_json, _ = parse_glb(data)
    for img in gltf_json.get("images", []):
        if "uri" in img and not str(img["uri"]).startswith("data:"):
            raise RuntimeError(f"{path.name} still has external image URI: {img['uri']}")
    for buf in gltf_json.get("buffers", []):
        if "uri" in buf:
            raise RuntimeError(f"{path.name} still has external buffer URI: {buf['uri']}")
    if not gltf_json.get("meshes"):
        raise RuntimeError(f"{path.name} contains no meshes")


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest: list[dict[str, Any]] = []

    print(f"Installing curated CC0 3D GLB assets into {OUT_DIR} ...")

    for key, asset_id in POLY_HAVEN_ASSETS.items():
        print(f"  [Poly Haven] {key} ({asset_id}) ...", flush=True)
        entry = install_polyhaven_asset(key, asset_id)
        print(f"    -> {entry['bytes'] / 1024:.1f} KB")
        manifest.append(entry)

    for key, rel_path in KENNEY_ASSETS.items():
        url = f"{KENNEY_BASE}/{rel_path}"
        print(f"  [Kenney]     {key} ({rel_path}) ...", flush=True)
        entry = install_remote_glb(key, url, f"kenney:{rel_path}")
        print(f"    -> {entry['bytes'] / 1024:.1f} KB")
        manifest.append(entry)

    for key, rel_path in QUATERNIUS_ASSETS.items():
        url = f"{QUAT_BASE}/{rel_path}"
        print(f"  [Quaternius] {key} ({rel_path}) ...", flush=True)
        entry = install_remote_glb(key, url, f"quaternius:{rel_path}")
        print(f"    -> {entry['bytes'] / 1024:.1f} KB")
        manifest.append(entry)

    total_bytes = sum(item["bytes"] for item in manifest)
    manifest_path = OUT_DIR / "manifest.json"
    manifest_payload = {
        "version": 1,
        "license": "CC0-1.0",
        "count": len(manifest),
        "totalBytes": total_bytes,
        "models": manifest,
    }
    manifest_path.write_text(json.dumps(manifest_payload, indent=2) + "\n", encoding="utf-8")
    print(f"\nInstalled {len(manifest)} self-contained CC0 .glb models ({total_bytes / (1024 * 1024):.2f} MB total).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
