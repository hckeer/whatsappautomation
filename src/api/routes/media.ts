import type { FastifyInstance } from 'fastify';
import { authenticate } from '../hooks/authenticate';
import { uploadToCloudinary, detectMediaType } from '../../storage/cloudinary';

export async function mediaRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);

  // POST /api/media/upload — multipart → Cloudinary → { url, type }
  app.post('/upload', async (request, reply) => {
    const data = await request.file();
    if (!data) {
      return reply.code(400).send({ error: 'No file uploaded' });
    }

    // Stream to buffer
    const chunks: Buffer[] = [];
    for await (const chunk of data.file) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);

    if (buffer.length === 0) {
      return reply.code(400).send({ error: 'Empty file' });
    }

    try {
      const { url, type } = await uploadToCloudinary(buffer, data.mimetype);
      return reply.send({ url, type });
    } catch (err: any) {
      app.log.error({ err }, 'Cloudinary upload failed');
      return reply.code(500).send({ error: 'Upload failed', message: err.message });
    }
  });
}
