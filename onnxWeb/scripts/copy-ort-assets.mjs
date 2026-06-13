import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.cwd());
const sourceDir = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const targetDir = join(root, 'public', 'ort');

if (!existsSync(sourceDir)) {
  console.error('onnxruntime-web/dist wurde nicht gefunden.');
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });

const files = readdirSync(sourceDir).filter((file) => file.startsWith('ort-'));

for (const file of files) {
  copyFileSync(join(sourceDir, file), join(targetDir, file));
}

console.log(`ONNX Runtime Assets kopiert: ${files.length} Datei(en).`);