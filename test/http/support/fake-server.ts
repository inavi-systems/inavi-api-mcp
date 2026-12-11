import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express, { type Request, type Response } from 'express';

export interface RecordedRequest {
  path: string;
  query: Record<string, unknown>;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

type Reply = (request: Request, response: Response) => void | Promise<void>;

/**
 * A throwaway HTTP server on a random local port, standing in for the app key lookup service or a webhook.
 * Tests set `reply` and read `requests`.
 */
export class FakeServer {
  readonly requests: RecordedRequest[] = [];
  reply: Reply = (_request, response) => {
    response.status(500).end();
  };
  private server: Server | undefined;
  private port = 0;

  get origin(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  static async start(): Promise<FakeServer> {
    const fake = new FakeServer();
    await fake.listen();
    return fake;
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (!server) {
      return;
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private async listen(): Promise<void> {
    const app = express();
    app.use(express.json());
    app.use((request, response) => {
      this.requests.push({
        path: request.path,
        query: { ...request.query },
        headers: { ...request.headers },
        body: request.body,
      });
      return this.reply(request, response);
    });
    this.server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    this.port = (this.server.address() as AddressInfo).port;
  }
}
