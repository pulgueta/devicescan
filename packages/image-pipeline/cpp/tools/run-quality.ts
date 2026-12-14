import { resolve } from "node:path";

import { readAnnotations } from "../../../test-set/src/annotations";

const photos = await readAnnotations("../test-set/annotations.json");
if (photos.length !== 100) throw new Error("The quality check needs 100 photos.");

const command = [resolve("build/quality")];
for (const { path, corners } of photos) command.push(path, ...corners.flat().map(String));

const child = Bun.spawn(command, { cwd: "../test-set", stdout: "inherit", stderr: "inherit" });
process.exitCode = await child.exited;
