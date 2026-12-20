#!/bin/bash
set -e

# Rebuild the macOS icon (.icns) from the macOS-grid master PNG.
#
# The macOS master follows Apple's Big Sur+ app-icon grid: a 824x824 rounded
# tile (corner radius 185.4) centred on a transparent 1024x1024 canvas, so the
# Dock / Finder / Spotlight icon matches the size of the system apps instead of
# filling the whole canvas. The SVG source is build/icons/mac/icon-macos.svg;
# icon-macos-1024.png is its 1024px rasterisation.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
MAC_DIR="$PROJECT_ROOT/build/icons/mac"
SOURCE_PNG="$MAC_DIR/icon-macos-1024.png"
ICONSET_DIR="$MAC_DIR/icon.iconset"

echo "🎨 Regenerating macOS icon from the 824px-grid master..."

if [ ! -f "$SOURCE_PNG" ]; then
    echo "❌ Error: macOS icon master not found at $SOURCE_PNG"
    echo "   The macOS grid (824px tile on a 1024px canvas) is required here;"
    echo "   do not use the full-bleed build/icons/png masters for macOS."
    exit 1
fi

rm -rf "$ICONSET_DIR"
mkdir -p "$ICONSET_DIR"

emit_size() {
    local points="$1"
    local scale="$2"
    local pixels=$((points * scale))
    local suffix=""
    if [ "$scale" -ne 1 ]; then
        suffix="@${scale}x"
    fi
    sips -z "$pixels" "$pixels" "$SOURCE_PNG" \
        --out "$ICONSET_DIR/icon_${points}x${points}${suffix}.png" >/dev/null
    echo "  ✓ icon_${points}x${points}${suffix}.png (${pixels}px)"
}

for size in 16 32 128 256 512; do
    emit_size "$size" 1
    emit_size "$size" 2
done

iconutil -c icns "$ICONSET_DIR" -o "$MAC_DIR/icon.icns"

rm -rf "$ICONSET_DIR"
echo "✅ Rebuilt $MAC_DIR/icon.icns"
ls -lh "$MAC_DIR/icon.icns"
file "$MAC_DIR/icon.icns"
