import { AwsClient } from 'aws4fetch';
import { assertEnv, type Env } from './env';

function createR2Client(env: Env): AwsClient {
  assertEnv(env, [
    'R2_BUCKET_NAME',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_ENDPOINT',
  ]);

  return new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: 's3',
    region: 'auto',
  });
}

function encodeR2Key(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function buildObjectUrl(env: Env, key: string): string {
  const endpoint = env.R2_ENDPOINT.replace(/\/+$/, '');
  const bucket = encodeURIComponent(env.R2_BUCKET_NAME);
  return `${endpoint}/${bucket}/${encodeR2Key(key)}`;
}

export async function createPresignedPutUrl(
  env: Env,
  key: string,
  contentType: string,
  expiresInSeconds = 300,
): Promise<string> {
  const r2 = createR2Client(env);
  const url = new URL(buildObjectUrl(env, key));
  url.searchParams.set('X-Amz-Expires', String(expiresInSeconds));

  const signed = await r2.sign(
    new Request(url.toString(), {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
      },
    }),
    {
      aws: { signQuery: true },
    },
  );

  return signed.url;
}

export async function createPresignedGetUrl(
  env: Env,
  key: string,
  expiresInSeconds = 900,
): Promise<string> {
  const r2 = createR2Client(env);
  const url = new URL(buildObjectUrl(env, key));
  url.searchParams.set('X-Amz-Expires', String(expiresInSeconds));

  const signed = await r2.sign(
    new Request(url.toString(), {
      method: 'GET',
    }),
    {
      aws: { signQuery: true },
    },
  );

  return signed.url;
}

export interface R2HeadResult {
  contentLength: number;
  contentType: string;
  etag?: string;
}

export async function headR2Object(
  env: Env,
  key: string,
): Promise<R2HeadResult | null> {
  const r2 = createR2Client(env);
  const res = await r2.fetch(buildObjectUrl(env, key), {
    method: 'HEAD',
  });

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    throw new Error(`R2 HeadObject failed (${res.status}) for key: ${key}`);
  }

  return {
    contentLength: Number(res.headers.get('content-length') ?? '0'),
    contentType: res.headers.get('content-type') ?? 'application/octet-stream',
    etag: res.headers.get('etag') ?? undefined,
  };
}

export async function deleteR2Object(env: Env, key: string): Promise<void> {
  const r2 = createR2Client(env);
  const res = await r2.fetch(buildObjectUrl(env, key), {
    method: 'DELETE',
  });

  if (!res.ok && res.status !== 404) {
    throw new Error(`R2 DeleteObject failed (${res.status}) for key: ${key}`);
  }
}
