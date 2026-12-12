/** No bundler, no dependencies: the plugin is plain JS, copied into dist/. */
import * as fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(root, "dist");
try {
	if (fs.lstatSync(output).isSymbolicLink()) throw new Error("Refusing to build into a linked directory.");
	try { fs.lstatSync(path.join(output, "data")); throw new Error("Refusing to build over plugin data. Move it to a safe location first."); }
	catch (error) { if (error.code !== "ENOENT") throw error; }
} catch (error) { if (error.code !== "ENOENT") throw error; }
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
for (const [from, to] of [
	["manifest.json", "manifest.json"],
	["src/main.js", "main.js"],
	["src/backend.cjs", "backend.cjs"],
	["src/styles.css", "styles.css"],
	["README.md", "README.md"],
	["LICENSE", "LICENSE"],
]) fs.copyFileSync(path.join(root, from), path.join(output, to));
console.log(`Built Exam sheet into ${output}`);
