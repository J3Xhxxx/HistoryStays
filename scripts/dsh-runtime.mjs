import { join } from 'node:path';

export const nodePackage = `node-${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
export const localNode = modules => join(modules, nodePackage, 'bin', process.platform === 'win32' ? 'node.exe' : 'node');
