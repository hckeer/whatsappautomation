import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config';

cloudinary.config({
  cloud_name: config.CLOUDINARY_CLOUD_NAME,
  api_key: config.CLOUDINARY_API_KEY,
  api_secret: config.CLOUDINARY_API_SECRET,
});

type MediaType = 'image' | 'audio' | 'video';

const MIME_TO_TYPE: Record<string, MediaType> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'audio/mpeg': 'audio',
  'audio/mp4': 'audio',
  'audio/ogg': 'audio',
  'audio/wav': 'audio',
  'video/mp4': 'video',
  'video/webm': 'video',
  'video/quicktime': 'video',
};

export function detectMediaType(mimetype: string): MediaType {
  return MIME_TO_TYPE[mimetype] || 'image';
}

export async function uploadToCloudinary(
  buffer: Buffer,
  mimetype: string,
  folder = 'whatsapp-bot',
): Promise<{ url: string; type: MediaType }> {
  const mediaType = detectMediaType(mimetype);
  const resourceType = mediaType === 'image' ? 'image' : 'video'; // Cloudinary uses 'video' for audio too

  const result = await new Promise<{ secure_url: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: resourceType },
      (err, result) => {
        if (err) reject(err);
        else resolve(result as { secure_url: string });
      },
    );
    stream.end(buffer);
  });

  return { url: result.secure_url, type: mediaType };
}
