import { z } from 'zod';

export const mapConfigOutputSchema = {
  baseUrl: z.string().describe('INAVI Maps API base URL (up to the API key path segment)'),
  appkey: z.string().describe('API key for the Web SDK loader URL'),
};
