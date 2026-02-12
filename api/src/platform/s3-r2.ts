// 这个模块把 S3 客户端包装成 R2 风格接口，兼容媒体和博客文件读写。
import { Readable } from "node:stream";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandOutput
} from "@aws-sdk/client-s3";

import type { R2Bucket, R2ListResult, R2Object, R2PutOptions } from "../env";

function normalizeBody(
  value: string | ArrayBuffer | Uint8Array | Buffer | ReadableStream<Uint8Array>
): PutObjectCommand["input"]["Body"] {
  if (typeof value === "string") return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof Buffer) return value;
  return Readable.fromWeb(value as unknown as ReadableStream<any>);
}

function sanitizeMetadata(metadata?: Record<string, string | undefined>) {
  if (!metadata) return undefined;
  const normalized: Record<string, string> = {};
  for (const [key, raw] of Object.entries(metadata)) {
    if (typeof raw === "string") {
      normalized[key] = raw;
    }
  }
  return Object.keys(normalized).length ? normalized : undefined;
}

function toWebStream(body: GetObjectCommandOutput["Body"]): ReadableStream<Uint8Array> | null {
  if (!body) return null;
  if (typeof body === "object" && "transformToWebStream" in body && typeof body.transformToWebStream === "function") {
    return body.transformToWebStream();
  }
  if (body instanceof Readable) {
    return Readable.toWeb(body) as ReadableStream<Uint8Array>;
  }
  return null;
}

class S3R2Object implements R2Object {
  private bodyStream: ReadableStream<Uint8Array> | null | undefined;
  public readonly httpEtag?: string;
  public readonly uploaded?: Date;
  public readonly size?: number;

  constructor(private readonly output: GetObjectCommandOutput) {
    this.httpEtag = output.ETag ? output.ETag.replaceAll("\"", "") : undefined;
    this.uploaded = output.LastModified;
    this.size = output.ContentLength;
  }

  get body() {
    if (this.bodyStream !== undefined) return this.bodyStream;
    this.bodyStream = toWebStream(this.output.Body);
    return this.bodyStream;
  }

  writeHttpMetadata(headers: Headers) {
    if (this.output.ContentType) headers.set("content-type", this.output.ContentType);
    if (this.output.CacheControl) headers.set("cache-control", this.output.CacheControl);
    if (this.output.ContentDisposition) headers.set("content-disposition", this.output.ContentDisposition);
    if (this.output.ContentEncoding) headers.set("content-encoding", this.output.ContentEncoding);
    if (this.output.ContentLanguage) headers.set("content-language", this.output.ContentLanguage);
  }

  async text() {
    if (!this.output.Body) return "";
    if (typeof this.output.Body === "object" && "transformToString" in this.output.Body) {
      return await this.output.Body.transformToString();
    }
    const web = this.body;
    if (!web) return "";
    const reader = web.getReader();
    const decoder = new TextDecoder();
    let result = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      result += decoder.decode(chunk.value, { stream: true });
    }
    result += decoder.decode();
    return result;
  }
}

export class S3R2Bucket implements R2Bucket {
  private bucketChecked = false;

  constructor(
    private readonly client: S3Client,
    private readonly bucket: string
  ) {}

  private async ensureBucket() {
    if (this.bucketChecked) return;
    await this.client.send(
      new CreateBucketCommand({
        Bucket: this.bucket
      })
    ).catch(() => {});
    this.bucketChecked = true;
  }

  async get(key: string) {
    await this.ensureBucket();
    const result = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key
      })
    ).catch((error: unknown) => {
      if (
        typeof error === "object" &&
        error &&
        "name" in error &&
        (error.name === "NoSuchKey" || error.name === "NoSuchBucket" || error.name === "NotFound")
      ) {
        return null;
      }
      throw error;
    });

    if (!result) return null;
    return new S3R2Object(result);
  }

  async put(
    key: string,
    value: string | ArrayBuffer | Uint8Array | Buffer | ReadableStream<Uint8Array>,
    options?: R2PutOptions
  ) {
    await this.ensureBucket();
    const input = {
      Bucket: this.bucket,
      Key: key,
      Body: normalizeBody(value),
      ContentType: options?.httpMetadata?.contentType,
      CacheControl: options?.httpMetadata?.cacheControl,
      ContentDisposition: options?.httpMetadata?.contentDisposition,
      ContentEncoding: options?.httpMetadata?.contentEncoding,
      ContentLanguage: options?.httpMetadata?.contentLanguage,
      Metadata: sanitizeMetadata(options?.customMetadata)
    };

    try {
      await this.client.send(new PutObjectCommand(input));
    } catch (error) {
      if (typeof error === "object" && error && "name" in error && error.name === "NoSuchBucket") {
        await this.ensureBucket();
        await this.client.send(new PutObjectCommand(input));
        return;
      }
      throw error;
    }
  }

  async delete(key: string | string[]) {
    await this.ensureBucket();
    if (Array.isArray(key)) {
      if (!key.length) return;
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: {
            Objects: key.map((item) => ({ Key: item })),
            Quiet: true
          }
        })
      );
      return;
    }

    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key
      })
    );
  }

  async list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<R2ListResult> {
    await this.ensureBucket();
    const result = await this.client.send(
      new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: options?.prefix,
        ContinuationToken: options?.cursor || undefined,
        MaxKeys: Math.max(1, Math.min(options?.limit ?? 1000, 1000))
      })
    );

    return {
      objects: (result.Contents ?? []).map((item) => ({
        key: item.Key ?? "",
        size: item.Size,
        uploaded: item.LastModified,
        httpEtag: item.ETag ? item.ETag.replaceAll("\"", "") : undefined,
        httpMetadata: {}
      })),
      truncated: Boolean(result.IsTruncated),
      cursor: result.NextContinuationToken
    };
  }
}
