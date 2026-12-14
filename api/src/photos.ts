import { Storage } from '@google-cloud/storage';
import sharp from 'sharp';

export interface Photos {
  put(id: string, data: Buffer): Promise<void>;
  get(id: string): Promise<Buffer>;
  remove(id: string): Promise<void>;
}

export function bucketPhotos(name: string): Photos {
  const bucket = new Storage().bucket(name);
  const file = (id: string) => bucket.file(`${id}.jpg`);
  return {
    async put(id, data) {
      await file(id).save(data, {
        resumable: false,
        contentType: 'image/jpeg',
        preconditionOpts: { ifGenerationMatch: 0 },
      });
    },
    async get(id) {
      return (await file(id).download())[0];
    },
    async remove(id) {
      await file(id).delete({ ignoreNotFound: true });
    },
  };
}

export async function thumbnail(encoded: string) {
  const data = Buffer.from(encoded, 'base64');
  if (data[0] !== 255 || data[1] !== 216) return null;
  // Decode and re-encode even though the browser resizes first: never serve arbitrary uploads or camera metadata.
  return sharp(data, { limitInputPixels: 1024 * 1024 })
    .rotate()
    .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
    .jpeg()
    .toBuffer()
    .catch(() => null);
}
