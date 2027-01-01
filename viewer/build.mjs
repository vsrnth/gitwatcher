import { build } from "esbuild"
import { readFile, readdir, writeFile } from "node:fs/promises"
import { gzipSync } from "node:zlib"
import { createHash } from "node:crypto"

// Ship all language grammars locally, including dynamic imports. No CDN or server.
const result = await build({
  entryPoints: ["viewer.ts"],
  tsconfig: "tsconfig.json",
  metafile: true,
  bundle: true,
  minify: true,
  write: false,
  target: "safari17",
  format: "iife",
  legalComments: "eof",
})
// Keep notices with the installed asset, including the licenses of bundled dependencies.
const packages = new Set(
  Object.keys(result.metafile.inputs)
    .map((path) => path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0])
    .filter(Boolean),
)
const notices = []
for (const dir of [...packages].sort()) {
  for (const name of await readdir(dir)) {
    if (/^(license|notice)(\..*)?$/i.test(name)) {
      const text = await readFile(dir + "/" + name, "utf8")
      notices.push(dir + "/" + name + "\n" + text)
    }
  }
}
const source = result.outputFiles[0].text + "\n/*\n" + notices.join("\n").replaceAll("*/", "* /") + "\n*/"
const data = gzipSync(source, { level: 9 }).toString("base64")
const boot = `(async () => {
  const bytes = Uint8Array.from(atob("${data}"), c => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))
  const script = document.createElement("script")
  script.src = URL.createObjectURL(new Blob([await new Response(stream).arrayBuffer()], {type:"text/javascript"}))
  script.onload = () => URL.revokeObjectURL(script.src)
  document.body.append(script)
})()`
const hash = createHash("sha256").update(boot).digest("base64")
const page = (await readFile("viewer.html", "utf8")).replace("BOOT_HASH", hash).replace(/\s*BOOT_SCRIPT\s*/, boot)
await writeFile("../desktop/review.html", page)
console.log("Bundled review.html", Math.round(page.length / 1024), "KiB")
