// Declaraciones mínimas para verificar tipos de los ejemplos sin instalar Next.js ni Express.
declare module "server-only" {}

declare module "next/server" {
  export class NextResponse extends Response {
    static json(body: unknown, init?: ResponseInit): NextResponse;
    static redirect(url: string | URL, status?: number): NextResponse;
  }
}

declare module "express" {
  export interface ExpressRequest {
    body: Record<string, unknown>;
    query: Record<string, unknown>;
    method: string;
  }
  export interface ExpressResponse {
    redirect(status: number, url: string): void;
    status(code: number): ExpressResponse;
    send(body?: unknown): ExpressResponse;
    sendStatus(code: number): void;
  }
  export type RequestHandler = (req: ExpressRequest, res: ExpressResponse) => unknown;
  export interface ExpressApp {
    use(handler: unknown): void;
    post(path: string, handler: RequestHandler): void;
    all(path: string, handler: RequestHandler): void;
    listen(port: number, cb?: () => void): void;
  }
  function express(): ExpressApp;
  namespace express {
    export function urlencoded(options?: { extended?: boolean }): unknown;
    export function json(): unknown;
  }
  export default express;
}
