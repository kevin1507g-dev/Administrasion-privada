#!/usr/bin/env bash
# Regenera ../festivo-3d.js a partir de fuentes/festivo-3d.js.
# Junta solo las partes de Three.js que usan las escenas (tree-shaking) y lo minifica.
# Necesita Node 18+ y red para npm (una vez).
set -euo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
trabajo="$(mktemp -d)"
trap 'rm -rf "$trabajo"' EXIT
cd "$trabajo"
npm init -y >/dev/null
npm install --silent --no-audit --no-fund three@0.188.0 esbuild@0.24.2
cp "$aqui/festivo-3d.js" ./entrada.js
cp "$aqui/optimer-bold-cifras.json" ./
npx esbuild entrada.js --bundle --format=esm --minify --target=es2020 --legal-comments=none \
  --banner:js="/* Escenas 3D de las fechas especiales de Privada Beteles. Generado desde fuentes/festivo-3d.js con fuentes/construir-festivo-3d.sh. Incluye Three.js r188 (MIT, (c) 2010-2026 three.js authors, https://threejs.org/), ver vendor/three-LICENSE.md. */" \
  --outfile="$aqui/../festivo-3d.js"
cp node_modules/three/LICENSE "$aqui/../vendor/three-LICENSE.md"
cp "$aqui/optimer-LICENSE.md" "$aqui/../vendor/three-fuentes-LICENSE.md"
echo "listo: $(wc -c < "$aqui/../festivo-3d.js") bytes"
