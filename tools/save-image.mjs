// Each script's report numbers its attachments from 1. Keep that number and use
// a separate series per result, even for consecutive calls in one terminal run.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';

export function imageWriter() {
  const series = randomUUID();
  let number = 0;
  return ({ mimeType, data }) => {
    const ext = mimeType === 'image/png' ? 'png' : 'jpg';
    const file = `auteur-shot-${series}-${++number}.${ext}`;
    const bytes = Buffer.from(data, 'base64');
    writeFileSync(file, bytes, { flag: 'wx' });
    return `[image ${number}, ${mimeType}, ${Math.round(bytes.length / 1024)} KB -> ${file}]`;
  };
}
