import fs from 'node:fs';
import path from 'node:path';

export async function hasSymlinkComponent(filePath: string): Promise<boolean> {
  const resolved = path.resolve(filePath);
  const { root } = path.parse(resolved);
  let current = root;
  for (const part of resolved.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if ((await fs.promises.lstat(current)).isSymbolicLink()) return true;
  }
  return false;
}

export function hasSymlinkComponentSync(filePath: string): boolean {
  const resolved = path.resolve(filePath);
  const { root } = path.parse(resolved);
  let current = root;
  for (const part of resolved.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) return true;
  }
  return false;
}
