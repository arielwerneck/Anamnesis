import fs from "node:fs/promises";
import path from "node:path";

export async function workspacePath(root: string, input: string, allowMissing = false) {
  const base = await fs.realpath(root);
  const target = path.resolve(base, input);
  function check(candidate: string) {
    const rel = path.relative(base, candidate);
    if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
      throw new Error("Caminho fora do workspace.");
    }
  }
  check(target);
  let current = base;
  for (const part of path.relative(base, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      await fs.lstat(current);
    } catch (error) {
      if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return target;
      throw error;
    }
    check(await fs.realpath(current));
  }
  return target;
}
