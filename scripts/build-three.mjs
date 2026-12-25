// Bundles the parts of three.js that Teto needs into public/three-mmd.js.
// Only run this after changing the three version:  npm run build-three
// (three stays on 0.170.0: the MMD model loader is removed in newer versions.)
import { build } from "esbuild";

await build({
  stdin: {
    contents: 'export * from "three"; export { MMDLoader } from "three/addons/loaders/MMDLoader.js";',
    resolveDir: process.cwd(),
  },
  bundle: true, minify: true, format: "esm", legalComments: "eof",
  outfile: "public/three-mmd.js",
});
console.log("Wrote public/three-mmd.js");
